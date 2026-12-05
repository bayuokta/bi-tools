"""Uji log sesi server dan middleware request API."""

from __future__ import annotations

import tempfile
import unittest
import warnings
from pathlib import Path

warnings.filterwarnings(
    "ignore", message="Using `httpx` with `starlette.testclient` is deprecated"
)

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from server.app import create_app  # noqa: E402
from server.logs import RequestLogMiddleware, SessionLog  # noqa: E402
from server.settings_store import SettingsStore  # noqa: E402


class SessionLogTests(unittest.TestCase):
    def test_log_format_cap_and_stream(self) -> None:
        log = SessionLog(max_lines=3)
        log.log("info", "api", "one")
        log.log("warn", "ui", "two")
        log.log("error", "job", "three")
        log.log("debug", "xmla", "four")
        lines = log.lines()
        self.assertEqual(len(lines), 3)
        self.assertEqual(lines[0], "WARN|UI|two")
        self.assertEqual(lines[-1], "DEBUG|XMLA|four")
        stream = log.stream(0, ping=0.01)
        first = next(stream)
        self.assertIn("event: log", first)
        self.assertIn("WARN|UI|two", first)
        stream.close()

    def test_stop_ends_the_stream(self) -> None:
        log = SessionLog()
        log.log("info", "app", "one")
        stream = log.stream(0, ping=0.01)
        self.assertIn("one", next(stream))
        log.stop()
        self.assertTrue(log.stopping)
        with self.assertRaises(StopIteration):
            next(stream)

    def test_stop_wakes_an_idle_stream(self) -> None:
        log = SessionLog()
        stream = log.stream(0, ping=10.0)
        log.stop()
        with self.assertRaises(StopIteration):
            next(stream)

    def test_request_middleware_logs_status_and_request_id(self) -> None:
        app = FastAPI()
        log = SessionLog()

        @app.get("/api/demo")
        def demo() -> dict[str, bool]:
            return {"ok": True}

        @app.get("/api/health")
        def health() -> dict[str, bool]:
            return {"ok": True}

        @app.get("/api/fail")
        def fail() -> dict[str, bool]:
            raise RuntimeError("boom")

        app.add_middleware(RequestLogMiddleware, log=log)
        client = TestClient(app, raise_server_exceptions=False)

        response = client.get("/api/demo")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers.get("x-request-id"))
        lines = log.lines()
        self.assertTrue(any("INFO|API|GET /api/demo -> 200" in line for line in lines))

        client.get("/api/health")
        self.assertEqual(
            len([line for line in log.lines() if "/api/health" in line]), 0
        )

        failure = client.get("/api/fail")
        self.assertEqual(failure.status_code, 500)
        self.assertTrue(
            any("ERROR|API|GET /api/fail -> 500" in line for line in log.lines())
        )


class LogEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        root = Path(self._tmp.name)
        web = root / "web"
        web.mkdir()
        (web / "index.html").write_text("ok", encoding="utf-8")
        store = SettingsStore(root / "settings.json", registry_reader=lambda: {})
        self.app = create_app(settings_store=store, web_root=web)
        self.client = TestClient(self.app)

    def test_session_log_endpoint_exposes_request_lines(self) -> None:
        self.assertIsInstance(self.app.state.logs, SessionLog)
        self.client.get("/api/jobs")
        body = self.client.get("/api/logs").json()
        self.assertTrue(
            any("INFO|API|GET /api/jobs -> 200" in line for line in body["lines"])
        )

    def test_health_request_is_not_logged(self) -> None:
        self.client.get("/api/health")
        body = self.client.get("/api/logs").json()
        self.assertFalse(
            any("/api/health" in line for line in body["lines"])
        )


if __name__ == "__main__":
    unittest.main()
