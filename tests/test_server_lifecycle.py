"""Uji lifecycle cache global lewat lifespan create_app()."""

from __future__ import annotations

import tempfile
import threading
import time
import unittest
import warnings
from pathlib import Path

warnings.filterwarnings(
    "ignore", message="Using `httpx` with `starlette.testclient` is deprecated"
)

from fastapi.testclient import TestClient  # noqa: E402

from core import tom_worker_client, xmla_worker_client  # noqa: E402
from server.app import create_app  # noqa: E402
from server.presenters import (  # noqa: E402
    analysis_sessions,
    compare,
    table_sources,
)
from server.settings_store import SettingsStore  # noqa: E402


class _FakeWorker:
    def __init__(self) -> None:
        self.terminated = 0
        self._process = self
        self.running = True

    def poll(self):
        return None if self.running else 0

    def terminate(self) -> None:
        self.terminated += 1
        self.running = False


def wait_until(predicate, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return False


class LifespanCacheTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        root = Path(self._tmp.name)
        web = root / "web"
        web.mkdir()
        (web / "index.html").write_text("ok", encoding="utf-8")
        self.store = SettingsStore(
            root / "settings.json", registry_reader=lambda: {}
        )
        self.app = create_app(settings_store=self.store, web_root=web)

    def tearDown(self) -> None:
        analysis_sessions.reset_sessions()
        compare.reset()
        table_sources.reset()
        xmla_worker_client.stop_workers()
        tom_worker_client.stop_workers()

    def _seed_caches(self) -> tuple[_FakeWorker, _FakeWorker]:
        analysis_sessions._session("dataset-lifecycle")
        with compare._LOCK:
            compare._LAST_RESULT["items"] = [{"id": "stale"}]
        with table_sources._TABLE_SOURCE_LOCK:
            table_sources._TABLE_SOURCE_ROWS.append({"Workspace": "stale"})
        xmla_worker = _FakeWorker()
        tom_worker = _FakeWorker()
        with xmla_worker_client._WORKERS_LOCK:
            xmla_worker_client._WORKERS[("ep", "Model")] = xmla_worker
        with tom_worker_client._LOCK:
            tom_worker_client._WORKERS[("ep", "Model")] = tom_worker
        return xmla_worker, tom_worker

    def test_lifespan_resets_caches_on_startup_and_shutdown(self) -> None:
        stale_xmla, stale_tom = self._seed_caches()
        with TestClient(self.app):
            self.assertEqual(len(analysis_sessions._SESSIONS), 0)
            with compare._LOCK:
                self.assertEqual(compare._LAST_RESULT, {})
            with table_sources._TABLE_SOURCE_LOCK:
                self.assertEqual(table_sources._TABLE_SOURCE_ROWS, [])
            self.assertEqual(len(xmla_worker_client._WORKERS), 0)
            self.assertEqual(len(tom_worker_client._WORKERS), 0)
            self.assertEqual(stale_xmla.terminated, 1)
            self.assertEqual(stale_tom.terminated, 1)
            self._seed_caches()
        self.assertEqual(len(analysis_sessions._SESSIONS), 0)
        with compare._LOCK:
            self.assertEqual(compare._LAST_RESULT, {})
        with table_sources._TABLE_SOURCE_LOCK:
            self.assertEqual(table_sources._TABLE_SOURCE_ROWS, [])
        self.assertEqual(len(xmla_worker_client._WORKERS), 0)
        self.assertEqual(len(tom_worker_client._WORKERS), 0)

    def test_lifespan_cancels_running_job_on_shutdown(self) -> None:
        with TestClient(self.app):
            release = threading.Event()
            job = self.app.state.jobs.submit(
                "lifecycle",
                lambda log, cancel: cancel.wait(5) or release.wait(5),
            )
            self.assertTrue(wait_until(lambda: self.app.state.jobs.current is not None))
        self.assertEqual(job.status, "cancelled")
        self.assertTrue(wait_until(lambda: not job.running))
        release.set()


if __name__ == "__main__":
    unittest.main()
