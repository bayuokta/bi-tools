"""Penjaga batas arsitektur: satu tempat untuk HTTP, satu tempat untuk token."""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ("core", "cli", "server")
FRONTEND = ROOT / "frontend"


def source_files() -> list[Path]:
    files: list[Path] = []
    for folder in SOURCES:
        for path in (ROOT / folder).rglob("*.py"):
            if "__pycache__" in path.parts:
                continue
            files.append(path)
    return files


def frontend_files() -> list[Path]:
    files: list[Path] = []
    for pattern in ("*.ts", "*.tsx", "*.css", "*.html"):
        for path in (FRONTEND / "src").rglob(pattern):
            files.append(path)
    for path in (FRONTEND / "index.html", FRONTEND / "package.json"):
        if path.exists():
            files.append(path)
    return files


def frontend_text() -> str:
    return "\n".join(path.read_text(encoding="utf-8") for path in frontend_files())


def matching(pattern: str) -> list[str]:
    regex = re.compile(pattern, re.IGNORECASE | re.MULTILINE)
    hits: list[str] = []
    for path in source_files():
        text = path.read_text(encoding="utf-8")
        if regex.search(text):
            hits.append(path.relative_to(ROOT).as_posix())
    return sorted(hits)


def files_under(folder: str) -> list[Path]:
    return [path for path in source_files() if path.relative_to(ROOT).parts[0] == folder]


def matching_in(files: list[Path], pattern: str) -> list[str]:
    regex = re.compile(pattern, re.IGNORECASE | re.MULTILINE)
    return sorted(
        path.relative_to(ROOT).as_posix()
        for path in files
        if regex.search(path.read_text(encoding="utf-8"))
    )


def matching_frontend(pattern: str) -> list[str]:
    regex = re.compile(pattern, re.IGNORECASE | re.MULTILINE)
    return sorted(
        path.relative_to(ROOT).as_posix()
        for path in frontend_files()
        if regex.search(path.read_text(encoding="utf-8"))
    )


class LayerGuardTests(unittest.TestCase):
    def test_requests_only_in_transport(self) -> None:
        expected = {"core/api/transport.py"}
        self.assertEqual(set(matching(r"^\s*(import requests|from requests\b)")), expected)

    def test_msal_client_only_in_auth(self) -> None:
        self.assertEqual(
            set(matching(r"ConfidentialClientApplication")), {"core/auth.py"}
        )

    def test_user_login_uses_azure_identity_only_in_auth(self) -> None:
        self.assertEqual(
            set(matching(r"azure\.identity|InteractiveBrowserCredential")),
            {"core/auth.py"},
        )

    def test_no_token_in_connection_string(self) -> None:
        self.assertEqual(matching(r"password\s*="), [])

    def test_http_delete_method_is_forbidden(self) -> None:
        # Kebijakan tool: operasi hapus/bersihkan memakai POST (.../clear,
        # .../cancel). DELETE hanya boleh muncul sebagai SQL "DELETE FROM".
        patterns = (
            r"\brequest\(\s*[\"']DELETE[\"']",
            r"\bjson\(\s*[\"']DELETE[\"']",
            r"\b_call\(\s*[\"']DELETE[\"']",
            r"\b_try\(\s*[\"']DELETE[\"']",
            r"\b_paged\(\s*[\"']DELETE[\"']",
            r"@router\.delete\(",
            r"\.delete\(",
        )
        found = sorted({hit for pattern in patterns for hit in matching(pattern)})
        self.assertEqual(found, [], "metode HTTP DELETE dilarang di API apa pun")

    def test_auth_module_stays_pure_python(self) -> None:
        text = (ROOT / "core" / "auth.py").read_text(encoding="utf-8")
        self.assertNotRegex(text, r"(?m)^\s*(import clr|import pythonnet|from pythonnet)")

    def test_new_core_modules_have_no_terminal_calls(self) -> None:
        modules = [
            ROOT / "core" / "auth.py",
            ROOT / "core" / "api" / "transport.py",
            ROOT / "core" / "api" / "__init__.py",
        ]
        pattern = re.compile(r"(?m)^\s*(print\(|input\()")
        for path in modules:
            self.assertIsNone(
                pattern.search(path.read_text(encoding="utf-8")),
                f"core tidak boleh mencetak ke terminal: {path}",
            )


class BoundaryTests(unittest.TestCase):
    def test_qt_is_gone(self) -> None:
        hits = matching(r"^\s*(import PySide6|from PySide6\b)")
        self.assertEqual(hits, [], "PySide6 sudah dihapus dari 0.4.0")

    def test_app_package_is_gone(self) -> None:
        self.assertFalse((ROOT / "app").exists(), "app/ sudah dihapus setelah paritas web")

    def test_legacy_web_folder_is_gone(self) -> None:
        self.assertFalse((ROOT / "web").exists(), "UI lama web/ sudah dihapus")

    def test_core_has_no_web_framework(self) -> None:
        hits = matching_in(
            files_under("core"),
            r"^\s*(import fastapi|import uvicorn|from fastapi\b|from uvicorn\b)",
        )
        self.assertEqual(hits, [], "core harus bebas framework web agar bisa dipakai CLI")

    def test_server_has_no_qt(self) -> None:
        hits = matching_in(
            files_under("server"), r"^\s*(import PySide6|from PySide6\b)"
        )
        self.assertEqual(hits, [], "server web tidak boleh bergantung pada PySide6")

    def test_server_does_not_import_gui(self) -> None:
        hits = matching_in(files_under("server"), r"^\s*(import app\b|from app\b)")
        self.assertEqual(hits, [], "server harus berdiri di atas core, bukan GUI")

    def test_cli_does_not_import_server(self) -> None:
        hits = matching_in(files_under("cli"), r"^\s*(import server\b|from server\b)")
        self.assertEqual(hits, [], "CLI tidak boleh menyeret server web")

    def test_server_does_not_use_requests(self) -> None:
        hits = matching_in(
            files_under("server"), r"^\s*(import requests|from requests\b)"
        )
        self.assertEqual(hits, [], "HTTP REST tetap lewat core.api.transport")

    def test_no_hardcoded_pbix_default(self) -> None:
        hits = matching(r"DEFAULT_PBIX|DRAGON_PBIX_SOURCE|stale_copy_warning")
        self.assertEqual(
            hits, [], "path .pbix wajib eksplisit; jangan ada default/env di kode"
        )


class ReactWebTests(unittest.TestCase):
    def test_frontend_has_no_python(self) -> None:
        hits = [
            path
            for path in (FRONTEND / "src").rglob("*.py")
            if "node_modules" not in path.parts
        ]
        self.assertEqual(hits, [], "frontend/src hanya TypeScript/React")

    def test_frontend_stack_is_react_vite_typescript(self) -> None:
        package = json.loads((FRONTEND / "package.json").read_text(encoding="utf-8"))
        deps = package["dependencies"]
        dev = package["devDependencies"]
        for name in ("react", "react-dom", "@tanstack/react-query", "@xyflow/react", "lucide-react"):
            self.assertIn(name, deps)
        for name in ("vite", "typescript", "vitest", "@testing-library/react"):
            self.assertIn(name, dev)
        self.assertIn("build", package["scripts"])
        self.assertIn("test", package["scripts"])

    def test_all_http_calls_go_through_api_client(self) -> None:
        files = [
            path
            for path in (FRONTEND / "src").rglob("*.ts*")
            if "api" not in path.parts and "test" not in path.parts
        ]
        hits = [
            path.relative_to(ROOT).as_posix()
            for path in files
            if re.search(r"(?<![\w.])fetch\(", path.read_text(encoding="utf-8"))
        ]
        self.assertEqual(hits, [], "fetch hanya boleh ada di src/api")

    def test_views_are_lazy_loaded(self) -> None:
        shell = (FRONTEND / "src" / "components" / "AppShell.tsx").read_text(
            encoding="utf-8"
        )
        self.assertIn("lazy(", shell)
        self.assertIn("<Suspense", shell)

    def test_no_external_runtime_assets(self) -> None:
        for path in (FRONTEND / "index.html", FRONTEND / "src" / "styles.css"):
            text = path.read_text(encoding="utf-8")
            self.assertNotRegex(text, r"(?i)(src|href)=\"https?://")
            self.assertNotRegex(text, r"(?i)url\(\s*['\"]?https?://")
        self.assertEqual(matching_frontend(r"cdn\.jsdelivr|unpkg\.com|cdnjs\."), [])

    def test_english_only_sources(self) -> None:
        markers = ("data-i18n", "locales.js", "ui/language", "applyLanguage", "data-language")
        text = frontend_text()
        for marker in markers:
            self.assertNotIn(marker, text)
        for status in ("Tidak dipakai", "Wajib dipertahankan", "Perlu dicek"):
            self.assertNotIn(status, text)

    def test_icons_use_lucide_react(self) -> None:
        text = frontend_text()
        self.assertIn('from "lucide-react"', text)
        self.assertEqual(matching_frontend(r"<use href=\"#i-|icon-sprite"), [])

    def test_no_legacy_app_bridge_or_raw_html(self) -> None:
        self.assertEqual(matching_frontend(r"window\.app|app_api\.js"), [])
        self.assertEqual(matching_frontend(r"dangerouslySetInnerHTML"), [])

    def test_server_serves_react_at_root(self) -> None:
        app = (ROOT / "server" / "app.py").read_text(encoding="utf-8")
        self.assertIn('app.mount(\n            "/"', app)
        self.assertIn('@app.get("/next"', app)
        self.assertNotIn("/legacy", app)
        self.assertNotIn("web_root", app)
        config = (ROOT / "server" / "config.py").read_text(encoding="utf-8")
        self.assertNotIn("def web_dir", config)

    def test_frontend_dist_prefers_packaged_web_next(self) -> None:
        text = (ROOT / "core" / "paths.py").read_text(encoding="utf-8")
        self.assertIn('APP_DIR / "web-next"', text)
        self.assertIn('APP_DIR / "frontend" / "dist"', text)

    def test_packaging_bundles_web_next_only(self) -> None:
        spec = (ROOT / "packaging" / "bi_tools.spec").read_text(encoding="utf-8")
        self.assertIn('ASSET_DIRS = ("templates", "libs", "rules")', spec)
        self.assertIn("FRONTEND_DIST", spec)
        self.assertIn('target_root / "web-next"', spec)
        build = (ROOT / "packaging" / "build.ps1").read_text(encoding="utf-8")
        self.assertIn("npm run build", build)
        self.assertIn("web-next\\index.html", build)


class SyncSeparationTests(unittest.TestCase):
    """Admin API dan upload snapshot hanya milik paket ``sync``."""

    def test_admin_endpoints_only_in_sync(self) -> None:
        self.assertEqual(matching(r"admin/"), [])
        sync_text = "\n".join(
            path.read_text(encoding="utf-8")
            for path in (ROOT / "sync").rglob("*.py")
        )
        self.assertIn("admin/workspaces/getInfo", sync_text)
        self.assertIn("admin/groups", sync_text)
        self.assertIn("admin/reports", sync_text)

    def test_app_does_not_import_sync(self) -> None:
        self.assertEqual(matching(r"^\s*(from|import)\s+sync\b"), [])

    def test_sync_is_not_an_app_cli_command(self) -> None:
        cli_text = (ROOT / "cli" / "__main__.py").read_text(encoding="utf-8")
        self.assertNotIn('"sync"', cli_text)
        self.assertFalse((ROOT / "cli" / "sync.py").exists())
        for name in ("flow.py", "admin_api.py", "catalog.py", "lineage.py"):
            self.assertTrue((ROOT / "sync" / name).exists(), name)

    def test_frontend_has_no_service_principal_controls(self) -> None:
        text = frontend_text()
        for marker in (
            "clientSecret",
            "/api/settings/credentials",
            "/api/settings/test-token",
            "/api/catalog/sync",
            "/api/catalog/scan",
        ):
            self.assertNotIn(marker, text)

    def test_catalog_api_is_read_only(self) -> None:
        text = (ROOT / "server" / "api" / "catalog.py").read_text(encoding="utf-8")
        self.assertNotIn('"/sync"', text)
        self.assertNotIn('"/scan"', text)

    def test_graph_only_in_sync_package(self) -> None:
        self.assertEqual(matching(r"graph\.microsoft\.com"), [])
        graph_text = (ROOT / "sync" / "graph.py").read_text(encoding="utf-8")
        self.assertIn("graph.microsoft.com", graph_text)
        self.assertIn("createUploadSession", graph_text)


class ServiceModeGuardTests(unittest.TestCase):
    """Web hanya memakai akun 365; tidak boleh ada sisa mode service."""

    def test_server_has_no_service_principal_mode(self) -> None:
        server_files = files_under("server")
        self.assertEqual(
            matching_in(server_files, r"auth_mode|set_principal|ServicePrincipal"), []
        )
        self.assertEqual(
            matching_in(
                server_files, r"AUTH_MODE_KEY|AUTH_CLIENT_KEY|AUTH_SECRET_KEY"
            ),
            [],
        )

    def test_frontend_has_no_auth_mode(self) -> None:
        self.assertNotIn("auth_mode", frontend_text())

    def test_restore_writes_only_through_fabric_client(self) -> None:
        self.assertEqual(matching(r"/updateDefinition"), ["core/fabric_api.py"])

    def test_sign_in_and_sign_out_buttons_exist(self) -> None:
        text = (FRONTEND / "src" / "views" / "SettingsView.tsx").read_text(
            encoding="utf-8"
        )
        self.assertIn("Sign in", text)
        self.assertIn("Sign out", text)
        endpoints = (FRONTEND / "src" / "api" / "endpoints.ts").read_text(
            encoding="utf-8"
        )
        self.assertIn("/api/settings/sign-in", endpoints)
        self.assertIn("/api/settings/sign-out", endpoints)


class DuplicationGuardTests(unittest.TestCase):
    """Kunci hasil refactor: helper bersama tidak boleh diduplikasi lagi."""

    def test_report_module_reuses_workbook_helpers(self) -> None:
        text = (ROOT / "core" / "report.py").read_text(encoding="utf-8")
        self.assertIn("write_sheet", text)
        self.assertIn("from .metadata_common import", text)
        self.assertNotIn("def write_sheet(", text)
        self.assertNotIn("def read_json(", text)
        metadata = (ROOT / "core" / "metadata_common.py").read_text(encoding="utf-8")
        self.assertIn("def write_sheet(", metadata)
        self.assertIn("def read_json(", metadata)

    def test_presenter_uses_shared_use_count(self) -> None:
        text = (ROOT / "server" / "presenters" / "analysis.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("analysis_use_count", text)
        self.assertNotIn('"uses": len(', text)

    def test_no_local_database_path_wrappers(self) -> None:
        for name in ("analysis", "lineage", "partitions", "backup", "metadata"):
            text = (ROOT / "server" / "presenters" / f"{name}.py").read_text(
                encoding="utf-8"
            )
            self.assertNotIn("def database_path(", text)
            self.assertNotIn("def _database(", text)
        shared = (ROOT / "server" / "shared_db.py").read_text(encoding="utf-8")
        self.assertIn("def active_database_path(", shared)

    def test_capture_probes_all_bookmarks(self) -> None:
        text = (ROOT / "core" / "pbi_capture" / "capture.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("PROBE_ATTEMPT_LIMIT", text)
        self.assertIn("PROBE_BUDGET_SECONDS", text)
        self.assertNotIn("bookmarks[:PROBE_LIMIT]", text)


if __name__ == "__main__":
    unittest.main()
