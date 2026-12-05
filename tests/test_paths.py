"""Uji lokasi aplikasi dan folder outputs/data (skrip maupun executable)."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from core import paths


class AppDirTests(unittest.TestCase):
    def test_script_mode_uses_repo_root(self) -> None:
        with patch.object(sys, "frozen", False, create=True):
            self.assertEqual(
                paths.app_dir(), Path(paths.__file__).resolve().parents[1]
            )

    def test_frozen_mode_uses_executable_folder(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / "BI Tools.exe"
            with patch.object(sys, "frozen", True, create=True), patch.object(
                sys, "executable", str(exe)
            ):
                # app_dir() me-resolve path (nama pendek Windows 8.3 bisa berbeda).
                self.assertEqual(paths.app_dir(), exe.parent.resolve())


class CliArgvTests(unittest.TestCase):
    def test_script_mode_uses_python_module(self) -> None:
        with patch.object(sys, "frozen", False, create=True), patch.object(
            sys, "executable", r"C:\Python\python.exe"
        ):
            self.assertEqual(
                paths.cli_argv(["partition", "--list"]),
                [r"C:\Python\python.exe", "-m", "cli", "partition", "--list"],
            )

    def test_frozen_mode_uses_cli_executable(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / "BI Tools.exe"
            with patch.object(sys, "frozen", True, create=True), patch.object(
                sys, "executable", str(exe)
            ):
                argv = paths.cli_argv(["partition", "--dmv-json"])
        self.assertEqual(Path(argv[0]).name, "bi-tools-cli.exe")
        self.assertEqual(argv[1:], ["partition", "--dmv-json"])


class OutputsDirTests(unittest.TestCase):
    def setUp(self) -> None:
        paths.outputs_dir.cache_clear()
        paths.data_dir.cache_clear()
        self.addCleanup(paths.outputs_dir.cache_clear)
        self.addCleanup(paths.data_dir.cache_clear)
        self.addCleanup(patch.stopall)

    def test_env_override_wins(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "keluaran"
            with patch.dict(os.environ, {"BI_TOOLS_OUTPUTS": str(target)}):
                self.assertEqual(paths.outputs_dir(), target)
            self.assertFalse(target.exists())

    def test_data_env_override(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "basisdata"
            with patch.dict(os.environ, {"BI_TOOLS_DATA": str(target)}):
                self.assertEqual(paths.data_dir(), target)

    def test_falls_back_to_localappdata_when_app_dir_read_only(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "app"
            app.mkdir()
            local = Path(tmp) / "local"
            local.mkdir()
            patch.object(paths, "APP_DIR", app).start()
            patch.object(
                paths, "_writable", lambda base: base != app
            ).start()
            patch.dict(os.environ, {"LOCALAPPDATA": str(local)}, clear=False).start()

            self.assertEqual(
                paths.outputs_dir(), local / paths.FALLBACK_DIR_NAME / "outputs"
            )
            self.assertEqual(
                paths.data_dir(), local / paths.FALLBACK_DIR_NAME / "data"
            )

    def test_writable_app_dir_is_preferred(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "app"
            app.mkdir()
            patch.object(paths, "APP_DIR", app).start()

            self.assertEqual(paths.outputs_dir(), app / "outputs")
            self.assertFalse((app / "outputs").exists())


if __name__ == "__main__":  # pragma: no cover
    unittest.main()

class FrontendDistTests(unittest.TestCase):
    def setUp(self) -> None:
        self.addCleanup(patch.stopall)

    def test_env_override_wins(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "build"
            with patch.dict(os.environ, {"BI_TOOLS_FRONTEND_DIST": str(target)}):
                self.assertEqual(paths.frontend_dist(), target)

    def test_packaged_web_next_is_preferred(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "app"
            (app / "web-next").mkdir(parents=True)
            patch.object(paths, "APP_DIR", app).start()
            with patch.dict(os.environ, {"BI_TOOLS_FRONTEND_DIST": ""}):
                self.assertEqual(paths.frontend_dist(), app / "web-next")

    def test_source_default_is_frontend_dist(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "app"
            app.mkdir()
            patch.object(paths, "APP_DIR", app).start()
            with patch.dict(os.environ, {"BI_TOOLS_FRONTEND_DIST": ""}):
                self.assertEqual(paths.frontend_dist(), app / "frontend" / "dist")
