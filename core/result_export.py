"""Ekspor tab All results mengikuti reference export template.

Satu baris per titik pemakaian; objek tanpa pemakaian mendapat satu baris
dasar. Semua nilai berasal dari ``AnalysisResult`` (tanpa koneksi ulang).
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Mapping

import pandas as pd

from .export_common import (
    report_source_text,
    source_text,
    BLANK,
    artifact_meta as _artifact_meta,
    quoted as _quoted,
    size_text as _size_text,
    split_object as _split_object,
    status_text as _status_text,
    type_text as _type_text,
    use_count as _use_count,
)
from .export_status import effective_status_map, relationship_status_map
from .relationship_export import cardinality_text
from .metadata_common import write_sheet
from .analysis_common import (
    STATUS_BLOCKER,
    STATUS_USED,
    display_data_type,
    is_counted_reference,
)

RESULT_COLUMNS = [
    "Name",
    "ID",
    "Type",
    "Table",
    "Source",
    "Data_type",
    "Size",
    "Status",
    "Number_of_Uses",
    "Format_string",
    "Has_error",
    "Display_folder",
    "Used_in_type",
    "Used_in_name",
    "Used_in_ID",
    "Used_in_object_type",
    "Used_in_table_page",
    "Used_in_source",
    "Used_in_data_type",
    "Used_in_size",
    "Used_in_status",
    "Used_in_number_of_uses",
    "Used_in_format_string",
    "Used_in_has_error",
    "Used_in_display_folder",
]

ROLE_LABELS = {"Y": "Y-Axis"}


def _visual_name(record: Mapping[str, Any]) -> str:
    title = str(record.get("visual_title") or "").strip()
    if title.startswith("(untitled) "):
        title = title[len("(untitled) ") :].strip()
        title = re.sub(r"\s+[0-9a-f]{8}$", "", title, flags=re.IGNORECASE)
        return title or str(record.get("visual_type") or "visual")
    if title:
        # Reference export template menulis judul kustom apa adanya, termasuk
        # tanda kutip literal DAX dari properti title.
        return f"'{title}'"
    return str(record.get("visual_type") or "visual")


def _filter_parts(detail: Any) -> tuple[str, str]:
    parts = [part.strip() for part in str(detail or "").split("·") if part.strip()]
    kind = parts[0] if parts else ""
    name = parts[-1] if len(parts) > 1 else ""
    return kind, name


def _report_urls(result: Any) -> dict[str, str]:
    from .analysis_common import report_url

    return {
        str(row.get("report_id") or ""): report_url(
            str(row.get("workspace_id") or ""), str(row.get("report_id") or "")
        )
        for row in (result.reports or [])
        if isinstance(row, Mapping)
    }


def _table_usage(result: Any, table: str) -> tuple[int, int, int]:
    key = str(table or "").casefold()
    columns = [
        item
        for item in (result.columns or [])
        if item.column.table.casefold() == key
    ]
    used = sum(
        1
        for item in columns
        if item.status in {STATUS_USED, STATUS_BLOCKER}
    )
    return used, len(columns), sum(int(item.use_count) for item in columns)


def _table_export_uses(result: Any, table: str) -> Any:
    """``Table_uses`` dari tab Tables (termasuk grup pemakaian)."""
    from .table_export import build_table_groups

    key = str(table or "").casefold()
    for group in build_table_groups(result):
        if str(group.get("table") or "").casefold() == key:
            return int(group.get("uses") or 0)
    return BLANK


def _table_status(result: Any, table: str) -> str:
    from .table_export import build_table_groups

    key = str(table or "").casefold()
    for group in build_table_groups(result):
        if str(group.get("table") or "").casefold() == key:
            return str(group.get("status") or "Used")
    return "Used"


def _base_row(
    *,
    name: str,
    object_id: Any,
    type_label: str,
    table: str,
    dataset: str,
    data_type: str = BLANK,
    size: str = BLANK,
    status: str = BLANK,
    uses: int = 0,
    format_string: str = BLANK,
    has_error: Any = False,
    display_folder: str = BLANK,
) -> dict[str, Any]:
    return {
        "Name": name,
        "ID": object_id,
        "Type": type_label,
        "Table": table,
        "Source": dataset,
        "Data_type": data_type,
        "Size": size,
        "Status": _status_text(status),
        "Number_of_Uses": int(uses),
        "Format_string": format_string,
        "Has_error": (
            BLANK
            if has_error is None
            else has_error
            if isinstance(has_error, str)
            else bool(has_error)
        ),
        "Display_folder": display_folder,
        "Used_in_type": BLANK,
        "Used_in_name": BLANK,
        "Used_in_ID": BLANK,
        "Used_in_object_type": BLANK,
        "Used_in_table_page": BLANK,
        "Used_in_source": BLANK,
        "Used_in_data_type": BLANK,
        "Used_in_size": BLANK,
        "Used_in_status": BLANK,
        "Used_in_number_of_uses": BLANK,
        "Used_in_format_string": BLANK,
        "Used_in_has_error": BLANK,
        "Used_in_display_folder": BLANK,
    }


def _with_usage(
    base: Mapping[str, Any],
    *,
    usage_type: str,
    name: str,
    object_id: Any = BLANK,
    object_type: str = BLANK,
    page: str = BLANK,
    source: str = BLANK,
    data_type: str = BLANK,
    size: str = BLANK,
    status: str = BLANK,
    uses: Any = BLANK,
    format_string: str = BLANK,
    has_error: Any = BLANK,
    display_folder: str = BLANK,
) -> dict[str, Any]:
    row = dict(base)
    row.update(
        {
            "Used_in_type": usage_type,
            "Used_in_name": name,
            "Used_in_ID": object_id,
            "Used_in_object_type": object_type,
            "Used_in_table_page": page,
            "Used_in_source": source,
            "Used_in_data_type": data_type,
            "Used_in_size": size,
            "Used_in_status": status,
            "Used_in_number_of_uses": uses,
            "Used_in_format_string": format_string,
            "Used_in_has_error": has_error,
            "Used_in_display_folder": display_folder,
        }
    )
    return row


def _record_row(
    base: Mapping[str, Any],
    record: Mapping[str, Any],
    *,
    dataset: str,
    urls: Mapping[str, str],
    fallback_name: str,
    report_source: str = "",
) -> dict[str, Any] | None:
    kind = str(record.get("usage_kind") or "")
    if kind == "sort":
        return None
    if kind in {"field", "format", "calculation"}:
        usage_type = "Used in visuals"
    elif kind == "filter-visual":
        usage_type = "Used in visual level filters"
    elif kind == "filter-page":
        usage_type = "Used in page level filters"
    elif kind == "filter-report":
        usage_type = "Used in report level filters"
    else:
        return None
    visual = _visual_name(record)
    detail = str(record.get("detail") or "")
    name = visual
    object_type = str(record.get("visual_type") or "")
    data_type = "parameterExpr" if detail == "field parameter" else detail
    data_type = ROLE_LABELS.get(data_type, data_type)
    page = str(record.get("page_name") or "")
    if kind.startswith("filter"):
        filter_type, filter_name = _filter_parts(detail)
        object_type = filter_type or object_type
        data_type = BLANK
        if kind == "filter-visual":
            name = (
                f"{visual} (Filter: {filter_name})"
                if filter_name
                else f"{visual} (Filter)"
            )
        elif kind == "filter-page":
            page_name = page or str(record.get("report_name") or "")
            name = page_name or fallback_name
        else:
            report_name = str(record.get("report_name") or "")
            name = report_name or fallback_name
            page = ""
    report_id = str(record.get("report_id") or "")
    return _with_usage(
        base,
        usage_type=usage_type,
        name=name or fallback_name,
        object_id=str(record.get("visual_id") or BLANK),
        object_type=object_type,
        page=page,
        source=report_source or urls.get(report_id) or dataset,
        data_type=data_type,
    )


def _relationship_row(
    base: Mapping[str, Any],
    analysis: Any,
    *,
    ref: Any,
    relationships: list[Mapping[str, Any]],
    dataset: str,
    statuses: Mapping[str, str] | None = None,
) -> dict[str, Any] | None:
    own_table = str(getattr(analysis.column, "table", "") or "")
    own_name = str(getattr(analysis.column, "column", "") or "")
    other_table, other_name = _split_object(getattr(ref, "object", ""))
    for relation in relationships:
        pairs = {
            (
                str(relation.get("from_table") or "").casefold(),
                str(relation.get("from_column") or "").casefold(),
            ),
            (
                str(relation.get("to_table") or "").casefold(),
                str(relation.get("to_column") or "").casefold(),
            ),
        }
        if (own_table.casefold(), own_name.casefold()) not in pairs:
            continue
        if (other_table.casefold(), other_name.casefold()) not in pairs:
            continue
        from_table = str(relation.get("from_table") or "")
        to_table = str(relation.get("to_table") or "")
        from_column = str(relation.get("from_column") or "")
        to_column = str(relation.get("to_column") or "")
        from_card = str(relation.get("from_cardinality") or "")
        to_card = str(relation.get("to_cardinality") or "")
        name = f"{from_column} {cardinality_text(relation)} {to_column}"
        active = "Active" if relation.get("is_active") else "Inactive"
        object_type = (
            f"{active} {from_card.capitalize()} to {to_card}"
            if from_card or to_card
            else active
        )
        relationship_key = str(
            relation.get("relationship_id")
            or relation.get("name")
            or relation.get("id")
            or ""
        )
        return _with_usage(
            base,
            usage_type="Used in relationships",
            name=name,
            object_id=int(relation.get("id") or 0),
            object_type=object_type,
            page=f"{from_table} {cardinality_text(relation)} {to_table}",
            source=dataset,
            status=(statuses or {}).get(relationship_key, "Used"),
        )
    return None


def _object_rows(
    analysis: Any,
    *,
    kind: str,
    result: Any,
    columns: Mapping[tuple[str, str], Any],
    measures: Mapping[tuple[str, str], Any],
    tables: Mapping[str, Any],
    relationships: list[Mapping[str, Any]],
    hierarchies: Mapping[tuple[str, str], Any],
    urls: Mapping[str, str],
    status_map: Mapping[tuple[str, str, str], str] | None = None,
    relationship_statuses: Mapping[str, str] | None = None,
) -> list[dict[str, Any]]:
    dataset = source_text(result)
    plain_dataset = str(getattr(result, "dataset_name", "") or dataset)
    if kind == "measure":
        item = analysis.measure
        name = str(item.measure)
        table = str(item.table)
        type_label = "Measure"
        object_id = int(getattr(item, "measure_id", 0) or 0)
        data_type = str(item.data_type or "")
        size = "0 B"
        format_string = str(item.format_string or "")
        has_error = bool(getattr(item, "has_error", False))
        display_folder = str(item.display_folder or "")
    elif kind == "hierarchy":
        item = analysis.hierarchy
        name = str(getattr(analysis, "name", "") or "")
        table = str(getattr(analysis, "table", "") or "")
        type_label = "Hierarchy"
        object_id = name
        data_type = ""
        size = "0 B"
        format_string = ""
        has_error = "N/A"
        display_folder = str(item.get("display_folder") or "")
    else:
        item = analysis.column
        name = str(item.column)
        table = str(item.table)
        type_label = _type_text(str(item.column_type))
        object_id = int(getattr(item, "column_id", 0) or 0)
        data_type = str(item.data_type or "")
        size = _size_text(getattr(item, "size_total_bytes", 0))
        format_string = str(item.format_string or "")
        has_error = bool(getattr(item, "has_error", False))
        display_folder = str(item.display_folder or "")

    base = _base_row(
        name=name,
        object_id=object_id,
        type_label=type_label,
        table=table,
        dataset=dataset,
        data_type=display_data_type(data_type),
        size=size,
        status=(status_map or {}).get(
            (kind, table.casefold(), name.casefold()),
            getattr(analysis, "status", ""),
        ),
        uses=_use_count(analysis),
        format_string=format_string,
        has_error=has_error,
        display_folder=display_folder,
    )
    rows: list[dict[str, Any]] = []
    for record in analysis.report_records or []:
        row = _record_row(
            base, record, dataset=dataset, urls=urls, fallback_name=name,
            report_source=report_source_text(result),
        )
        if row is not None:
            rows.append(row)

    if kind == "hierarchy":
        return rows or [base]

    for ref in analysis.model_refs or []:
        if not is_counted_reference(ref):
            continue
        if int(getattr(ref, "depth", 1) or 1) > 1:
            continue
        ref_kind = str(getattr(ref, "kind", "") or "")
        obj = str(getattr(ref, "object", "") or "")
        detail = str(getattr(ref, "detail", "") or "")
        if ref_kind == "relationship":
            row = _relationship_row(
                base,
                analysis,
                ref=ref,
                relationships=relationships,
                dataset=dataset,
                statuses=relationship_statuses,
            )
            if row is not None:
                rows.append(row)
            continue
        if ref_kind == "column permission":
            # Reference export template tidak menulis baris OLS pada ekspor Result.
            continue
        if ref_kind == "RLS":
            role = ""
            match = re.search(r"role '([^']+)'", detail)
            if match:
                role = match.group(1)
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in row/object level security",
                    name=role or "RLS",
                    object_type="Row level security",
                    source=plain_dataset,
                )
            )
            continue
        if ref_kind == "sort by":
            sort_table, sort_column = _split_object(obj)
            meta = _artifact_meta(columns, measures, tables, sort_table, sort_column)
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in column sorting",
                    name=sort_column or obj,
                    object_id=(meta or {}).get("id", BLANK),
                    object_type=(meta or {}).get("type", "Column"),
                    page=sort_table,
                    source=dataset,
                    data_type=(meta or {}).get("data_type", BLANK),
                    size=(meta or {}).get("size", BLANK),
                    status=(meta or {}).get("status", BLANK),
                    uses=(meta or {}).get("uses", BLANK),
                    format_string=(meta or {}).get("format_string", BLANK),
                    has_error=(meta or {}).get("has_error", BLANK),
                    display_folder=(meta or {}).get("display_folder", BLANK),
                )
            )
            continue
        if ref_kind == "hierarchy":
            ref_table, hierarchy_name = _split_object(obj)
            hierarchy = hierarchies.get(
                (ref_table.casefold(), hierarchy_name.casefold())
            )
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in hierarchy",
                    name=hierarchy_name or obj,
                    object_id=hierarchy_name or obj,
                    object_type="Hierarchy",
                    page=ref_table,
                    source=dataset,
                    size="0 B",
                    status=(
                        _status_text(hierarchy.status)
                        if hierarchy is not None
                        else "Used"
                    ),
                    uses=(
                        int(hierarchy.use_count)
                        if hierarchy is not None
                        else BLANK
                    ),
                    has_error="N/A",
                )
            )
            continue
        if ref_kind in {"key column", "default label"}:
            ref_table = _split_object(obj)[0] or table
            table_row = tables.get(ref_table.casefold())
            _used, _total, _table_uses = _table_usage(result, ref_table)
            rows.append(
                _with_usage(
                    base,
                    usage_type=(
                        "Used as key column"
                        if ref_kind == "key column"
                        else "Used as default label"
                    ),
                    name=ref_table,
                    object_id=(
                        int(getattr(table_row, "table_id", 0) or 0)
                        if table_row is not None
                        else BLANK
                    ),
                    object_type="Table",
                    source=dataset,
                    size=(
                        _size_text(getattr(table_row, "size_total_bytes", 0))
                        if table_row is not None
                        else BLANK
                    ),
                    status=_table_status(result, ref_table),
                    uses=_table_export_uses(result, ref_table),
                )
            )
            continue
        if ref_kind == "calculated table":
            calc_table = _quoted(obj.replace("calculated table ", "", 1))
            table_row = tables.get(calc_table.casefold())
            _used, _total, table_uses = _table_usage(result, calc_table)
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in calculated tables",
                    name=calc_table or obj,
                    object_id=(
                        int(getattr(table_row, "table_id", 0) or 0)
                        if table_row is not None
                        else BLANK
                    ),
                    object_type="Calculated Table",
                    source=dataset,
                    size=(
                        _size_text(getattr(table_row, "size_total_bytes", 0))
                        if table_row is not None
                        else BLANK
                    ),
                    status=_table_status(result, calc_table),
                    uses=table_uses,
                )
            )
            continue
        if ref_kind == "calculated table column":
            calc_table, _calc_column = _split_object(obj)
            table_row = tables.get(calc_table.casefold())
            _used, _total, table_uses = _table_usage(result, calc_table)
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in calculated tables",
                    name=calc_table or obj,
                    object_id=(
                        int(getattr(table_row, "table_id", 0) or 0)
                        if table_row is not None
                        else BLANK
                    ),
                    object_type="Calculated Table",
                    source=dataset,
                    size=(
                        _size_text(getattr(table_row, "size_total_bytes", 0))
                        if table_row is not None
                        else BLANK
                    ),
                    status=_table_status(result, calc_table),
                    uses=table_uses,
                )
            )
            continue
        if ref_kind == "Power Query":
            if obj.lower().startswith("query "):
                ref_table = _quoted(obj[6:].strip())
                name = "Power Query reference"
                object_type = "Reference"
            else:
                match = re.search(r"table '([^']+)'", obj)
                ref_table = match.group(1) if match else ""
                name = "Incremental refresh"
                object_type = "M expression"
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in Power Query",
                    name=name,
                    object_type=object_type,
                    page=ref_table,
                    source=plain_dataset,
                )
            )
            continue
        if ref_kind in {"field parameter", "field parameter grouping"}:
            parameter_table = _quoted(obj)
            table_row = tables.get(parameter_table.casefold())
            _used, _total, table_uses = _table_usage(result, parameter_table)
            if ref_kind == "field parameter grouping":
                owner_table, owner_name = _split_object(obj)
                meta = _artifact_meta(
                    columns, measures, tables, owner_table, owner_name
                )
                rows.append(
                    _with_usage(
                        base,
                        usage_type="Used in column grouping",
                        name=owner_name or obj,
                        object_id=(meta or {}).get("id", BLANK),
                        object_type=(meta or {}).get("type", "Field parameter"),
                        page=owner_table,
                        source=dataset,
                        data_type=(meta or {}).get("data_type", BLANK),
                        uses=(meta or {}).get("uses", BLANK),
                    )
                )
                continue
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in field parameters",
                    name=parameter_table,
                    object_id=(
                        int(getattr(table_row, "table_id", 0) or 0)
                        if table_row is not None
                        else BLANK
                    ),
                    object_type="Field param. table",
                    source=dataset,
                    uses=table_uses,
                )
            )
            continue
        if ref_kind == "calculation item":
            match = re.match(r"^calculation item '(.+)'$", obj)
            item_name = match.group(1) if match else obj
            rows.append(
                _with_usage(
                    base,
                    usage_type="Used in calculation items",
                    name=item_name,
                    object_id=getattr(ref, "source_id", 0) or BLANK,
                    object_type="Calculation item",
                    page=getattr(ref, "source_table", "") or BLANK,
                    source=dataset,
                )
            )
            continue
        # Artifact: measure, calculated column/table column, calculation item,
        # KPI, field parameter.
        artifact_table, artifact_name = _split_object(obj)
        if not artifact_name and obj:
            artifact_table = _quoted(obj)
            artifact_name = artifact_table
        meta = _artifact_meta(
            columns, measures, tables, artifact_table, artifact_name
        )
        type_label = (
            (meta or {}).get("type")
            or (
                "Field parameter"
                if ref_kind == "field parameter"
                else "Calculated Column"
                if "column" in ref_kind
                else "Measure"
            )
        )
        artifact_status = (meta or {}).get("status", BLANK)
        if meta is not None:
            lookup_kind = "measure" if meta.get("type") == "Measure" else "column"
            artifact_status = (status_map or {}).get(
                (
                    lookup_kind,
                    artifact_table.casefold(),
                    artifact_name.casefold(),
                ),
                artifact_status,
            )
        rows.append(
            _with_usage(
                base,
                usage_type="Used in artifacts",
                name=artifact_name or obj,
                object_id=(meta or {}).get("id", BLANK),
                object_type=type_label,
                page=(meta or {}).get("table", artifact_table),
                source=dataset,
                data_type=(meta or {}).get("data_type", BLANK),
                size=(meta or {}).get("size", BLANK),
                status=artifact_status,
                uses=(meta or {}).get("uses", BLANK),
                format_string=(meta or {}).get("format_string", BLANK),
                has_error=(meta or {}).get("has_error", BLANK),
                display_folder=(meta or {}).get("display_folder", BLANK),
            )
        )

    return rows or [base]


def _function_rows(
    analysis: Any,
    *,
    dataset: str,
    columns: Mapping[tuple[str, str], Any],
    measures: Mapping[tuple[str, str], Any],
    tables: Mapping[str, Any],
    functions: Mapping[str, Any],
) -> list[dict[str, Any]]:
    """Baris Result untuk satu user-defined function DAX."""
    item = analysis.function
    base = _base_row(
        name=str(item.name),
        object_id=int(getattr(item, "function_id", 0) or 0),
        type_label="User-defined function",
        table=BLANK,
        dataset=dataset,
        status=str(analysis.status or ""),
        uses=_use_count(analysis),
        has_error=None,
    )
    rows = []
    for ref in getattr(analysis, "model_refs", []) or []:
        kind = str(getattr(ref, "kind", "") or "")
        object_text = str(getattr(ref, "object", "") or "")
        ref_table, ref_name = _split_object(object_text)
        meta: dict[str, Any] | None = None
        name = ref_name or object_text
        object_type = BLANK
        if kind in {"measure", "calculated column"}:
            meta = _artifact_meta(
                columns, measures, tables, ref_table, ref_name
            )
            object_type = (
                meta["type"]
                if meta
                else ("Measure" if kind == "measure" else "Calculated Column")
            )
        elif kind == "user-defined function":
            match = re.match(r"^function\s+(.+)$", object_text, re.IGNORECASE)
            caller_name = (
                match.group(1).strip().strip("'\"") if match else object_text
            )
            caller = functions.get(caller_name.casefold())
            name = caller_name or object_text
            object_type = "User-defined function"
            if caller is not None:
                meta = {
                    "type": "User-defined function",
                    "id": int(getattr(caller.function, "function_id", 0) or 0),
                    "data_type": BLANK,
                    "size": BLANK,
                    "status": _status_text(caller.status),
                    "uses": _use_count(caller),
                    "format_string": BLANK,
                    "has_error": None,
                    "display_folder": BLANK,
                    "table": BLANK,
                }
        else:
            continue
        meta = meta or {}
        usage = _with_usage(
            base,
            usage_type="Used in artifacts",
            name=name,
            object_id=meta.get("id", BLANK),
            object_type=object_type,
            page=meta.get("table", BLANK),
            source=dataset,
            data_type=meta.get("data_type", BLANK),
            size=meta.get("size", BLANK),
            status=meta.get("status", BLANK),
            uses=meta.get("uses", BLANK),
            format_string=meta.get("format_string", BLANK),
            has_error=meta.get("has_error", BLANK),
            display_folder=meta.get("display_folder", BLANK),
        )
        rows.append(usage)
    return rows or [base]


def _report_measure_rows(
    analysis: Any, *, urls: Mapping[str, str]
) -> list[dict[str, Any]]:
    """Baris Result untuk measure level report (reportExtensions)."""
    item = analysis.measure
    name = str(getattr(item, "measure", "") or "")
    report_name = str(getattr(analysis, "report_name", "") or "")
    base = _base_row(
        name=name,
        object_id=BLANK,
        type_label="Measure",
        table="Report level measures",
        dataset=report_name,
        data_type=display_data_type(getattr(item, "data_type", "")),
        size="0 B",
        status=str(getattr(analysis, "status", "") or ""),
        uses=_use_count(analysis),
        format_string=str(getattr(item, "format_string", "") or ""),
        has_error=None,
        display_folder=str(
            getattr(item, "display_folder", "")
            or getattr(analysis, "entity", "")
            or ""
        ),
    )
    rows: list[dict[str, Any]] = []
    for record in getattr(analysis, "report_records", []) or []:
        row = _record_row(
            base,
            record,
            dataset=report_name,
            urls=urls,
            fallback_name=name,
            report_source=report_name,
        )
        if row is not None:
            rows.append(row)
    return rows or [base]


def write_result_export(result: Any, path: Path | str) -> Path:
    """Tulis satu sheet ``Result`` dengan kolom reference export template."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    status_map = effective_status_map(result)
    relationship_statuses = relationship_status_map(result)
    columns = {
        (item.column.table.casefold(), item.column.column.casefold()): item
        for item in (result.columns or [])
    }
    measures = {
        (item.measure.table.casefold(), item.measure.measure.casefold()): item
        for item in (result.measures or [])
    }
    tables = {
        table.table.casefold(): table
        for table in (getattr(result.stats, "tables", []) or [])
    }
    hierarchies = {
        (item.table.casefold(), item.name.casefold()): item
        for item in (getattr(result, "hierarchies", []) or [])
    }
    relationships = [
        item
        for item in (getattr(result, "relationships", []) or [])
        if isinstance(item, Mapping)
    ]
    functions = {
        item.function.name.casefold(): item
        for item in (getattr(result, "functions", []) or [])
    }
    urls = _report_urls(result)

    rows: list[dict[str, Any]] = []
    for analysis in result.columns or []:
        rows.extend(
            _object_rows(
                analysis,
                kind="column",
                result=result,
                columns=columns,
                measures=measures,
                tables=tables,
                relationships=relationships,
                hierarchies=hierarchies,
                urls=urls,
                status_map=status_map,
                relationship_statuses=relationship_statuses,
            )
        )
    for analysis in result.measures or []:
        rows.extend(
            _object_rows(
                analysis,
                kind="measure",
                result=result,
                columns=columns,
                measures=measures,
                tables=tables,
                relationships=relationships,
                hierarchies=hierarchies,
                urls=urls,
                status_map=status_map,
                relationship_statuses=relationship_statuses,
            )
        )
    for analysis in getattr(result, "hierarchies", []) or []:
        rows.extend(
            _object_rows(
                analysis,
                kind="hierarchy",
                result=result,
                columns=columns,
                measures=measures,
                tables=tables,
                relationships=relationships,
                hierarchies=hierarchies,
                urls=urls,
                status_map=status_map,
                relationship_statuses=relationship_statuses,
            )
        )
    for analysis in getattr(result, "functions", []) or []:
        rows.extend(
            _function_rows(
                analysis,
                dataset=str(result.dataset_name or ""),
                columns=columns,
                measures=measures,
                tables=tables,
                functions=functions,
            )
        )
    for analysis in getattr(result, "report_measures", []) or []:
        rows.extend(_report_measure_rows(analysis, urls=urls))

    rows.sort(
        key=lambda row: (
            str(row["Table"]) == "",
            str(row["Table"]).casefold(),
            str(row["Type"]).casefold(),
            str(row["Name"]).casefold(),
            str(row["Used_in_type"]).casefold(),
            str(row["Used_in_name"]).casefold(),
        )
    )
    frame = pd.DataFrame(rows, columns=RESULT_COLUMNS)
    with pd.ExcelWriter(target, engine="openpyxl") as writer:
        write_sheet(writer, frame, "Result")
    return target
