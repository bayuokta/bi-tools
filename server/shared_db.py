"""Resolusi snapshot database bersama untuk aplikasi interaktif.

Snapshot disalin dari folder SharePoint/OneDrive yang tersinkron ke cache lokal
(``data\\shared\\bi_tools.db``); aplikasi tidak pernah membuka SQLite langsung dari
file bersama. Penyalinan berjalan otomatis saat server start dan saat sumber
berubah (dicek dengan ``stat``), sehingga pengguna cukup mengisi path sekali.
"""

from __future__ import annotations

import threading
from datetime import datetime
from pathlib import Path

from core.errors import ExtractionError
from core.lineage_store import DEFAULT_DB
from core.paths import data_dir
from core.snapshot import prepare_local_snapshot, read_meta, snapshot_changed, snapshot_signature

from .settings_store import SettingsStore

_COPY_LOCK = threading.Lock()
_LAST_ERRORS: dict[str, str] = {}


def local_snapshot_path(store: SettingsStore) -> Path:
    value = store.shared_db_local()
    if value:
        return Path(value).expanduser()
    return data_dir() / "shared" / "bi_tools.db"


def _source_path(store: SettingsStore) -> Path | None:
    text = store.shared_db_source()
    return Path(text).expanduser() if text else None


def _format_time(value: int) -> str:
    if value <= 0:
        return ""
    return datetime.fromtimestamp(value / 1_000_000_000).isoformat(timespec="seconds")


def ensure_local_snapshot(
    store: SettingsStore, *, force: bool = False
) -> dict[str, object]:
    """Salin snapshot bersama ke cache lokal bila sumber berubah.

    Tidak melempar error: kegagalan dicatat di status agar halaman tetap jalan
    dengan salinan terakhir. ``force=True`` menyalin ulang tanpa cek ``stat``.
    """
    source = _source_path(store)
    if source is None:
        return {"updated": False, "reason": "not-configured"}
    local = local_snapshot_path(store)
    if not source.exists():
        error = f"Snapshot not found: {source}"
        _LAST_ERRORS[str(source)] = error
        return {"updated": False, "reason": "missing", "error": error}
    if not force and not store.shared_db_auto():
        return {"updated": False, "reason": "auto-off"}
    if not force and not snapshot_changed(source, local):
        return {"updated": False, "reason": "current"}

    with _COPY_LOCK:
        # Ulangi pemeriksaan di dalam lock: request lain mungkin sudah menyalin.
        if not force and not snapshot_changed(source, local):
            return {"updated": False, "reason": "current"}
        try:
            result = prepare_local_snapshot(source, local)
            store.set_shared_db_local(str(local))
            _LAST_ERRORS.pop(str(source), None)
            return {"updated": True, **result}
        except (ExtractionError, OSError) as exc:
            _LAST_ERRORS[str(source)] = str(exc)
            return {"updated": False, "reason": "failed", "error": str(exc)}


def active_database_path(store: SettingsStore) -> Path:
    """Snapshot bersama bila ada; jika tidak, database lineage lama."""
    if store.shared_db_source() and store.shared_db_auto():
        ensure_local_snapshot(store)
    shared = local_snapshot_path(store)
    if shared.exists():
        return shared
    return Path(store.lineage_db() or DEFAULT_DB).expanduser()


def snapshot_status(store: SettingsStore) -> dict[str, object]:
    path = local_snapshot_path(store)
    source = _source_path(store)
    error = _LAST_ERRORS.get(str(source), "") if source else ""
    base: dict[str, object] = {
        "configured": source is not None,
        "source": str(source) if source else "",
        "local": str(path),
        "auto": bool(store.shared_db_auto()),
        "exists": False,
        "generated_at": "",
        "schema_version": "",
        "size": 0,
        "source_mtime": "",
        "local_mtime": "",
        "stale": False,
        "error": error,
    }
    if not path.exists():
        if source is not None:
            base["stale"] = True
        return base

    meta = read_meta(path)
    source_mtime, _source_size = (
        snapshot_signature(source) if source is not None else (0, 0)
    )
    local_mtime, _local_size = snapshot_signature(path)
    base.update(
        {
            "exists": True,
            "generated_at": str(meta.get("generated_at") or ""),
            "schema_version": str(meta.get("schema_version") or ""),
            "size": path.stat().st_size,
            "source_mtime": _format_time(source_mtime),
            "local_mtime": _format_time(local_mtime),
            "stale": bool(
                source is not None
                and source.exists()
                and snapshot_changed(source, path)
            ),
        }
    )
    return base


def download_snapshot(store: SettingsStore) -> dict[str, object]:
    """Paksa salin ulang snapshot (tombol Refresh now)."""
    if not store.shared_db_source():
        raise ExtractionError(
            "Shared snapshot location is not set (SharePoint/OneDrive folder)."
        )
    result = ensure_local_snapshot(store, force=True)
    if result.get("reason") == "failed":
        raise ExtractionError(str(result.get("error") or "Snapshot refresh failed."))
    if result.get("reason") == "missing":
        raise ExtractionError(str(result.get("error") or "Snapshot not found."))
    return {**snapshot_status(store), **result}
