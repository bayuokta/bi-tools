"""Client server untuk worker ADOMD interaktif (proses Tk + message loop)."""

from __future__ import annotations

from collections import OrderedDict
import threading
from typing import Any, Callable

from .paths import cli_argv
from .worker_cache import (
    DEFAULT_MAX_WORKERS,
    cache_stats,
    get_cached_worker,
    put_cached_worker,
    stop_cached_workers,
)
from .worker_client import JsonWorkerClient
from .xmla_client import DMV_RE, XmlaError

# Login MSOLAP tidak punya timeout sendiri; batasi agar job tidak menggantung.
OPEN_TIMEOUT_SECONDS = 300.0
LOGIN_WAIT_MESSAGE = (
    "Waiting for XMLA login: complete the 'BI Tools - XMLA login' window..."
)
LOGIN_DONE_MESSAGE = "XMLA login completed."


def open_timeout_message(seconds: float) -> str:
    return (
        f"XMLA login did not complete within {int(seconds)} detik. "
        "Ulangi analisa lalu selesaikan jendela 'BI Tools - XMLA login'."
    )


class WorkerXmlaClient(JsonWorkerClient):
    """Antarmuka mirip :class:`core.xmla_client.XmlaClient` lewat IPC JSON."""

    label = "XMLA worker"
    error_cls = XmlaError
    timeout_hint = "Complete the login dialog that appears."

    def __init__(self, endpoint: str, catalog: str) -> None:
        self.endpoint = endpoint
        self.catalog = catalog
        self.connection = None
        self.command_cls = None
        self.catalog_info: dict[str, Any] = {}
        self.server_version = ""
        self.connection_string = ""
        super().__init__(cli_argv(["xmla-worker"]))
        try:
            response = self._request(
                {"op": "open", "endpoint": endpoint, "catalog": catalog},
                timeout=OPEN_TIMEOUT_SECONDS,
                timeout_message=open_timeout_message(OPEN_TIMEOUT_SECONDS),
            )
        except Exception:
            self.terminate()
            raise
        self.server_version = str(response.get("server_version") or "")
        self.connection_string = f"Data Source={endpoint}; Initial Catalog={catalog}"

    def query_sql(self, sql: str, timeout: int | None = None) -> list[dict[str, Any]]:
        response = self._request(
            {"op": "query", "query": sql, "timeout": timeout},
            timeout=max(120, int(timeout or 120) + 30),
        )
        rows = response.get("rows")
        return rows if isinstance(rows, list) else []

    def query(self, dmv: str) -> list[dict[str, Any]]:
        if not DMV_RE.match(dmv):
            raise XmlaError(f"Invalid DMV name: {dmv}")
        response = self._request({"op": "dmv", "dmv": dmv}, timeout=180)
        rows = response.get("rows")
        return rows if isinstance(rows, list) else []

    def change_catalog(self, catalog: str) -> None:
        """Pindah catalog pada worker yang sama (satu login per workspace)."""
        name = str(catalog or "").strip()
        if not name:
            raise XmlaError("Catalog is required.")
        if name == self.catalog:
            return
        self._request({"op": "change_catalog", "catalog": name}, timeout=120)
        self.catalog = name
        self.connection_string = (
            f"Data Source={self.endpoint}; Initial Catalog={name}"
        )


MAX_WORKERS = DEFAULT_MAX_WORKERS
_WORKERS: "OrderedDict[tuple[str, str], WorkerXmlaClient]" = OrderedDict()
_WORKER_STARTED: dict[tuple[str, str], float] = {}
_WORKERS_LOCK = threading.RLock()


def _worker_alive(worker: Any) -> bool:
    process = getattr(worker, "_process", None)
    return process is None or process.poll() is None


def get_worker_client(
    endpoint: str, catalog: str, *, log: Callable[[str], None] | None = None
) -> WorkerXmlaClient:
    key = (str(endpoint), str(catalog))
    worker = get_cached_worker(
        _WORKERS,
        _WORKERS_LOCK,
        key,
        _worker_alive,
        started=_WORKER_STARTED,
    )
    if worker is not None:
        return worker
    if log is not None:
        log(LOGIN_WAIT_MESSAGE)
    try:
        worker = WorkerXmlaClient(str(endpoint), str(catalog))
    except Exception:
        if log is not None:
            log("XMLA login failed.")
        raise
    evicted = put_cached_worker(
        _WORKERS,
        _WORKERS_LOCK,
        key,
        worker,
        limit=MAX_WORKERS,
        started=_WORKER_STARTED,
    )
    if log is not None and evicted:
        for victim_key in evicted:
            log(
                f"XMLA worker cache: evicted {victim_key[0]} / {victim_key[1]} "
                f"(limit {MAX_WORKERS})."
            )
    if log is not None:
        log(LOGIN_DONE_MESSAGE)
    return worker


def get_workspace_worker_client(
    endpoint: str, catalog: str, *, log: Callable[[str], None] | None = None
) -> WorkerXmlaClient:
    """Worker yang dipakai ulang lintas catalog dalam satu workspace.

    Login MSOLAP hanya sekali per workspace; catalog berikutnya dipindah lewat
    ``AdomdConnection.ChangeDatabase``. Kunci cache memakai ``"*"`` agar tidak
    bertabrakan dengan worker per catalog yang dipakai analisa biasa.
    """
    endpoint = str(endpoint)
    catalog = str(catalog)
    key = (endpoint, "*")
    worker = get_cached_worker(
        _WORKERS,
        _WORKERS_LOCK,
        key,
        _worker_alive,
        started=_WORKER_STARTED,
    )
    if worker is not None:
        # Jangan menahan lock global selama IPC change_catalog.
        with worker.exclusive():
            worker.change_catalog(catalog)
        return worker
    if log is not None:
        log(LOGIN_WAIT_MESSAGE)
    try:
        worker = WorkerXmlaClient(endpoint, catalog)
    except Exception:
        if log is not None:
            log("XMLA login failed.")
        raise
    evicted = put_cached_worker(
        _WORKERS,
        _WORKERS_LOCK,
        key,
        worker,
        limit=MAX_WORKERS,
        started=_WORKER_STARTED,
    )
    if log is not None and evicted:
        for victim_key in evicted:
            log(
                f"XMLA worker cache: evicted {victim_key[0]} / {victim_key[1]} "
                f"(limit {MAX_WORKERS})."
            )
    if log is not None:
        log(LOGIN_DONE_MESSAGE)
    return worker


def worker_cache_stats() -> dict[str, Any]:
    """Jumlah dan umur worker XMLA yang sedang di-cache."""
    return cache_stats(
        _WORKERS,
        _WORKERS_LOCK,
        label="XMLA",
        limit=MAX_WORKERS,
        started=_WORKER_STARTED,
    )


def stop_workers() -> None:
    stop_cached_workers(_WORKERS, _WORKERS_LOCK, started=_WORKER_STARTED)
