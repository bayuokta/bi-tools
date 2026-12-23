"""Payload detail item, raw metadata, preview nilai, dan TMSL untuk Analisa."""

from __future__ import annotations

import json
from typing import Any

from core.analysis_details import item_details
from core.analysis_query import (
    DEFAULT_ROWS,
    QUERY_TIMEOUT,
    build_raw_query,
    preview_payload as build_preview_payload,
)
from core.auth import EntraTokens, fabric_provider
from core.errors import ExtractionError
from core.fabric_api import FabricReportClient
from core.raw_metadata import (
    COLUMN_DMV,
    FUNCTION_DMV,
    HIERARCHY_DMV,
    MEASURE_DMV,
    TABLE_DMV,
    find_row,
    metadata_payload,
)
from core.xmla_client import XmlaError, open_client, workspace_endpoint

from ..settings_store import SettingsStore
from .analysis_sessions import _session_result

def _find_analysis(
    result: Any, kind: str, table: str, name: str, report_id: str = ""
) -> Any:
    wanted_kind = str(kind or "").strip().lower()
    wanted_table = str(table or "").casefold()
    wanted_name = str(name or "").casefold()
    if wanted_kind in {"report-measure", "report_measure"}:
        for item in getattr(result, "report_measures", []) or []:
            if str(getattr(item, "report_id", "") or "") != str(report_id or ""):
                continue
            if str(getattr(item, "name", "")).casefold() == wanted_name:
                return item
        raise ExtractionError(
            "Report measure was not found in the analysis results. "
            "Run the analysis again."
        )
    if wanted_kind == "table":
        for item in getattr(getattr(result, "stats", None), "tables", []) or []:
            if str(getattr(item, "table", "")).casefold() == wanted_table:
                return item
        raise ExtractionError(
            "Table was not found in the analysis results. Run the analysis again."
        )
    if wanted_kind == "function":
        for item in getattr(result, "functions", []) or []:
            function = getattr(item, "function", None)
            if (
                function is not None
                and str(getattr(function, "name", "")).casefold() == wanted_name
            ):
                return item
        raise ExtractionError(
            "User-defined function was not found in the analysis results. "
            "Run the analysis again."
        )
    if wanted_kind == "hierarchy":
        for item in getattr(result, "hierarchies", []) or []:
            if (
                str(getattr(item, "table", "")).casefold() == wanted_table
                and str(getattr(item, "name", "")).casefold() == wanted_name
            ):
                return item
        raise ExtractionError(
            "Hierarchy was not found in the analysis results. "
            "Run the analysis again."
        )
    items = getattr(
        result, "measures" if wanted_kind == "measure" else "columns", []
    ) or []
    for item in items:
        node = getattr(item, "measure", None) or getattr(item, "column", None)
        if node is None:
            continue
        node_name = getattr(node, "measure", "") or getattr(node, "column", "")
        if (
            str(getattr(node, "table", "")).casefold() == wanted_table
            and str(node_name).casefold() == wanted_name
        ):
            return item
    raise ExtractionError(
        "Column/measure was not found in the analysis results. Run the analysis again."
    )


def preview_payload(
    store: SettingsStore,
    dataset_id: str,
    kind: str,
    table: str,
    name: str,
    *,
    limit: int = DEFAULT_ROWS,
) -> dict[str, Any]:
    """Preview nilai satu kolom/measure (read-only, job thread)."""
    result = _session_result(dataset_id)
    analysis = _find_analysis(result, kind, table, name)
    node = getattr(analysis, "measure", None) or getattr(analysis, "column", None)
    node_table = str(getattr(node, "table", "") or table)
    node_name = str(
        getattr(node, "measure", "") or getattr(node, "column", "") or name
    )
    principal: Any = store.auth()
    principal.validate()
    query = build_raw_query(
        "measure" if str(kind).lower() == "measure" else "column",
        node_table,
        node_name,
        limit=limit,
    )
    tokens = EntraTokens(principal)
    endpoint = workspace_endpoint(
        principal.tenant_id or "myorg", result.workspace_name
    )
    try:
        client = open_client(
            endpoint=endpoint,
            catalog=result.dataset_name,
            tokens=tokens,
            interactive=getattr(principal, "interactive_xmla", False),
        )
    except XmlaError as exc:
        raise ExtractionError(
            f"Cannot connect to the XMLA workspace '{result.workspace_name}': "
            f"{exc}\nMake sure XMLA Read is enabled and the account can access the workspace."
        ) from exc
    try:
        rows = client.query_sql(query, timeout=QUERY_TIMEOUT)
    except XmlaError as exc:
        raise ExtractionError(f"Raw data query failed: {exc}") from exc
    finally:
        client.close()
    return build_preview_payload(rows, query=query, limit=limit)


def details_payload(
    store: SettingsStore,
    dataset_id: str,
    kind: str,
    table: str,
    name: str,
    report_id: str = "",
) -> dict[str, Any]:
    """Objek detail kolom/measure dari sesi analisa (tanpa XMLA)."""
    result = _session_result(dataset_id)
    analysis = _find_analysis(result, kind, table, name, report_id=report_id)
    try:
        return {
            "details": item_details(
                result,
                analysis,
                kind=kind,
            )
        }
    except ValueError as exc:
        raise ExtractionError(str(exc)) from exc


def raw_metadata_payload(
    store: SettingsStore,
    dataset_id: str,
    kind: str,
    table: str,
    name: str,
    report_id: str = "",
) -> dict[str, Any]:
    """Baris mentah TMSCHEMA untuk satu objek (read-only)."""
    result = _session_result(dataset_id)
    wanted_kind = str(kind or "").strip().lower()
    if wanted_kind in {"report-measure", "report_measure"}:
        analysis = _find_analysis(
            result, "report-measure", table, name, report_id=report_id
        )
        return {
            "dmv": "reportExtensions.json",
            "row": {
                "name": analysis.name,
                "entity": analysis.entity,
                "expression": analysis.expression,
                "dataType": analysis.data_type,
                "formatString": analysis.format_string,
                "displayFolder": analysis.display_folder,
                "description": analysis.description,
                "hidden": analysis.is_hidden,
                "report": analysis.report_name,
                "report_id": analysis.report_id,
            },
        }
    if wanted_kind not in {"column", "measure", "function", "hierarchy", "table"}:
        raise ExtractionError("Raw metadata kind must be column, measure, function, hierarchy, or table.")
    node_table = str(table or "")
    node_name = str(name or "")
    column_id: int | None = None
    dmv = COLUMN_DMV
    if wanted_kind == "table":
        node_table = table
        node_name = name
        dmv = TABLE_DMV
    else:
        analysis = _find_analysis(result, wanted_kind, table, name)
        if wanted_kind == "function":
            node = analysis.function
            node_table = ""
            node_name = str(getattr(node, "name", "") or name)
            dmv = FUNCTION_DMV
        elif wanted_kind == "hierarchy":
            node = analysis.hierarchy
            node_table = str(getattr(analysis, "table", "") or table)
            node_name = str(getattr(analysis, "name", "") or name)
            dmv = HIERARCHY_DMV
        elif wanted_kind == "measure":
            node = analysis.measure
            node_table = str(getattr(node, "table", "") or table)
            node_name = str(getattr(node, "measure", "") or name)
            dmv = MEASURE_DMV
        else:
            node = analysis.column
            node_table = str(getattr(node, "table", "") or table)
            node_name = str(getattr(node, "column", "") or name)
            column_id = int(getattr(node, "column_id", 0) or 0)
            dmv = COLUMN_DMV
    principal: Any = store.auth()
    principal.validate()
    tokens = EntraTokens(principal)
    endpoint = workspace_endpoint(
        principal.tenant_id or "myorg", result.workspace_name
    )
    try:
        client = open_client(
            endpoint=endpoint,
            catalog=result.dataset_name,
            tokens=tokens,
            interactive=getattr(principal, "interactive_xmla", False),
        )
    except XmlaError as exc:
        raise ExtractionError(
            f"Cannot connect to the XMLA workspace '{result.workspace_name}': "
            f"{exc}\nMake sure XMLA Read is enabled and the account can access the workspace."
        ) from exc
    try:
        tables = client.query(TABLE_DMV)
        rows = client.query(dmv)
    except XmlaError as exc:
        raise ExtractionError(f"TMSCHEMA metadata could not be read: {exc}") from exc
    finally:
        client.close()
    row = find_row(
        rows,
        kind=wanted_kind,
        table=node_table,
        name=node_name,
        column_id=column_id,
        tables=tables,
    )
    payload = metadata_payload(
        row, kind=wanted_kind, dmv=dmv, table=node_table, name=node_name
    )
    if not payload["found"]:
        label = f"'{node_table}'[{node_name}]" if node_table else f"'{node_name}'"
        raise ExtractionError(
            f"{dmv} row for {label} was not found. "
            "Run the analysis again or check the object name."
        )
    return payload


def tmsl_payload(
    store: SettingsStore, dataset_id: str, log: Any = None
) -> dict[str, Any]:
    """Ambil TMSL semantic model dari Fabric API (bukan TOM)."""
    result = _session_result(dataset_id)
    principal: Any = store.auth()
    principal.validate()
    tokens = EntraTokens(principal)
    client = FabricReportClient(
        fabric_provider(tokens), poll_wait=1, log=log or (lambda _m: None)
    )
    try:
        data = client.get_semantic_model_tmsl(
            result.workspace_id, result.dataset_id
        )
    finally:
        client.close()
    text = json.dumps(data, indent=2, ensure_ascii=False)
    return {
        "model": result.dataset_name,
        "workspace": result.workspace_name,
        "tmsl": text,
        "bytes": len(text.encode("utf-8")),
    }
