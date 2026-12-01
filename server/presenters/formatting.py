"""Format teks status yang dipakai server web.

Berbeda dengan ``app/formatting.py`` yang mengembalikan warna Qt, di sini
status dikembalikan sebagai *tone* (``ok``/``warn``/``error``/``idle``) supaya
CSS yang menentukan tampilannya.
"""

from __future__ import annotations

from datetime import datetime, tzinfo
from pathlib import Path



def file_status(path: Path) -> dict[str, object]:
    """Ringkasan satu berkas hasil generate untuk kartu output."""
    path = Path(path)
    if not path.exists():
        return {
            "path": str(path),
            "name": path.name,
            "exists": False,
            "size": 0,
            "modified": "",
            "text": f"{path.name}  (not created yet)",
        }
    try:
        stat = path.stat()
    except OSError:
        return {
            "path": str(path),
            "name": path.name,
            "exists": True,
            "size": 0,
            "modified": "",
            "text": path.name,
        }
    stamp = datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M")
    return {
        "path": str(path),
        "name": path.name,
        "exists": True,
        "size": stat.st_size,
        "modified": stamp,
        "text": f"{path.name}  ({stamp})",
    }


def duration_text(seconds: float) -> str:
    """Durasi dalam detik untuk ringkasan log."""
    try:
        value = float(seconds)
    except (TypeError, ValueError):
        return "-"
    return f"{value:.1f} seconds"


def parse_timestamp(value: object) -> datetime | None:
    """Baca timestamp ISO (termasuk ``Z``); ``None`` bila tidak bisa diurai."""
    text = str(value or "").strip()
    if not text:
        return None
    candidate = text[:-1] + "+00:00" if text[-1:] in {"Z", "z"} else text
    try:
        return datetime.fromisoformat(candidate)
    except ValueError:
        return None


def format_local(
    value: object, fmt: str = "%Y-%m-%d %H:%M", tz: tzinfo | None = None
) -> str:
    """Tampilkan timestamp UTC dalam waktu lokal (atau ``tz`` bila diberikan).

    Timestamp tanpa offset dianggap sudah lokal dan dibiarkan apa adanya agar
    nilai naive (mis. ``ModifiedTime`` TOM) tidak bergeser.
    """
    text = str(value or "").strip()
    if not text:
        return ""
    stamp = parse_timestamp(text)
    if stamp is None:
        return text
    if stamp.tzinfo is not None:
        stamp = stamp.astimezone(tz)
    return stamp.strftime(fmt)


def format_time(value: str) -> str:
    """Timestamp ISO dari database ditampilkan sebagai waktu lokal mesin."""
    return format_local(value)
