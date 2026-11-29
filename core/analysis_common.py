"""Helper bersama hasil analisa (status, tipe data, ukuran, pemakaian).

Modul leaf tanpa impor ke ``usage_service``/REST/XMLA supaya modul ekspor dan
web dapat memakai konstanta yang sama tanpa menarik dependensi berat.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping

Log = Callable[[str], None]
Progress = Callable[[int, int, str], None]


STATUS_UNUSED = "Unused"

STATUS_USED = "Used"

STATUS_BLOCKER = "Must keep"

STATUS_UNKNOWN = "Needs review"

UNCOUNTED_REF_KINDS = frozenset({"langkah M", "column permission"})

UNCOUNTED_USAGE_KINDS = frozenset({"sort"})

DATA_TYPE_DISPLAY = {
    "string": "Text",
    "int64": "Integer",
    "double": "Double",
    "decimal": "Decimal",
    "boolean": "Boolean",
    "datetime": "DateTime",
    "date": "Date",
    "binary": "Binary",
    "unknown": "Unknown",
    "variant": "Variant",
    "automatic": "Automatic",
}


def format_bytes(value: Any) -> str:
    """Ringkas binary size: 0 B, 1.4 KB, 20.3 MB."""
    try:
        size = float(value or 0)
    except (TypeError, ValueError):
        return "-"
    if size <= 0:
        return "0 B"
    units = ("B", "KB", "MB", "GB", "TB")
    index = 0
    while size >= 1024 and index < len(units) - 1:
        size /= 1024
        index += 1
    if index == 0:
        return f"{int(size)} B"
    return f"{size:.1f} {units[index]}"


def display_data_type(value: Any) -> str:
    text = str(value or "")
    return DATA_TYPE_DISPLAY.get(text.strip().casefold(), text)


def is_counted_reference(reference: Any) -> bool:
    if isinstance(reference, Mapping):
        kind = reference.get("kind")
    else:
        kind = getattr(reference, "kind", "")
    return str(kind or "") not in UNCOUNTED_REF_KINDS


def is_counted_record(record: Mapping[str, Any]) -> bool:
    return str(record.get("usage_kind") or "") not in UNCOUNTED_USAGE_KINDS


def analysis_use_count(analysis: Any) -> int:
    """Pemakaian report + rujukan model langsung (depth <= 1).

    Memakai properti ``use_count`` objek analisa; objek tiruan tanpa properti
    (mis. payload uji) dihitung dengan rumus yang sama.
    """
    value = getattr(analysis, "use_count", None)
    if value is not None:
        return int(value)
    records = [
        row
        for row in (getattr(analysis, "report_records", []) or [])
        if is_counted_record(row)
    ]
    refs = [
        ref
        for ref in (getattr(analysis, "model_refs", []) or [])
        if is_counted_reference(ref)
        and int(getattr(ref, "depth", 1) or 1) <= 1
    ]
    return len(records) + len(refs)


def report_url(workspace_id: str, report_id: str) -> str:
    """URL report Power BI Service (untuk tombol buka report di GUI)."""
    workspace = str(workspace_id or "").strip()
    report = str(report_id or "").strip()
    if not workspace or not report:
        return ""
    return f"https://app.powerbi.com/groups/{workspace}/reports/{report}"
