"""Pemulihan hasil analisa dari SQLite/sesi (tanpa XMLA).

Dipisah dari :mod:`core.usage_service`; arah impor satu arah
(snapshot -> usage_service) agar tidak ada siklus.
"""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path
from typing import Any

from .column_stats import (
    ColumnStat,
    ModelStats,
    TableStat,
    function_stat_from_row,
    measure_stat_from_row,
)
from .lineage_store import close_quietly, connect
from .metadata_common import reference_depth
from .usage_service import (
    COVERAGE_MODEL_ONLY,
    AnalysisResult,
    ModelReference,
    build_analysis,
)
from .usage_store import (
    columns as stored_columns,
    field_usage,
    hierarchies as stored_hierarchies,
    initialize,
    last_run,
    m_queries as stored_m_queries,
    measures as stored_measures,
    model_refs as stored_model_refs,
    report_measures as stored_report_measures,
    report_pages as stored_report_pages,
    reports as stored_reports,
    unresolved as stored_unresolved,
)


def load_snapshot(
    database: Path | str, dataset_id: str
) -> AnalysisResult | None:
    """Pulihkan hasil analisa terakhir dari file SQLite (tanpa XMLA/jaringan)."""
    path = Path(database).expanduser()
    if not path.exists():
        return None
    conn = connect(path)
    try:
        return snapshot_from_connection(conn, dataset_id)
    finally:
        close_quietly(conn)


def snapshot_from_connection(
    conn: Any, dataset_id: str
) -> AnalysisResult | None:
    """Susun hasil analisa terakhir dari koneksi (file atau sesi in-memory).

    Used sesi web agar hasil terakhir langsung tampil tanpa menulis ke
    database, dan ekspor tetap memakai data yang sama dengan tampilan.
    """
    initialize(conn)
    run = last_run(conn, dataset_id)
    if not run:
        return None
    rows = stored_columns(conn, dataset_id)
    if not rows:
        return None
    meta: dict[str, Any] = {}
    if run.get("model_json"):
        try:
            meta = json.loads(str(run["model_json"]))
        except json.JSONDecodeError:
            meta = {}
    columns = [
        ColumnStat(
            table=str(row["table_name"]),
            column=str(row["column_name"]),
            column_id=int(row["column_id"] or 0),
            column_type=str(row["column_type"] or ""),
            data_type=str(row["data_type"] or ""),
            format_string=str(row["format_string"] or ""),
            display_folder=str(row["display_folder"] or ""),
            is_hidden=bool(row["is_hidden"]),
            is_calculated=bool(row["is_calculated"]),
            sort_by_column=str(row["sort_by_column"] or ""),
            expression=str(row["expression"] or ""),
            size_data_bytes=int(row["size_data_bytes"] or 0),
            size_hierarchy_bytes=int(row["size_hierarchy_bytes"] or 0),
            rows=int(row["row_count"] or 0),
            error_message=str(row["error_message"] or ""),
            size_dictionary_bytes=int(
                row.get("size_dictionary_bytes") or 0
            ),
            cardinality=int(row.get("cardinality") or 0),
            data_category=str(row.get("data_category") or ""),
            summarize_by=str(row.get("summarize_by") or ""),
            is_key=bool(row.get("is_key")),
            is_available_in_mdx=bool(row.get("is_available_in_mdx", 1)),
            source_column=str(row.get("source_column") or ""),
            description=str(row.get("description") or ""),
            lineage_tag=str(row.get("lineage_tag") or ""),
        )
        for row in rows
    ]
    tables = [
        TableStat(
            table=str(item.get("table") or ""),
            table_id=int(item.get("table_id") or 0),
            column_count=int(item.get("column_count") or 0),
            rows=int(item.get("rows") or 0),
            size_data_bytes=int(item.get("size_data_bytes") or 0),
            size_hierarchy_bytes=int(item.get("size_hierarchy_bytes") or 0),
            size_dictionary_bytes=int(
                item.get("size_dictionary_bytes") or 0
            ),
            storage_mode=str(item.get("storage_mode") or ""),
            measure_count=int(item.get("measure_count") or 0),
            partition_count=int(item.get("partition_count") or 0),
            is_hidden=bool(item.get("is_hidden")),
            data_category=str(item.get("data_category") or ""),
            description=str(item.get("description") or ""),
            is_calculated_table=bool(item.get("is_calculated_table")),
            is_calculation_group=bool(item.get("is_calculation_group")),
            expression=str(item.get("expression") or ""),
            lineage_tag=str(item.get("lineage_tag") or ""),
        )
        for item in meta.get("tables") or []
    ]
    stats = ModelStats(
        model_name=str(meta.get("model_name") or run.get("dataset_name") or ""),
        compatibility_level=meta.get("compatibility_level"),
        last_update=str(meta.get("last_update") or ""),
        columns=columns,
        tables=tables,
        segment_bytes=int(meta.get("segment_bytes") or 0),
        artifact_bytes=int(meta.get("artifact_bytes") or 0),
        note=str(meta.get("note") or ""),
    )
    references: dict[tuple[str, str], list[ModelReference]] = {
        key: [
            ModelReference(
                kind=str(item.get("kind") or ""),
                object=str(item.get("object") or ""),
                detail=str(item.get("detail") or ""),
                blocking=bool(item.get("blocking")),
                source_table=str(item.get("source_table") or ""),
                source_measure=str(item.get("source_measure") or ""),
                depth=max(
                    int(item.get("depth") or 1),
                    reference_depth(str(item.get("detail") or "")),
                ),
            )
            for item in items
        ]
        for key, items in stored_model_refs(conn, dataset_id).items()
    }
    measure_data = stored_measures(conn, dataset_id)
    measures = [measure_stat_from_row(row) for row in measure_data]
    stats = replace(stats, measures=measures)
    functions = [
        function_stat_from_row(row)
        for row in (meta.get("functions") or [])
        if isinstance(row, dict)
    ]
    stats = replace(stats, functions=functions)
    measure_refs: dict[tuple[str, str], list[ModelReference]] = {
        (
            str(row.get("table_name") or "").casefold(),
            str(row.get("measure_name") or "").casefold(),
        ): [
            ModelReference(
                kind=str(item.get("kind") or ""),
                object=str(item.get("object") or ""),
                detail=str(item.get("detail") or ""),
                blocking=bool(item.get("blocking")),
                source_table=str(item.get("source_table") or ""),
                source_measure=str(item.get("source_measure") or ""),
                depth=max(
                    int(item.get("depth") or 1),
                    reference_depth(str(item.get("detail") or "")),
                ),
            )
            for item in row.get("refs") or []
        ]
        for row in measure_data
    }
    relationships = [
        dict(item)
        for item in (meta.get("relationships") or [])
        if isinstance(item, dict)
    ]
    coverage = str(run.get("coverage") or "")
    reports_included = coverage != COVERAGE_MODEL_ONLY
    result = build_analysis(
        stats=stats,
        usage_rows=field_usage(conn, dataset_id) if reports_included else [],
        model_refs=references,
        reports=stored_reports(conn, dataset_id) if reports_included else [],
        dataset_id=dataset_id,
        dataset_name=str(run.get("dataset_name") or ""),
        workspace_id=str(run.get("workspace_id") or ""),
        workspace_name=str(meta.get("workspace_name") or ""),
        method="cache",
        report_total=int(run.get("report_total") or 0),
        report_scanned=int(run.get("report_scanned") or 0),
        report_skipped=int(run.get("report_skipped") or 0),
        report_failed=int(run.get("report_failed") or 0),
        coverage_complete=bool(run.get("coverage_complete")),
        coverage=coverage,
        report_personal=int(run.get("report_personal") or 0),
        report_inaccessible=int(run.get("report_inaccessible") or 0),
        report_app=int(run.get("report_app") or 0),
        report_pages=(
            stored_report_pages(conn, dataset_id) if reports_included else {}
        ),
        report_measures=(
            stored_report_measures(conn, dataset_id) if reports_included else []
        ),
        unresolved=(
            stored_unresolved(conn, dataset_id) if reports_included else []
        ),
        measure_refs=measure_refs,
        messages=[],
        analyzed_at=str(run.get("finished_at") or ""),
        relationships=relationships,
        m_queries=stored_m_queries(conn, dataset_id),
        roles=[
            dict(item)
            for item in (meta.get("roles") or [])
            if isinstance(item, dict)
        ],
        table_dependencies=meta.get("table_dependencies") or [],
        hierarchies=stored_hierarchies(conn, dataset_id),
        reports_included=reports_included,
    )
    return result
