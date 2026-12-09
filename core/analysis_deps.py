"""Pembangun referensi model dan verdict hasil analisa.

Modul ini menyusun rujukan kolom/measure dari objek model (measure,
relasi, hierarchy, sort by, RLS, calculation item, KPI, langkah M),
menghitung verdict, dan menyiapkan baris M query. Tanpa I/O jaringan;
dipakai :mod:`core.usage_service` dan modul ekspor.
"""

from __future__ import annotations

import re
from collections import defaultdict
from typing import Any, Iterable, Mapping

from .model import (
    LiveModel,
    build_columns,
    build_dependencies,
    build_measures,
    build_partitions,
    build_tables,
    clean_expr,
)
from .usage_store import utc_now
from .analysis_model import (
    AnalysisResult,
    ColumnAnalysis,
    FunctionAnalysis,
    HierarchyAnalysis,
    MeasureAnalysis,
    ModelReference,
    ReportMeasureAnalysis,
)
from .analysis_common import (
    STATUS_BLOCKER,
    STATUS_UNKNOWN,
    STATUS_UNUSED,
    STATUS_USED,
    is_counted_record,
    is_counted_reference,
    report_url,
)
from .column_stats import ColumnStat, ModelStats
from .m_lineage import build_lineage
from .metadata_common import find_dax_refs, strip_dax_literals

NAMEOF_CALL = re.compile(
    r"NAMEOF\s*\(\s*"
    r"(?:'(?P<quoted>(?:[^']|'')+)'|\"(?P<double>[^\"]+)\"|(?P<bare>[^\[\](),]+?))"
    r"\s*\[\s*(?P<column>[^\]]+?)\s*\]\s*\)",
    re.IGNORECASE,
)

TABLE_DEPENDENCY_FIELDS = (
    "OBJECT_TYPE",
    "TABLE",
    "OBJECT",
    "REFERENCED_OBJECT_TYPE",
    "REFERENCED_TABLE",
    "REFERENCED_OBJECT",
)

ERROR_PARTITION_STATES = {
    "semanticerror",
    "evaluationerror",
    "dependencyerror",
    "incomplete",
}

def measure_references(
    model: LiveModel,
) -> dict[tuple[str, str], list[ModelReference]]:
    """Peta ``(tabel, measure) casefold -> referensi`` dari dependency DAX.

    Referensi ``kind="measure"`` menyimpan measure sumber di
    ``source_table``/``source_measure`` sehingga pemakaian tidak langsung
    (measure A memakai B) bisa ditelusuri.
    """
    refs: dict[tuple[str, str], list[ModelReference]] = defaultdict(list)
    seen: set[tuple[str, str, str, str]] = set()

    measures = build_measures(model)
    columns_rows, _excluded, _warnings = build_columns(model)
    tables = build_tables(model)
    table_names = [str(row["table"]) for row in tables]
    measure_keys = {
        (str(row["table"]).casefold(), str(row["measure"]).casefold())
        for row in measures
    }
    table_by_name = {
        str(row["measure"]).casefold(): str(row["table"]) for row in measures
    }

    def add(
        table: str,
        measure: str,
        kind: str,
        obj: str,
        detail: str,
        *,
        blocking: bool,
        source_table: str = "",
        source_measure: str = "",
        depth: int = 1,
    ) -> None:
        key = (str(table).casefold(), str(measure).casefold())
        if key not in measure_keys:
            return
        fingerprint = (key[0], key[1], kind, obj)
        if fingerprint in seen:
            return
        seen.add(fingerprint)
        refs[key].append(
            ModelReference(
                kind=kind,
                object=obj,
                detail=detail,
                blocking=blocking,
                source_table=source_table,
                source_measure=source_measure,
                depth=depth,
            )
        )

    for dependency in build_dependencies(measures, columns_rows, tables):
        if dependency["referenced_type"] != "Measure":
            continue
        if not dependency["resolved_in_model"]:
            continue
        origin_table = str(dependency["measure_table"])
        origin = str(dependency["measure"])
        add(
            str(dependency["referenced_table"]),
            str(dependency["referenced_object"]),
            "measure",
            f"'{origin_table}'[{origin}]",
            f"used by measure '{origin_table}'[{origin}] "
            f"(depth {dependency['depth']})",
            blocking=False,
            source_table=origin_table,
            source_measure=origin,
            depth=int(dependency.get("depth") or 1),
        )

    for row in model.raw["TMSCHEMA_CALCULATION_ITEMS"]:
        owner = f"calculation item '{row.get('Name')}'"
        _columns, measure_names = find_dax_refs(
            str(row.get("Expression") or ""), table_names
        )
        for name in measure_names:
            add(
                table_by_name.get(name.casefold(), ""),
                name,
                "calculation item",
                owner,
                owner,
                blocking=True,
            )

    for row in model.raw["TMSCHEMA_KPIS"]:
        owner = f"KPI '{row.get('Name')}'"
        for key in ("TargetExpression", "StatusExpression", "TrendExpression"):
            _columns, measure_names = find_dax_refs(
                str(row.get(key) or ""), table_names
            )
            for name in measure_names:
                add(
                    table_by_name.get(name.casefold(), ""),
                    name,
                    "KPI",
                    owner,
                    owner,
                    blocking=True,
                )

    for row in build_partitions(model):
        if str(row.get("source_type")) != "calculated":
            continue
        table_name = str(row["table"])
        source = str(row["source"])
        named = find_field_parameter_refs(source)
        if named:
            # Field parameter berisi measure: measure itu dipakai parameter.
            for ref_table, ref_column in named:
                key = (ref_table.casefold(), ref_column.casefold())
                if key not in measure_keys:
                    continue
                add(
                    ref_table,
                    ref_column,
                    "field parameter",
                    f"'{table_name}'",
                    f"field parameter '{table_name}'",
                    blocking=False,
                )
            continue
        owner = f"calculated table '{table_name}'"
        _columns, measure_names = find_dax_refs(source, table_names)
        for name in measure_names:
            add(
                table_by_name.get(name.casefold(), ""),
                name,
                "calculated table",
                owner,
                owner,
                blocking=True,
            )

    return refs


def measure_edges(
    measure_refs: dict[tuple[str, str], list[ModelReference]]
) -> dict[tuple[str, str], set[tuple[str, str]]]:
    """Graf ``measure sumber -> measure yang dipakai`` untuk pemakaian transitif."""
    edges: dict[tuple[str, str], set[tuple[str, str]]] = defaultdict(set)
    for target, items in measure_refs.items():
        for reference in items:
            if reference.kind != "measure":
                continue
            if not reference.source_table or not reference.source_measure:
                continue
            source = (
                reference.source_table.casefold(),
                reference.source_measure.casefold(),
            )
            edges[source].add(target)
    return edges


NAMEOF_CALL = re.compile(
    r"NAMEOF\s*\(\s*"
    r"(?:'(?P<quoted>(?:[^']|'')+)'|\"(?P<double>[^\"]+)\"|(?P<bare>[^\[\](),]+?))"
    r"\s*\[\s*(?P<column>[^\]]+?)\s*\]\s*\)",
    re.IGNORECASE,
)


def find_field_parameter_refs(expression: str) -> list[tuple[str, str]]:
    """Pasangan ``(tabel, kolom)`` yang dirujuk ``NAMEOF(...)``.

    Tabel field parameter disusun sebagai calculated table berisi baris
    ``("Label", NAMEOF('Tabel'[Kolom]), urutan)``; ekspresi itu bukan DAX tabel
    biasa, jadi kolom asalnya dibaca langsung dari ``NAMEOF``.
    """
    pairs: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for match in NAMEOF_CALL.finditer(str(expression or "")):
        table = match.group("quoted") or match.group("double") or match.group("bare") or ""
        table = table.replace("''", "'").strip()
        column = (match.group("column") or "").strip()
        if not table or not column:
            continue
        key = (table.casefold(), column.casefold())
        if key in seen:
            continue
        seen.add(key)
        pairs.append((table, column))
    return pairs


def model_references(model: LiveModel) -> dict[tuple[str, str], list[ModelReference]]:
    """Peta ``(tabel, kolom) casefold -> referensi model``."""
    refs: dict[tuple[str, str], list[ModelReference]] = defaultdict(list)
    seen: set[tuple[str, str, str, str]] = set()

    columns_rows, _excluded, _warnings = build_columns(model)
    measures = build_measures(model)
    tables = build_tables(model)
    table_names = [str(row["table"]) for row in tables]

    def add(
        table: Any,
        column: Any,
        kind: str,
        obj: str,
        detail: str,
        *,
        blocking: bool = True,
        depth: int = 1,
        source_table: str = "",
        source_id: int = 0,
    ) -> None:
        table_name = str(table or "")
        column_name = str(column or "")
        if not table_name or not column_name:
            return
        key = (table_name.casefold(), column_name.casefold(), kind, obj)
        if key in seen:
            return
        seen.add(key)
        refs[(key[0], key[1])].append(
            ModelReference(
                kind=kind,
                object=obj,
                detail=detail,
                blocking=blocking,
                source_table=source_table,
                depth=depth,
                source_id=source_id,
            )
        )

    for dependency in build_dependencies(measures, columns_rows, tables):
        if dependency["referenced_type"] != "Column":
            continue
        if not dependency["resolved_in_model"]:
            continue
        measure = str(dependency["measure"])
        measure_table = str(dependency["measure_table"])
        add(
            dependency["referenced_table"],
            dependency["referenced_object"],
            "measure",
            f"'{measure_table}'[{measure}]",
            f"measure '{measure_table}'[{measure}] "
            f"(depth {dependency['depth']})",
            blocking=False,
            depth=int(dependency.get("depth") or 1),
        )

    model_columns = {
        (table.casefold(), name.casefold())
        for table, name in model.column_name.values()
    }
    for row in columns_rows:
        if not row.get("is_calculated"):
            continue
        owner = f"'{row['table']}'[{row['column']}]"
        found, unqualified = find_dax_refs(str(row["expression"]), table_names)
        own_table = str(row["table"])
        for name in unqualified:
            # Di calculated column, [X] tanpa nama tabel menunjuk kolom X
            # pada tabel yang sama.
            if (own_table.casefold(), name.casefold()) in model_columns:
                found.append((own_table, name))
        for table, column in found:
            add(
                table,
                column,
                "calculated column",
                owner,
                f"calculated column {owner}",
            )

    for row in build_partitions(model):
        if str(row.get("source_type")) != "calculated":
            continue
        table_name = str(row.get("table") or "")
        source = str(row.get("source") or "")
        named = find_field_parameter_refs(source)
        if named:
            # Field parameter: kolom asal dipakai parameter, bukan tabel
            # calculated biasa. Jangan dicatat ganda.
            for ref_table, ref_column in named:
                if (ref_table.casefold(), ref_column.casefold()) not in model_columns:
                    continue
                add(
                    ref_table,
                    ref_column,
                    "field parameter",
                    f"'{table_name}'",
                    f"field parameter '{table_name}'",
                )
            # Reference export template juga menandai kolom tabel parameter itu sendiri
            # (Parameter/Parameter Fields/Parameter Order) sebagai pemakaian.
            for col_table, col_name in model.column_name.values():
                if col_table != table_name:
                    continue
                if (col_table.casefold(), col_name.casefold()) not in model_columns:
                    continue
                add(
                    col_table,
                    col_name,
                    "field parameter",
                    f"'{table_name}'",
                    f"field parameter '{table_name}'",
                )
            continue
        owner = f"calculated table '{table_name}'"
        for table, column in find_dax_refs(source, table_names)[0]:
            add(table, column, "calculated table", owner, owner)

    parameter_columns: dict[str, dict[str, str]] = defaultdict(dict)
    for row in columns_rows:
        if str(row.get("column_type") or "") != "Field parameter":
            continue
        table = str(row.get("table") or "")
        column = str(row.get("column") or "")
        if table and column:
            parameter_columns[table.casefold()][column.casefold()] = column
    for table_key, columns in parameter_columns.items():
        fields = columns.get("parameter fields")
        parameter = columns.get("parameter")
        if not fields or not parameter:
            continue
        table_name = next(
            (
                str(row.get("table") or "")
                for row in columns_rows
                if str(row.get("table") or "").casefold() == table_key
            ),
            table_key,
        )
        add(
            table_name,
            fields,
            "field parameter grouping",
            f"'{table_name}'[{parameter}]",
            f"column grouping '{table_name}'[{parameter}]",
        )

    for row in model.raw["TMSCHEMA_RELATIONSHIPS"]:
        from_table, from_column = model.column_name.get(
            int(row["FromColumnID"]), ("", "")
        )
        to_table, to_column = model.column_name.get(int(row["ToColumnID"]), ("", ""))
        if from_table and from_column and to_table and to_column:
            add(
                from_table,
                from_column,
                "relationship",
                f"'{to_table}'[{to_column}]",
                f"relationship to '{to_table}'[{to_column}]",
            )
            add(
                to_table,
                to_column,
                "relationship",
                f"'{from_table}'[{from_column}]",
                f"relationship to '{from_table}'[{from_column}]",
            )

    for column_id, column in model.column_by_id.items():
        if not column.get("IsDefaultLabel"):
            continue
        table, name = model.column_name.get(column_id, ("", ""))
        if not table or not name:
            continue
        if (table.casefold(), name.casefold()) not in model_columns:
            continue
        add(
            table,
            name,
            "default label",
            f"'{table}'[{name}]",
            f"default label for table '{table}'",
            blocking=False,
        )

    for column_id, column in model.column_by_id.items():
        if not column.get("IsKey"):
            continue
        table, name = model.column_name.get(column_id, ("", ""))
        if not table or not name:
            continue
        if (table.casefold(), name.casefold()) not in model_columns:
            continue
        add(
            table,
            name,
            "key column",
            f"'{table}'[{name}]",
            f"key column of table '{table}'",
        )

    for column_id, column in model.column_by_id.items():
        sort_id = column.get("SortByColumnID")
        if sort_id is None:
            continue
        table, name = model.column_name.get(int(sort_id), ("", ""))
        owner_table, owner_name = model.column_name.get(column_id, ("", ""))
        add(
            table,
            name,
            "sort by",
            f"'{owner_table}'[{owner_name}]",
            f"mengurutkan '{owner_table}'[{owner_name}]",
        )

    for row in model.raw["TMSCHEMA_LEVELS"]:
        table, name = model.column_name.get(int(row["ColumnID"]), ("", ""))
        hierarchy = model.hierarchy_by_id.get(int(row["HierarchyID"]), {})
        owner = f"'{table}'[{hierarchy.get('Name')}]"
        add(
            table,
            name,
            "hierarchy",
            owner,
            f"level '{row.get('Name')}' di hierarchy {owner}",
        )

    for row in model.raw["TMSCHEMA_TABLE_PERMISSIONS"]:
        table = model.table_name.get(int(row["TableID"]), "")
        role = model.role_by_id.get(int(row["RoleID"]), {})
        role_name = str(role.get("Name") or "")
        filter_text = str(row.get("FilterExpression") or "")
        for ref_table, ref_column in find_dax_refs(filter_text, table_names)[0]:
            add(
                ref_table,
                ref_column,
                "RLS",
                f"role '{role_name}'",
                f"RLS filter for role '{role_name}' on table '{table}'",
            )
        # Kolom tanpa kualifikasi tabel (mis. [Email] = USERPRINCIPALNAME())
        # berlaku pada tabel permission itu sendiri.
        for match in re.finditer(r"\[([^\]]+)\]", filter_text):
            name = match.group(1).strip()
            if (table.casefold(), name.casefold()) not in model_columns:
                continue
            add(
                table,
                name,
                "RLS",
                f"role '{role_name}'",
                f"RLS filter for role '{role_name}' on table '{table}'",
            )

    for row in model.raw["TMSCHEMA_COLUMN_PERMISSIONS"]:
        table, name = model.column_name.get(int(row["ColumnID"]), ("", ""))
        add(
            table,
            name,
            "column permission",
            "OLS",
            f"column permission (OLS) '{table}'[{name}]",
        )

    for row in model.raw["TMSCHEMA_CALCULATION_ITEMS"]:
        owner = f"calculation item '{row.get('Name')}'"
        group = model.calc_group_by_id.get(int(row["CalculationGroupID"]), {})
        group_table = model.table_name.get(int(group.get("TableID") or 0), "")
        for table, column in find_dax_refs(
            str(row.get("Expression") or ""), table_names
        )[0]:
            add(
                table,
                column,
                "calculation item",
                owner,
                owner,
                source_table=group_table,
                source_id=int(row.get("ID") or 0),
            )

    for row in model.raw["TMSCHEMA_KPIS"]:
        owner = f"KPI '{row.get('Name')}'"
        for key in ("TargetExpression", "StatusExpression", "TrendExpression"):
            for table, column in find_dax_refs(
                str(row.get(key) or ""), table_names
            )[0]:
                add(table, column, "KPI", owner, owner)

    for column_id, column in model.column_by_id.items():
        if int(column.get("Type") or 0) != 4:
            continue
        origin = column.get("ColumnOriginID")
        if origin is None:
            continue
        table, name = model.column_name.get(int(origin), ("", ""))
        owner_table, owner_name = model.column_name.get(column_id, ("", ""))
        add(
            table,
            name,
            "calculated table column",
            f"'{owner_table}'[{owner_name}]",
            f"column of calculated table '{owner_table}'[{owner_name}]",
        )

    columns_by_table: dict[str, set[str]] = defaultdict(set)
    for row in columns_rows:
        columns_by_table[str(row["table"])].add(str(row["column"]).casefold())
    for row in model.raw["TMSCHEMA_PARTITIONS"]:
        source = clean_expr(row.get("QueryDefinition"))
        if not source:
            continue
        table = model.table_name.get(int(row["TableID"]), "")
        names = columns_by_table.get(table, set())
        if not names:
            continue
        for match in re.finditer(r"\[([^\[\]]+)\]", strip_dax_literals(source)):
            name = match.group(1).strip()
            if name.casefold() not in names:
                continue
            add(
                table,
                name,
                "langkah M",
                f"query '{table}'",
                f"Power Query step for table '{table}' (indicative)",
                blocking=False,
            )

    # Referensi Power Query yang benar-benar dipakai objek lain:
    # 1) query yang menyalin tabel lain (passthrough) memakai semua kolomnya,
    # 2) incremental refresh memakai kolom tanggal pada RangeStart/RangeEnd.
    query_by_table: dict[str, str] = {}
    for row in model.raw["TMSCHEMA_PARTITIONS"]:
        table = model.table_name.get(int(row["TableID"]), "")
        source = clean_expr(row.get("QueryDefinition"))
        if table and source and table not in query_by_table:
            query_by_table[table] = source
    table_by_query = {name.casefold(): name for name in query_by_table}
    column_names_by_table: dict[str, dict[str, str]] = defaultdict(dict)
    for row in columns_rows:
        table = str(row["table"])
        name = str(row["column"])
        if table and name:
            column_names_by_table[table][name.casefold()] = name

    passthrough = re.compile(
        r'^let Source = (?:#"(?P<quoted>[^"]+)"|(?P<bare>[A-Za-z_][A-Za-z0-9_]*)) '
        r"in Source$",
        re.IGNORECASE,
    )
    for table, source in query_by_table.items():
        match = passthrough.match(" ".join(source.split()))
        if not match:
            continue
        target = (match.group("quoted") or match.group("bare") or "").strip()
        target_table = table_by_query.get(target.casefold())
        if not target_table or target_table == table:
            continue
        for name in column_names_by_table.get(target_table, {}).values():
            add(
                target_table,
                name,
                "Power Query",
                f"query '{table}'",
                f"Power Query reference to table '{table}'",
                blocking=False,
            )

    for row in model.raw["TMSCHEMA_REFRESH_POLICIES"]:
        table = model.table_name.get(int(row["TableID"]), "")
        source = clean_expr(row.get("SourceExpression"))
        if not table or not source:
            continue
        filtered = {
            match.group(1).strip()
            for match in re.finditer(
                r"\[([^\]]+)\]\s*(?:>=|<=|>|<|=)\s*Range(?:Start|End)\b",
                strip_dax_literals(source),
            )
        }
        if not filtered:
            continue
        lineage = build_lineage(source)
        for source_column in filtered:
            final = next(
                (
                    name
                    for name, column in lineage.columns.items()
                    if str(getattr(column, "source_column", "")).casefold()
                    == source_column.casefold()
                ),
                "",
            )
            if not final:
                continue
            add(
                table,
                final,
                "Power Query",
                f"incremental refresh table '{table}'",
                f"incremental refresh column '{final}'",
                blocking=False,
            )

    # Calculated table columns (Type 4) duplicate the calculated table itself.
    # The reference export template counts the calculated table once; keep the column ref only
    # when the owning table expression did not already reference the source.
    calculated_tables: dict[tuple[str, str], set[str]] = defaultdict(set)
    for key, items in refs.items():
        for ref in items:
            if ref.kind != "calculated table":
                continue
            match = re.match(r"^calculated table '(.+)'$", str(ref.object or ""))
            if match:
                calculated_tables[key].add(
                    match.group(1).replace("''", "'").casefold()
                )
    for key, owners in calculated_tables.items():
        refs[key] = [
            ref
            for ref in refs.get(key, [])
            if not (
                ref.kind == "calculated table column"
                and _object_table(ref.object).casefold() in owners
            )
        ]

    return refs


def _object_table(text: Any) -> str:
    """Nama tabel dari objek ``'Tabel'[Kolom]``."""
    value = str(text or "").strip()
    match = re.match(r"^'((?:[^']|'')+)'\s*\[([^\]]+)\]$", value)
    if not match:
        match = re.match(r"^([^\[\]]+?)\s*\[([^\]]+)\]$", value)
    return match.group(1).replace("''", "'") if match else ""


def verdict(
    column: ColumnStat,
    model_refs: list[ModelReference],
    records: list[dict[str, Any]],
    *,
    coverage_complete: bool,
) -> tuple[str, str]:
    """Tentukan status satu kolom beserta alasannya (konservatif)."""
    model_refs = [ref for ref in model_refs if is_counted_reference(ref)]
    blocking = [ref for ref in model_refs if ref.blocking]
    if blocking:
        kinds = sorted({ref.kind for ref in blocking})
        return (
            STATUS_BLOCKER,
            "Used by model objects: " + ", ".join(kinds) + ".",
        )
    if records:
        reports = len({str(row.get("report_id") or "") for row in records})
        return (
            STATUS_USED,
            f"Used at {len(records)} points across {reports} report(s).",
        )
    if model_refs:
        kinds = sorted({ref.kind for ref in model_refs})
        return (
            STATUS_USED,
            "Used by measures/model: " + ", ".join(kinds) + ".",
        )
    if not coverage_complete:
        return (
            STATUS_UNKNOWN,
            "No references yet, but report coverage is incomplete.",
        )
    return (STATUS_UNUSED, "No references in reports or the model.")


def measure_verdict(
    refs: list[ModelReference],
    records: list[dict[str, Any]],
    *,
    coverage_complete: bool,
    indirect: bool,
) -> tuple[str, str]:
    """Verdict measure (konservatif, mengikuti aturan kolom)."""
    blocking = [ref for ref in refs if ref.blocking]
    if blocking:
        kinds = sorted({ref.kind for ref in blocking})
        return (
            STATUS_BLOCKER,
            "Referenced by model objects: " + ", ".join(kinds) + ".",
        )
    if records:
        reports = len({str(row.get("report_id") or "") for row in records})
        return (
            STATUS_USED,
            f"Used at {len(records)} points across {reports} report(s).",
        )
    if indirect:
        sources = sorted(
            {
                f"'{ref.source_table}'[{ref.source_measure}]"
                for ref in refs
                if ref.kind == "measure" and ref.source_measure
            }
        )
        suffix = f" ({', '.join(sources[:3])})" if sources else ""
        return (
            STATUS_USED,
            "Used indirectly by measures used in reports" + suffix + ".",
        )
    if refs:
        if not coverage_complete:
            return (
                STATUS_UNKNOWN,
                "Only referenced by other measures; report coverage is incomplete.",
            )
        return (
            STATUS_UNUSED,
            "Only referenced by other unused measures.",
        )
    if not coverage_complete:
        return (
            STATUS_UNKNOWN,
            "No references yet, but report coverage is incomplete.",
        )
    return (STATUS_UNUSED, "No references in reports or the model.")


def _measure_usage_key(
    row: dict[str, Any],
    keys: set[tuple[str, str]],
    by_name: dict[str, tuple[str, str]],
    column_keys: set[tuple[str, str]] | None = None,
) -> tuple[str, str] | None:
    """Cocokkan baris usage ke measure; fallback untuk Field/Arithmetic legacy."""
    table = str(row.get("table_name") or "").casefold()
    name = str(row.get("field_name") or "").casefold()
    kind = str(row.get("field_kind") or "")
    columns = column_keys or set()
    in_measures = (table, name) in keys
    in_columns = (table, name) in columns
    if in_measures and (kind == "Measure" or not in_columns):
        return (table, name)
    if in_columns:
        # Baris ini menunjuk kolom model; jangan dipinjamkan ke measure
        # lain yang kebetulan namanya sama.
        return None
    if name in by_name:
        return by_name[name]
    if kind == "Arithmetic":
        text = f"{table} {name}"
        for candidate in sorted(by_name, key=len, reverse=True):
            if candidate and re.search(
                rf"(?<![0-9a-z_]){re.escape(candidate)}(?![0-9a-z_])",
                text,
            ):
                return by_name[candidate]
    return None


def _build_measure_analyses(
    *,
    stats: ModelStats,
    usage_rows: Iterable[dict[str, Any]],
    measure_refs: dict[tuple[str, str], list[ModelReference]],
    coverage_complete: bool,
) -> list[MeasureAnalysis]:
    """Susun baris measure + pemakaian langsung/tidak langsung."""
    if not stats.measures:
        return []
    keys = {measure.key for measure in stats.measures}
    column_keys = {column.key for column in stats.columns}
    by_name: dict[str, tuple[str, str]] = {}
    duplicate_names: set[str] = set()
    for measure in stats.measures:
        name = measure.measure.casefold()
        if name in by_name:
            duplicate_names.add(name)
        else:
            by_name[name] = measure.key
    for name in duplicate_names:
        # Nama measure yang sama di beberapa tabel tidak boleh ditebak.
        by_name.pop(name, None)
    direct: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in usage_rows:
        if str(row.get("field_kind") or "") not in {
            "Measure",
            "Field",
            "Arithmetic",
        }:
            continue
        key = _measure_usage_key(row, keys, by_name, column_keys)
        if key is None:
            continue
        direct[key].append(
            {
                **row,
                "report_url": report_url(
                    str(row.get("report_workspace") or ""),
                    str(row.get("report_id") or ""),
                ),
            }
        )

    # Satu visual dihitung sekali per jenis pemakaian, termasuk bila muncul
    # sebagai Measure dan Arithmetic (implicit aggregation) pada visual sama.
    for key, rows in list(direct.items()):
        seen_visual: set[tuple[Any, Any, Any, Any]] = set()
        unique: list[dict[str, Any]] = []
        for row in rows:
            visual_key = (
                row.get("report_id"),
                row.get("page_id"),
                row.get("visual_id"),
                row.get("usage_kind"),
            )
            if row.get("usage_kind") == "format":
                visual_key += (row.get("detail"),)
            if visual_key in seen_visual:
                continue
            seen_visual.add(visual_key)
            unique.append(row)
        direct[key] = unique

    edges = measure_edges(measure_refs)
    used = set(direct)
    indirect: set[tuple[str, str]] = set()
    frontier = list(used)
    while frontier:
        current = frontier.pop()
        for target in edges.get(current, set()):
            if target in used:
                continue
            used.add(target)
            indirect.add(target)
            frontier.append(target)

    analyses: list[MeasureAnalysis] = []
    for measure in stats.measures:
        refs = measure_refs.get(measure.key, [])
        records = direct.get(measure.key, [])
        transitive = measure.key in indirect and not records
        status, reason = measure_verdict(
            refs,
            records,
            coverage_complete=coverage_complete,
            indirect=transitive,
        )
        analyses.append(
            MeasureAnalysis(
                measure=measure,
                status=status,
                reason=reason,
                model_refs=list(refs),
                report_records=list(records),
                indirect=transitive,
            )
        )
    analyses.sort(
        key=lambda item: (
            item.status != STATUS_UNUSED,
            item.measure.table.casefold(),
            item.measure.measure.casefold(),
        )
    )
    return analyses


def build_function_analyses(stats: ModelStats) -> list[FunctionAnalysis]:
    """Susun status user-defined function dari pemanggilnya di model.

    Pemanggil dibaca dari ekspresi measure, calculated column, dan fungsi lain.
    Isi fungsi (kolom/measure yang dipakai di dalam badan fungsi) belum
    dihitung sebagai pemakaian objek lain.
    """
    if not stats.functions:
        return []
    patterns = {
        function.key: (function, _function_call_pattern(function.name))
        for function in stats.functions
    }
    refs: dict[str, list[ModelReference]] = defaultdict(list)
    seen: set[tuple[str, str, str]] = set()

    def add(key: str, kind: str, obj: str, detail: str) -> None:
        token = (key, kind, obj)
        if token in seen:
            return
        seen.add(token)
        refs[key].append(
            ModelReference(kind=kind, object=obj, detail=detail, blocking=False)
        )

    for measure in stats.measures:
        code = strip_dax_literals(measure.expression)
        for key, (_function, pattern) in patterns.items():
            if pattern.search(code):
                owner = f"'{measure.table}'[{measure.measure}]"
                add(key, "measure", owner, f"measure {owner}")
    for column in stats.columns:
        if not column.is_calculated:
            continue
        code = strip_dax_literals(column.expression)
        for key, (_function, pattern) in patterns.items():
            if pattern.search(code):
                owner = f"'{column.table}'[{column.column}]"
                add(key, "calculated column", owner, f"calculated column {owner}")
    for function in stats.functions:
        code = strip_dax_literals(function.expression)
        for key, (_target, pattern) in patterns.items():
            if key == function.key:
                continue
            if pattern.search(code):
                owner = f"function '{function.name}'"
                add(key, "user-defined function", owner, owner)

    analyses: list[FunctionAnalysis] = []
    for function in stats.functions:
        items = refs.get(function.key, [])
        if items:
            kinds = sorted({ref.kind for ref in items})
            status = STATUS_USED
            reason = "Used by model objects: " + ", ".join(kinds) + "."
        else:
            status = STATUS_UNUSED
            reason = "No references in the model."
        analyses.append(
            FunctionAnalysis(
                function=function,
                status=status,
                reason=reason,
                model_refs=items,
            )
        )
    analyses.sort(
        key=lambda item: (
            item.status != STATUS_UNUSED,
            item.function.name.casefold(),
        )
    )
    return analyses


def _function_call_pattern(name: str) -> re.Pattern[str]:
    """Pola panggilan ``Nama(...)``; nama boleh dikutip untuk nama berspasi."""
    quoted = re.escape(name)
    return re.compile(
        rf"(?<![A-Za-z0-9_.])(?:'{quoted}'|{quoted})\s*\(",
        re.IGNORECASE,
    )


def build_hierarchy_analyses(
    rows: Iterable[dict[str, Any]],
    hierarchies: Iterable[Mapping[str, Any]],
    *,
    coverage_complete: bool,
) -> list[HierarchyAnalysis]:
    """Pemakaian level hierarchy eksplisit per objek hierarchy."""
    grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        if str(row.get("field_kind") or "") != "HierarchyLevel":
            continue
        table = str(row.get("table_name") or "")
        field = str(row.get("field_name") or "")
        hierarchy_name, _, level = field.rpartition(".")
        if not hierarchy_name:
            continue
        grouped[(table.casefold(), hierarchy_name.casefold())].append(
            {**row, "hierarchy_name": hierarchy_name, "level": level}
        )
    out: list[HierarchyAnalysis] = []
    for definition in hierarchies:
        table = str(definition.get("table") or "")
        name = str(definition.get("hierarchy") or "")
        records = grouped.get((table.casefold(), name.casefold()), [])
        seen: set[tuple[Any, Any, Any, Any]] = set()
        unique: list[dict[str, Any]] = []
        for row in records:
            key = (
                row.get("report_id"),
                row.get("page_id"),
                row.get("visual_id"),
                row.get("usage_kind"),
            )
            if str(row.get("usage_kind") or "").startswith("filter"):
                key += (row.get("detail"),)
            if key in seen:
                continue
            seen.add(key)
            unique.append(
                {
                    **row,
                    "report_url": report_url(
                        str(row.get("report_workspace") or ""),
                        str(row.get("report_id") or ""),
                    ),
                }
            )
        if any(is_counted_record(row) for row in unique):
            status = STATUS_USED
            reason = f"Used at {len(unique)} points in reports."
        elif coverage_complete:
            status = STATUS_UNUSED
            reason = "No hierarchy level usage in reports."
        else:
            status = STATUS_UNKNOWN
            reason = "Report coverage is incomplete."
        out.append(
            HierarchyAnalysis(
                hierarchy=dict(definition),
                status=status,
                reason=reason,
                report_records=unique,
            )
        )
    return out


TABLE_DEPENDENCY_FIELDS = (
    "OBJECT_TYPE",
    "TABLE",
    "OBJECT",
    "REFERENCED_OBJECT_TYPE",
    "REFERENCED_TABLE",
    "REFERENCED_OBJECT",
)


def trim_table_dependencies(
    rows: Iterable[Mapping[str, Any]] | None,
) -> list[dict[str, str]]:
    """Simpan hanya kolom dependency yang dipakai tab Tables.

    ``DISCOVER_CALC_DEPENDENCY`` membawa ekspresi/query panjang di setiap baris;
    menyalin seluruh baris ke snapshot membuat ``model_json`` membengkak tanpa
    menambah informasi yang dipakai.
    """
    trimmed: list[dict[str, str]] = []
    for row in rows or []:
        if not isinstance(row, Mapping):
            continue
        trimmed.append(
            {
                field: str(row.get(field) or "")
                for field in TABLE_DEPENDENCY_FIELDS
            }
        )
    return trimmed


def _dedupe_usage(rows: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Satu visual dihitung sekali per jenis pemakaian (format per properti)."""
    seen: set[tuple[Any, ...]] = set()
    unique: list[dict[str, Any]] = []
    for row in rows:
        key: tuple[Any, ...] = (
            row.get("report_id"),
            row.get("page_id"),
            row.get("visual_id"),
            row.get("usage_kind"),
        )
        if row.get("usage_kind") == "format":
            key += (row.get("detail"),)
        if key in seen:
            continue
        seen.add(key)
        unique.append(row)
    return unique


def _report_measure_analyses(
    definitions: Iterable[Mapping[str, Any]],
    usage_rows: Iterable[dict[str, Any]],
    *,
    stats: ModelStats,
) -> tuple[
    list[ReportMeasureAnalysis],
    dict[tuple[str, str], list[ModelReference]],
    dict[tuple[str, str], list[ModelReference]],
]:
    """Susun measure level report + atribusi referensinya ke objek model."""
    items = [dict(row) for row in definitions if isinstance(row, Mapping)]
    if not items:
        return [], {}, {}
    rows = [row for row in usage_rows if bool(row.get("is_report_measure"))]
    column_keys = {column.key for column in stats.columns}
    measure_keys = {measure.key for measure in stats.measures}
    column_names = {
        column.key: (column.table, column.column) for column in stats.columns
    }
    measure_names = {
        measure.key: (measure.table, measure.measure)
        for measure in stats.measures
    }
    by_name: dict[str, tuple[str, str]] = {}
    duplicates: set[str] = set()
    for measure in stats.measures:
        key = measure.measure.casefold()
        if key in by_name:
            duplicates.add(key)
        else:
            by_name[key] = measure.key
    for key in duplicates:
        by_name.pop(key, None)
    table_names = [table.table for table in stats.tables]
    grouped: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[
            (
                str(row.get("report_id") or "").casefold(),
                str(row.get("table_name") or "").casefold(),
                str(row.get("field_name") or "").casefold(),
            )
        ].append(row)
    column_refs: dict[tuple[str, str], list[ModelReference]] = defaultdict(list)
    measure_refs: dict[tuple[str, str], list[ModelReference]] = defaultdict(list)
    analyses: list[ReportMeasureAnalysis] = []
    for item in items:
        report_id = str(item.get("report_id") or "")
        report_name = str(item.get("report_name") or "")
        name = str(item.get("measure_name") or item.get("name") or "")
        entity = str(item.get("entity") or "")
        if not name:
            continue
        records = _dedupe_usage(
            grouped.get(
                (report_id.casefold(), entity.casefold(), name.casefold()), []
            )
        )
        counted = [row for row in records if is_counted_record(row)]
        status = STATUS_USED if counted else STATUS_UNUSED
        if counted:
            reason = f"Used at {len(counted)} points in this report."
        else:
            reason = "Not used in this report."
        expression = str(item.get("expression") or "")
        dependency_refs: list[ModelReference] = []
        if expression:
            referenced_columns, referenced_measures = find_dax_refs(
                expression, table_names
            )
            emitted: set[tuple[str, str]] = set()

            def add_ref(
                target: dict[tuple[str, str], list[ModelReference]],
                key: tuple[str, str],
                ref_kind: str,
                table: str,
                column: str,
            ) -> None:
                if key in emitted:
                    return
                emitted.add(key)
                target[key].append(
                    ModelReference(
                        kind="report measure",
                        object=f"'{report_name}'[{name}]",
                        detail=f"report-level measure on '{entity}'",
                        blocking=True,
                        source_table="Report level measures",
                        source_measure=name,
                    )
                )
                dependency_refs.append(
                    ModelReference(
                        kind=ref_kind,
                        object=f"'{table}'[{column}]",
                        detail="report-level measure dependency",
                        blocking=False,
                    )
                )

            for table, column in referenced_columns:
                key = (table.casefold(), column.casefold())
                if key in column_keys:
                    add_ref(column_refs, key, "column", *column_names[key])
                elif key in measure_keys:
                    add_ref(measure_refs, key, "measure", *measure_names[key])
            for measure_name in referenced_measures:
                key = by_name.get(measure_name.casefold())
                if key:
                    add_ref(measure_refs, key, "measure", *measure_names[key])
        analyses.append(
            ReportMeasureAnalysis(
                name=name,
                entity=entity,
                report_id=report_id,
                report_name=report_name,
                workspace_id=str(item.get("workspace_id") or ""),
                expression=expression,
                data_type=str(item.get("data_type") or ""),
                format_string=str(item.get("format_string") or ""),
                display_folder=str(item.get("display_folder") or ""),
                description=str(item.get("description") or ""),
                is_hidden=bool(item.get("is_hidden")),
                status=status,
                reason=reason,
                report_records=records,
                dependencies=dependency_refs,
            )
        )
    analyses.sort(
        key=lambda item: (
            item.status != STATUS_UNUSED,
            item.report_name.casefold(),
            item.entity.casefold(),
            item.name.casefold(),
        )
    )
    return analyses, column_refs, measure_refs


def build_analysis(
    *,
    stats: ModelStats,
    usage_rows: Iterable[dict[str, Any]],
    model_refs: dict[tuple[str, str], list[ModelReference]],
    reports: list[dict[str, Any]],
    dataset_id: str,
    dataset_name: str,
    workspace_id: str,
    workspace_name: str,
    method: str,
    report_total: int,
    report_scanned: int,
    report_skipped: int,
    report_failed: int,
    coverage_complete: bool,
    coverage: str,
    report_personal: int = 0,
    report_inaccessible: int = 0,
    report_app: int = 0,
    unresolved: list[dict[str, Any]] | None = None,
    measure_refs: dict[tuple[str, str], list[ModelReference]] | None = None,
    messages: list[str] | None = None,
    analyzed_at: str | None = None,
    relationships: list[dict[str, Any]] | None = None,
    m_queries: list[dict[str, Any]] | None = None,
    roles: list[dict[str, Any]] | None = None,
    table_dependencies: Iterable[Mapping[str, Any]] | None = None,
    report_pages: dict[str, list[dict[str, Any]]] | None = None,
    report_measures: Iterable[Mapping[str, Any]] = (),
    hierarchies: Iterable[Mapping[str, Any]] = (),
    reports_included: bool = True,
    source_label: str = "",
    source_file: str = "",
) -> AnalysisResult:
    """Gabungkan ukuran kolom, measure, pemakaian report, dan referensi model."""
    rows = list(usage_rows)
    local_analyses, local_columns, local_measures = _report_measure_analyses(
        report_measures, rows, stats=stats
    )
    refs_by_column: dict[tuple[str, str], list[ModelReference]] = {
        key: list(value) for key, value in (model_refs or {}).items()
    }
    for key, items in local_columns.items():
        refs_by_column.setdefault(key, []).extend(items)
    refs_by_measure: dict[tuple[str, str], list[ModelReference]] = {
        key: list(value) for key, value in (measure_refs or {}).items()
    }
    for key, items in local_measures.items():
        refs_by_measure.setdefault(key, []).extend(items)

    grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        if str(row.get("field_kind") or "") in {"Measure", "HierarchyLevel"}:
            continue
        key = (
            str(row.get("table_name") or "").casefold(),
            str(row.get("field_name") or "").casefold(),
        )
        grouped[key].append(row)

    measures = _build_measure_analyses(
        stats=stats,
        usage_rows=rows,
        measure_refs=refs_by_measure,
        coverage_complete=coverage_complete,
    )

    columns: list[ColumnAnalysis] = []
    for column in stats.columns:
        refs = refs_by_column.get(column.key, [])
        records = [
            {
                **row,
                "report_url": report_url(
                    str(row.get("report_workspace") or ""),
                    str(row.get("report_id") or ""),
                ),
            }
            for row in grouped.get(column.key, [])
        ]
        status, reason = verdict(
            column, refs, records, coverage_complete=coverage_complete
        )
        columns.append(
            ColumnAnalysis(
                column=column,
                status=status,
                reason=reason,
                model_refs=list(refs),
                report_records=list(records),
            )
        )
    columns.sort(
        key=lambda item: (
            item.status != STATUS_UNUSED,
            -item.size_bytes,
            item.column.table.casefold(),
            item.column.column.casefold(),
        )
    )
    hierarchy_analyses = build_hierarchy_analyses(
        rows,
        hierarchies,
        coverage_complete=coverage_complete,
    )
    function_analyses = build_function_analyses(stats)
    return AnalysisResult(
        dataset_id=dataset_id,
        dataset_name=dataset_name,
        workspace_id=workspace_id,
        workspace_name=workspace_name,
        analyzed_at=analyzed_at or utc_now(),
        stats=stats,
        columns=columns,
        reports=reports,
        report_total=report_total,
        report_scanned=report_scanned,
        report_skipped=report_skipped,
        report_failed=report_failed,
        method=method,
        coverage=coverage,
        coverage_complete=coverage_complete,
        report_personal=report_personal,
        report_inaccessible=report_inaccessible,
        report_app=report_app,
        unresolved=list(unresolved or []),
        measures=measures,
        report_measures=local_analyses,
        hierarchies=hierarchy_analyses,
        functions=function_analyses,
        messages=list(messages or []),
        relationships=list(relationships or []),
        m_queries=list(m_queries or []),
        roles=list(roles or []),
        table_dependencies=trim_table_dependencies(table_dependencies),
        report_pages=dict(report_pages or {}),
        reports_included=reports_included,
        source_label=source_label,
        source_file=source_file,
    )


ERROR_PARTITION_STATES = {
    "semanticerror",
    "evaluationerror",
    "dependencyerror",
    "incomplete",
}


def _parameter_expression(row: Mapping[str, Any]) -> str:
    """Rekonstruksi ekspresi M parameter lengkap dengan suffix ``meta``."""
    expression = str(row.get("expression") or "").strip()
    if not expression:
        return ""
    parts = ["IsParameterQuery=true"]
    data_type = str(row.get("data_type") or "").strip()
    if data_type:
        parts.append(f'Type="{data_type}"')
    required = "true" if bool(row.get("is_required")) else "false"
    parts.append(f"IsParameterQueryRequired={required}")
    return f"{expression} meta [{', '.join(parts)}]"


def m_query_rows(
    partitions: Iterable[dict[str, Any]],
    expressions: Iterable[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Susun baris tab M queries dari partisi + shared expression.

    Satu baris per M partisi (QueryDefinition) dan satu baris tambahan per
    tabel untuk ekspresi refresh policy (``SourceExpression``), mengikuti
    reference export template: tabel incremental dapat muncul dua kali walau
    teks ekspresinya sama. Calculated/calculation group tidak ditampilkan.
    """
    grouped: dict[str, dict[str, Any]] = {}
    for row in partitions:
        table = str(row.get("table") or "")
        if not table:
            continue
        # Partisi calculated/calculation group berisi DAX, bukan M; jangan
        # ditampilkan sebagai M query.
        if str(row.get("source_type") or "") in {"calculated", "calculationGroup"}:
            continue
        entry = grouped.setdefault(
            table,
            {"rows": [], "policies": [], "source": "", "warning": ""},
        )
        mode = str(row.get("mode") or "")
        if mode and not entry["source"]:
            entry["source"] = mode
        state = str(row.get("state") or "")
        if state and state.casefold() in ERROR_PARTITION_STATES and not entry["warning"]:
            entry["warning"] = state
        expression = str(row.get("source") or "").strip()
        if expression:
            partition = str(row.get("partition") or "")
            entry["rows"].append(
                {
                    "name": table,
                    "kind": "Table",
                    "source": mode,
                    "expression": expression,
                    "warning": "",
                    "detail": partition,
                    "position": 0,
                    "entry_key": f"table:{table}:p:{partition}",
                }
            )
        policy = str(row.get("source_expression") or "").strip()
        if policy:
            entry["policies"].append(policy)

    rows: list[dict[str, Any]] = []
    for table, entry in grouped.items():
        warning = str(entry["warning"] or "")
        for item in entry["rows"]:
            item["warning"] = warning
            rows.append(item)
        policies: list[str] = []
        for policy in entry["policies"]:
            if policy not in policies:
                policies.append(policy)
        for index, policy in enumerate(policies):
            suffix = "" if index == 0 else f":{index + 1}"
            rows.append(
                {
                    "name": table,
                    "kind": "Table",
                    "source": str(entry["source"] or ""),
                    "expression": policy,
                    "warning": warning,
                    "detail": "refresh policy" if index == 0 else f"refresh policy {index + 1}",
                    "position": 0,
                    "entry_key": f"table:{table}:z:policy{suffix}",
                }
            )

    for position, row in enumerate(expressions):
        kind = str(row.get("kind") or "Expression")
        is_parameter = kind == "Parameter"
        is_function = kind == "Function"
        rows.append(
            {
                "name": str(row.get("name") or ""),
                "kind": (
                    "M Parameter"
                    if is_parameter
                    else ("M Function" if is_function else "M Query")
                ),
                "source": str(row.get("query_group") or "Model"),
                "expression": (
                    _parameter_expression(row)
                    if is_parameter
                    else str(row.get("expression") or "")
                ),
                "warning": "",
                "detail": str(row.get("data_type") or ""),
                "position": position,
                "entry_key": (
                    f"parameter:{row.get('name')}"
                    if is_parameter
                    else (
                        f"function:{row.get('name')}"
                        if is_function
                        else f"query:{row.get('name')}"
                    )
                ),
            }
        )
    rows.sort(
        key=lambda item: (
            item["kind"] != "Table",
            int(item.get("position") or 0),
            item["name"].casefold(),
        )
    )
    return rows


def relationship_dependency_counts(
    rows: Iterable[dict[str, Any]],
) -> dict[str, int]:
    """Jumlah objek model yang bergantung pada relasi (``DISCOVER_CALC_DEPENDENCY``).

    Baris DMV dengan ``REFERENCED_OBJECT_TYPE`` relasi muncul saat measure atau
    objek calculated memakai relasi tersebut (mis. ``USERELATIONSHIP``). Semua
    relationship tetap punya baris ``OBJECT_TYPE = ACTIVE_RELATIONSHIP`` yang
    menunjuk kolom; baris itu bukan pemakaian dan tidak dihitung.
    """
    owners: dict[str, set[tuple[str, str, str]]] = defaultdict(set)
    for row in rows:
        kind = str(row.get("REFERENCED_OBJECT_TYPE") or "").casefold().replace("_", " ")
        if kind not in {"relationship", "active relationship"}:
            continue
        name = str(row.get("REFERENCED_OBJECT") or "")
        if not name:
            continue
        owners[name].add(
            (
                str(row.get("OBJECT_TYPE") or ""),
                str(row.get("TABLE") or ""),
                str(row.get("OBJECT") or ""),
            )
        )
    return {name: len(items) for name, items in owners.items()}
