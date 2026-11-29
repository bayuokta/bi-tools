"""Ekspor workbook lengkap hasil analisa ke XLSX.

Dipisah dari :mod:`core.usage_service` supaya modul analisa tidak memuat
penulisan workbook. Arah impor satu arah (workbook -> usage_service) agar tidak
ada siklus: helper pembentuk baris tetap di ``usage_service``.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from .analysis_common import display_data_type, format_bytes
from .best_practice import build_best_practice
from .metadata_common import write_sheet
from .model_health import build_health
from .usage_service import (
    BEST_PRACTICE_COLUMNS,
    BEST_PRACTICE_RULE_COLUMNS,
    HEALTH_COLUMNS,
    MEASURE_COLUMNS,
    MODEL_USAGE_COLUMNS,
    REPORT_COLUMNS,
    REPORT_USAGE_COLUMNS,
    UNRESOLVED_COLUMNS,
    AnalysisResult,
)


def write_workbook(result: AnalysisResult, target: Path | str) -> Path:
    """Tulis hasil analisa ke workbook XLSX (header Inggris)."""
    path = Path(target).expanduser()
    path.parent.mkdir(parents=True, exist_ok=True)
    best_practice = build_best_practice(result)

    summary_rows = [
        ("Dataset", result.dataset_name),
        ("Workspace", result.workspace_name),
        ("Dataset ID", result.dataset_id),
        ("Analyzed at", result.analyzed_at),
        ("Model size", format_bytes(result.dataset_bytes)),
        ("Data size", format_bytes(result.stats.data_bytes)),
        ("Hierarchy size", format_bytes(result.stats.hierarchy_bytes)),
        ("Dictionary size", format_bytes(result.stats.dictionary_bytes)),
        ("Columns", len(result.columns)),
        ("Unused columns", len(result.unused)),
        ("Measures", len(result.measures)),
        ("Unused measures", len(result.unused_measures)),
        ("Functions", len(result.functions)),
        ("Unused functions", len(result.unused_functions)),
        ("Unused size", format_bytes(result.unused_bytes)),
        ("Reports", result.report_total),
        ("Reports scanned", result.report_scanned),
        ("Reports from cache", result.report_skipped),
        ("Reports failed", result.report_failed),
        ("Reports personal skipped", result.report_personal),
        ("Reports App skipped", result.report_app),
        ("Reports inaccessible", result.report_inaccessible),
        ("Unresolved fields", len(result.unresolved)),
        ("Report list", result.method),
        ("Coverage", result.coverage),
        ("Coverage complete", "Yes" if result.coverage_complete else "No"),
        ("Best practice score", best_practice.get("score", 0)),
        ("Best practice verdict", best_practice.get("verdict", "-")),
        (
            "Best practice rules",
            f"{best_practice.get('evaluated', 0)}/{best_practice.get('rule_count', 0)} evaluated",
        ),
    ]
    for status, count in sorted(result.status_counts.items()):
        summary_rows.append((f"Status column {status}", count))
    for status, count in sorted(result.measure_status_counts.items()):
        summary_rows.append((f"Status measure {status}", count))
    for status, count in sorted(result.function_status_counts.items()):
        summary_rows.append((f"Status function {status}", count))
    for message in result.messages:
        summary_rows.append(("Note", message))
    summary = pd.DataFrame(summary_rows, columns=["Item", "Value"])

    column_rows = [
        {
            "Table": column.column.table,
            "Source": result.dataset_name,
            "Column": column.column.column,
            "Type": column.column.column_type,
            "Data type": display_data_type(column.column.data_type),
            "Status": column.status,
            "Size": format_bytes(column.size_bytes),
            "Size bytes": column.size_bytes,
            "Data bytes": column.column.size_data_bytes,
            "Hierarchy bytes": column.column.size_hierarchy_bytes,
            "Dictionary bytes": column.column.size_dictionary_bytes,
            "Rows": column.column.rows,
            "Uses": column.use_count,
            "Reports": column.report_count,
            "Direct references": len(column.counted_refs),
            "Transitive references": len(column.transitive_refs),
            "Format string": column.column.format_string,
            "Has error": "Yes" if column.column.has_error else "No",
            "Hidden": "Yes" if column.column.is_hidden else "No",
            "Display folder": column.column.display_folder,
            "Note": column.reason,
        }
        for column in result.columns
    ]

    report_usage_rows = []
    model_usage_rows = []
    objects = [
        (
            column.column.table,
            column.column.column,
            column.report_records,
            column.model_refs,
        )
        for column in result.columns
    ]
    objects += [
        (
            measure.measure.table,
            measure.measure.measure,
            measure.report_records,
            measure.model_refs,
        )
        for measure in result.measures
    ]
    for table_name, object_name, records, refs in objects:
        for record in records:
            report_usage_rows.append(
                {
                    "Table": table_name,
                    "Column": object_name,
                    "Report": record.get("report_name") or "",
                    "Report ID": record.get("report_id") or "",
                    "Workspace": record.get("report_workspace") or "",
                    "Page": record.get("page_name") or "",
                    "Visual": record.get("visual_title") or "",
                    "Visual type": record.get("visual_type") or "",
                    "Usage": record.get("usage_kind") or "",
                    "Field kind": record.get("field_kind") or "",
                    "Aggregation": record.get("aggregation") or "",
                    "Detail": record.get("detail") or "",
                    "Visual hidden": "Yes" if record.get("is_hidden") else "No",
                }
            )
        for reference in refs:
            model_usage_rows.append(
                {
                    "Table": table_name,
                    "Column": object_name,
                    "Kind": reference.kind,
                    "Object": reference.object,
                    "Detail": reference.detail,
                    "Depth": int(getattr(reference, "depth", 1) or 1),
                    "Blocking": "Yes" if reference.blocking else "No",
                }
            )

    report_rows = [
        {
            "Report": row.get("name") or "",
            "Report ID": row.get("report_id") or "",
            "Workspace ID": row.get("workspace_id") or "",
            "Format": row.get("report_format") or "",
            "Modified at": row.get("modified_at") or "",
            "Scanned at": row.get("scanned_at") or "",
            "Status": row.get("status") or "",
            "Pages": row.get("page_count") or 0,
            "Visuals": row.get("visual_count") or 0,
            "Fields": row.get("field_count") or 0,
            "Unresolved": row.get("unresolved_count") or 0,
            "Message": row.get("message") or "",
            "Active": "Yes" if row.get("is_active") else "No",
        }
        for row in result.reports
    ]

    table_rows = [
        {
            "Table": table.table,
            "Columns": table.column_count,
            "Rows": table.rows,
            "Size": format_bytes(table.size_total_bytes),
            "Size bytes": table.size_total_bytes,
            "Data bytes": table.size_data_bytes,
            "Hierarchy bytes": table.size_hierarchy_bytes,
            "Dictionary bytes": table.size_dictionary_bytes,
        }
        for table in result.stats.tables
    ]

    with pd.ExcelWriter(path, engine="openpyxl") as writer:
        write_sheet(writer, summary, "01_Summary", {"Item": 28, "Value": 80})
        write_sheet(
            writer,
            pd.DataFrame(column_rows),
            "02_Columns",
            {"Table": 24, "Column": 34, "Status": 22, "Note": 60},
        )
        write_sheet(
            writer,
            pd.DataFrame(report_usage_rows, columns=REPORT_USAGE_COLUMNS),
            "03_Report_Usage",
            {"Report": 40, "Page": 28, "Visual": 34, "Detail": 40},
        )
        write_sheet(
            writer,
            pd.DataFrame(model_usage_rows, columns=MODEL_USAGE_COLUMNS),
            "04_Model_Usage",
            {"Object": 34, "Detail": 56, "Depth": 8},
        )
        write_sheet(
            writer,
            pd.DataFrame(report_rows, columns=REPORT_COLUMNS),
            "05_Reports",
            {"Report": 40, "Message": 60},
        )
        write_sheet(writer, pd.DataFrame(table_rows), "06_Tables", {"Table": 28})
        write_sheet(
            writer,
            pd.DataFrame(
                [
                    {
                        "Report": row.get("report_name")
                        or row.get("report_id")
                        or "",
                        "Page": row.get("page_name") or "",
                        "Visual": row.get("visual_title") or "",
                        "Query Ref": row.get("query_ref") or "",
                        "Reason": row.get("reason") or "",
                    }
                    for row in result.unresolved
                ],
                columns=UNRESOLVED_COLUMNS,
            ),
            "07_Unresolved",
            {"Report": 40, "Page": 26, "Visual": 34, "Query Ref": 46, "Reason": 50},
        )
        write_sheet(
            writer,
            pd.DataFrame(
                [
                    {
                        "Table": item.measure.table,
                        "Source": result.dataset_name,
                        "Measure": item.measure.measure,
                        "Data type": display_data_type(item.measure.data_type),
                        "Status": item.status,
                        "Uses": item.use_count,
                        "Reports": item.report_count,
                        "Direct references": len(item.counted_refs),
                        "Transitive references": len(item.transitive_refs),
                        "Format string": item.measure.format_string,
                        "Hidden": "Yes" if item.measure.is_hidden else "No",
                        "Display folder": item.measure.display_folder,
                        "Expression": item.measure.expression,
                        "Note": item.reason,
                    }
                    for item in result.measures
                ],
                columns=MEASURE_COLUMNS,
            ),
            "08_Measures",
            {"Table": 24, "Measure": 34, "Expression": 70, "Note": 50},
        )
        health = build_health(result)
        health_rows = []
        for item in health["items"]:
            kind = str(item.get("kind") or "")
            size_bytes = int(item.get("size_bytes") or 0)
            health_rows.append(
                {
                    "Severity": str(item.get("severity") or "").title(),
                    "Area": str(item.get("area") or "").title(),
                    "Rule": str(item.get("rule") or ""),
                    "Object": str(item.get("object") or ""),
                    "Table": str(item.get("table") or ""),
                    "Column": str(item.get("name") or "")
                    if kind == "column"
                    else "",
                    "Measure": str(item.get("name") or "")
                    if kind == "measure"
                    else "",
                    "Report": str(item.get("report_name") or ""),
                    "Page": str(item.get("page_name") or ""),
                    "Visual": str(item.get("visual_title") or ""),
                    "Size": format_bytes(size_bytes) if size_bytes else "",
                    "Detail": str(item.get("detail") or ""),
                    "Metrics": "; ".join(
                        f"{key}={value}"
                        for key, value in (item.get("metrics") or {}).items()
                    ),
                }
            )
        write_sheet(
            writer,
            pd.DataFrame(health_rows, columns=HEALTH_COLUMNS),
            "09_Health",
            {"Object": 40, "Detail": 56, "Metrics": 40},
        )
        best_practice_rows = [
            {
                "Rule ID": str(item.get("rule_id") or ""),
                "Rule": str(item.get("rule_name") or ""),
                "Category": str(item.get("category") or ""),
                "Severity": int(item.get("severity") or 0),
                "Object": str(item.get("object") or ""),
                "Table": str(item.get("table") or ""),
                "Name": str(item.get("name") or ""),
                "Kind": str(item.get("kind") or ""),
                "Detail": str(item.get("detail") or ""),
                "Size": format_bytes(int(item.get("size_bytes") or 0))
                if int(item.get("size_bytes") or 0)
                else "",
                "Rule score": int(item.get("rule_score") or 0),
            }
            for item in best_practice.get("items", [])
        ]
        write_sheet(
            writer,
            pd.DataFrame(best_practice_rows, columns=BEST_PRACTICE_COLUMNS),
            "10_BestPractice_Model",
            {"Rule": 44, "Object": 44, "Detail": 40},
        )
        status_labels = {
            "violation": "Violation",
            "pass": "Pass",
            "not_evaluated": "Not evaluated",
            "needs_coverage": "Needs coverage",
        }
        best_practice_rule_rows = [
            {
                "Rule ID": str(row.get("id") or ""),
                "Rule": str(row.get("name") or ""),
                "Category": str(row.get("category") or ""),
                "Severity": int(row.get("severity") or 0),
                "Status": status_labels.get(
                    str(row.get("status") or ""), str(row.get("status") or "")
                ),
                "Findings": int(row.get("count") or 0),
                "Score": int(row.get("score") or 0),
                "Reason": str(row.get("reason") or ""),
            }
            for row in best_practice.get("rules", [])
        ]
        if not best_practice_rule_rows and best_practice.get("error"):
            best_practice_rule_rows = [
                {
                    "Rule ID": "",
                    "Rule": "Catalog unavailable",
                    "Category": "",
                    "Severity": 0,
                    "Status": "Not evaluated",
                    "Findings": 0,
                    "Score": 0,
                    "Reason": str(best_practice.get("error") or ""),
                }
            ]
        write_sheet(
            writer,
            pd.DataFrame(best_practice_rule_rows, columns=BEST_PRACTICE_RULE_COLUMNS),
            "11_BestPractice_Model_Rules",
            {"Rule": 50, "Reason": 56},
        )
        write_sheet(
            writer,
            pd.DataFrame(
                [
                    {
                        "Name": item.function.name,
                        "ID": item.function.function_id,
                        "Source": result.dataset_name,
                        "Status": item.status,
                        "Uses": item.use_count,
                        "Hidden": "Yes" if item.function.is_hidden else "No",
                        "Expression": item.function.expression,
                        "Note": item.reason,
                    }
                    for item in result.functions
                ],
                columns=[
                    "Name", "ID", "Source", "Status", "Uses",
                    "Hidden", "Expression", "Note",
                ],
            ),
            "12_Functions",
            {"Name": 34, "Expression": 80, "Note": 50},
        )
    return path
