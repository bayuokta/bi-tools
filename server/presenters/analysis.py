"""Presenter Analisa Semantic Model untuk web.

Alurnya: daftar workspace dari katalog, daftar dataset per workspace, analisa
via ``usage_service.analyze_dataset``, lalu hasil disimpan di sesi SQLite
in-memory (tidak ditulis ke database) agar halaman selalu memakai data baru.

Modul ini menjaga orkestrasi job/state; sesi, serialisasi, detail, dan ekspor
tinggal di modul ``analysis_*`` dan di-re-export di sini untuk kompatibilitas.
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any, Mapping

from core.analysis_lineage import build_lineage, build_table_lineage
from core.auth import EntraTokens, fabric_provider
from core.errors import ExtractionError
from core.fabric_api import (
    DefinitionPart,
    FabricReportClient,
    PBIR,
    PBIR_LEGACY,
    ReportDefinition,
    ServiceReportRef,
)
from core.lineage_store import close_quietly, connect, workspace_by_id
from core.requests import AnalysisRequest
from core.usage_service import analyze_dataset, resolve_names
from core.usage_store import report_detail

from .. import settings as keys
from ..settings_store import SettingsStore
from ..shared_db import active_database_path
from . import metadata as metadata_presenter
from .service_picker import workspace_picklist
from .analysis_sessions import (
    MAX_SESSION_DATASETS,
    _AnalysisSession,
    _session,
    _session_result,
    _session_snapshot,
    reset_sessions,
)
from .analysis_serialize import (
    OBJECT_FILTERS,
    SORT_DESC_DEFAULT,
    SORT_KEYS,
    _function_row,
    _hierarchy_row,
    _local_pbix_path,
    _usage_groups,
    serialize_result,
)
from .analysis_details import (
    _find_analysis,
    details_payload,
    preview_payload,
    raw_metadata_payload,
    tmsl_payload,
)
from .analysis_export import (
    export,
    export_dependencies,
    export_lineage,
    export_lineage_image,
    export_object,
    export_uses,
)

__all__ = [
    "MAX_SESSION_DATASETS",
    "OBJECT_FILTERS",
    "SORT_DESC_DEFAULT",
    "SORT_KEYS",
    "_AnalysisSession",
    "_find_analysis",
    "_function_row",
    "_hierarchy_row",
    "_local_pbix_path",
    "_session",
    "_session_result",
    "_session_snapshot",
    "_usage_groups",
    "analysis_settings",
    "build_state",
    "datasets_payload",
    "details_payload",
    "export",
    "export_dependencies",
    "export_lineage",
    "export_lineage_image",
    "export_object",
    "export_uses",
    "lineage_payload",
    "preview_payload",
    "raw_metadata_payload",
    "report_definition_payload",
    "report_detail_payload",
    "reset_sessions",
    "run_job",
    "save_preferences",
    "serialize_result",
    "snapshot_payload",
    "tmsl_payload",
]


def analysis_settings(store: SettingsStore) -> dict[str, Any]:
    object_filter = store.get_str(keys.SETTINGS_ANALYSIS_OBJECT_FILTER_KEY, "all")
    if object_filter not in OBJECT_FILTERS:
        object_filter = "all"
    sort_column = store.get_str(keys.SETTINGS_ANALYSIS_SORT_COLUMN_KEY, "default")
    if sort_column not in SORT_KEYS:
        sort_column = "default"
    return {
        "object_filter": object_filter,
        "unused_only": store.get_bool(keys.SETTINGS_ANALYSIS_UNUSED_ONLY_KEY, False),
        "include_other_workspaces": store.get_bool(
            keys.SETTINGS_ANALYSIS_OTHER_WS_KEY, True
        ),
        "include_personal": store.get_bool(keys.SETTINGS_ANALYSIS_PERSONAL_KEY, False),
        "include_reports": store.get_bool(
            keys.SETTINGS_ANALYSIS_REPORTS_KEY, True
        ),
        "sort_column": sort_column,
        "sort_desc": store.get_bool(keys.SETTINGS_ANALYSIS_SORT_DESC_KEY, False),
    }


def save_preferences(store: SettingsStore, payload: Mapping[str, Any]) -> dict[str, Any]:
    current = analysis_settings(store)
    object_filter = str(payload.get("object_filter", current["object_filter"]))
    if object_filter not in OBJECT_FILTERS:
        raise ExtractionError(f"Unknown object filter: {object_filter}")
    sort_column = str(payload.get("sort_column", current["sort_column"]))
    if sort_column not in SORT_KEYS:
        raise ExtractionError(f"Unknown sort column: {sort_column}")
    store.update(
        {
            keys.SETTINGS_ANALYSIS_OBJECT_FILTER_KEY: object_filter,
            keys.SETTINGS_ANALYSIS_UNUSED_ONLY_KEY: bool(
                payload.get("unused_only", current["unused_only"])
            ),
            keys.SETTINGS_ANALYSIS_OTHER_WS_KEY: bool(
                payload.get(
                    "include_other_workspaces", current["include_other_workspaces"]
                )
            ),
            keys.SETTINGS_ANALYSIS_PERSONAL_KEY: bool(
                payload.get("include_personal", current["include_personal"])
            ),
            keys.SETTINGS_ANALYSIS_REPORTS_KEY: bool(
                payload.get("include_reports", current["include_reports"])
            ),
            keys.SETTINGS_ANALYSIS_SORT_COLUMN_KEY: sort_column,
            keys.SETTINGS_ANALYSIS_SORT_DESC_KEY: bool(
                payload.get("sort_desc", current["sort_desc"])
            ),
        }
    )
    return analysis_settings(store)


def build_state(store: SettingsStore) -> dict[str, Any]:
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
        "settings": analysis_settings(store),
        "credentials_missing": store.auth().missing,
    }


def datasets_payload(store: SettingsStore, workspace_id: str) -> dict[str, Any]:
    payload = metadata_presenter.contents_payload(
        store, workspace_id, datasets=True, reports=False
    )
    return {
        "workspace": payload["workspace"],
        "datasets": payload["datasets"],
    }


def snapshot_payload(store: SettingsStore, dataset_id: str) -> dict[str, Any]:
    dataset = str(dataset_id or "").strip()
    session = _session(dataset, create=False)
    if session is None:
        return {"result": None}
    with session.lock:
        result = _session_snapshot(session, dataset)
    if result is None:
        return {"result": None}
    return {"result": serialize_result(result, _report_workspace_names(store, result))}


def _report_workspace_names(store: SettingsStore, result: Any) -> dict[str, str]:
    """Nama workspace untuk report lintas workspace, dibaca dari katalog lokal."""
    ids = {
        str(item.get("workspace_id") or "")
        for item in getattr(result, "reports", []) or []
        if isinstance(item, Mapping)
    }
    ids.discard("")
    if not ids:
        return {}
    database = active_database_path(store)
    if not Path(database).exists():
        return {}
    names: dict[str, str] = {}
    conn = connect(database)
    try:
        for workspace_id in ids:
            row = workspace_by_id(conn, workspace_id)
            if row:
                names[workspace_id] = str(row.get("name") or "")
    finally:
        close_quietly(conn)
    return names

def report_detail_payload(
    store: SettingsStore, dataset_id: str, report_id: str
) -> dict[str, Any]:
    dataset = str(dataset_id or "").strip()
    report = str(report_id or "").strip()
    if not dataset or not report:
        raise ExtractionError("Choose a dataset and report.")
    session = _session(dataset, create=False)
    if session is None:
        raise ExtractionError(
            "No analysis results in this session yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    with session.lock:
        return report_detail(session.conn, dataset, report)



def _definition_from_folder(folder: Path) -> ReportDefinition:
    parts: list[DefinitionPart] = []
    for path in sorted(folder.rglob("*")):
        if not path.is_file():
            continue
        parts.append(
            DefinitionPart(
                "definition/" + path.relative_to(folder).as_posix(),
                path.read_bytes(),
            )
        )
    paths = {part.path for part in parts}
    report_format = PBIR if any(
        path.startswith("definition/pages/") for path in paths
    ) else PBIR_LEGACY
    return ReportDefinition(report_format=report_format, parts=tuple(parts))


def _load_report_definition(
    store: SettingsStore, result: Any, report: Mapping[str, Any], log: Any
) -> ReportDefinition:
    report_id = str(report.get("report_id") or report.get("id") or "")
    workspace_id = str(report.get("workspace_id") or "")
    if str(getattr(result, "method", "")).casefold() == "local":
        path = _local_pbix_path(result)
        if path is None:
            raise ExtractionError(
                "The local .pbix path is not available for this report. "
                "Run the analysis from the local report again."
            )
        from core.pbix import extract_pbix_definition

        with tempfile.TemporaryDirectory(prefix="bi-tools-definition-") as tmp:
            folder = extract_pbix_definition(path, Path(tmp) / "report")
            return _definition_from_folder(folder)
    principal: Any = store.auth()
    principal.validate()
    tokens = EntraTokens(principal)
    client = FabricReportClient(
        fabric_provider(tokens),
        poll_wait=1,
        log=log or (lambda _message: None),
    )
    return client.get_report_definition(
        ServiceReportRef.from_ids(workspace_id, report_id)
    )


def _part_data(definition: ReportDefinition) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for part in definition.parts:
        try:
            result[part.path] = json.loads(part.payload.decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue
    return result


def _legacy_config(container: Mapping[str, Any]) -> Any:
    config = container.get("config")
    if isinstance(config, str):
        try:
            return json.loads(config)
        except json.JSONDecodeError:
            return container
    return config if isinstance(config, dict) else container


def _select_definition(
    definition: ReportDefinition,
    *,
    scope: str,
    page_id: str,
    visual_id: str,
) -> tuple[str, Any]:
    parts = _part_data(definition)
    legacy = definition.report_format == PBIR_LEGACY or "report.json" in parts
    if legacy:
        report = parts.get("report.json") or {}
        if scope == "report":
            return "report.json", report
        sections = report.get("sections") or []
        section = next(
            (
                item for item in sections
                if str(item.get("name") or "") == page_id
                or str(item.get("displayName") or "") == page_id
            ),
            None,
        )
        if section is None:
            raise ExtractionError(f"Page '{page_id}' was not found in the legacy report.")
        if scope == "page":
            return page_id or "page", section
        for container in section.get("visualContainers") or []:
            config = _legacy_config(container)
            visual_name = str(
                (config.get("name") if isinstance(config, dict) else "")
                or container.get("name")
                or ""
            )
            if visual_name == visual_id:
                return visual_id, config
        raise ExtractionError(f"Visual '{visual_id}' was not found in the legacy report.")
    if scope == "report":
        path = "definition/report.json"
    elif scope == "page":
        path = f"definition/pages/{page_id}/page.json"
    else:
        path = f"definition/pages/{page_id}/visuals/{visual_id}/visual.json"
    if path not in parts:
        raise ExtractionError(f"Definition part '{path}' was not found.")
    return path, parts[path]


def report_definition_payload(
    store: SettingsStore,
    dataset_id: str,
    report_id: str,
    *,
    scope: str = "report",
    page_id: str = "",
    visual_id: str = "",
    log: Any = None,
) -> dict[str, Any]:
    """Ambil satu bagian definisi PBIR/PBIR-Legacy secara read-only."""
    result = _session_result(dataset_id)
    report = next(
        (
            item
            for item in (getattr(result, "reports", []) or [])
            if str(item.get("report_id") or item.get("id") or "") == report_id
        ),
        None,
    )
    if report is None:
        raise ExtractionError("Report was not found in the analysis results.")
    session = _session(dataset_id, create=False)
    definition = None
    if session is not None:
        with session.lock:
            definition = session.definitions.get(report_id)
    if definition is None:
        definition = _load_report_definition(store, result, report, log)
        if session is not None:
            with session.lock:
                session.definitions[report_id] = definition
    path, data = _select_definition(
        definition,
        scope=str(scope or "report").strip().lower(),
        page_id=page_id,
        visual_id=visual_id,
    )
    return {
        "report_id": report_id,
        "report_format": definition.report_format,
        "scope": scope,
        "path": path,
        "data": data,
    }


def lineage_payload(
    store: SettingsStore,
    dataset_id: str,
    kind: str,
    table: str,
    name: str,
    *,
    direction: str = "both",
    depth: int = 4,
    category: str = "all",
    outline_mode: str = "compact",
    report_id: str = "",
) -> dict[str, Any]:
    """Graph lineage satu kolom/measure dari sesi analisa in-memory."""
    dataset = str(dataset_id or "").strip()
    if not dataset:
        raise ExtractionError("Choose a dataset.")
    session = _session(dataset, create=False)
    if session is None:
        raise ExtractionError(
            "No analysis results in this session yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    with session.lock:
        result = _session_snapshot(session, dataset)
    if result is None:
        raise ExtractionError(
            "No analysis results for this dataset yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    try:
        if str(kind).strip().lower() == "table":
            return build_table_lineage(
                result,
                table=table,
                direction=direction,
                depth=depth,
                outline_mode=outline_mode,
            )
        return build_lineage(
            result,
            kind=kind,
            table=table,
            name=name,
            direction=direction,
            depth=depth,
            category=category,
            outline_mode=outline_mode,
            report_id=report_id,
        )
    except ValueError as exc:
        raise ExtractionError(str(exc)) from exc



def run_job(
    store: SettingsStore, payload: Mapping[str, Any], log: Any, cancel: Any
) -> dict[str, Any]:
    workspace_id = str(payload.get("workspace_id") or "").strip()
    dataset_id = str(payload.get("dataset_id") or "").strip()
    if not workspace_id or not dataset_id:
        raise ExtractionError("Choose a workspace and semantic model first.")
    principal: Any = store.auth()
    principal.validate()
    database = active_database_path(store)
    workspace_name, dataset_name = resolve_names(database, workspace_id, dataset_id)
    include_reports = bool(payload.get("include_reports", True))
    request = AnalysisRequest(
        workspace_id=workspace_id,
        dataset_id=dataset_id,
        workspace_name=workspace_name,
        dataset_name=dataset_name,
        database=database,
        include_other_workspaces=bool(
            payload.get("include_other_workspaces", True)
        ),
        include_personal=bool(payload.get("include_personal", False)),
        include_reports=include_reports,
        refresh=bool(payload.get("refresh", False)),
        max_reports=payload.get("max_reports"),
        scan_workers=int(payload.get("scan_workers") or 2),
    )

    def progress(index: int, total: int, name: str) -> None:
        log(f"Report {index}/{total}: {name}")

    session = _session(dataset_id)
    with session.lock:
        result = analyze_dataset(
            **request.to_run_kwargs(),
            principal=principal,
            session=session.conn,
            log=log,
            progress=progress,
            should_stop=cancel.is_set,
        )
        session.definitions.clear()
    return serialize_result(result, _report_workspace_names(store, result))
