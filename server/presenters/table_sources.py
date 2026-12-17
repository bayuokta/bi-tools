"""Presenter halaman Table sources: peta tabel Power BI -> tabel sumber M."""

from __future__ import annotations

import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Mapping

from core.errors import ExtractionError
from core.lineage_store import close_quietly, connect, workspace_by_id
from core.paths import outputs_dir
from core.requests import normalize_guid
from core.table_sources import write_table_sources
from core.table_sources_service import prepare_targets, run_prepared_targets
from core.xmla_client import workspace_endpoint

from ..shared_db import active_database_path
from ..settings_store import SettingsStore
from . import metadata as metadata_presenter
from .service_picker import workspace_picklist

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

    return prepare_targets(targets, database=database)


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
    user_mode = bool(getattr(principal, "is_user", False))

    def client_factory(target: Mapping[str, Any]) -> Any:
        from core.xmla_worker_client import get_workspace_worker_client

        endpoint = str(target.get("endpoint") or "").strip() or workspace_endpoint(
            principal.tenant_id or "myorg",
            str(target.get("workspace_name") or ""),
        )
        return get_workspace_worker_client(
            endpoint,
            str(target.get("dataset_name") or ""),
            log=log,
        )

    result = run_prepared_targets(
        targets,
        principal=principal,
        database=database,
        log=log,
        cancel=cancel,
        client_factory=client_factory if user_mode else None,
    )
    with _TABLE_SOURCE_LOCK:
        _TABLE_SOURCE_ROWS[:] = result["rows"]
    return result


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
