"""Uji client JSON-IPC worker TOM/XMLA tanpa subprocess/Playwright."""

from __future__ import annotations

import queue
import unittest
from unittest.mock import patch

from core.errors import ExtractionError
from core.worker_client import JsonWorkerClient


class _FakeStdin:
    def __init__(self) -> None:
        self.written: list[str] = []
        self.closed = False

    def write(self, text: str) -> None:
        self.written.append(text)

    def flush(self) -> None:
        return None

    def close(self) -> None:
        self.closed = True


class _FakeProcess:
    def __init__(self, lines: list[str]) -> None:
        self.stdin = _FakeStdin()
        self.stdout = iter(lines)
        self.stderr = iter([])
        self.returncode: int | None = None
        self.terminated = False

    def poll(self):
        return self.returncode

    def terminate(self) -> None:
        self.terminated = True
        self.returncode = -1


def _application_control_error() -> OSError:
    error = OSError(13, "blocked by policy")
    error.winerror = 4551
    return error


class _Client(JsonWorkerClient):
    label = "test worker"


class _XmlaLikeError(Exception):
    pass


class _XmlaLikeClient(JsonWorkerClient):
    label = "XMLA worker"
    error_cls = _XmlaLikeError


class WorkerClientTests(unittest.TestCase):
    def _client(self, lines: list[str]) -> tuple[_Client, _FakeProcess]:
        process = _FakeProcess(lines)
        with patch("core.worker_client.subprocess.Popen", return_value=process):
            client = _Client(["worker"])
        return client, process

    def test_request_reads_json_response(self) -> None:
        client, process = self._client(['{"ok": true, "rows": [1]}\n'])
        response = client._request({"op": "ping"}, timeout=5)
        self.assertTrue(response["ok"])
        self.assertEqual(response["rows"], [1])
        self.assertEqual(process.stdin.written, ['{"op": "ping"}\n'])

    def test_non_json_line_is_kept_as_stderr(self) -> None:
        client, _process = self._client(["pythonnet warning\n", '{"ok": true}\n'])
        response = client._request({"op": "ping"}, timeout=5)
        self.assertTrue(response["ok"])
        self.assertIn("pythonnet warning", client._stderr)

    def test_error_response_uses_error_class(self) -> None:
        client, _process = self._client(['{"ok": false, "error": "boom"}\n'])
        with self.assertRaises(ExtractionError) as context:
            client._request({"op": "ping"}, timeout=5)
        self.assertIn("boom", str(context.exception))

    def test_timeout_message_mentions_worker(self) -> None:
        client, _process = self._client(['{"ok": true}\n'])
        client._lines = queue.Queue()
        with self.assertRaises(ExtractionError) as context:
            client._request({"op": "ping"}, timeout=0.01)
        self.assertIn("test worker did not respond in time", str(context.exception))

    def test_custom_timeout_message(self) -> None:
        client, _process = self._client(['{"ok": true}\n'])
        client._lines = queue.Queue()
        with self.assertRaises(ExtractionError) as context:
            client._request(
                {"op": "open"}, timeout=0.01, timeout_message="login timeout"
            )
        self.assertIn("login timeout", str(context.exception))

    def test_stopped_process_reports_last_error(self) -> None:
        client, process = self._client(['{"ok": true}\n'])
        client._stderr.append("crash detail")
        process.returncode = 1
        with self.assertRaises(ExtractionError) as context:
            client._request({"op": "ping"}, timeout=5)
        self.assertIn("test worker stopped", str(context.exception))
        self.assertIn("crash detail", str(context.exception))

    def test_terminate_closes_and_stops_process(self) -> None:
        client, process = self._client([])
        client.terminate()
        self.assertTrue(process.stdin.closed)
        self.assertTrue(process.terminated)

    def test_application_control_block_reports_guidance(self) -> None:
        with patch(
            "core.worker_client.subprocess.Popen",
            side_effect=_application_control_error(),
        ):
            with self.assertRaises(ExtractionError) as context:
                _Client([r"C:\Portable\bi-tools-cli.exe", "xmla-worker"])
        message = str(context.exception)
        self.assertIn("Smart App Control", message)
        self.assertIn("bi-tools-cli.exe", message)
        self.assertIn("signed build", message)
        self.assertIn("Unblock-File", message)

    def test_application_control_block_uses_worker_error_class(self) -> None:
        with patch(
            "core.worker_client.subprocess.Popen",
            side_effect=_application_control_error(),
        ):
            with self.assertRaises(_XmlaLikeError) as context:
                _XmlaLikeClient([r"C:\Portable\bi-tools-cli.exe", "xmla-worker"])
        self.assertIn("Smart App Control", str(context.exception))

    def test_other_spawn_oserror_is_reraised(self) -> None:
        other = OSError(2, "missing executable")
        with patch("core.worker_client.subprocess.Popen", side_effect=other):
            with self.assertRaises(OSError) as context:
                _Client(["worker"])
        self.assertIs(context.exception, other)


if __name__ == "__main__":
    unittest.main()
