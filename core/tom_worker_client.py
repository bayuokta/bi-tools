"""Client server untuk worker TOM interaktif (proses Tk terpisah)."""

from __future__ import annotations

from collections import OrderedDict
import json
import threading
from typing import Any, Callable

from .errors import ExtractionError
from .paths import cli_argv
from .worker_cache import (
    DEFAULT_MAX_WORKERS,
    cache_stats,
    get_cached_worker,
    put_cached_worker,
    stop_cached_workers,
)
from .worker_client import JsonWorkerClient


class TomWorkerClient(JsonWorkerClient):
    """Worker TOM: inventory/refresh/export/snapshot lewat IPC JSON."""

    label = "TOM worker"

    def __init__(self, endpoint: str, catalog: str) -> None:
        self.endpoint = endpoint
        self.catalog = catalog
        super().__init__(cli_argv(["tom-worker"]))
        try:
            self._request(
                {"op": "open", "endpoint": endpoint, "catalog": catalog},
                timeout=900,
            )
        except Exception:
            self.terminate()
            raise

    def inventory(self) -> list[dict[str, Any]]:
        response = self._request({"op": "inventory"}, timeout=300)
        rows = response.get("partitions")
        return rows if isinstance(rows, list) else []

    def refresh(
        self, targets: list[dict[str, str]], refresh_type: str
    ) -> list[dict[str, Any]]:
        response = self._request(
            {"op": "refresh", "targets": targets, "refresh_type": refresh_type},
            timeout=1800,
        )
        rows = response.get("partitions")
        return rows if isinstance(rows, list) else []

    def export(self, target: str) -> dict[str, Any]:
        """Ekspor definisi model (TMDL + TMSL) ke folder ``target``."""
        response = self._request({"op": "export", "target": str(target)}, timeout=1800)
        return {
            "files": int(response.get("files") or 0),
            "bytes": int(response.get("bytes") or 0),
            "catalog": str(response.get("catalog") or self.catalog),
        }

    def snapshot(self, options: dict[str, Any]) -> dict[str, Any]:
        response = self._request(
            {"op": "snapshot", "options": options}, timeout=600
        )
        value = response.get("snapshot")
        try:
            data = json.loads(value) if isinstance(value, str) else value
        except ValueError as exc:
            raise ExtractionError(f"Invalid TOM snapshot: {exc}") from exc
        if not isinstance(data, dict):
            raise ExtractionError("The TOM snapshot contains no comparable objects.")
        return data


MAX_WORKERS = DEFAULT_MAX_WORKERS
_WORKERS: "OrderedDict[tuple[str, str], TomWorkerClient]" = OrderedDict()
_WORKER_STARTED: dict[tuple[str, str], float] = {}
_LOCK = threading.RLock()


def _worker_alive(worker: Any) -> bool:
    process = getattr(worker, "_process", None)
    return process is None or process.poll() is None


def get_tom_worker(
    endpoint: str,
    catalog: str,
    *,
    log: Callable[[str], None] | None = None,
) -> TomWorkerClient:
    key = (str(endpoint), str(catalog))
    worker = get_cached_worker(
        _WORKERS,
        _LOCK,
        key,
        _worker_alive,
        started=_WORKER_STARTED,
    )
    if worker is not None:
        return worker
    if log is not None:
        log("Waiting for TOM login...")
    worker = TomWorkerClient(str(endpoint), str(catalog))
    evicted = put_cached_worker(
        _WORKERS,
        _LOCK,
        key,
        worker,
        limit=MAX_WORKERS,
        started=_WORKER_STARTED,
    )
    if log is not None and evicted:
        for victim_key in evicted:
            log(
                f"TOM worker cache: evicted {victim_key[0]} / {victim_key[1]} "
                f"(limit {MAX_WORKERS})."
            )
    return worker


def worker_cache_stats() -> dict[str, Any]:
    """Jumlah dan umur worker TOM yang sedang di-cache."""
    return cache_stats(
        _WORKERS,
        _LOCK,
        label="TOM",
        limit=MAX_WORKERS,
        started=_WORKER_STARTED,
    )


def stop_workers() -> None:
    stop_cached_workers(_WORKERS, _LOCK, started=_WORKER_STARTED)
