"""Endpoint sistem: health, ringkasan runtime, update, dan berhenti server."""

from __future__ import annotations

import threading
import time
from typing import Any

from fastapi import APIRouter, Request

from core.paths import data_dir, outputs_dir
from core.update_check import UpdateInfo, check_for_update
from core.version import APP_NAME, __version__

from ..config import web_dir

router = APIRouter(tags=["system"])

UPDATE_TTL_SECONDS = 15 * 60
_UPDATE_LOCK = threading.Lock()
_UPDATE_CACHE: tuple[float, UpdateInfo] | None = None


def _update_info(force: bool = False) -> UpdateInfo:
    global _UPDATE_CACHE
    now = time.monotonic()
    with _UPDATE_LOCK:
        cached = _UPDATE_CACHE
    if not force and cached is not None and now - cached[0] < UPDATE_TTL_SECONDS:
        return cached[1]
    info = check_for_update()
    with _UPDATE_LOCK:
        _UPDATE_CACHE = (time.monotonic(), info)
    return info


@router.get("/api/health")
def health() -> dict[str, str]:
    """Used launcher untuk menunggu server siap (tanpa token)."""
    return {"status": "ok", "app": APP_NAME, "version": __version__}


@router.get("/api/system/state")
def system_state(request: Request) -> dict[str, Any]:
    settings = request.app.state.settings
    return {
        "app": APP_NAME,
        "version": __version__,
        "host": request.url.hostname,
        "port": request.url.port,
        "settings": settings.describe(),
        "data_dir": str(data_dir()),
        "outputs_dir": str(outputs_dir()),
        "web_dir": str(web_dir()),
        "shutdown_available": callable(getattr(request.app.state, "shutdown", None)),
    }


@router.get("/api/system/update")
def update(force: bool = False) -> dict[str, Any]:
    """Status rilis terbaru; force=true melewati cache 15 menit."""
    return _update_info(force).payload()


@router.post("/api/system/shutdown")
def shutdown(request: Request) -> dict[str, str]:
    """Hentikan server dari halaman Pengaturan."""
    callback = getattr(request.app.state, "shutdown", None)
    if not callable(callback):
        return {"status": "unavailable"}
    callback()
    return {"status": "stopping"}
