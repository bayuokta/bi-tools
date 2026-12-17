"""CLI Table sources: peta tabel Power BI -> tabel sumber M untuk banyak model.

Contoh:

    bi-tools-cli table-sources --workspace-id <ws> --dataset-id <ds>
    bi-tools-cli table-sources --workspace-id <ws> --dataset-id <ds1> --dataset-id <ds2> --out outputs\\mapping.xlsx
    bi-tools-cli table-sources --workspace-id <ws> --all-datasets --json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

from core.auth import ServicePrincipal
from core.errors import ExtractionError
from core.lineage_api import PowerBILineageClient
from core.lineage_store import DEFAULT_DB
from core.paths import outputs_dir
from core.requests import normalize_guid
from core.table_sources import write_table_sources
from core.table_sources_service import prepare_targets, run_prepared_targets


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Map Power BI tables to M source tables for one or more semantic "
            "models in a Power BI Service workspace. Writes an XLSX mapping."
        ),
        allow_abbrev=False,
    )
    parser.add_argument(
        "--workspace-id",
        required=True,
        help="Workspace ID (GUID).",
    )
    parser.add_argument(
        "--dataset-id",
        action="append",
        default=[],
        help="Semantic model ID (GUID); repeat for multiple models.",
    )
    parser.add_argument(
        "--all-datasets",
        action="store_true",
        help="Map every semantic model in the workspace (maximum 100 models).",
    )
    parser.add_argument(
        "--workspace-name",
        help="Workspace name (default: from SQLite catalog).",
    )
    parser.add_argument(
        "--dataset-name",
        action="append",
        default=[],
        help=(
            "Semantic model name matching --dataset-id order; repeat for each "
            "model when the catalog cannot resolve names."
        ),
    )
    parser.add_argument(
        "--out",
        help="Output workbook path (default: outputs\\Table_Source_Mapping_<timestamp>.xlsx).",
    )
    parser.add_argument(
        "--db",
        default=str(DEFAULT_DB),
        help=f"SQLite catalog database (default: {DEFAULT_DB}).",
    )
    parser.add_argument(
        "--env-file",
        help="Optional .env file for TENANT_ID/CLIENT_ID/CLIENT_SECRET.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print the result as JSON instead of the summary table.",
    )
    return parser.parse_args(argv)


def _dataset_names(args: argparse.Namespace, ids: list[str]) -> dict[str, str]:
    names = [
        str(item or "").strip()
        for item in (args.dataset_name or [])
        if str(item or "").strip()
    ]
    if not names:
        return {}
    if len(names) == 1 and len(ids) == 1:
        return {ids[0]: names[0]}
    if len(names) != len(ids):
        raise ExtractionError(
            "--dataset-name must be omitted, given once for one model, or "
            "repeated once per --dataset-id."
        )
    return {item_id: name for item_id, name in zip(ids, names)}


def _explicit_targets(args: argparse.Namespace) -> list[dict[str, str]]:
    workspace_id = normalize_guid(args.workspace_id, "Workspace ID")
    ids = [
        normalize_guid(str(item).strip(), "Semantic model ID")
        for item in (args.dataset_id or [])
        if str(item).strip()
    ]
    names = _dataset_names(args, ids)
    workspace_name = str(args.workspace_name or "").strip()
    return [
        {
            "workspace_id": workspace_id,
            "workspace_name": workspace_name,
            "dataset_id": dataset_id,
            "dataset_name": names.get(dataset_id, ""),
        }
        for dataset_id in ids
    ]


def _all_dataset_targets(
    args: argparse.Namespace, principal: ServicePrincipal
) -> list[dict[str, str]]:
    workspace_id = normalize_guid(args.workspace_id, "Workspace ID")
    workspace_name = str(args.workspace_name or "").strip()
    client = PowerBILineageClient(principal)
    try:
        datasets = client.datasets_in_group(workspace_id)
    finally:
        client.close()
    targets: list[dict[str, str]] = []
    for item in datasets or []:
        if not isinstance(item, dict):
            continue
        dataset_id = str(item.get("id") or "").strip()
        if not dataset_id:
            continue
        targets.append(
            {
                "workspace_id": workspace_id,
                "workspace_name": workspace_name,
                "dataset_id": dataset_id,
                "dataset_name": str(item.get("name") or "").strip(),
            }
        )
    if not targets:
        raise ExtractionError(
            "No semantic models were found in the selected workspace."
        )
    return targets


def _raw_targets(
    args: argparse.Namespace, principal: ServicePrincipal
) -> list[dict[str, str]]:
    dataset_ids = [
        str(item).strip()
        for item in (args.dataset_id or [])
        if str(item).strip()
    ]
    if args.all_datasets and dataset_ids:
        raise ExtractionError(
            "Use --dataset-id (repeatable) or --all-datasets, not both."
        )
    if not args.all_datasets and not dataset_ids:
        raise ExtractionError(
            "Choose at least one --dataset-id or use --all-datasets."
        )
    if args.all_datasets and args.dataset_name:
        raise ExtractionError(
            "--dataset-name cannot be used with --all-datasets."
        )
    if args.all_datasets:
        return _all_dataset_targets(args, principal)
    return _explicit_targets(args)


def _output_path(value: str | None) -> Path:
    if value:
        return Path(value).expanduser().resolve()
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return outputs_dir() / f"Table_Source_Mapping_{stamp}.xlsx"


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    log = (
        (lambda message: print(message, file=sys.stderr))
        if args.json
        else print
    )
    try:
        principal = ServicePrincipal.from_env(args.env_file)
        principal.validate()
        database = Path(args.db).expanduser() if args.db else DEFAULT_DB
        raw = _raw_targets(args, principal)
        targets = prepare_targets(raw, database=database)
        result = run_prepared_targets(
            targets,
            principal=principal,
            database=database,
            log=log,
        )
        rows = result["rows"]
        failures = result["failures"]
        if not rows and failures:
            if args.json:
                print(json.dumps(result, ensure_ascii=False, indent=2))
            else:
                for failure in failures:
                    print(
                        "  - " + failure["workspace_name"] + " / "
                        + failure["dataset_name"] + ": " + failure["message"],
                        file=sys.stderr,
                    )
                print("ERROR: no tables could be mapped.", file=sys.stderr)
            return 1
        target = _output_path(args.out)
        try:
            path = write_table_sources(rows, target)
        except OSError as exc:
            raise ExtractionError(
                f"Could not write the export file: {exc}. Close the open file "
                "and try again."
            ) from exc
        if args.json:
            payload = dict(result)
            payload["out"] = str(path)
            print(json.dumps(payload, ensure_ascii=False, indent=2))
        else:
            print()
            print(f"Models selected : {len(targets)}")
            print(f"Tables mapped   : {len(rows)}")
            print(f"Failures        : {len(failures)}")
            for failure in failures:
                print(
                    "  - " + failure["workspace_name"] + " / "
                    + failure["dataset_name"] + ": " + failure["message"]
                )
            print(f"Workbook        : {path}")
        return 1 if failures else 0
    except ExtractionError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
