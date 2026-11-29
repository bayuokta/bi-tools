"""Presenter alur gabungan ekstraksi metadata dan Generate TSD."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Mapping

from core.errors import ExtractionError
from core.requests import split_scope

from ..settings_store import SettingsStore
from . import metadata as metadata_presenter
from . import tsd as tsd_presenter


def _service_ids(meta: Mapping[str, Any]) -> tuple[str, str]:
    workspace = str(
        meta.get("report_workspace_id") or meta.get("workspace_id") or ""
    ).strip()
    report_id = str(meta.get("report_id") or "").strip()
    return workspace, report_id


def _report_name(meta: Mapping[str, Any], report_id: str) -> str:
    name = str(meta.get("report_name") or "").strip()
    if not name:
        names = meta.get("report_names") or {}
        if isinstance(names, Mapping):
            name = str(names.get(report_id) or "").strip()
    if not name and str(meta.get("source") or "local") != "service":
        pbix = str(meta.get("pbix") or "").strip()
        if pbix:
            name = Path(pbix).stem
    return name


def validate(store: SettingsStore, payload: Mapping[str, Any]) -> None:
    """Validasi awal agar kesalahan sederhana dijawab 400 sebelum job dimulai."""
    meta = dict(payload.get("metadata") or {})
    tsd = dict(payload.get("tsd") or {})
    source = str(meta.get("source") or "local").strip()
    scope = str(meta.get("scope") or "both").strip()
    wants_report, _ = split_scope(scope)
    if not wants_report:
        raise ExtractionError(
            "TSD generation needs Report or Report + semantic model scope."
        )
    if source == "service" and (meta.get("report_ids") or []):
        raise ExtractionError(
            "Batch extraction only creates workbooks; generate the TSD per report."
        )
    # Validasi sumber (path .pbix, workspace/catalog, kredensial) dan opsi TSD.
    metadata_presenter.build_request(store, meta)
    tsd_presenter.validate_options(store, tsd)
    if bool(tsd.get("screenshots")):
        if source != "service":
            raise ExtractionError(
                "Screenshots need a Power BI Service report; Desktop sources "
                "cannot be captured."
            )
        workspace, report_id = _service_ids(meta)
        if not workspace or not report_id:
            raise ExtractionError(
                "Choose the report workspace and report for screenshots."
            )


def run_job(
    store: SettingsStore, payload: Mapping[str, Any], log: Any, cancel: Any
) -> dict[str, Any]:
    """Jalankan extraction lalu TSD pada thread job yang sama."""
    meta_payload = dict(payload.get("metadata") or {})
    tsd_payload = dict(payload.get("tsd") or {})
    source = str(meta_payload.get("source") or "local").strip()

    log("Phase 1/2: metadata extraction")
    meta = metadata_presenter.run_job(store, meta_payload, log, cancel)
    report_out = str(meta.get("report_out") or "").strip()
    if not report_out:
        raise ExtractionError(
            "Metadata extraction did not produce Report_Metadata.xlsx."
        )
    if cancel is not None and cancel.is_set():
        return {"metadata": meta, "tsd": None, "tsd_error": ""}

    data = dict(tsd_payload)
    data["report_workbook"] = report_out
    data["model_workbook"] = str(meta.get("model_out") or "")
    data["out_dir"] = str(data.get("out_dir") or meta.get("out_dir") or "")
    name = _report_name(meta_payload, str(meta.get("report_id") or ""))
    if name and not str(data.get("report_name") or "").strip():
        data["report_name"] = name
    workspace = str(meta.get("workspace_id") or "").strip()
    report_id = str(meta.get("report_id") or "").strip()
    if source == "service":
        if workspace:
            data["workspace_id"] = workspace
        if report_id:
            data["report_id"] = report_id
    else:
        data["screenshots"] = False

    log("Phase 2/2: TSD document")
    try:
        tsd_result = tsd_presenter.run_job(store, data, log, cancel)
    except Exception as exc:  # noqa: BLE001 - extraction sudah selesai
        message = str(exc) or exc.__class__.__name__
        log(f"WARNING: TSD generation failed: {message}")
        return {"metadata": meta, "tsd": None, "tsd_error": message}
    return {"metadata": meta, "tsd": tsd_result, "tsd_error": ""}
