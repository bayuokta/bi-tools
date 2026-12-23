"""Ekspor file halaman Analisa (objek JSON, uses XLSX, lineage, XLSX tab)."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Mapping

from core.analysis_export import (
    dependency_rows,
    write_dependencies_csv,
    write_lineage_files,
    write_lineage_image,
    write_object_json,
    write_uses_xlsx,
)
from core.analysis_lineage import build_lineage, build_table_lineage
from core.analysis_workbook import write_workbook
from core.best_practice_export import write_best_practice_export
from core.dax_export import write_dax_export
from core.errors import ExtractionError
from core.health_export import write_health_export
from core.m_export import write_m_export
from core.paths import outputs_dir
from core.relationship_export import write_relationship_export
from core.report_export import write_report_export
from core.result_export import write_result_export
from core.roles_export import write_roles_export
from core.table_export import write_table_export
from core.unloaded_export import write_unloaded_export
from core.usage_service import output_file_name
from core.usage_store import report_detail

from ..settings_store import SettingsStore
from .analysis_sessions import _session, _session_result, _session_snapshot

def export_object(
    store: SettingsStore, payload: Mapping[str, Any]
) -> dict[str, Any]:
    """Tulis detail objek (full/simple/no_dax) ke JSON di ``outputs``."""
    dataset_id = str(payload.get("dataset_id") or "").strip()
    kind = str(payload.get("kind") or "column").strip().lower()
    table = str(payload.get("table") or "")
    name = str(payload.get("name") or "")
    mode = str(payload.get("mode") or "full").strip().lower()
    result = _session_result(dataset_id)
    try:
        path = write_object_json(
            result,
            outputs_dir(),
            kind=kind,
            table=table,
            name=name,
            mode=mode,
        )
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the export file: {exc}. Close the open file "
            "and try again."
        ) from exc
    return {"path": str(path), "bytes": path.stat().st_size}


def export_uses(
    store: SettingsStore, payload: Mapping[str, Any]
) -> dict[str, Any]:
    """Tulis pemakaian objek ke Excel di ``outputs``."""
    dataset_id = str(payload.get("dataset_id") or "").strip()
    kind = str(payload.get("kind") or "column").strip().lower()
    table = str(payload.get("table") or "")
    name = str(payload.get("name") or "")
    result = _session_result(dataset_id)
    try:
        path = write_uses_xlsx(
            result,
            outputs_dir(),
            kind=kind,
            table=table,
            name=name,
        )
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the export file: {exc}. Close the open file "
            "and try again."
        ) from exc
    return {"path": str(path), "bytes": path.stat().st_size}


def export_lineage(
    store: SettingsStore, payload: Mapping[str, Any]
) -> dict[str, Any]:
    """Tulis node/edge/JSON lineage ke ``outputs``."""
    dataset_id = str(payload.get("dataset_id") or "").strip()
    kind = str(payload.get("kind") or "column").strip().lower()
    table = str(payload.get("table") or "")
    name = str(payload.get("name") or "")
    direction = str(payload.get("direction") or "both").strip().lower()
    category = str(payload.get("category") or "all").strip().lower()
    export_format = str(payload.get("format") or "all").strip().lower()
    if export_format not in {"all", "csv", "json"}:
        raise ExtractionError("Export format must be csv, json, or all.")
    result = _session_result(dataset_id)
    try:
        if kind == "table":
            data = build_table_lineage(
                result,
                table=table or name,
                direction=direction,
            )
        else:
            data = build_lineage(
                result,
                kind=kind,
                table=table,
                name=name,
                direction=direction,
                category=category,
            )
    except ValueError as exc:
        raise ExtractionError(str(exc)) from exc
    formats = {"csv", "json"} if export_format == "all" else {export_format}
    try:
        return write_lineage_files(
            data, outputs_dir(), table=table, name=name, formats=formats
        )
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the export file: {exc}. Close the open file "
            "and try again."
        ) from exc


def export_lineage_image(
    store: SettingsStore, payload: Mapping[str, Any]
) -> dict[str, Any]:
    """Tulis gambar lineage (SVG/PNG) dari payload klien ke ``outputs``."""
    table = str(payload.get("table") or "")
    name = str(payload.get("name") or "")
    image_format = str(payload.get("format") or "").strip().lower()
    content = payload.get("content")
    try:
        return write_lineage_image(
            str(content or ""),
            outputs_dir(),
            table=table,
            name=name,
            image_format=image_format,
        )
    except ValueError as exc:
        raise ExtractionError(str(exc)) from exc
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the lineage image: {exc}. Close the open file "
            "and try again."
        ) from exc


def export_dependencies(
    store: SettingsStore, payload: Mapping[str, Any]
) -> dict[str, Any]:
    """Tulis dependensi model + pemakaian report ke ``outputs``."""
    dataset_id = str(payload.get("dataset_id") or "").strip()
    kind = str(payload.get("kind") or "column").strip().lower()
    table = str(payload.get("table") or "")
    name = str(payload.get("name") or "")
    result = _session_result(dataset_id)
    rows = dependency_rows(result, kind=kind, table=table, name=name)
    try:
        path = write_dependencies_csv(
            rows, outputs_dir(), table=table, name=name
        )
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the export file: {exc}. Close the open file "
            "and try again."
        ) from exc
    return {"path": str(path), "rows": len(rows)}


def export(payload: Mapping[str, Any], store: SettingsStore) -> dict[str, Any]:
    dataset_id = str(payload.get("dataset_id") or "").strip()
    if not dataset_id:
        raise ExtractionError("No semantic model selected.")
    tab = str(payload.get("tab") or "all").strip().lower() or "all"
    session = _session(dataset_id, create=False)
    if session is None:
        raise ExtractionError(
            "No analysis results for this dataset yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    with session.lock:
        result = _session_snapshot(session, dataset_id)
    if result is None:
        raise ExtractionError(
            "No analysis results for this dataset yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    text = str(payload.get("output") or "").strip().strip('"')
    if text:
        target = Path(text).expanduser()
        if not target.is_absolute():
            raise ExtractionError("Export path must be absolute.")
    else:
        suffix = dataset_id.replace("-", "")[:8]
        safe = re.sub(r'[<>:"/\\|?*]+', " ", str(result.dataset_name or ""))
        safe = re.sub(r"\s+", " ", safe).strip() or "Semantic Model"
        if tab in {"all", "result"}:
            target = outputs_dir() / f"Result_{safe}_{suffix}.xlsx"
        elif tab == "tables":
            target = outputs_dir() / f"Table_Result_{safe}_{suffix}.xlsx"
        elif tab in {"report", "reports"}:
            target = outputs_dir() / f"Report_Result_{safe}_{suffix}.xlsx"
        elif tab in {"relationship", "relationships"}:
            target = outputs_dir() / f"Relationship_Result_{safe}_{suffix}.xlsx"
        elif tab in {"dax", "expressions"}:
            target = outputs_dir() / f"DAX_Expressions_{safe}_{suffix}.xlsx"
        elif tab in {"m", "mquery", "mqueries"}:
            target = outputs_dir() / f"M_Expressions_{safe}_{suffix}.xlsx"
        elif tab in {"bestpractice", "best_practice"}:
            target = outputs_dir() / f"Best_Practice_{safe}_{suffix}.xlsx"
        elif tab in {"unloaded", "unloaded_power_query"}:
            target = outputs_dir() / f"Unloaded_Power_Query_{safe}_{suffix}.xlsx"
        elif tab == "health":
            target = outputs_dir() / f"Health_{safe}_{suffix}.xlsx"
        elif tab == "roles":
            target = outputs_dir() / f"Roles_{safe}_{suffix}.xlsx"
        else:
            target = outputs_dir() / output_file_name(
                result.dataset_name, result.dataset_id
            )
    if tab in {"all", "result"}:
        write_result_export(result, target)
    elif tab == "tables":
        write_table_export(result, target)
    elif tab in {"report", "reports"}:
        details: dict[str, dict[str, Any]] = {}
        with session.lock:
            for item in result.reports or []:
                if not isinstance(item, Mapping):
                    continue
                report_id = str(item.get("report_id") or "")
                if not report_id:
                    continue
                details[report_id] = report_detail(
                    session.conn, dataset_id, report_id
                )
        write_report_export(result, details, target)
    elif tab in {"relationship", "relationships"}:
        write_relationship_export(result, target)
    elif tab in {"dax", "expressions"}:
        write_dax_export(result, target)
    elif tab in {"m", "mquery", "mqueries"}:
        write_m_export(result, target)
    elif tab in {"bestpractice", "best_practice"}:
        write_best_practice_export(result, target)
    elif tab in {"unloaded", "unloaded_power_query"}:
        write_unloaded_export(result, target)
    elif tab == "health":
        write_health_export(result, target)
    elif tab == "roles":
        write_roles_export(result, target)
    elif tab in {"full", "workbook"}:
        write_workbook(result, target)
    else:
        raise ExtractionError(f"Unknown export tab: {tab}")
    return {
        "path": str(target),
        "size": target.stat().st_size if target.exists() else 0,
    }
