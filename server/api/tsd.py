"""Endpoint Generate TSD: state, render, capture, cache, sidecar, preview."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from core.errors import ExtractionError

from ..presenters import pipeline, tsd as presenter
from . import settings_of, submit_job

router = APIRouter(prefix="/api/tsd", tags=["tsd"])


class ManualSaveIn(BaseModel):
    path: str = ""
    data: Any = None


class RunAllIn(BaseModel):
    metadata: dict[str, Any] = Field(default_factory=dict)
    tsd: dict[str, Any] = Field(default_factory=dict)



@router.get("/state")
def state(request: Request) -> dict[str, Any]:
    return presenter.build_state(settings_of(request))


@router.get("/rls")
def rls(
    request: Request,
    workspace_id: str = Query(default=""),
    report_id: str = Query(default=""),
) -> dict[str, Any]:
    if not str(workspace_id or "").strip() or not str(report_id or "").strip():
        raise HTTPException(
            status_code=400,
            detail="Choose a Power BI Service workspace and report first.",
        )
    try:
        return presenter.dataset_rls_status(
            settings_of(request), workspace_id, report_id
        )
    except ExtractionError as exc:
        # Status check yang gagal (belum login/akses) bukan error job; UI
        # menampilkan field RLS dengan warning dan capture mendeteksi ulang.
        return {"known": False, "message": str(exc)}


@router.post("/state")
def inspect(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    return presenter.build_state(settings_of(request), payload or {})


@router.post("/run-all", status_code=202)
def run_all(request: Request, payload: RunAllIn) -> dict[str, Any]:
    store = settings_of(request)
    data = payload.model_dump()
    try:
        pipeline.validate(store, data)
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return submit_job(
        request,
        "pipeline",
        "Extraction + TSD",
        lambda log, cancel: pipeline.run_job(store, data, log, cancel),
    )


@router.post("/run", status_code=202)
def run(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    try:
        presenter.build_request(store, presenter.normalize(store, data))
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return submit_job(
        request,
        "tsd",
        "Generate TSD",
        lambda log, cancel: presenter.run_job(store, data, log, cancel),
    )


@router.post("/capture", status_code=202)
def capture(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    try:
        presenter.build_capture_options(
            store, presenter.normalize(store, data), refresh=True
        )
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return submit_job(
        request,
        "tsd_capture",
        "Ambil screenshot report",
        lambda log, cancel: presenter.capture_job(store, data, log, cancel),
    )


@router.post("/cache/clear")
def clear_cache(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.clear_cache(settings_of(request), payload or {})


@router.get("/manual")
def manual(request: Request, path: str = Query(default="")) -> dict[str, Any]:
    store = settings_of(request)
    return presenter.manual_state(store, {"manual_path": path} if path else {})


@router.put("/manual")
def save_manual(payload: ManualSaveIn, request: Request) -> dict[str, Any]:
    return presenter.save_manual_file(
        settings_of(request), payload.path, payload.data if payload.data is not None else {}
    )


@router.get("/preview")
def preview(request: Request, path: str = Query(default="")) -> FileResponse:
    target = presenter.preview_path(settings_of(request), path)
    return FileResponse(
        target,
        media_type="text/html; charset=utf-8",
        headers={
            "Content-Security-Policy": (
                "default-src 'none'; img-src data:; style-src 'unsafe-inline'; "
                "font-src data:"
            ),
            "Cache-Control": "no-store",
        },
    )
