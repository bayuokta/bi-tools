"""Peta tabel Power BI ke tabel sumber dari ekspresi M.

Modul ini membaca ekspresi partisi (atau baris ``m_queries`` hasil analisa),
mengurai lineage M, lalu menyusun satu baris per tabel: nama tabel Power BI,
objek sumber, dan connector. Dipakai sheet ``24_Table_Source_Mapping`` pada
workbook model dan tab Table sources di halaman Analisa.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Iterable, Mapping

from .m_lineage import build_lineage, build_lineage_resolver

SHEET_NAME = "24_Table_Source_Mapping"
REGISTRY_KINDS = {"Table", "M Query", "Expression"}
PARAMETER_KINDS = {"M Parameter", "Parameter"}
PLACEHOLDER_ORIGINS = {"derived", "inline", "table", "unknown"}
_META_SUFFIX = re.compile(r"\s+meta\s*\[[^\]]*\]\s*$", re.S)
EXPORT_COLUMNS = {
    "workspace": "Workspace",
    "semantic_model": "Semantic model",
    "power_bi_table": "Power BI table",
    "source_table": "Source table",
    "connector": "Connector",
    "mode": "Mode",
    "warnings": "Warnings",
}


def expression_registry(m_queries: Iterable[Mapping[str, Any]]) -> dict[str, str]:
    """Peta nama query/ekspresi -> M untuk resolusi referensi ``#"Nama"``.

    Parameter M ikut dipetakan agar tabel yang merangkai SQL dinamis
    (``"FROM " & DECTable``) tetap terbaca nilai literalnya. Parameter hanya
    dipakai sebagai cadangan sehingga tabel/shared query bernama sama menang.
    """
    registry: dict[str, str] = {}
    deferred: list[tuple[str, str]] = []
    for item in m_queries:
        if not isinstance(item, Mapping):
            continue
        kind = str(item.get("kind") or "")
        is_parameter = kind in PARAMETER_KINDS
        if kind not in REGISTRY_KINDS and not is_parameter:
            continue
        name = str(item.get("name") or "").strip()
        expression = str(item.get("expression") or "").strip()
        if not name or not expression:
            continue
        if is_parameter:
            deferred.append((name, _META_SUFFIX.sub("", expression).strip()))
        else:
            registry.setdefault(name, expression)
    for name, expression in deferred:
        registry.setdefault(name, expression)
    return registry


def table_source_registry(
    table_queries: Iterable[tuple[str, str]],
    expressions: Iterable[Mapping[str, Any]],
) -> dict[str, str]:
    """Registry tabel + shared expression + parameter untuk semua permukaan."""
    rows: list[dict[str, Any]] = [
        {"name": name, "kind": "Table", "expression": expression}
        for name, expression in table_queries
        if name and expression
    ]
    rows.extend(
        dict(item)
        for item in (expressions or [])
        if isinstance(item, Mapping)
    )
    return expression_registry(rows)


def source_table_label(result: Any) -> str:
    """Label sumber tabel; berkas memakai ``file[sheet]`` agar tidak ambigu.

    Origin yang hanya berupa penanda jenis tabel (``inline``/``derived``/
    ``unknown``/``table``) tidak boleh menjadi nama tabel sumber.
    """
    label = str(getattr(result, "source_object", "") or "").strip()
    if not label:
        return ""
    origin = str(getattr(result, "origin", "") or "").strip().casefold()
    if origin in PLACEHOLDER_ORIGINS and label.casefold() == origin:
        return ""
    source_path = list(getattr(result, "source_path", []) or [])
    connection_path = list(getattr(result, "connection_path", []) or [])
    if origin == "file" and source_path and connection_path:
        file_name = str(connection_path[-1] or "")
        if file_name and file_name != label:
            return f"{file_name}[{label}]"
    return label


def warnings_text(result: Any) -> str:
    """Ringkas warning lineage M menjadi satu sel."""
    return "; ".join(
        f"{warning.status}: {warning.detail}"
        for warning in (getattr(result, "warnings", []) or [])
        if getattr(warning, "detail", "")
    )


def _table_queries(m_queries: Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """Baris M pertama per tabel (partisi menang atas refresh policy)."""
    rows: list[Mapping[str, Any]] = []
    seen: set[str] = set()
    for item in m_queries:
        if not isinstance(item, Mapping):
            continue
        if str(item.get("kind") or "") != "Table":
            continue
        name = str(item.get("name") or "").strip()
        expression = str(item.get("expression") or "").strip()
        key = name.casefold()
        if not name or not expression or key in seen:
            continue
        seen.add(key)
        rows.append(item)
    return rows


def rows_from_m_queries(
    m_queries: Iterable[Mapping[str, Any]],
    *,
    semantic_model: str = "",
    workspace: str = "",
) -> list[dict[str, Any]]:
    """Susun baris peta tabel dari baris M query hasil analisa."""
    items = list(m_queries or [])
    registry = expression_registry(items)
    resolver = build_lineage_resolver(registry)
    rows: list[dict[str, Any]] = []
    for item in _table_queries(items):
        name = str(item.get("name") or "").strip()
        expression = str(item.get("expression") or "").strip()
        parsed = build_lineage(expression, registry=registry, resolver=resolver)
        rows.append(
            {
                "workspace": str(workspace or ""),
                "semantic_model": str(semantic_model or ""),
                "power_bi_table": name,
                "source_table": source_table_label(parsed),
                "connector": str(parsed.origin or ""),
                "mode": str(item.get("source") or ""),
                "warnings": warnings_text(parsed),
            }
        )
    rows.sort(
        key=lambda row: (
            row["power_bi_table"].casefold(),
            row["source_table"].casefold(),
        )
    )
    return rows


def rows_from_partitions(
    partitions: Iterable[Mapping[str, Any]],
    expressions: Iterable[Mapping[str, Any]],
    *,
    semantic_model: str = "",
    workspace: str = "",
) -> list[dict[str, Any]]:
    """Susun baris peta tabel langsung dari partisi + shared expression."""
    from .analysis_deps import m_query_rows

    return rows_from_m_queries(
        m_query_rows(partitions, expressions),
        semantic_model=semantic_model,
        workspace=workspace,
    )


def rows_from_tables(
    tables: Iterable[Mapping[str, Any]],
    *,
    semantic_model: str = "",
    workspace: str = "",
) -> list[dict[str, Any]]:
    """Susun baris peta tabel dari hasil ``build_tables`` agar satu sumber."""
    rows: list[dict[str, Any]] = []
    for item in tables or []:
        if not isinstance(item, Mapping):
            continue
        name = str(item.get("table") or item.get("power_bi_table") or "").strip()
        if not name:
            continue
        rows.append(
            {
                "workspace": str(workspace or ""),
                "semantic_model": str(semantic_model or ""),
                "power_bi_table": name,
                "source_table": str(item.get("source_table") or ""),
                "connector": str(item.get("source_origin") or ""),
                "mode": str(item.get("storage_mode") or ""),
                "warnings": str(item.get("source_warnings") or ""),
            }
        )
    rows.sort(
        key=lambda row: (
            row["power_bi_table"].casefold(),
            row["source_table"].casefold(),
        )
    )
    return rows


def rows_from_analysis(result: Any) -> list[dict[str, Any]]:
    """Peta tabel untuk satu :class:`core.analysis_model.AnalysisResult`."""
    semantic_model = str(getattr(result, "dataset_name", "") or "")
    workspace = str(getattr(result, "workspace_name", "") or "")
    rows = rows_from_m_queries(
        getattr(result, "m_queries", []) or [],
        semantic_model=semantic_model,
        workspace=workspace,
    )
    stats = getattr(result, "stats", None)
    tables = list(getattr(stats, "tables", []) or []) if stats is not None else []
    if not tables:
        return rows
    by_name = {row["power_bi_table"].casefold(): row for row in rows}
    merged: list[dict[str, Any]] = []
    for table in tables:
        name = str(getattr(table, "table", "") or "").strip()
        if not name:
            continue
        existing = by_name.pop(name.casefold(), None)
        if existing is not None:
            merged.append(existing)
            continue
        calculated = bool(
            getattr(table, "is_calculated_table", False)
            or getattr(table, "is_calculation_group", False)
        )
        merged.append(
            {
                "workspace": workspace,
                "semantic_model": semantic_model,
                "power_bi_table": name,
                "source_table": "calculated" if calculated else "",
                "connector": "calculated" if calculated else "",
                "mode": str(getattr(table, "storage_mode", "") or ""),
                "warnings": "",
            }
        )
    merged.extend(by_name.values())
    merged.sort(
        key=lambda row: (
            row["workspace"].casefold(),
            row["semantic_model"].casefold(),
            row["power_bi_table"].casefold(),
            row["source_table"].casefold(),
        )
    )
    return merged


def write_table_sources(
    rows: Iterable[Mapping[str, Any]], target: Path | str
) -> Path:
    """Tulis peta tabel ke workbook XLSX (UTF-8, satu sheet)."""
    import pandas as pd

    path = Path(target).expanduser()
    path.parent.mkdir(parents=True, exist_ok=True)
    frame = pd.DataFrame(list(rows or []))
    frame = frame.reindex(columns=list(EXPORT_COLUMNS))
    frame = frame.rename(columns=EXPORT_COLUMNS)
    with pd.ExcelWriter(path, engine="openpyxl") as writer:
        frame.to_excel(writer, sheet_name="Table sources", index=False)
    return path
