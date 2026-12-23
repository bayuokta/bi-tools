"""Snapshot SQLite bersama: publish oleh sync, unduh/validasi oleh aplikasi.

SQLite tidak boleh dibuka langsung dari folder SharePoint/OneDrive yang
disinkronkan. Program sync membuat snapshot konsisten (``VACUUM INTO``),
menulis checksum, lalu aplikasi menyalin snapshot ke cache lokal dan membukanya
read-only.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .errors import ExtractionError
from .lineage_store import connect, initialize

SCHEMA_VERSION = 1
CHECKSUM_SUFFIX = ".sha256"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _set_meta(path: Path, values: dict[str, str]) -> None:
    conn = connect(path)
    try:
        initialize(conn)
        for key, value in values.items():
            conn.execute(
                "INSERT INTO meta(key, value) VALUES(?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(key), str(value)),
            )
        conn.commit()
    finally:
        conn.close()


def read_meta(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    conn = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        try:
            rows = conn.execute("SELECT key, value FROM meta").fetchall()
        except sqlite3.OperationalError:
            return {}
    finally:
        conn.close()
    return {str(key): str(value or "") for key, value in rows}


def _quick_check(path: Path) -> None:
    conn = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        result = conn.execute("PRAGMA quick_check").fetchone()
    finally:
        conn.close()
    if not result or str(result[0]).lower() != "ok":
        raise ExtractionError(
            f"Snapshot database rusak: {result[0] if result else 'unknown'}"
        )


def ensure_schema(path: Path) -> dict[str, str]:
    """Pastikan snapshot punya skema yang dikenal aplikasi ini."""
    meta = read_meta(path)
    version = str(meta.get("schema_version") or "").strip()
    if version and version.isdigit() and int(version) > SCHEMA_VERSION:
        raise ExtractionError(
            "The database snapshot uses a newer schema "
            f"({version}) than the application ({SCHEMA_VERSION}). Update the application."
        )
    return meta


def publish_snapshot(
    database: Path | str,
    target: Path | str,
    *,
    extra_meta: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Buat snapshot konsisten dari ``database`` lalu tulis ke ``target``."""
    source = Path(database).expanduser().resolve()
    destination = Path(target).expanduser().resolve()
    if not source.exists():
        raise ExtractionError(f"Source database not found: {source}")
    destination.parent.mkdir(parents=True, exist_ok=True)

    _set_meta(
        source,
        {
            "schema_version": str(SCHEMA_VERSION),
            "generated_at": _now(),
            **(extra_meta or {}),
        },
    )

    with tempfile.TemporaryDirectory(prefix="bi-tools-snapshot-") as tmp:
        snapshot = Path(tmp) / "snapshot.db"
        conn = sqlite3.connect(source)
        try:
            conn.execute("PRAGMA wal_checkpoint(FULL)")
            conn.execute("VACUUM INTO ?", (str(snapshot),))
        finally:
            conn.close()
        _quick_check(snapshot)
        checksum = sha256_file(snapshot)

        temporary = destination.with_suffix(destination.suffix + ".tmp")
        shutil.copyfile(snapshot, temporary)
        os.replace(temporary, destination)
        Path(str(destination) + CHECKSUM_SUFFIX).write_text(
            checksum + "\n", encoding="ascii"
        )
    return {
        "path": str(destination),
        "checksum": checksum,
        "size": destination.stat().st_size,
        "generated_at": _now(),
    }


def _copy_timestamp(source: Path, target: Path) -> None:
    """Samakan mtime salinan dengan sumber agar cek perubahan cukup ``stat``."""
    try:
        stat = source.stat()
        os.utime(target, ns=(stat.st_atime_ns, stat.st_mtime_ns))
    except OSError:
        pass


def checksum_path(path: Path) -> Path:
    """Lokasi sidecar checksum SHA-256 untuk file snapshot."""
    return Path(str(path) + CHECKSUM_SUFFIX)


def read_checksum(path: Path | str) -> str:
    """Isi sidecar checksum (huruf kecil) atau string kosong bila tidak ada."""
    try:
        return checksum_path(Path(path)).read_text(encoding="ascii").strip().lower()
    except OSError:
        return ""


def snapshot_signature(path: Path | str) -> tuple[int, int]:
    """``(mtime_ns, size)`` file snapshot; ``(0, 0)`` bila tidak bisa dibaca."""
    try:
        stat = Path(path).expanduser().stat()
    except OSError:
        return (0, 0)
    return (int(stat.st_mtime_ns), int(stat.st_size))


def snapshot_changed(source: Path | str, local: Path | str) -> bool:
    """True bila salinan lokal tidak ada atau berbeda dari sumber.

    Sidecar checksum sumber dibandingkan dengan sidecar salinan lokal bila
    keduanya ada (murah, hanya membaca teks kecil) sehingga penggantian isi
    dengan ukuran dan mtime yang kebetulan sama tetap terdeteksi. Bila sidecar
    tidak tersedia (snapshot lama), fallback ke ``mtime + size``.
    """
    target = Path(local).expanduser()
    if not target.exists():
        return True
    origin = Path(source).expanduser()
    if not origin.exists():
        return False
    expected = read_checksum(origin)
    if expected:
        return read_checksum(target) != expected
    return snapshot_signature(origin) != snapshot_signature(target)


def prepare_local_snapshot(
    source: Path | str, local: Path | str
) -> dict[str, Any]:
    """Salin snapshot dari folder share ke cache lokal dan validasi."""
    origin = Path(source).expanduser().resolve()
    destination = Path(local).expanduser().resolve()
    if not origin.exists():
        raise ExtractionError(f"Snapshot not found: {origin}")
    if origin == destination:
        _quick_check(destination)
        return {"path": str(destination), "updated": False, "meta": ensure_schema(destination)}

    expected = read_checksum(origin)
    actual = sha256_file(origin)
    if expected and expected != actual:
        raise ExtractionError(
            "Snapshot checksum mismatch; the download is incomplete or the file changed."
        )

    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    shutil.copyfile(origin, temporary)
    _quick_check(temporary)
    meta = ensure_schema(temporary)
    os.replace(temporary, destination)
    local_checksum = checksum_path(destination)
    temporary_checksum = Path(str(local_checksum) + ".tmp")
    temporary_checksum.write_text(actual + "\n", encoding="ascii")
    os.replace(temporary_checksum, local_checksum)
    _copy_timestamp(origin, destination)
    return {
        "path": str(destination),
        "updated": True,
        "checksum": actual,
        "meta": meta,
    }
