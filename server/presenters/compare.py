"""Presenter perbandingan semantic model (read-only).

Alur: baca metadata dua sumber lewat XMLA/Desktop, bandingkan, simpan hasil
terakhir di memori untuk ekspor/script. Tidak ada jalur tulis ke model.
"""

from __future__ import annotations

import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Mapping

from core.auth import EntraTokens
from core.compare_export import (
    default_compare_stem,
    write_compare_csv,
    write_compare_script,
)
from core.errors import ExtractionError
from core.compare_service import read_snapshot
from core.model_compare import compare_snapshots, item_diff, normalize_options
from core.paths import outputs_dir
from core.requests import CompareRequest, CompareSide
from core.usage_service import resolve_names
from core.xmla_client import workspace_endpoint

from ..settings_store import SettingsStore
from ..shared_db import active_database_path
from .metadata import instances_payload, workspaces_payload

_LOCK = threading.Lock()
_LAST_RESULT: dict[str, Any] = {}
_LIGHT_ITEM_KEYS = (
    "id",
    "type",
    "key",
    "name",
    "source_name",
    "target_name",
    "parent",
    "status",
    "action",
    "properties",
)


def _light_result(result: Mapping[str, Any]) -> dict[str, Any]:
    """Payload job/Browser tanpa definisi penuh dan diff semua item."""
    items = [
        {
            key: item.get(key)
            for key in _LIGHT_ITEM_KEYS
        }
        for item in (result.get("items") or [])
        if isinstance(item, Mapping)
    ]
    return {
        "options": result.get("options") or {},
        "items": items,
        "warnings": list(result.get("warnings") or []),
        "stats": result.get("stats") or {},
        "generated_at": result.get("generated_at") or "",
        "source": result.get("source") or {},
        "target": result.get("target") or {},
        "read_only": True,
    }


def build_state(store: SettingsStore) -> dict[str, Any]:
    """Workspace katalog + instance Desktop untuk picker compare."""
    catalog = workspaces_payload(store)
    instances = instances_payload()
    return {
        "database": catalog.get("database") or "",
        "hint": catalog.get("hint") or "",
        "workspaces": catalog.get("workspaces") or [],
        "instances": instances.get("instances") or [],
        "instance_hint": instances.get("hint") or "",
    }


def _side_label(side: CompareSide, snapshot: Mapping[str, Any] | None = None) -> str:
    if side.kind == "desktop":
        model = (snapshot or {}).get("model") or {}
        name = str(model.get("name") if isinstance(model, Mapping) else "") or side.catalog
        return f"{name} · localhost:{side.port}"
    workspace = side.workspace_name or side.workspace_id
    dataset = side.dataset_name or side.dataset_id
    return f"{workspace} / {dataset}"


def _read_side(
    store: SettingsStore,
    side: CompareSide,
    options: Mapping[str, Any],
    log: Any,
    should_stop: Any = None,
) -> tuple[dict[str, Any], str]:
    """Baca snapshot TOM satu sisi lewat proses CLI anak (tanpa ADOMD)."""
    if side.kind == "desktop":
        log(f"Reading Desktop localhost:{side.port} via TOM…")
        snapshot = read_snapshot(
            port=side.port,
            catalog=side.catalog,
            options=options,
            should_stop=should_stop,
        )
        label = _side_label(side, snapshot)
        log(f"Desktop read: {label}")
        return snapshot, label

    principal: Any = store.auth()
    principal.validate()
    body = side.to_payload()
    workspace_name = str(body.get("workspace_name") or "").strip()
    dataset_name = str(body.get("dataset_name") or "").strip()
    if not workspace_name or not dataset_name:
        database = active_database_path(store)
        workspace_name, dataset_name = resolve_names(
            database, side.workspace_id, side.dataset_id
        )
    endpoint = workspace_endpoint(principal.tenant_id or "myorg", workspace_name)
    tokens = EntraTokens(principal)
    log(f"Reading dataset '{dataset_name}' via TOM…")
    snapshot = read_snapshot(
        endpoint=endpoint,
        catalog=dataset_name,
        tokens=tokens,
        options=options,
        interactive=getattr(principal, "interactive_xmla", False),
        should_stop=should_stop,
    )
    label = _side_label(
        CompareSide(
            kind="dataset",
            workspace_id=side.workspace_id,
            dataset_id=side.dataset_id,
            workspace_name=workspace_name,
            dataset_name=dataset_name,
        ),
        snapshot,
    )
    log(f"Dataset read: {label}")
    return snapshot, label

def run_job(
    store: SettingsStore, payload: Mapping[str, Any], log: Any, cancel: Any
) -> dict[str, Any]:
    """Baca dua model dan kembalikan hasil perbandingan read-only."""
    request = CompareRequest.from_payload(payload)
    options = normalize_options(request.options)
    if cancel.is_set():
        raise ExtractionError("Comparison cancelled.")
    log(f"Source: {_side_label(request.source)}")
    log(f"Target: {_side_label(request.target)}")
    should_stop = getattr(cancel, "is_set", None)
    source, source_label = _read_side(
        store, request.source, options, log, should_stop=should_stop
    )
    if cancel.is_set():
        raise ExtractionError("Comparison cancelled.")
    target, target_label = _read_side(
        store, request.target, options, log, should_stop=should_stop
    )
    result = compare_snapshots(source, target, options, include_diff=False)
    result.update(
        {
            "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "source": {"label": source_label, **request.source.to_payload()},
            "target": {"label": target_label, **request.target.to_payload()},
            "read_only": True,
        }
    )
    stats = result.get("stats") or {}
    log(
        "Comparison finished: "
        f"{stats.get('same', 0)} same · {stats.get('different', 0)} different · "
        f"{stats.get('source_only', 0)} source only · "
        f"{stats.get('target_only', 0)} target only."
    )
    with _LOCK:
        _LAST_RESULT.clear()
        _LAST_RESULT.update(result)
    return _light_result(result)


def reset() -> None:
    """Kosongkan hasil perbandingan terakhir (lifespan/uji)."""
    with _LOCK:
        _LAST_RESULT.clear()


def _last_result() -> dict[str, Any]:
    with _LOCK:
        if not _LAST_RESULT:
            raise ExtractionError(
                "No comparison results yet. Run a comparison first."
            )
        return dict(_LAST_RESULT)


def item_detail(item_id: str) -> dict[str, Any]:
    """Definisi lengkap + diff lazy untuk satu item hasil compare terakhir."""
    wanted = str(item_id or "").strip()
    if not wanted:
        raise ExtractionError("Compare item id is required.")
    result = _last_result()
    for entry in result.get("items") or []:
        if isinstance(entry, Mapping) and str(entry.get("id") or "") == wanted:
            detail = dict(entry)
            detail["diff"] = item_diff(entry)
            return detail
    raise ExtractionError(f"Compare item was not found: {wanted}.")


def _target_path(stem: str, suffix: str) -> Path:
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return outputs_dir() / f"{stem}_{stamp}{suffix}"


def export_csv() -> dict[str, Any]:
    """Ekspor seluruh item hasil terakhir ke CSV."""
    result = _last_result()
    source = str((result.get("source") or {}).get("label") or "Source")
    target = str((result.get("target") or {}).get("label") or "Target")
    path = _target_path(default_compare_stem(source, target), ".csv")
    write_compare_csv(result, path)
    return {"path": str(path), "size": path.stat().st_size if path.exists() else 0}


def generate_script() -> dict[str, Any]:
    """Tulis manifest script TMSL pratinjau (tidak dieksekusi)."""
    result = _last_result()
    source = str((result.get("source") or {}).get("label") or "Source")
    target = str((result.get("target") or {}).get("label") or "Target")
    path = _target_path(default_compare_stem(source, target) + "_script", ".json")
    write_compare_script(result, path)
    return {"path": str(path), "size": path.stat().st_size if path.exists() else 0}
