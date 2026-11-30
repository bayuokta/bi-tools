"""Presenter Lineage untuk web: pencarian, lineage dua arah, kanvas, ekspor."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from core.analysis_export import write_lineage_image
from core.errors import ExtractionError
from core.lineage_layout import LayoutGraph, build_graph
from core.lineage_service import (
    database_summary,
    export_csv,
    node_detail,
    read_connection,
    search_nodes,
    two_way_lineage,
)
from core.paths import outputs_dir

from ..settings_store import SettingsStore
from ..shared_db import active_database_path

DEFAULT_DEPTH = 3
MAX_DEPTH = 15
SEARCH_LIMIT = 100


def _node_types(database: Path) -> list[str]:
    if not database.exists():
        return []
    try:
        with read_connection(database) as conn:
            rows = conn.execute(
                "SELECT DISTINCT node_type FROM nodes "
                "WHERE is_active = 1 AND node_type <> '' ORDER BY node_type"
            ).fetchall()
    except Exception:  # noqa: BLE001 - katalog opsional
        return []
    return [str(row[0]) for row in rows]


def build_state(store: SettingsStore) -> dict[str, Any]:
    database = active_database_path(store)
    summary = database_summary(database)
    if not summary.exists:
        status = "The database does not exist yet. Run Data sync in Settings."
    elif not summary.readable and summary.error:
        status = f"Database could not be read: {summary.error}"
    elif not summary.readable:
        status = "No lineage data yet. Run Data sync in Settings."
    else:
        status = f"{summary.items} item · {summary.workspaces} workspace"
    return {
        "database": str(database),
        "exists": summary.exists,
        "readable": summary.readable,
        "items": summary.items,
        "workspaces": summary.workspaces,
        "last_scan": summary.last_scan,
        "modified": summary.modified,
        "error": summary.error,
        "status": status,
        "node_types": _node_types(database),
        "depth": DEFAULT_DEPTH,
        "direction": "upstream",
    }


def search(
    store: SettingsStore,
    query: str,
    workspace: str = "",
    node_type: str = "",
    limit: int = SEARCH_LIMIT,
) -> dict[str, Any]:
    database = active_database_path(store)
    if not database_summary(database).readable:
        raise ExtractionError(
            "The lineage database is not ready. Run Data sync in Settings."
        )
    text = str(query or "").strip()
    space = str(workspace or "").strip()
    kind = str(node_type or "").strip()
    if not text and not space and not kind:
        return {"results": [], "message": "Enter a keyword or filter first."}
    rows = search_nodes(database, text, space, kind, limit=max(1, int(limit)))
    capped = len(rows) >= limit
    message = f"{len(rows)} results" + (
        " (limit reached; refine the keyword)" if capped else ""
    )
    return {"results": rows, "message": message}


def _graph_payload(graph: LayoutGraph) -> dict[str, Any]:
    return {
        "root": graph.root.node_id,
        "truncated": int(graph.truncated),
        "nodes": [
            {
                "id": node.node_id,
                "type": node.node_type,
                "name": node.name,
                "workspace": node.workspace_name or "",
                "depth": node.depth,
                "column": node.column,
                "row": node.row,
                "side": node.side,
                "payload": node.payload,
            }
            for node in graph.nodes
        ],
        "edges": [
            {
                "source": edge.source_id,
                "target": edge.target_id,
                "type": edge.edge_type,
            }
            for edge in graph.edges
        ],
    }


def node_payload(
    store: SettingsStore,
    node_id: str,
    direction: str = "upstream",
    depth: int = DEFAULT_DEPTH,
) -> dict[str, Any]:
    database = active_database_path(store)
    ident = str(node_id or "").strip()
    if not ident:
        raise ExtractionError("No lineage node selected.")
    depth = max(1, min(MAX_DEPTH, int(depth)))
    down, up = two_way_lineage(database, ident, depth)
    if down is None and up is None:
        raise ExtractionError(
            "Node was not found in the lineage database. Run the scan again."
        )
    selected = down if direction == "downstream" else up
    if selected is None:
        selected = {"root": (down or up or {}).get("root"), "nodes": []}
    detail = node_detail(database, ident) or selected.get("root") or {}
    graph = build_graph(downstream=down, upstream=up)
    return {
        "node": detail,
        "root": selected.get("root") or detail,
        "result": selected,
        "graph": _graph_payload(graph),
        "direction": "downstream" if direction == "downstream" else "upstream",
        "depth": depth,
        "upstream_count": len((up or {}).get("nodes") or []),
        "downstream_count": len((down or {}).get("nodes") or []),
        "truncated": int(graph.truncated),
    }


def _safe_name(value: str) -> str:
    text = re.sub(r"[^A-Za-z0-9._ -]+", "_", value or "").strip(" ._")
    return text[:80] or "lineage"


def export(
    store: SettingsStore,
    node_id: str,
    direction: str = "upstream",
    depth: int = DEFAULT_DEPTH,
) -> dict[str, Any]:
    payload = node_payload(store, node_id, direction, depth)
    result = payload["result"]
    root_name = str((result.get("root") or {}).get("name") or "lineage")
    target = outputs_dir() / f"Lineage_{_safe_name(root_name)}.csv"
    written = export_csv(target, result)
    return {
        "path": str(written),
        "size": written.stat().st_size if written.exists() else 0,
        "items": len(result.get("nodes") or []),
    }


def export_lineage_image(
    store: SettingsStore, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Tulis SVG/PNG kanvas Lineage yang dikirim klien ke ``outputs``.

    Gambar dibuat di browser dari graph yang sedang tampil, lalu divalidasi dan
    ditulis server supaya hanya berkas gambar yang sah yang masuk folder hasil.
    """
    data = payload or {}
    node_id = str(data.get("node_id") or "").strip()
    if not node_id:
        raise ExtractionError("No lineage node selected.")
    detail = node_detail(active_database_path(store), node_id)
    if not detail:
        raise ExtractionError(
            "Node was not found in the lineage database. Run the scan again."
        )
    root_name = str(detail.get("name") or "lineage")
    image_format = str(data.get("format") or "svg").strip().lower()
    content = str(data.get("data") or "")
    try:
        written = write_lineage_image(
            content,
            outputs_dir(),
            table="",
            name="",
            image_format=image_format,
            file_stem=f"Lineage_{_safe_name(root_name)}",
        )
    except ValueError as exc:
        raise ExtractionError(str(exc)) from exc
    except OSError as exc:
        raise ExtractionError(
            f"Could not write the lineage image: {exc}. Close the file if it is open."
        ) from exc
    return {
        "path": str(written["path"]),
        "size": int(written["bytes"]),
        "format": str(written["format"]),
    }
