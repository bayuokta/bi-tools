"""Endpoint Analisa Semantic Model: state, dataset, snapshot, run, export."""

from __future__ import annotations

from typing import Any, Mapping

from fastapi import APIRouter, HTTPException, Query, Request

from core.errors import ExtractionError
from core.requests import normalize_guid

from ..presenters import analysis as presenter
from . import settings_of, submit_job

router = APIRouter(prefix="/api/analysis", tags=["analysis"])


@router.get("/state")
def state(request: Request) -> dict[str, Any]:
    return presenter.build_state(settings_of(request))


@router.get("/workspaces/{workspace_id}/datasets")
def datasets(workspace_id: str, request: Request) -> dict[str, Any]:
    return presenter.datasets_payload(settings_of(request), workspace_id)


@router.get("/snapshot")
def snapshot(request: Request, dataset_id: str = Query(default="")) -> dict[str, Any]:
    return presenter.snapshot_payload(settings_of(request), dataset_id)


@router.get("/report-detail")
def report_detail(
    request: Request,
    dataset_id: str = Query(default=""),
    report_id: str = Query(default=""),
) -> dict[str, Any]:
    return presenter.report_detail_payload(settings_of(request), dataset_id, report_id)


@router.get("/lineage")
def lineage(
    request: Request,
    dataset_id: str = Query(default=""),
    kind: str = Query(default="column"),
    table: str = Query(default=""),
    name: str = Query(default=""),
    direction: str = Query(default="both"),
    depth: int = Query(default=4, ge=1, le=8),
    category: str = Query(default="all"),
    outline_mode: str = Query(default="compact"),
    report_id: str = Query(default=""),
) -> dict[str, Any]:
    return presenter.lineage_payload(
        settings_of(request),
        dataset_id,
        kind,
        table,
        name,
        direction=direction,
        depth=depth,
        category=category,
        outline_mode=outline_mode,
        report_id=report_id,
    )


@router.post("/lineage/export")
def lineage_export(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.export_lineage(settings_of(request), payload or {})


@router.post("/lineage/image")
def lineage_image(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.export_lineage_image(settings_of(request), payload or {})


@router.post("/dependencies/export")
def dependencies_export(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.export_dependencies(settings_of(request), payload or {})


@router.get("/details")
def details(
    request: Request,
    dataset_id: str = Query(default=""),
    kind: str = Query(default="column"),
    table: str = Query(default=""),
    name: str = Query(default=""),
    report_id: str = Query(default=""),
) -> dict[str, Any]:
    return presenter.details_payload(
        settings_of(request), dataset_id, kind, table, name, report_id=report_id
    )


@router.post("/preview", status_code=202)
def preview(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    dataset_id = str(data.get("dataset_id") or "").strip()
    table = str(data.get("table") or "").strip()
    name = str(data.get("name") or "").strip()
    kind = str(data.get("kind") or "column").strip().lower()
    if not dataset_id or not table or not name:
        raise HTTPException(
            status_code=400, detail="Select a column or measure first."
        )
    if kind not in {"column", "measure"}:
        raise HTTPException(status_code=400, detail="Item type must be column/measure.")
    limit = data.get("limit", 100)
    return submit_job(
        request,
        "analysis-preview",
        "Preview values",
        lambda log, cancel: presenter.preview_payload(
            store, dataset_id, kind, table, name, limit=limit
        ),
    )


@router.post("/raw-metadata", status_code=202)
def raw_metadata(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    dataset_id = str(data.get("dataset_id") or "").strip()
    table = str(data.get("table") or "").strip()
    name = str(data.get("name") or "").strip()
    kind = str(data.get("kind") or "column").strip().lower()
    report_id = str(data.get("report_id") or "").strip()
    if not dataset_id or not name:
        raise HTTPException(
            status_code=400, detail="Select an item first."
        )
    if kind not in {
        "column",
        "measure",
        "function",
        "hierarchy",
        "table",
        "report-measure",
    }:
        raise HTTPException(
            status_code=400,
            detail=(
                "Item type must be column, measure, function, hierarchy, "
                "table, or report-measure."
            ),
        )
    if kind != "function" and not table:
        raise HTTPException(status_code=400, detail="Select a table or item first.")
    return submit_job(
        request,
        "analysis-raw-metadata",
        "Raw metadata",
        lambda log, cancel: presenter.raw_metadata_payload(
            store, dataset_id, kind, table, name, report_id=report_id
        ),
    )


@router.post("/report-definition", status_code=202)
def report_definition(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    dataset_id = str(data.get("dataset_id") or "").strip()
    report_id = str(data.get("report_id") or "").strip()
    scope = str(data.get("scope") or "report").strip().lower()
    page_id = str(data.get("page_id") or "").strip()
    visual_id = str(data.get("visual_id") or "").strip()
    if not dataset_id or not report_id:
        raise HTTPException(status_code=400, detail="Choose a report first.")
    if scope not in {"report", "page", "visual"}:
        raise HTTPException(
            status_code=400, detail="Definition scope must be report, page, or visual."
        )
    if scope in {"page", "visual"} and not page_id:
        raise HTTPException(status_code=400, detail="Choose a page first.")
    if scope == "visual" and not visual_id:
        raise HTTPException(status_code=400, detail="Choose a visual first.")
    return submit_job(
        request,
        "analysis-report-definition",
        "Report definition",
        lambda log, cancel: presenter.report_definition_payload(
            store,
            dataset_id,
            report_id,
            scope=scope,
            page_id=page_id,
            visual_id=visual_id,
            log=log,
        ),
    )


@router.post("/tmsl", status_code=202)
def tmsl(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    dataset_id = str(data.get("dataset_id") or "").strip()
    if not dataset_id:
        raise HTTPException(status_code=400, detail="Choose a dataset first.")
    return submit_job(
        request,
        "analysis-tmsl",
        "Model details (TMSL)",
        lambda log, cancel: presenter.tmsl_payload(store, dataset_id, log=log),
    )


@router.post("/export/object")
def export_object(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.export_object(settings_of(request), payload or {})


@router.post("/export/uses")
def export_uses(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.export_uses(settings_of(request), payload or {})


@router.post("/run", status_code=202)
def run(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    store = settings_of(request)
    data = payload or {}
    if not data.get("workspace_id") or not data.get("dataset_id"):
        raise HTTPException(
            status_code=400, detail="Choose a workspace and semantic model first."
        )
    try:
        store.auth().validate()
    except ExtractionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return submit_job(
        request,
        "analysis",
        "Analisa Semantic Model",
        lambda log, cancel: presenter.run_job(store, data, log, cancel),
    )


@router.post("/table-sources/run", status_code=202)
def table_sources_run(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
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
        "analysis-table-sources",
        "Table sources",
        lambda log, cancel: presenter.run_table_sources_job(
            store, data, log, cancel
        ),
    )


@router.post("/table-sources/export")
def table_sources_export(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.export_table_sources(settings_of(request), payload or {})


@router.post("/preferences")
def preferences(
    request: Request, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    return presenter.save_preferences(settings_of(request), payload or {})


@router.post("/export")
def export(request: Request, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    return presenter.export(payload or {}, settings_of(request))
