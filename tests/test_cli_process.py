"""Uji helper proses CLI anak tanpa menjalankan executable sungguhan."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from core.cli_process import (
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
        completed = SimpleNamespace(returncode=0, stdout='{"a": 1}', stderr="")
        with patch(
            "core.cli_process.subprocess.run", return_value=completed
        ) as run:
            result = run_json(["cmd"], "payload", timeout=5)
        self.assertEqual(result, '{"a": 1}')
        kwargs = run.call_args.kwargs
        self.assertEqual(kwargs["input"], "payload")
        self.assertEqual(kwargs["timeout"], 5)
        self.assertEqual(kwargs["encoding"], "utf-8")

    def test_run_json_failure_uses_error_line(self) -> None:
        completed = SimpleNamespace(
            returncode=1, stdout="", stderr="ERROR: dataset missing"
        )
        with patch("core.cli_process.subprocess.run", return_value=completed):
            with self.assertRaises(ExtractionError) as context:
                run_json(["cmd"], "payload", timeout=5)
        self.assertIn("dataset missing", str(context.exception))

    def test_run_json_failure_without_message(self) -> None:
        completed = SimpleNamespace(returncode=2, stdout="", stderr="")
        with patch("core.cli_process.subprocess.run", return_value=completed):
            with self.assertRaises(ExtractionError):
                run_json(["cmd"], "", timeout=5)

    def test_run_json_application_control_block_reports_guidance(self) -> None:
        with patch(
            "core.cli_process.subprocess.run",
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

    def test_other_run_json_oserror_is_reraised(self) -> None:
        other = OSError(2, "missing executable")
        with patch("core.cli_process.subprocess.run", side_effect=other):
            with self.assertRaises(OSError) as context:
                run_json(["cmd"], "", timeout=5)
        self.assertIs(context.exception, other)


if __name__ == "__main__":
    unittest.main()
