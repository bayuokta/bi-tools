"""Smoke test browser nyata untuk UI React (Playwright).

Uji unit Python memakai ``TestClient`` yang tidak menjalankan JavaScript, jadi
kesalahan boot React/Vite tidak tertangkap. Uji ini menjalankan server uvicorn
sungguhan di port acak dan membuka UI React dengan Chromium.

Dijalankan hanya bila diminta karena membutuhkan Chromium dan build frontend::

    cd frontend; npm run build; cd ..
    python -m pip install playwright
    python -m playwright install chromium
    python -m unittest tests.test_web_smoke          # PowerShell: $env:RUN_WEB_SMOKE="1"

Tanpa ``RUN_WEB_SMOKE=1`` seluruh kelas di-skip sehingga CI utama tetap ringan.
"""

from __future__ import annotations

import os
import socket
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUN_SMOKE = os.environ.get("RUN_WEB_SMOKE") == "1"

VIEWS = (
    ("System", "System overview"),
    ("Analysis", "Analysis"),
    ("Compare model", "Compare model"),
    ("Partitions", "Partitions"),
    ("Generate TSD", "Generate TSD"),
    ("Lineage", "Lineage"),
    ("Backup and Restore", "Backup and Restore"),
    ("Settings", "Settings"),
)


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_health(port: int, timeout: float = 30.0) -> bool:
    url = f"http://127.0.0.1:{port}/api/health"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return True
        except Exception:  # noqa: BLE001 - server belum siap
            time.sleep(0.05)
    return False


class ReactSmokeTests(unittest.TestCase):
    """Satu server, satu browser; setiap uji memakai context baru."""

    @classmethod
    def setUpClass(cls) -> None:
        if not RUN_SMOKE:
            raise unittest.SkipTest(
                "Smoke browser dilewati; set RUN_WEB_SMOKE=1 untuk menjalankan."
            )
        try:
            from playwright.sync_api import sync_playwright
        except ImportError as exc:  # pragma: no cover - lingkungan tanpa Playwright
            raise unittest.SkipTest(f"Playwright tidak terpasang: {exc}") from exc

        import uvicorn

        from core import paths
        from server.app import create_app
        from server.security import allowed_for, new_token
        from server.settings_store import SettingsStore

        frontend = paths.frontend_dist()
        if not (frontend / "index.html").is_file():
            raise unittest.SkipTest(
                f"Build React tidak ditemukan di {frontend}; jalankan npm run build."
            )

        cls._tmp = tempfile.TemporaryDirectory()
        root = Path(cls._tmp.name)
        cls._env_backup = {
            key: os.environ.get(key)
            for key in ("BI_TOOLS_OUTPUTS", "BI_TOOLS_DATA")
        }
        os.environ["BI_TOOLS_OUTPUTS"] = str(root / "outputs")
        os.environ["BI_TOOLS_DATA"] = str(root / "data")
        paths.outputs_dir.cache_clear()
        paths.data_dir.cache_clear()

        store = SettingsStore(root / "settings.json", registry_reader=lambda: {})
        store.reset_session()
        store.set("ui/check_updates", False)
        store.set_lineage_db(root / "data" / "missing.db")

        cls.port = free_port()
        cls.token = new_token()
        hosts, origins = allowed_for(cls.port)
        app = create_app(
            settings_store=store,
            token=cls.token,
            allowed_hosts=hosts,
            allowed_origins=origins,
            frontend_root=frontend,
        )

        config = uvicorn.Config(
            app,
            host="127.0.0.1",
            port=cls.port,
            log_level="warning",
            log_config=None,
            access_log=False,
        )
        cls._server = uvicorn.Server(config)
        cls._thread = threading.Thread(target=cls._server.run, daemon=True)
        cls._thread.start()
        if not wait_health(cls.port):
            cls._shutdown_server()
            raise RuntimeError("Server uji tidak siap di port " + str(cls.port))

        cls._playwright = sync_playwright().start()
        try:
            cls._browser = cls._playwright.chromium.launch()
        except Exception as exc:  # pragma: no cover - Chromium belum diunduh
            cls._playwright.stop()
            raise unittest.SkipTest(f"Chromium belum siap: {exc}") from exc

    @classmethod
    def _shutdown_server(cls) -> None:
        cls._server.should_exit = True
        cls._thread.join(timeout=10)

    @classmethod
    def tearDownClass(cls) -> None:
        if not getattr(cls, "_browser", None):
            return
        cls._browser.close()
        cls._playwright.stop()
        cls._shutdown_server()
        for key, value in cls._env_backup.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        from core import paths

        paths.outputs_dir.cache_clear()
        paths.data_dir.cache_clear()
        cls._tmp.cleanup()

    def new_page(self):
        context = self._browser.new_context()
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(
            f"http://127.0.0.1:{self.port}/?t={self.token}",
            wait_until="load",
        )
        page.wait_for_selector(".view-header h2", timeout=30000)
        return page

    def test_root_serves_react_and_all_views(self) -> None:
        page = self.new_page()
        self.assertEqual(page.title(), "BI Tools")
        self.assertEqual(page.locator(".nav-item").count(), len(VIEWS))
        for label, heading in VIEWS:
            page.get_by_role("button", name=label, exact=True).click()
            page.wait_for_function(
                "heading => document.querySelector('.view-header h2')?.textContent === heading",
                arg=heading,
                timeout=15000,
            )
            self.assertEqual(page.locator(".view-header h2").inner_text(), heading)

    def test_next_path_redirects_to_root(self) -> None:
        page = self.new_page()
        page.goto(f"http://127.0.0.1:{self.port}/next/", wait_until="load")
        self.assertTrue(page.url.endswith("/"))

    def test_legacy_ui_is_not_served(self) -> None:
        page = self.new_page()
        response = page.goto(f"http://127.0.0.1:{self.port}/legacy/", wait_until="load")
        self.assertEqual(response.status, 404)

    def test_analysis_controls_render(self) -> None:
        page = self.new_page()
        page.get_by_role("button", name="Analysis", exact=True).click()
        page.wait_for_selector("select")
        self.assertTrue(page.get_by_role("button", name="Analyze now").is_visible())
        self.assertEqual(page.locator("select").count(), 2)
        self.assertIn(
            "Include report usage", page.locator(".card").first.inner_text()
        )

    def test_lineage_search_renders(self) -> None:
        page = self.new_page()
        page.get_by_role("button", name="Lineage", exact=True).click()
        page.wait_for_selector(".lineage-status-bar")
        self.assertTrue(
            page.get_by_placeholder("Report, dataset, workspace...").is_visible()
        )
        self.assertTrue(page.get_by_role("button", name="Search", exact=True).is_visible())

    def test_no_console_errors_while_navigating(self) -> None:
        context = self._browser.new_context()
        self.addCleanup(context.close)
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on(
            "console",
            lambda msg: errors.append(msg.text) if msg.type == "error" else None,
        )
        page.goto(
            f"http://127.0.0.1:{self.port}/?t={self.token}",
            wait_until="load",
        )
        page.wait_for_selector(".view-header h2")
        for label, _heading in VIEWS:
            page.get_by_role("button", name=label, exact=True).click()
            page.wait_for_timeout(350)
        self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
