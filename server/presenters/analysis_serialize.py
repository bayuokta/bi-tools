"""Serialisasi hasil analisa semantic model untuk halaman Analisa web.

Modul ini hanya membangun struktur data (baris, grup pemakaian, ringkasan)
dari :class:`core.analysis_model.AnalysisResult` tanpa I/O jaringan/database.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Mapping

from core.analysis_common import is_counted_reference
from core.best_practice import build_best_practice, curated_rules
from core.model_health import broken_visual_counts, build_health
from core.relationship_export import relationship_row, relationship_status_and_usage
from core.table_export import GROUP_ICONS as TABLE_GROUP_ICONS, build_table_groups
from core.unloaded_queries import build_unloaded_queries
from core.usage_service import (
    analysis_use_count,
    display_data_type,
    format_bytes,
    report_url,
)

OBJECT_FILTERS = ("all", "columns", "measures", "hierarchies", "functions")
SORT_KEYS = (
    "default",
    "name",
    "type",
    "table",
    "data_type",
    "size",
    "status",
    "uses",
    "format_string",
    "has_error",
    "display_folder",
    "from_table",
    "to_table",
    "label",
    "relationship_id",
    "cross_filtering",
    "from_cardinality",
    "to_cardinality",
    "security_filtering",
    "is_active",
    "cross",
    "cardinality",
    "auto",
    "used",
    "workspace_name",
    "format",
    "pages",
    "visuals",
    "fields",
    "unresolved",
    "modified_at",
    "kind",
    "source",
    "warning",
)
SORT_DESC_DEFAULT = {"size", "uses", "has_error"}
GROUP_MODEL = "Used in artifacts"
GROUP_INDIRECT = "Indirect references"
GROUP_CALC_TABLE = "Used in calculated tables"
GROUP_VISUALS = "Used in visuals"
GROUP_VISUAL_FILTERS = "Used in visual level filters"
GROUP_REPORT_FILTERS = "Used in report level filters"
GROUP_HIERARCHY = "Used in hierarchy"
GROUP_POWER_QUERY = "Used in Power Query"
GROUP_DEFAULT_LABEL = "Used as default label"
GROUP_KEY_COLUMN = "Used as key column"
GROUP_RELATIONSHIPS = "Used in relationships"
GROUP_SECURITY = "Used in row/object level security"
GROUP_PAGE_FILTERS = "Used in page level filters"
GROUP_SORTING = "Used in column sorting"
GROUP_FIELD_PARAMETERS = "Used in field parameters"

GROUP_ORDER = (
    GROUP_VISUALS,
    GROUP_MODEL,
    GROUP_INDIRECT,
    GROUP_VISUAL_FILTERS,
    GROUP_PAGE_FILTERS,
    GROUP_REPORT_FILTERS,
    GROUP_RELATIONSHIPS,
    GROUP_SECURITY,
    GROUP_POWER_QUERY,
    GROUP_DEFAULT_LABEL,
    GROUP_CALC_TABLE,
    GROUP_HIERARCHY,
    GROUP_KEY_COLUMN,
    GROUP_SORTING,
    GROUP_FIELD_PARAMETERS,
)

ARTIFACT_TYPES = {
    "measure": "Measure",
    "calculated column": "Calculated column",
    "calculated table": "Calculated table",
    "calculated table column": "Calculated column",
    "calculation item": "Calculation item",
    "KPI": "KPI",
    "hierarchy": "Hierarchy",
    "langkah M": "M step",
}
SECURITY_TYPES = {"RLS": "RLS", "column permission": "OLS"}
KIND_SORT = "sort by"
KIND_FIELD_PARAMETER = "field parameter"

USAGE_LABELS = {
    "field": "Visual field",
    "filter-report": "Report filter",
    "filter-page": "Page filter",
    "filter-visual": "Visual filter",
    "filter-query": "Visual query filter",
    "sort": "Sort",
    "format": "Format",
    "calculation": "Visual calculation",
}


def _record_payload(record: Mapping[str, Any]) -> dict[str, Any]:
    kind = str(record.get("usage_kind") or "")
    workspace_id = str(record.get("workspace_id") or "")
    report_id = str(record.get("report_id") or "")
    return {
        "usage_kind": kind,
        "usage_label": USAGE_LABELS.get(kind, kind),
        "report_id": report_id,
        "report_name": str(record.get("report_name") or "(report)"),
        "workspace_id": workspace_id,
        "page_name": str(record.get("page_name") or ""),
        "visual_title": str(record.get("visual_title") or ""),
        "visual_type": str(record.get("visual_type") or ""),
        "field_kind": str(record.get("field_kind") or ""),
        "aggregation": str(record.get("aggregation") or ""),
        "detail": str(record.get("detail") or ""),
        "is_hidden": bool(record.get("is_hidden")),
        "url": report_url(workspace_id, report_id),
    }


GROUP_COLUMNS = {
    GROUP_MODEL: (
        (1, "Type"),
        (2, "Table"),
        (3, "Source"),
        (4, "Data type"),
        (5, "Size"),
        (6, "Status"),
        (7, "# of uses"),
        (8, "Format string"),
        (10, "Display folder"),
    ),
    GROUP_INDIRECT: (
        (1, "Type"),
        (2, "Table"),
        (3, "Source"),
        (4, "Data type"),
        (5, "Size"),
        (6, "Status"),
        (7, "# of uses"),
        (8, "Format string"),
        (10, "Display folder"),
    ),
    GROUP_CALC_TABLE: (
        (1, "Type"),
        (2, "Table"),
        (3, "Source"),
        (5, "Size"),
        (6, "Status"),
        (7, "# of uses"),
    ),
    GROUP_VISUALS: ((1, "Type"), (2, "Page"), (3, "Report"), (10, "Used as")),
    GROUP_VISUAL_FILTERS: ((1, "Type"), (2, "Page"), (3, "Report"), (10, "Used as")),
    GROUP_REPORT_FILTERS: ((1, "Type"), (2, "Page"), (3, "Report"), (10, "Used as")),
    GROUP_HIERARCHY: ((1, "Type"), (2, "Table"), (3, "Source")),
    GROUP_POWER_QUERY: ((1, "Type"), (2, "Table"), (3, "Source")),
    GROUP_DEFAULT_LABEL: ((1, "Type"), (2, "Table"), (3, "Source")),
    GROUP_KEY_COLUMN: (
        (1, "Type"),
        (2, "Table"),
        (3, "Source"),
        (5, "Size"),
        (6, "Status"),
        (7, "# of uses"),
    ),
    GROUP_RELATIONSHIPS: ((1, "Type"), (2, "Table"), (3, "Source")),
    GROUP_SECURITY: ((1, "Type"), (2, "Table"), (3, "Source")),
    GROUP_PAGE_FILTERS: ((1, "Type"), (2, "Page"), (3, "Report")),
    GROUP_SORTING: (
        (1, "Type"),
        (2, "Table"),
        (3, "Source"),
        (4, "Data type"),
        (5, "Size"),
        (6, "Status"),
        (7, "# of uses"),
        (8, "Format string"),
    ),
    GROUP_FIELD_PARAMETERS: ((1, "Type"), (2, "Table"), (3, "Source")),
}

GROUP_ICONS = {
    GROUP_MODEL: "measure",
    GROUP_INDIRECT: "indirect",
    GROUP_CALC_TABLE: "calculatedTable",
    GROUP_VISUALS: "visual",
    GROUP_VISUAL_FILTERS: "filter",
    GROUP_REPORT_FILTERS: "filter",
    GROUP_HIERARCHY: "hierarchy",
    GROUP_POWER_QUERY: "mquery",
    GROUP_DEFAULT_LABEL: "column",
    GROUP_KEY_COLUMN: "permission",
    GROUP_RELATIONSHIPS: "relationship",
    GROUP_SECURITY: "security",
    GROUP_PAGE_FILTERS: "filter",
    GROUP_SORTING: "sort",
    GROUP_FIELD_PARAMETERS: "fieldParameter",
}


def _owner(analysis: Any) -> tuple[str, str]:
    """Nama dan tabel objek yang sedang dianalisa (kolom atau measure)."""
    node = getattr(analysis, "column", None) or getattr(analysis, "measure", None)
    if node is None:
        return "", ""
    name = getattr(node, "column", "") or getattr(node, "measure", "")
    return str(name or ""), str(getattr(node, "table", "") or "")


def _parse_object(text: str) -> tuple[str, str]:
    """Baca ``'Tabel'[Kolom]`` menjadi pasangan tabel/kolom."""
    value = str(text or "").strip()
    match = re.match(r"^'((?:[^']|'')+)'\s*\[([^\]]+)\]$", value)
    if not match:
        match = re.match(r"^([^\[\]]+?)\s*\[([^\]]+)\]$", value)
    if not match:
        return "", ""
    return match.group(1).replace("''", "'"), match.group(2)


def _m_query_table(text: str) -> str:
    """Nama tabel dari object referensi ``query 'Tabel'``."""
    value = str(text or "").strip()
    if value.lower().startswith("query "):
        value = value[6:].strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        value = value[1:-1]
    return value.replace("''", "'")


def _child(
    name: str, icon: str, cells: Mapping[int, Any], href: str = ""
) -> dict[str, Any]:
    payload: dict[str, str] = {}
    for index, value in cells.items():
        text = str(value if value is not None else "").strip()
        if text:
            payload[str(index)] = text
    return {
        "name": str(name or ""),
        "icon": icon,
        "href": str(href or ""),
        "cells": payload,
    }


def _relationship_label(relation: Mapping[str, Any]) -> str:
    name = str(relation.get("name") or "")
    generated = bool(re.match(r"^AutoDetected_", name, re.IGNORECASE)) or bool(
        re.match(
            r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
            name,
            re.IGNORECASE,
        )
    )
    if name and not generated:
        return name
    return (
        f"{relation.get('from_table')}[{relation.get('from_column')}] \u2192 "
        f"{relation.get('to_table')}[{relation.get('to_column')}]"
    )


def _relation_sides(relation: Mapping[str, Any]) -> list[tuple[str, str]]:
    return [
        (
            str(relation.get(f"{side}_table") or "").casefold(),
            str(relation.get(f"{side}_column") or "").casefold(),
        )
        for side in ("from", "to")
    ]


def _filter_type(detail: str) -> str:
    return str(detail or "").split(" \u00b7 ")[0].strip()


def _security_table(detail: str) -> str:
    text = str(detail or "")
    match = re.search(r"table '((?:[^']|'')+)'", text)
    if match:
        return match.group(1).replace("''", "'")
    object_match = re.search(r"'((?:[^']|'')+)'\s*\[[^\]]+\]", text)
    return object_match.group(1).replace("''", "'") if object_match else ""


def _usage_groups(
    analysis: Any, context: Mapping[str, Any] | None = None
) -> list[dict[str, Any]]:
    """Kelompok pemakaian untuk baris anak tab "Semua hasil".

    Setiap grup membawa daftar kolom sendiri (``columns``: indeks kolom utama +
    label) dan baris anak menyimpan nilai pada indeks tersebut, sehingga
    sub-header dan isi baris selalu sejajar.
    """
    ctx = context or {}
    relations = [row for row in ctx.get("relationships") or [] if isinstance(row, Mapping)]
    columns = ctx.get("columns") or {}
    measures = ctx.get("measures") or {}
    name, table = _owner(analysis)
    own_table = table.casefold()
    mine = [
        relation
        for relation in relations
        if (own_table, name.casefold()) in _relation_sides(relation)
    ]
    records = [_record_payload(record) for record in (analysis.report_records or [])]
    refs_all = [
        {
            "kind": str(ref.kind or ""),
            "object": str(ref.object or ""),
            "detail": str(ref.detail or ""),
            "depth": int(getattr(ref, "depth", 1) or 1),
        }
        for ref in (analysis.model_refs or [])
    ]
    refs = [ref for ref in refs_all if is_counted_reference(ref)]
    direct_refs = [ref for ref in refs if ref["depth"] <= 1]
    indirect_refs = [ref for ref in refs if ref["depth"] > 1]
    groups: dict[str, list[dict[str, Any]]] = {key: [] for key in GROUP_ORDER}

    def reference_child(
        ref: dict[str, Any], *, indirect: bool = False
    ) -> dict[str, Any] | None:
        label = ARTIFACT_TYPES.get(ref["kind"])
        if not label:
            return None
        ref_table, ref_column = _parse_object(ref["object"])
        key = (ref_table.casefold(), ref_column.casefold())
        item = None
        if ref["kind"] == "measure":
            item = measures.get(key)
        elif ref["kind"] in ("calculated column", "calculated table column"):
            item = columns.get(key)
        if item:
            cells: dict[int, Any] = {
                1: label,
                2: item.get("table", ""),
                3: "Model",
                4: item.get("data_type", ""),
                5: "0 B" if ref["kind"] == "measure" else item.get("size", ""),
                6: item.get("status", ""),
                7: item.get("uses", 0),
                8: item.get("format_string", ""),
                10: item.get("display_folder", ""),
            }
        else:
            cells = {1: label, 2: ref_table, 3: "Model"}
        if indirect:
            cells[1] = f"{label} \u00b7 depth {ref['depth']}"
        return _child(
            ref["object"] or ref["detail"],
            "measure" if ref["kind"] == "measure" else "code",
            cells,
        )

    for ref in direct_refs:
        if ref["kind"] in {"calculated table", "hierarchy"}:
            continue
        child = reference_child(ref)
        if child is not None:
            groups[GROUP_MODEL].append(child)
    for ref in indirect_refs:
        child = reference_child(ref, indirect=True)
        if child is not None:
            groups[GROUP_INDIRECT].append(child)
    for ref in direct_refs:
        if ref["kind"] == "calculated table":
            groups[GROUP_CALC_TABLE].append(
                _child(
                    ref["object"] or ref["detail"],
                    "table",
                    {1: "Calculated table", 3: "Model"},
                )
            )
        elif ref["kind"] == "hierarchy":
            ref_table, _ = _parse_object(ref["object"])
            groups[GROUP_HIERARCHY].append(
                _child(
                    ref["object"] or ref["detail"],
                    "group",
                    {1: "Hierarchy", 2: ref_table, 3: "Model"},
                )
            )
        elif ref["kind"] == "default label":
            ref_table, _ = _parse_object(ref["object"])
            groups[GROUP_DEFAULT_LABEL].append(
                _child(
                    ref["object"] or ref["detail"],
                    "column",
                    {1: "Default label", 2: ref_table, 3: "Model"},
                )
            )
    for ref in refs_all:
        if ref["kind"] not in {"langkah M", "Power Query"}:
            continue
        if (
            ref["kind"] == "langkah M"
            and _m_query_table(ref["object"]).casefold() == table.casefold()
        ):
            # Query M tabel sendiri bukan pemakaian oleh objek lain.
            continue
        groups[GROUP_POWER_QUERY].append(
            _child(
                ref["object"] or ref["detail"],
                "query",
                {1: "Power Query", 3: "Model"},
            )
        )

    for record in records:
        if record["usage_kind"] not in {"field", "format"}:
            continue
        groups[GROUP_VISUALS].append(
            _child(
                record["visual_title"] or record["visual_type"] or "(visual)",
                "page",
                {
                    1: record["visual_type"],
                    2: record["page_name"],
                    3: record["report_name"],
                    10: record["detail"],
                },
                record["url"],
            )
        )

    # Key column hanya berasal dari IsKey (ModelReference "key column").
    # Relasi tidak boleh menambah grup ini: sisi many adalah foreign key, bukan
    # key column, dan Reference export template juga hanya melaporkan IsKey di sini.
    for ref in refs:
        if ref["kind"] != "key column":
            continue
        ref_table, _ref_column = _parse_object(ref["object"])
        groups[GROUP_KEY_COLUMN].append(
            _child(
                ref["object"] or ref["detail"],
                "table",
                {1: "Key column", 2: ref_table, 3: "Model"},
            )
        )

    for relation in mine:
        if (str(relation.get("from_table") or "").casefold(),
                str(relation.get("from_column") or "").casefold()) == (own_table, name.casefold()):
            other = str(relation.get("to_table") or "")
        else:
            other = str(relation.get("from_table") or "")
        groups[GROUP_RELATIONSHIPS].append(
            _child(
                str(relation.get("label") or _relationship_label(relation)),
                "link",
                {
                    1: "Active" if relation.get("is_active") else "Inactive",
                    2: other,
                    3: "Model",
                },
            )
        )

    for ref in refs:
        label = SECURITY_TYPES.get(ref["kind"])
        if not label:
            continue
        groups[GROUP_SECURITY].append(
            _child(
                ref["object"] or label,
                "filter",
                {1: label, 2: _security_table(ref["detail"]), 3: "Model"},
            )
        )

    for record in records:
        if record["usage_kind"] != "filter-visual":
            continue
        groups[GROUP_VISUAL_FILTERS].append(
            _child(
                record["visual_title"] or record["visual_type"] or "(visual)",
                "filter",
                {
                    1: record["visual_type"],
                    2: record["page_name"],
                    3: record["report_name"],
                    10: record["detail"],
                },
                record["url"],
            )
        )

    for record in records:
        if record["usage_kind"] != "filter-report":
            continue
        groups[GROUP_REPORT_FILTERS].append(
            _child(
                record["report_name"] or "(report)",
                "filter",
                {1: "Filter report", 3: record["report_name"], 10: record["detail"]},
                record["url"],
            )
        )

    for record in records:
        if record["usage_kind"] != "filter-page":
            continue
        groups[GROUP_PAGE_FILTERS].append(
            _child(
                name,
                "filter",
                {
                    1: _filter_type(record["detail"]) or USAGE_LABELS["filter-page"],
                    2: record["page_name"],
                    3: record["report_name"],
                },
                record["url"],
            )
        )

    for ref in refs:
        if ref["kind"] != KIND_SORT:
            continue
        owner_table, owner_column = _parse_object(ref["object"])
        item = columns.get((owner_table.casefold(), owner_column.casefold())) or measures.get(
            (owner_table.casefold(), owner_column.casefold())
        ) or {}
        groups[GROUP_SORTING].append(
            _child(
                ref["object"],
                "group",
                {
                    1: "Sort by",
                    2: owner_table,
                    3: "Model",
                    4: item.get("data_type", ""),
                    5: item.get("size", ""),
                    6: item.get("status", ""),
                    7: item.get("uses", 0),
                    8: item.get("format_string", ""),
                },
            )
        )

    for ref in refs:
        if ref["kind"] != KIND_FIELD_PARAMETER:
            continue
        parameter_table = ref["object"].strip("'")
        groups[GROUP_FIELD_PARAMETERS].append(
            _child(
                parameter_table,
                "group",
                {1: "Field parameter", 2: table, 3: "Model"},
            )
        )

    return _groups_payload(groups)


def _function_groups(
    analysis: Any, context: Mapping[str, Any] | None = None
) -> list[dict[str, Any]]:
    """Grup pemakaian untuk user-defined function (pemanggil di model)."""
    ctx = context or {}
    measures = ctx.get("measures") or {}
    columns = ctx.get("columns") or {}
    groups: dict[str, list[dict[str, Any]]] = {key: [] for key in GROUP_ORDER}
    for ref in getattr(analysis, "model_refs", []) or []:
        kind = str(getattr(ref, "kind", "") or "")
        if kind not in {"measure", "calculated column", "user-defined function"}:
            continue
        label = {
            "measure": "Measure",
            "calculated column": "Calculated column",
            "user-defined function": "User-defined function",
        }[kind]
        ref_table, ref_column = _parse_object(str(getattr(ref, "object", "")))
        key = (ref_table.casefold(), ref_column.casefold())
        item = measures.get(key) if kind == "measure" else columns.get(key)
        cells: dict[int, Any] = {1: label, 2: ref_table, 3: "Model"}
        if item:
            cells.update(
                {
                    4: item.get("data_type", ""),
                    5: "0 B" if kind == "measure" else item.get("size", ""),
                    6: item.get("status", ""),
                    7: item.get("uses", 0),
                    8: item.get("format_string", ""),
                    10: item.get("display_folder", ""),
                }
            )
        groups[GROUP_MODEL].append(
            _child(
                str(getattr(ref, "object", "") or getattr(ref, "detail", "")),
                "measure" if kind == "measure" else "code",
                cells,
            )
        )
    return _groups_payload(groups)


def _groups_payload(
    groups: Mapping[str, list[dict[str, Any]]]
) -> list[dict[str, Any]]:
    payload: list[dict[str, Any]] = []
    for key in GROUP_ORDER:
        if not groups.get(key):
            continue
        payload.append(
            {
                "label": key,
                "icon": GROUP_ICONS[key],
                "count": len(groups[key]),
                "columns": [
                    {"index": index, "label": label}
                    for index, label in GROUP_COLUMNS[key]
                ],
                "rows": groups[key],
            }
        )
    return payload


def _ref_counts(analysis: Any) -> tuple[int, int]:
    refs = [
        ref
        for ref in (getattr(analysis, "model_refs", []) or [])
        if is_counted_reference(ref)
    ]
    direct = sum(
        1 for ref in refs if int(getattr(ref, "depth", 1) or 1) <= 1
    )
    return direct, len(refs) - direct


def _column_row(
    analysis: Any,
    context: Mapping[str, Any] | None = None,
    *,
    with_children: bool = True,
) -> dict[str, Any]:
    column = analysis.column
    size_bytes = int(getattr(column, "size_total_bytes", 0) or 0)
    direct_refs, transitive_refs = _ref_counts(analysis)
    return {
        "name": str(getattr(column, "column", "")),
        "type": str(getattr(column, "column_type", "")),
        "table": str(getattr(column, "table", "")),
        "source": "Model",
        "data_type": display_data_type(getattr(column, "data_type", "")),
        "size": format_bytes(size_bytes),
        "size_bytes": size_bytes,
        "status": str(analysis.status or ""),
        "uses": analysis_use_count(analysis),
        "direct_refs": direct_refs,
        "transitive_refs": transitive_refs,
        "reports": len(
            {str(row.get("report_id") or "") for row in analysis.report_records or []}
        ),
        "format_string": str(getattr(column, "format_string", "")),
        "has_error": bool(getattr(column, "has_error", False)),
        "display_folder": str(getattr(column, "display_folder", "")),
        "description": str(getattr(column, "description", "") or ""),
        "lineage_tag": str(getattr(column, "lineage_tag", "") or ""),
        "is_hidden": bool(getattr(column, "is_hidden", False)),
        "is_calculated": bool(getattr(column, "is_calculated", False)),
        "is_available_in_mdx": bool(
            getattr(column, "is_available_in_mdx", True)
        ),
        "reason": str(analysis.reason or ""),
        "rows": int(getattr(column, "rows", 0) or 0),
        "size_breakdown": {
            "data": int(getattr(column, "size_data_bytes", 0) or 0),
            "hierarchy": int(getattr(column, "size_hierarchy_bytes", 0) or 0),
            "dictionary": int(getattr(column, "size_dictionary_bytes", 0) or 0),
        },
        "expression": str(getattr(column, "expression", "")),
        "children": _usage_groups(analysis, context) if with_children else [],
    }


def _measure_row(
    analysis: Any,
    context: Mapping[str, Any] | None = None,
    *,
    with_children: bool = True,
) -> dict[str, Any]:
    measure = analysis.measure
    direct_refs, transitive_refs = _ref_counts(analysis)
    return {
        "name": str(getattr(measure, "measure", "")),
        "type": "measure (hidden)" if getattr(measure, "is_hidden", False) else "measure",
        "table": str(getattr(measure, "table", "")),
        "source": "Model",
        "data_type": display_data_type(getattr(measure, "data_type", "")),
        "size": "-",
        "size_bytes": 0,
        "status": str(analysis.status or ""),
        "uses": analysis_use_count(analysis),
        "direct_refs": direct_refs,
        "transitive_refs": transitive_refs,
        "reports": len(
            {str(row.get("report_id") or "") for row in analysis.report_records or []}
        ),
        "format_string": str(getattr(measure, "format_string", "")),
        "has_error": bool(getattr(measure, "has_error", False)),
        "display_folder": str(getattr(measure, "display_folder", "")),
        "description": str(getattr(measure, "description", "") or ""),
        "lineage_tag": str(getattr(measure, "lineage_tag", "") or ""),
        "is_hidden": bool(getattr(measure, "is_hidden", False)),
        "reason": str(analysis.reason or ""),
        "rows": 0,
        "size_breakdown": {"data": 0, "hierarchy": 0, "dictionary": 0},
        "expression": str(getattr(measure, "expression", "")),
        "children": _usage_groups(analysis, context) if with_children else [],
    }


def _report_measure_row(
    analysis: Any,
    context: Mapping[str, Any] | None = None,
    *,
    with_children: bool = True,
) -> dict[str, Any]:
    """Baris measure level report (PBIR reportExtensions)."""
    row = _measure_row(analysis, context, with_children=with_children)
    folder = str(
        getattr(analysis, "display_folder", "")
        or getattr(analysis, "entity", "")
        or ""
    )
    row.update(
        {
            "kind": "report-measure",
            "type": "measure",
            "table": "Report level measures",
            "source": str(getattr(analysis, "report_name", "") or "Report"),
            "size": "0 B",
            "has_error": None,
            "display_folder": folder,
            "entity": str(getattr(analysis, "entity", "")),
            "report_id": str(getattr(analysis, "report_id", "")),
            "report_name": str(getattr(analysis, "report_name", "")),
            "workspace_id": str(getattr(analysis, "workspace_id", "")),
        }
    )
    return row


def _function_row(
    analysis: Any,
    context: Mapping[str, Any] | None = None,
    *,
    with_children: bool = True,
) -> dict[str, Any]:
    function = analysis.function
    refs = list(getattr(analysis, "model_refs", []) or [])
    return {
        "name": str(getattr(function, "name", "")),
        "type": "User-defined function",
        "table": "",
        "source": "Model",
        "data_type": "",
        "size": "-",
        "size_bytes": 0,
        "status": str(analysis.status or ""),
        "uses": analysis_use_count(analysis),
        "direct_refs": len(refs),
        "transitive_refs": 0,
        "reports": 0,
        "format_string": "",
        "has_error": bool(getattr(function, "has_error", False)),
        "display_folder": "",
        "description": str(getattr(function, "description", "") or ""),
        "lineage_tag": str(getattr(function, "lineage_tag", "") or ""),
        "is_hidden": bool(getattr(function, "is_hidden", False)),
        "is_calculated": False,
        "reason": str(analysis.reason or ""),
        "rows": 0,
        "size_breakdown": {"data": 0, "hierarchy": 0, "dictionary": 0},
        "expression": str(getattr(function, "expression", "")),
        "children": _function_groups(analysis, context) if with_children else [],
    }


def _hierarchy_groups(analysis: Any) -> list[dict[str, Any]]:
    """Grup pemakaian untuk objek hierarchy (visual + filter)."""
    records = [_record_payload(record) for record in (analysis.report_records or [])]
    groups: dict[str, list[dict[str, Any]]] = {key: [] for key in GROUP_ORDER}
    for record in records:
        kind = record["usage_kind"]
        if kind in {"field", "format", "calculation"}:
            groups[GROUP_VISUALS].append(
                _child(
                    record["visual_title"] or record["visual_type"] or "(visual)",
                    "page",
                    {
                        1: record["visual_type"],
                        2: record["page_name"],
                        3: record["report_name"],
                        10: record["detail"],
                    },
                    record["url"],
                )
            )
        elif kind == "filter-visual":
            groups[GROUP_VISUAL_FILTERS].append(
                _child(
                    record["visual_title"] or record["visual_type"] or "(visual)",
                    "filter",
                    {
                        1: record["visual_type"],
                        2: record["page_name"],
                        3: record["report_name"],
                        10: record["detail"],
                    },
                    record["url"],
                )
            )
        elif kind == "filter-page":
            groups[GROUP_PAGE_FILTERS].append(
                _child(
                    analysis.name,
                    "filter",
                    {
                        1: _filter_type(record["detail"])
                        or USAGE_LABELS["filter-page"],
                        2: record["page_name"],
                        3: record["report_name"],
                    },
                    record["url"],
                )
            )
        elif kind == "filter-report":
            groups[GROUP_REPORT_FILTERS].append(
                _child(
                    record["report_name"] or "(report)",
                    "filter",
                    {
                        1: "Filter report",
                        3: record["report_name"],
                        10: record["detail"],
                    },
                    record["url"],
                )
            )
    return [
        {
            "label": key,
            "icon": GROUP_ICONS[key],
            "count": len(groups[key]),
            "columns": [
                {"index": index, "label": label}
                for index, label in GROUP_COLUMNS[key]
            ],
            "rows": groups[key],
        }
        for key in GROUP_ORDER
        if groups[key]
    ]


def _hierarchy_row(analysis: Any) -> dict[str, Any]:
    definition = getattr(analysis, "hierarchy", {}) or {}
    return {
        "name": str(getattr(analysis, "name", "")),
        "type": "Hierarchy",
        "table": str(getattr(analysis, "table", "")),
        "source": "Model",
        "data_type": "",
        "size": "0 B",
        "size_bytes": 0,
        "status": str(analysis.status or ""),
        "uses": analysis_use_count(analysis),
        "direct_refs": 0,
        "transitive_refs": 0,
        "reports": int(getattr(analysis, "report_count", 0) or 0),
        "format_string": "",
        "has_error": False,
        "display_folder": str(definition.get("display_folder") or ""),
        "is_hidden": bool(definition.get("is_hidden")),
        "is_calculated": False,
        "reason": str(analysis.reason or ""),
        "rows": 0,
        "size_breakdown": {"data": 0, "hierarchy": 0, "dictionary": 0},
        "expression": "",
        "levels": str(definition.get("levels") or ""),
        "children": _hierarchy_groups(analysis),
    }


def _table_children(rows: list[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Kelompokkan baris ekspor tabel untuk tampilan tab Tables."""
    order: list[str] = []
    groups: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        label = str(row.get("usage_type") or "")
        if not label:
            continue
        if label not in groups:
            groups[label] = []
            order.append(label)
        has_error = row.get("has_error")
        if has_error is True:
            has_error_text = "Yes"
        elif has_error is False:
            has_error_text = "No"
        else:
            has_error_text = str(has_error or "")
        kind = str(row.get("kind") or "")
        item = (
            {
                "kind": kind,
                "table": str(row.get("table") or ""),
                "name": str(row.get("name") or ""),
            }
            if kind
            else None
        )
        uses = row.get("uses")
        uses_text = "" if uses is None else str(uses)
        groups[label].append(
            {
                "name": str(row.get("name") or ""),
                "icon": str(row.get("icon") or "group"),
                "status": str(row.get("status") or ""),
                "item": item,
                "cells": {
                    "1": str(row.get("object_type") or ""),
                    "2": str(row.get("table") or ""),
                    "3": "Model",
                    "4": str(row.get("data_type") or ""),
                    "5": str(row.get("size") or ""),
                    "6": str(row.get("status") or ""),
                    "7": uses_text,
                    "8": has_error_text,
                },
            }
        )
    return [
        {
            "label": label,
            "icon": TABLE_GROUP_ICONS.get(label, "group"),
            "count": len(groups[label]),
            "rows": groups[label],
        }
        for label in order
    ]


def _table_rows(result: Any) -> list[dict[str, Any]]:
    """Ringkasan per tabel (dipakai tab Tables dan graph relasi)."""
    columns_by_table: dict[str, list[Any]] = {}
    for column in result.columns:
        columns_by_table.setdefault(column.column.table.casefold(), []).append(column)
    measures_by_table: dict[str, list[Any]] = {}
    for measure in result.measures:
        measures_by_table.setdefault(measure.measure.table.casefold(), []).append(measure)
    table_groups = {
        str(group.get("table") or "").casefold(): group
        for group in build_table_groups(result)
    }
    rows: list[dict[str, Any]] = []
    for table in getattr(result.stats, "tables", []) or []:
        key = table.table.casefold()
        columns = columns_by_table.get(key, [])
        measures = measures_by_table.get(key, [])
        items = list(columns) + list(measures)
        counts: dict[str, int] = {}
        for item in items:
            counts[item.status] = counts.get(item.status, 0) + 1
        used = sum(1 for item in items if item.status != "Unused")
        size_bytes = int(table.size_total_bytes)
        group = table_groups.get(key) or {}
        table_uses = group.get("uses")
        if table_uses is None:
            table_uses = used
        total_items = group.get("total")
        if total_items is None:
            total_items = len(items)
        used_items = group.get("used")
        if used_items is None:
            used_items = used
        rows.append(
            {
                "name": table.table,
                "id": int(getattr(table, "table_id", 0) or 0),
                "type_label": str(group.get("type_label") or "Table"),
                "column_count": len(columns),
                "measure_count": len(measures),
                "rows": int(table.rows),
                "size": format_bytes(size_bytes),
                "size_bytes": size_bytes,
                "storage_mode": str(table.storage_mode or ""),
                "partition_count": int(table.partition_count or 0),
                "expression": str(getattr(table, "expression", "") or ""),
                "lineage_tag": str(getattr(table, "lineage_tag", "") or ""),
                "description": str(getattr(table, "description", "") or ""),
                "is_calculated_table": bool(
                    getattr(table, "is_calculated_table", False)
                ),
                "is_calculation_group": bool(
                    getattr(table, "is_calculation_group", False)
                ),
                "is_field_parameter": str(group.get("type_label") or "")
                == "Field param. table",
                "uses": int(table_uses),
                "table_uses": int(table_uses),
                "status_label": str(group.get("status") or ""),
                "has_error": bool(group.get("has_error", False)),
                "total_items": int(total_items),
                "used_items": int(used_items),
                "statuses": counts,
                "children": _table_children(group.get("rows") or []),
            }
        )
    return rows


def _relationship_row(
    item: Mapping[str, Any], info: Mapping[str, Any] | None = None
) -> dict[str, Any]:
    row = relationship_row(item)
    details = (info or {}).get(row["relationship_id"], {})
    entries = list(details.get("used_in") or [])
    if details:
        row["status"] = details.get("status", row["status"])
        row["used"] = max(int(row.get("used") or 0), len(entries))
    row["used_in"] = [
        {
            "name": entry.get("name", ""),
            "id": entry.get("id", 0),
            "type": entry.get("type", "Measure"),
            "table": entry.get("table", ""),
            "status": entry.get("status", ""),
            "uses": entry.get("uses", 0),
        }
        for entry in entries
    ]
    return row


def serialize_result(
    result: Any, workspace_names: Mapping[str, str] | None = None
) -> dict[str, Any]:
    stats = result.stats
    names = workspace_names or {}
    health = build_health(result)
    broken_counts = broken_visual_counts(result)
    reports = []
    pages_map = dict(getattr(result, "report_pages", {}) or {})
    local = str(getattr(result, "method", "") or "").casefold() == "local"
    report_type = "Local report" if local else "Service report"
    report_source = "File" if local else "Service"
    for item in result.reports or []:
        if not isinstance(item, Mapping):
            continue
        workspace_id = str(item.get("workspace_id") or "")
        report_id = str(item.get("report_id") or item.get("id") or "")
        practice_rules: Any = item.get("practice_rules") or []
        if isinstance(practice_rules, str):
            try:
                practice_rules = json.loads(practice_rules)
            except json.JSONDecodeError:
                practice_rules = []
        name = str(item.get("report_name") or item.get("name") or "")
        is_app = "[app]" in name.casefold()
        reports.append(
            {
                "report_id": report_id,
                "report_name": name,
                "workspace_id": workspace_id,
                "workspace_name": str(
                    item.get("workspace_name") or names.get(workspace_id) or ""
                ),
                "format": str(
                    item.get("report_format") or item.get("format") or ""
                ),
                "report_type": "Apps" if is_app else report_type,
                "report_source": report_source,
                "status": str(item.get("status") or ""),
                "message": str(item.get("message") or ""),
                "modified_at": str(item.get("modified_at") or ""),
                "page_count": int(item.get("page_count") or 0),
                "visual_count": int(item.get("visual_count") or 0),
                "container_count": int(
                    item.get("container_count") or item.get("visual_count") or 0
                ),
                "field_count": int(item.get("field_count") or 0),
                "unresolved_count": int(item.get("unresolved_count") or 0),
                "broken_visuals": int(broken_counts.get(report_id, 0)),
                "health_score": (health["practice"].get(report_id) or {}).get("score"),
                "practice_score": item.get("practice_score"),
                "practice_label": str(item.get("practice_label") or ""),
                "practice_passed": int(item.get("practice_passed") or 0),
                "practice_total": int(item.get("practice_total") or 0),
                "practice_failed": int(item.get("practice_failed") or 0),
                "practice_rules": practice_rules,
                "is_active": bool(item.get("is_active", 1)),
                "theme": str(item.get("theme") or ""),
                "source_path": str(
                    (_local_pbix_path(result) or getattr(result, "source_file", ""))
                    if str(getattr(result, "method", "")).casefold() == "local"
                    else ""
                ),
                "report_url": report_url(workspace_id, report_id),
                "pages": [
                    {
                        "page_id": str(page.get("page_id") or ""),
                        "page_name": str(page.get("page_name") or ""),
                        "order_index": int(page.get("order_index") or 0),
                        "is_hidden": bool(page.get("is_hidden")),
                        "visual_count": int(page.get("visual_count") or 0),
                        "container_count": int(
                            page.get("container_count")
                            or page.get("visual_count")
                            or 0
                        ),
                        "field_count": int(page.get("field_count") or 0),
                    }
                    for page in pages_map.get(report_id, [])
                    if isinstance(page, Mapping)
                ],
            }
        )
    unused_bytes = int(result.unused_bytes)
    hidden_columns = sum(
        1 for column in result.columns if bool(getattr(column.column, "is_hidden", False))
    )
    helper_measures = sum(
        1
        for measure in result.measures
        if measure.measure.table.casefold() == "_measures"
    )
    page_total = sum(int(item.get("page_count") or 0) for item in reports)
    visual_total = sum(int(item.get("visual_count") or 0) for item in reports)
    table_rows = _table_rows(result)
    relationship_info = relationship_status_and_usage(result)
    relationship_rows = [
        _relationship_row(item, relationship_info)
        for item in (getattr(result, "relationships", []) or [])
        if isinstance(item, Mapping)
    ]
    child_context = {
        "relationships": relationship_rows,
        "tables": {row["name"].casefold(): row for row in table_rows},
    }
    column_rows = [
        _column_row(column, with_children=False) for column in result.columns
    ]
    measure_rows = [
        _measure_row(measure, with_children=False) for measure in result.measures
    ]
    report_measure_rows = [
        _report_measure_row(item, with_children=False)
        for item in (getattr(result, "report_measures", []) or [])
    ]
    hierarchy_rows = [
        _hierarchy_row(hierarchy)
        for hierarchy in (getattr(result, "hierarchies", []) or [])
    ]
    function_rows = [
        _function_row(function, with_children=False)
        for function in (getattr(result, "functions", []) or [])
    ]
    child_context["columns"] = {
        (row["table"].casefold(), row["name"].casefold()): row
        for row in column_rows
    }
    child_context["measures"] = {
        (row["table"].casefold(), row["name"].casefold()): row
        for row in measure_rows
    }
    for analysis, row in zip(result.columns, column_rows):
        row["children"] = _usage_groups(analysis, child_context)
    for analysis, row in zip(result.measures, measure_rows):
        row["children"] = _usage_groups(analysis, child_context)
    for analysis, row in zip(
        getattr(result, "report_measures", []) or [], report_measure_rows
    ):
        row["children"] = _usage_groups(analysis, child_context)
    for analysis, row in zip(
        getattr(result, "functions", []) or [], function_rows
    ):
        row["children"] = _function_groups(analysis, child_context)
    return {
        "dataset": {
            "id": result.dataset_id,
            "name": result.dataset_name,
            "workspace_id": result.workspace_id,
            "workspace_name": result.workspace_name,
        },
        "analyzed_at": result.analyzed_at,
        "method": result.method,
        "coverage": result.coverage,
        "coverage_complete": bool(result.coverage_complete),
        "reports_included": bool(getattr(result, "reports_included", True)),
        "totals": {
            "model_bytes": int(result.dataset_bytes),
            "data_bytes": int(stats.data_bytes),
            "hierarchy_bytes": int(stats.hierarchy_bytes),
            "dictionary_bytes": int(stats.dictionary_bytes),
            "columns": len(result.columns),
            "measures": len(result.measures),
            "report_measures": len(
                getattr(result, "report_measures", []) or []
            ),
            "hierarchies": len(hierarchy_rows),
            "functions": len(function_rows),
            "unused_columns": len(result.unused),
            "unused_measures": len(result.unused_measures),
            "unused_bytes": unused_bytes,
            "reports": int(result.report_total),
            "reports_scanned": int(result.report_scanned),
            "reports_skipped": int(result.report_skipped),
            "reports_failed": int(result.report_failed),
            "reports_personal": int(result.report_personal),
            "reports_app": int(result.report_app),
            "reports_inaccessible": int(result.report_inaccessible),
            "unresolved": len(result.unresolved),
            "pages": page_total,
            "visuals": visual_total,
            "hidden_columns": hidden_columns,
            "helper_measures": helper_measures,
            "tables": len(getattr(result.stats, "tables", []) or []),
        },
        "counts": {
            "columns": dict(result.status_counts),
            "measures": dict(result.measure_status_counts),
            "functions": dict(getattr(result, "function_status_counts", {}) or {}),
        },
        "columns": column_rows,
        "measures": measure_rows,
        "report_measures": report_measure_rows,
        "hierarchies": hierarchy_rows,
        "functions": function_rows,
        "reports": reports,
        "health": health,
        "best_practice": build_best_practice(result, rules=curated_rules()),
        "tables": table_rows,
        "relationships": relationship_rows,
        "roles": list(getattr(result, "roles", []) or []),
        "m_queries": [
            {
                "name": str(item.get("name") or ""),
                "kind": str(item.get("kind") or ""),
                "source": str(item.get("source") or ""),
                "expression": str(item.get("expression") or ""),
                "warning": str(item.get("warning") or ""),
                "detail": str(item.get("detail") or ""),
                "entry_key": str(item.get("entry_key") or ""),
            }
            for item in (getattr(result, "m_queries", []) or [])
            if isinstance(item, Mapping)
        ],
        "unloaded_queries": build_unloaded_queries(result),
        "messages": list(result.messages),
    }



def _local_pbix_path(result: Any) -> Path | None:
    text = str(getattr(result, "source_file", "") or "")
    match = re.search(r"File:\s*(.+?)\)?$", text)
    if not match:
        return None
    path = Path(match.group(1).strip().strip('"'))
    return path if path.is_file() else None
