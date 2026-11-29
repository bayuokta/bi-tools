"""Client server untuk worker TOM interaktif (proses Tk terpisah)."""

from __future__ import annotations

import json
import threading
from typing import Any

from .errors import ExtractionError
from .paths import cli_argv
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


_WORKERS: dict[tuple[str, str], TomWorkerClient] = {}
_LOCK = threading.RLock()


def get_tom_worker(endpoint: str, catalog: str) -> TomWorkerClient:
    key = (str(endpoint), str(catalog))
    with _LOCK:
        worker = _WORKERS.get(key)
        if worker is not None:
            process = getattr(worker, "_process", None)
            if process is not None and process.poll() is None:
                return worker
            worker.terminate()
            _WORKERS.pop(key, None)
        worker = TomWorkerClient(str(endpoint), str(catalog))
        _WORKERS[key] = worker
        return worker


def stop_workers() -> None:
    with _LOCK:
        for worker in _WORKERS.values():
            worker.terminate()
        _WORKERS.clear()
