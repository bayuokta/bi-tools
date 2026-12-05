"""Endpoint log sesi untuk console log web."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from ..logs import SessionLog

router = APIRouter(prefix="/api/logs", tags=["logs"])


def _log_of(request: Request) -> SessionLog:
    return request.app.state.logs


@router.get("")
def recent(request: Request) -> dict[str, Any]:
    """Baris log terakhir (dipakai uji dan fallback tanpa SSE)."""
    return {"lines": _log_of(request).lines()}


@router.get("/stream")
def stream(
    request: Request,
    index: int = Query(default=0, ge=0),
) -> StreamingResponse:
    """Aliran SSE log sesi; tidak berakhir sampai klien memutus koneksi."""
    return StreamingResponse(
        _log_of(request).stream(index),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
