"""Endpoint halaman Table sources (peta tabel Power BI -> tabel sumber M)."""

from __future__ import annotations

from typing import Any, Mapping

from fastapi import APIRouter, HTTPException, Request

from core.errors import ExtractionError
from core.requests import normalize_guid

from ..presenters import table_sources as presenter
from . import settings_of, submit_job

router = APIRouter(prefix="/api/table-sources", tags=["table-sources"])


@router.get("/state")
def state(request: Request) -> dict[str, Any]:
    return presenter.build_state(settings_of(request))


@router.get("/workspaces/{workspace_id}/datasets")
def datasets(workspace_id: str, request: Request) -> dict[str, Any]:
    try:
        return presenter.datasets_payload(settings_of(request), workspace_id)
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/run", status_code=202)
def run(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    targets = data.get("targets") or []
    workspaces = data.get("workspaces") or []
    if not targets and not (data.get("all_datasets") and workspaces):
        raise HTTPException(
            status_code=400,
            detail="Choose at least one workspace and semantic model.",
        )
    try:
        if targets:
            if not isinstance(targets, list):
                raise ExtractionError("Invalid semantic model targets.")
            for item in targets:
                if not isinstance(item, Mapping):
                    raise ExtractionError("Invalid semantic model target.")
                normalize_guid(str(item.get("workspace_id") or ""), "Workspace ID")
                normalize_guid(
                    str(item.get("dataset_id") or ""), "Semantic model ID"
                )
        else:
            if not isinstance(workspaces, list):
                raise ExtractionError("Invalid workspace selection.")
            for item in workspaces:
                if isinstance(item, Mapping):
                    workspace_id = item.get("id") or item.get("workspace_id") or ""
                else:
                    workspace_id = item
                normalize_guid(str(workspace_id or ""), "Workspace ID")
        store.auth().validate()
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return submit_job(
        request,
        "table-sources",
        "Table sources",
        lambda log, cancel: presenter.run_table_sources_job(
            store, data, log, cancel
        ),
    )


@router.post("/export")
def export(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    try:
        return presenter.export_table_sources(settings_of(request), payload or {})
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
