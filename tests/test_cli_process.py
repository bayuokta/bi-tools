"""Uji helper proses CLI anak tanpa menjalankan executable sungguhan."""

from __future__ import annotations

import io
import subprocess
import threading
import unittest
from unittest.mock import patch

from core.cli_process import (
    CANCEL_MESSAGE,
    cli_env,
    error_line,
    run_json,
    run_stream,
    token_payload,
)
from core.errors import ExtractionError


def _application_control_error() -> OSError:
    error = OSError(13, "blocked by policy")
    error.winerror = 4551
    return error


class _Token:
    value = "abc"
    expires_on = 123


class _Tokens:
    def get(self, _scope: str) -> _Token:
        return _Token()


class _FakeStdin:
    def __init__(self) -> None:
        self.written: list[str] = []
        self.closed = False

    def write(self, text: str) -> None:
        self.written.append(text)

    def close(self) -> None:
        self.closed = True


class _FakeProcess:
    def __init__(
        self,
        *,
        stdout: str = "",
        stderr: str = "",
        returncode: int = 0,
        running: bool = False,
    ) -> None:
        self.stdin = _FakeStdin()
        self.stdout = io.StringIO(stdout)
        self.stderr = io.StringIO(stderr)
        self.returncode: int | None = None if running else returncode
        self.terminated = False
        self.killed = False

    def poll(self):
        return self.returncode

    def terminate(self) -> None:
        self.terminated = True
        if self.returncode is None:
            self.returncode = -15

    def kill(self) -> None:
        self.killed = True
        if self.returncode is None:
            self.returncode = -9

    def wait(self, timeout=None):
        if self.returncode is None:
            raise subprocess.TimeoutExpired("cmd", timeout)
        return self.returncode


class CliProcessTests(unittest.TestCase):
    def test_token_payload_interactive_and_token(self) -> None:
        self.assertEqual(token_payload(None), {"interactive": True})
        self.assertEqual(
            token_payload(_Tokens(), True), {"interactive": True}
        )
        self.assertEqual(
            token_payload(_Tokens()),
            {"token": "abc", "expires_on": 123},
        )

    def test_cli_env_sets_utf8(self) -> None:
        self.assertEqual(cli_env().get("PYTHONIOENCODING"), "utf-8")

    def test_error_line_takes_first_error(self) -> None:
        self.assertEqual(error_line("\n  \nERROR: boom\nmore"), "boom")
        self.assertEqual(error_line("plain failure\nstack"), "plain failure")
        self.assertEqual(error_line(""), "")

    def test_run_json_returns_stdout(self) -> None:
        process = _FakeProcess(stdout='{"a": 1}')
        with patch(
            "core.cli_process.subprocess.Popen", return_value=process
        ) as popen:
            result = run_json(["cmd"], "payload", timeout=5)
        self.assertEqual(result, '{"a": 1}')
        kwargs = popen.call_args.kwargs
        self.assertEqual(kwargs["encoding"], "utf-8")
        self.assertEqual(process.stdin.written, ["payload"])

    def test_run_json_failure_uses_error_line(self) -> None:
        process = _FakeProcess(returncode=1, stderr="ERROR: dataset missing")
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(ExtractionError) as context:
                run_json(["cmd"], "payload", timeout=5)
        self.assertIn("dataset missing", str(context.exception))

    def test_run_json_failure_without_message(self) -> None:
        process = _FakeProcess(returncode=2)
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(ExtractionError):
                run_json(["cmd"], "", timeout=5)

    def test_run_json_timeout_terminates_process(self) -> None:
        process = _FakeProcess(running=True)
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(subprocess.TimeoutExpired):
                run_json(["cmd"], "", timeout=0.01)
        self.assertTrue(process.terminated)

    def test_run_json_cancel_stops_process_before_timeout(self) -> None:
        process = _FakeProcess(running=True)
        stopped = threading.Event()
        stopped.set()
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(ExtractionError) as context:
                run_json(
                    ["cmd"],
                    "",
                    timeout=30,
                    should_stop=stopped.is_set,
                )
        self.assertEqual(str(context.exception), CANCEL_MESSAGE)
        self.assertTrue(process.terminated)

    def test_run_json_application_control_block_reports_guidance(self) -> None:
        with patch(
            "core.cli_process.subprocess.Popen",
            side_effect=_application_control_error(),
        ):
            with self.assertRaises(ExtractionError) as context:
                run_json(
                    [r"C:\Portable\bi-tools-cli.exe", "partition"],
                    "",
                    timeout=5,
                )
        message = str(context.exception)
        self.assertIn("Smart App Control", message)
        self.assertIn("bi-tools-cli.exe", message)
        self.assertIn("signed build", message)
        self.assertIn("Unblock-File", message)

    def test_other_run_json_oserror_is_reraised(self) -> None:
        other = OSError(2, "missing executable")
        with patch("core.cli_process.subprocess.Popen", side_effect=other):
            with self.assertRaises(OSError) as context:
                run_json(["cmd"], "", timeout=5)
        self.assertIs(context.exception, other)

    def test_run_stream_forwards_stderr_and_returns_stdout(self) -> None:
        process = _FakeProcess(stdout="hasil", stderr="satu\ndua\n")
        lines: list[str] = []
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            result = run_stream(["cmd"], "payload", lines.append)
        self.assertEqual(result, "hasil")
        self.assertEqual(lines, ["satu", "dua"])
        self.assertEqual(process.stdin.written, ["payload"])

    def test_run_stream_failure_uses_error_line(self) -> None:
        process = _FakeProcess(returncode=1, stderr="ERROR: boom\n")
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(ExtractionError) as context:
                run_stream(["cmd"], "", lambda _message: None)
        self.assertIn("boom", str(context.exception))

    def test_run_stream_cancel_terminates_process(self) -> None:
        process = _FakeProcess(running=True)
        stopped = threading.Event()
        stopped.set()
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(ExtractionError) as context:
                run_stream(
                    ["cmd"],
                    "",
                    lambda _message: None,
                    timeout=30,
                    should_stop=stopped.is_set,
                )
        self.assertEqual(str(context.exception), CANCEL_MESSAGE)
        self.assertTrue(process.terminated)

    def test_run_stream_timeout_terminates_process(self) -> None:
        process = _FakeProcess(running=True)
        with patch("core.cli_process.subprocess.Popen", return_value=process):
            with self.assertRaises(subprocess.TimeoutExpired):
                run_stream(
                    ["cmd"], "", lambda _message: None, timeout=0.01
                )
        self.assertTrue(process.terminated)

    def test_run_stream_application_control_block_reports_guidance(self) -> None:
        with patch(
            "core.cli_process.subprocess.Popen",
            side_effect=_application_control_error(),
        ):
            with self.assertRaises(ExtractionError) as context:
                run_stream(
                    [r"C:\Portable\bi-tools-cli.exe", "compare"],
                    "",
                    lambda _message: None,
                )
        message = str(context.exception)
        self.assertIn("Smart App Control", message)
        self.assertIn("bi-tools-cli.exe", message)
        self.assertIn("Unblock-File", message)


if __name__ == "__main__":
    unittest.main()
