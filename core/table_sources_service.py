"""Orkestrasi peta tabel Power BI -> tabel sumber M untuk web dan CLI.

Modul core ini tidak bergantung pada presenter web: target sudah diekspansi
oleh pemanggil (web: picker/metadata presenter, CLI: argumen workspace/dataset
atau REST ``datasets_in_group``), lalu service ini memvalidasi/mendedupe,
menjalankan ``analyze_dataset(include_reports=False)`` per model, dan
mengembalikan baris peta + daftar kegagalan.
"""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping

from .errors import ExtractionError
from .lineage_service import node_detail, workspace_detail
from .requests import normalize_guid
from .table_sources import rows_from_analysis
from .usage_service import analyze_dataset
from .usage_store import initialize as initialize_usage
from .xmla_client import XmlaError

Log = Callable[[str], None]
Progress = Callable[[int, int, Mapping[str, Any]], None]

MAX_TABLE_SOURCE_TARGETS = 100


def _silent(message: str) -> None:
    """Log default: tidak menampilkan apa pun."""


def prepare_targets(
    raw_targets: Iterable[Mapping[str, Any]],
    *,
    database: Path | str,
) -> list[dict[str, str]]:
    """Validasi GUID, dedupe, lengkapi nama dari katalog, dan batasi jumlah."""
    prepared: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for raw in raw_targets or []:
        if not isinstance(raw, Mapping):
            continue
        workspace_id = str(raw.get("workspace_id") or "").strip()
        dataset_id = str(raw.get("dataset_id") or "").strip()
        if not workspace_id or not dataset_id:
            continue
        workspace_id = normalize_guid(workspace_id, "Workspace ID")
        dataset_id = normalize_guid(dataset_id, "Semantic model ID")
        key = (workspace_id.casefold(), dataset_id.casefold())
        if key in seen:
            continue
        seen.add(key)
        item = {
            "workspace_id": workspace_id,
            "workspace_name": str(raw.get("workspace_name") or "").strip(),
            "dataset_id": dataset_id,
            "dataset_name": str(raw.get("dataset_name") or "").strip(),
            "endpoint": str(raw.get("endpoint") or "").strip(),
        }
        if not item["workspace_name"]:
            try:
                workspace = workspace_detail(database, workspace_id)
                item["workspace_name"] = (
                    str(workspace.name or "") if workspace else ""
                )
            except ExtractionError:
                item["workspace_name"] = ""
        if not item["dataset_name"]:
            try:
                dataset = node_detail(database, dataset_id)
                item["dataset_name"] = str((dataset or {}).get("name") or "")
            except ExtractionError:
                item["dataset_name"] = ""
        if not item["workspace_name"] or not item["dataset_name"]:
            missing = [
                label
                for label, value in (
                    ("workspace name", item["workspace_name"]),
                    ("semantic model name", item["dataset_name"]),
                )
                if not value
            ]
            raise ExtractionError(
                f"Cannot resolve workspace/semantic model names for "
                f"{workspace_id}/{dataset_id}: Cannot determine "
                + " and ".join(missing)
                + " from the catalog. Run Data sync in Settings "
                "(or run a lineage scan), then try again."
            )
        prepared.append(item)
    if not prepared:
        raise ExtractionError("Choose at least one workspace and semantic model.")
    if len(prepared) > MAX_TABLE_SOURCE_TARGETS:
        raise ExtractionError(
            f"Too many semantic models selected ({len(prepared)}). "
            f"The limit is {MAX_TABLE_SOURCE_TARGETS} per run."
        )
    return prepared


def run_prepared_targets(
    targets: Iterable[Mapping[str, Any]],
    *,
    principal: Any,
    database: Path | str,
    log: Log = _silent,
    cancel: Any | None = None,
    client_factory: Callable[[Mapping[str, Any]], Any] | None = None,
    progress: Progress | None = None,
) -> dict[str, Any]:
    """Petakan target yang sudah dinormalisasi; kegagalan per model terisolasi."""
    items = [dict(target) for target in (targets or [])]
    session_conn = sqlite3.connect(":memory:", check_same_thread=False)
    session_conn.row_factory = sqlite3.Row
    initialize_usage(session_conn)
    rows: list[dict[str, Any]] = []
    failures: list[dict[str, str]] = []
    should_stop = cancel.is_set if cancel is not None else None
    try:
        for index, target in enumerate(items, start=1):
            if cancel is not None and cancel.is_set():
                log("Table source mapping cancelled.")
                break
            workspace_name = str(target.get("workspace_name") or "")
            dataset_name = str(target.get("dataset_name") or "")
            log(f"[{index}/{len(items)}] {workspace_name} / {dataset_name}")
            factory = None
            if client_factory is not None:
                factory = lambda current=target: client_factory(current)  # noqa: E731
            try:
                result = analyze_dataset(
                    workspace_id=str(target.get("workspace_id") or ""),
                    workspace_name=workspace_name,
                    dataset_id=str(target.get("dataset_id") or ""),
                    dataset_name=dataset_name,
                    principal=principal,
                    database=database,
                    include_reports=False,
                    session=session_conn,
                    log=log,
                    should_stop=should_stop,
                    client_factory=factory if client_factory is not None else None,
                )
            except (ExtractionError, XmlaError) as exc:
                log(f"Failed: {dataset_name}: {exc}")
                failures.append(
                    {
                        "workspace_id": str(target.get("workspace_id") or ""),
                        "workspace_name": workspace_name,
                        "dataset_id": str(target.get("dataset_id") or ""),
                        "dataset_name": dataset_name,
                        "message": str(exc),
                    }
                )
                if progress is not None:
                    progress(index, len(items), target)
                continue
            mapped = rows_from_analysis(result)
            log(f"Tables mapped: {len(mapped)}")
            rows.extend(mapped)
            if progress is not None:
                progress(index, len(items), target)
    finally:
        session_conn.close()
    rows.sort(
        key=lambda row: (
            str(row.get("workspace") or "").casefold(),
            str(row.get("semantic_model") or "").casefold(),
            str(row.get("power_bi_table") or "").casefold(),
        )
    )
    return {
        "rows": rows,
        "failures": failures,
        "targets": len(items),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


def run_table_sources(
    raw_targets: Iterable[Mapping[str, Any]],
    *,
    principal: Any,
    database: Path | str,
    log: Log = _silent,
    cancel: Any | None = None,
    client_factory: Callable[[Mapping[str, Any]], Any] | None = None,
    progress: Progress | None = None,
) -> dict[str, Any]:
    """Entry point cepat: siapkan target lalu jalankan mapping."""
    targets = prepare_targets(raw_targets, database=database)
    return run_prepared_targets(
        targets,
        principal=principal,
        database=database,
        log=log,
        cancel=cancel,
        client_factory=client_factory,
        progress=progress,
    )
