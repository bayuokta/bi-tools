"""Sesi analisa in-memory per dataset (LRU terbatas) untuk web.

Koneksi SQLite in-memory tidak ditulis ke disk. Cache memakai urutan LRU agar
dataset yang sedang aktif tidak tergusur lebih dulu saat berpindah model.
"""

from __future__ import annotations

import sqlite3
import threading
from collections import OrderedDict
from typing import Any

from core.errors import ExtractionError
from core.lineage_store import close_quietly
from core.usage_store import initialize as initialize_usage
from core.analysis_snapshot import snapshot_from_connection

MAX_SESSION_DATASETS = 3
_SESSION_LOCK = threading.RLock()
_SESSIONS: "OrderedDict[str, _AnalysisSession]" = OrderedDict()


class _AnalysisSession:
    """Koneksi SQLite in-memory milik satu dataset selama server hidup."""

    def __init__(self, dataset_id: str) -> None:
        self.dataset_id = dataset_id
        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        self.definitions: dict[str, Any] = {}
        initialize_usage(self.conn)


def _session(dataset_id: str, *, create: bool = True) -> _AnalysisSession | None:
    dataset = str(dataset_id or "").strip()
    if not dataset:
        return None
    stale: list[_AnalysisSession] = []
    with _SESSION_LOCK:
        session = _SESSIONS.get(dataset)
        if session is not None:
            _SESSIONS.move_to_end(dataset)
            return session
        if not create:
            return None
        session = _AnalysisSession(dataset)
        _SESSIONS[dataset] = session
        while len(_SESSIONS) > MAX_SESSION_DATASETS:
            _stale_id, stale_session = _SESSIONS.popitem(last=False)
            stale.append(stale_session)
    for old in stale:
        with old.lock:
            close_quietly(old.conn)
    return session


def reset_sessions() -> None:
    """Tutup semua sesi analisa (dipakai uji dan saat server berhenti)."""
    with _SESSION_LOCK:
        sessions = list(_SESSIONS.values())
        _SESSIONS.clear()
    for session in sessions:
        with session.lock:
            close_quietly(session.conn)


def _session_snapshot(session: _AnalysisSession, dataset_id: str) -> Any:
    """Snapshot hasil analisa dari koneksi sesi in-memory."""
    return snapshot_from_connection(session.conn, dataset_id)


def _session_result(dataset_id: str) -> Any:
    dataset = str(dataset_id or "").strip()
    if not dataset:
        raise ExtractionError("Choose a dataset.")
    session = _session(dataset, create=False)
    if session is None:
        raise ExtractionError(
            "No analysis results in this session yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    with session.lock:
        result = _session_snapshot(session, dataset)
    if result is None:
        raise ExtractionError(
            "No analysis results for this dataset yet. Run the analysis first "
            "(results are not saved to the database)."
        )
    return result
