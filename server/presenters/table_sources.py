"""Presenter halaman Table sources: peta tabel Power BI -> tabel sumber M."""

from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

from core.errors import ExtractionError
from core.lineage_store import close_quietly, connect, workspace_by_id
from core.paths import outputs_dir
from core.requests import normalize_guid
from core.table_sources import rows_from_analysis, write_table_sources
from core.usage_service import analyze_dataset, resolve_names
from core.usage_store import initialize as initialize_usage
from core.xmla_client import XmlaError, workspace_endpoint

from ..shared_db import active_database_path
from ..settings_store import SettingsStore
from . import metadata as metadata_presenter
from .service_picker import workspace_picklist

MAX_TABLE_SOURCE_TARGETS = 100
_TABLE_SOURCE_LOCK = threading.RLock()
_TABLE_SOURCE_ROWS: list[dict[str, Any]] = []


def reset() -> None:
    """Kosongkan cache hasil mapping (uji/shutdown)."""
    with _TABLE_SOURCE_LOCK:
        _TABLE_SOURCE_ROWS.clear()


def build_state(store: SettingsStore) -> dict[str, Any]:
    """Daftar workspace untuk picker halaman Table sources."""
    database = active_database_path(store)
    options, _duplicates, hint = workspace_picklist(str(database))
    return {
        "database": str(database),
        "hint": hint,
        "workspaces": [
            {
                "id": option.workspace_id,
                "name": option.name,
                "label": f"{option.name} ({option.workspace_id[:8]})",
            }
            for option in options
        ],
    }


def datasets_payload(
    store: SettingsStore, workspace_id: str
) -> dict[str, Any]:
    payload = metadata_presenter.contents_payload(
        store, workspace_id, datasets=True, reports=False
    )
    return {
        "workspace": payload["workspace"],
        "datasets": payload["datasets"],
    }


def _table_source_targets(
    store: SettingsStore,
    payload: Mapping[str, Any],
    principal: Any,
    log: Any,
) -> list[dict[str, str]]:
    """Gabungkan target eksplisit dan ekspansi "all datasets" per workspace."""
    database = active_database_path(store)
    targets: list[dict[str, str]] = []

    def add(
        workspace_id: str,
        workspace_name: str,
        dataset_id: str,
        dataset_name: str,
        endpoint: str = "",
    ) -> None:
        workspace_id = str(workspace_id or "").strip()
        dataset_id = str(dataset_id or "").strip()
        if not workspace_id or not dataset_id:
            return
        workspace_id = normalize_guid(workspace_id, "Workspace ID")
        dataset_id = normalize_guid(dataset_id, "Semantic model ID")
        targets.append(
            {
                "workspace_id": workspace_id,
                "workspace_name": str(workspace_name or "").strip(),
                "dataset_id": dataset_id,
                "dataset_name": str(dataset_name or "").strip(),
                "endpoint": str(endpoint or "").strip(),
            }
        )

    for item in payload.get("targets") or []:
        if not isinstance(item, Mapping):
            continue
        add(
            str(item.get("workspace_id") or ""),
            str(item.get("workspace_name") or ""),
            str(item.get("dataset_id") or ""),
            str(item.get("dataset_name") or ""),
        )

    if payload.get("all_datasets"):
        for item in payload.get("workspaces") or []:
            if isinstance(item, Mapping):
                workspace_id = str(item.get("id") or item.get("workspace_id") or "")
                workspace_name = str(item.get("name") or "")
            else:
                workspace_id = str(item)
                workspace_name = ""
            if not workspace_id:
                continue
            workspace_id = normalize_guid(workspace_id, "Workspace ID")
            if not workspace_name:
                catalog_conn = connect(database)
                try:
                    row = workspace_by_id(catalog_conn, workspace_id)
                finally:
                    close_quietly(catalog_conn)
                workspace_name = str((row or {}).get("name") or "")
            try:
                contents = metadata_presenter.contents_payload(
                    store, workspace_id, datasets=True, reports=False
                )
            except ExtractionError as exc:
                log(
                    f"Could not list datasets for {workspace_name or workspace_id}: {exc}"
                )
                continue
            workspace_name = str(
                (contents.get("workspace") or {}).get("name") or workspace_name
            )
            endpoint = str((contents.get("workspace") or {}).get("endpoint") or "")
            for dataset in contents.get("datasets") or []:
                add(
                    workspace_id,
                    workspace_name,
                    str(dataset.get("id") or ""),
                    str(dataset.get("name") or ""),
                    endpoint,
                )

    deduped: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for item in targets:
        key = (item["workspace_id"].casefold(), item["dataset_id"].casefold())
        if key in seen:
            continue
        seen.add(key)
        if not item["workspace_name"] or not item["dataset_name"]:
            try:
                name, model = resolve_names(
                    database, item["workspace_id"], item["dataset_id"]
                )
            except ExtractionError as exc:
                raise ExtractionError(
                    f"Cannot resolve workspace/semantic model names for "
                    f"{item['workspace_id']}/{item['dataset_id']}: {exc}"
                ) from exc
            item["workspace_name"] = item["workspace_name"] or name
            item["dataset_name"] = item["dataset_name"] or model
        deduped.append(item)
    if not deduped:
        raise ExtractionError("Choose at least one workspace and semantic model.")
    if len(deduped) > MAX_TABLE_SOURCE_TARGETS:
        raise ExtractionError(
            f"Too many semantic models selected ({len(deduped)}). "
            f"The limit is {MAX_TABLE_SOURCE_TARGETS} per run."
        )
    return deduped


def run_table_sources_job(
    store: SettingsStore, payload: Mapping[str, Any], log: Any, cancel: Any
) -> dict[str, Any]:
    """Petakan tabel Power BI ke tabel sumber untuk banyak semantic model."""
    principal: Any = store.auth()
    principal.validate()
    targets = _table_source_targets(store, payload, principal, log)
    database = active_database_path(store)
    with _TABLE_SOURCE_LOCK:
        _TABLE_SOURCE_ROWS.clear()
    session_conn = sqlite3.connect(":memory:", check_same_thread=False)
    session_conn.row_factory = sqlite3.Row
    initialize_usage(session_conn)
    rows: list[dict[str, Any]] = []
    failures: list[dict[str, str]] = []
    user_mode = bool(getattr(principal, "is_user", False))
    try:
        for index, target in enumerate(targets, start=1):
            if cancel.is_set():
                log("Table source mapping cancelled.")
                break
            workspace_name = target["workspace_name"]
            dataset_name = target["dataset_name"]
            log(f"[{index}/{len(targets)}] {workspace_name} / {dataset_name}")
            endpoint = target.get("endpoint") or workspace_endpoint(
                principal.tenant_id or "myorg", workspace_name
            )

            def client_factory(
                endpoint: str = endpoint, catalog: str = dataset_name
            ) -> Any:
                from core.xmla_worker_client import get_workspace_worker_client

                return get_workspace_worker_client(endpoint, catalog, log=log)

            try:
                result = analyze_dataset(
                    workspace_id=target["workspace_id"],
                    workspace_name=workspace_name,
                    dataset_id=target["dataset_id"],
                    dataset_name=dataset_name,
                    principal=principal,
                    database=database,
                    include_reports=False,
                    session=session_conn,
                    log=log,
                    should_stop=cancel.is_set,
                    client_factory=client_factory if user_mode else None,
                )
            except (ExtractionError, XmlaError) as exc:
                log(f"Failed: {dataset_name}: {exc}")
                failures.append(
                    {
                        "workspace_id": target["workspace_id"],
                        "workspace_name": workspace_name,
                        "dataset_id": target["dataset_id"],
                        "dataset_name": dataset_name,
                        "message": str(exc),
                    }
                )
                continue
            mapped = rows_from_analysis(result)
            log(f"Tables mapped: {len(mapped)}")
            rows.extend(mapped)
    finally:
        session_conn.close()
    rows.sort(
        key=lambda row: (
            str(row.get("workspace") or "").casefold(),
            str(row.get("semantic_model") or "").casefold(),
            str(row.get("power_bi_table") or "").casefold(),
        )
    )
    with _TABLE_SOURCE_LOCK:
        _TABLE_SOURCE_ROWS[:] = rows
    return {
        "rows": rows,
        "failures": failures,
        "targets": len(targets),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


def export_table_sources(
    store: SettingsStore, payload: Mapping[str, Any]
) -> dict[str, Any]:
    """Tulis hasil peta tabel terakhir ke workbook ``outputs``."""
    with _TABLE_SOURCE_LOCK:
        rows = [dict(row) for row in _TABLE_SOURCE_ROWS]
    if not rows:
        raise ExtractionError(
            "No table source mapping yet. Run the mapping first."
        )
    text = str(payload.get("output") or "").strip().strip('"')
    output_root = outputs_dir().resolve()
    if text:
        raw_target = Path(text).expanduser()
        candidate = raw_target if raw_target.is_absolute() else output_root / raw_target
        target = candidate.resolve()
        try:
            target.relative_to(output_root)
        except ValueError as exc:
            raise ExtractionError(
                "Export path must be inside the outputs folder."
            ) from exc
        if target.suffix.lower() != ".xlsx":
            raise ExtractionError("Export file must be an .xlsx file.")
    else:
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        target = output_root / f"Table_Source_Mapping_{stamp}.xlsx"
    try:
        path = write_table_sources(rows, target)
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the export file: {exc}. Close the open file "
            "and try again."
        ) from exc
    return {"path": str(path), "rows": len(rows)}
