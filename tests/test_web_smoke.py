"""Smoke test browser nyata untuk antarmuka web (Playwright).

Uji unit lain memakai ``TestClient`` yang tidak menjalankan JavaScript, jadi
kesalahan boot ``app.js`` (sintaks, elemen hilang, handler null) tidak tertangkap.
Uji ini menjalankan server uvicorn sungguhan di port acak, membuka halaman
dengan Chromium, lalu memeriksa semua view dan aset.

Dijalankan hanya bila diminta karena membutuhkan Chromium::

    python -m pip install playwright
    python -m playwright install chromium
    python -m unittest tests.test_web_smoke          # PowerShell: $env:RUN_WEB_SMOKE="1"
    RUN_WEB_SMOKE=1 python -m unittest tests.test_web_smoke

Tanpa ``RUN_WEB_SMOKE=1`` seluruh kelas di-skip sehingga CI utama tetap ringan.
"""

from __future__ import annotations

import json
import os
import re
import socket
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path

RUN_SMOKE = os.environ.get("RUN_WEB_SMOKE") == "1"

VIEWS = {
    "ekstraksi": "Generate TSD",
    "analisa": "Semantic model analysis",
    "table-sources": "Table sources",
    "compare": "Compare model",
    "lineage": "Lineage",
    "backup": "Backup and Restore",
    "partisi": "Semantic model partitions",
    "pengaturan": "Settings",
}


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


class WebSmokeTests(unittest.TestCase):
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

        from server.app import create_app
        from server.security import allowed_for, new_token
        from server.settings_store import SettingsStore

        cls._tmp = tempfile.TemporaryDirectory()
        root = Path(cls._tmp.name)
        cls._env_backup = {
            key: os.environ.get(key)
            for key in ("BI_TOOLS_OUTPUTS", "BI_TOOLS_DATA")
        }
        os.environ["BI_TOOLS_OUTPUTS"] = str(root / "outputs")
        os.environ["BI_TOOLS_DATA"] = str(root / "data")
        from core import paths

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
            cls._shutdown_server()
            raise unittest.SkipTest(
                f"Chromium Playwright tidak bisa dijalankan: {exc}"
            ) from exc

    @classmethod
    def tearDownClass(cls) -> None:
        browser = getattr(cls, "_browser", None)
        if browser is not None:
            browser.close()
        playwright = getattr(cls, "_playwright", None)
        if playwright is not None:
            playwright.stop()
        cls._shutdown_server()
        from core import paths

        paths.outputs_dir.cache_clear()
        paths.data_dir.cache_clear()
        for key, value in getattr(cls, "_env_backup", {}).items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        tmp = getattr(cls, "_tmp", None)
        if tmp is not None:
            tmp.cleanup()

    @classmethod
    def _shutdown_server(cls) -> None:
        server = getattr(cls, "_server", None)
        thread = getattr(cls, "_thread", None)
        if server is not None:
            server.should_exit = True
        if thread is not None:
            thread.join(timeout=10)

    # -- helper -----------------------------------------------------------
    def open_page(
        self, width: int = 1366, height: int = 768, timezone_id: str | None = None
    ):
        options: dict = {"viewport": {"width": width, "height": height}}
        options["permissions"] = ["clipboard-read", "clipboard-write"]
        if timezone_id:
            options["timezone_id"] = timezone_id
        context = self._browser.new_context(**options)
        self.addCleanup(context.close)
        page = context.new_page()
        # Deteksi instance Desktop memakai ADOMD/.NET. Smoke test tidak boleh
        # bergantung pada Power BI Desktop yang terbuka, jadi endpoint ini
        # dijawab palsu (kosong) sebelum halaman dimuat.
        page.route(
            "**/api/metadata/instances**",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "instances": [],
                        "hint": "Smoke test: instance list is stubbed.",
                    }
                ),
            ),
        )
        errors: list[str] = []
        page.on("pageerror", lambda exc: errors.append(f"pageerror: {exc}"))
        page.on(
            "console",
            lambda msg: errors.append(f"console: {msg.text}")
            if msg.type == "error"
            else None,
        )
        page.goto(
            f"http://127.0.0.1:{self.port}/?t={self.token}",
            wait_until="load",
        )
        page.wait_for_selector("#view-analisa", state="visible")
        self.addCleanup(lambda: self.assertEqual(errors, [], "error di browser"))
        return page

    def show_view(self, page, view: str) -> None:
        page.click(f'.nav-item[data-view="{view}"]')
        page.wait_for_selector(f"#view-{view}:not([hidden])", state="visible")

    # -- uji --------------------------------------------------------------
    def test_boot_and_all_views_render(self) -> None:
        page = self.open_page()
        for view, title in VIEWS.items():
            self.show_view(page, view)
            heading = page.inner_text(f"#view-{view} .view-title").strip()
            self.assertEqual(heading, title, view)

    def test_console_records_actions_and_api_calls(self) -> None:
        page = self.open_page()
        page.wait_for_function(
            "() => (document.getElementById('consoleLog').textContent || '')"
            ".includes('/api/partitions/state')"
        )
        self.show_view(page, "partisi")
        page.wait_for_function(
            "() => (document.getElementById('consoleLog').textContent || '')"
            ".includes('click')"
        )
        text = page.text_content("#consoleLog") or ""
        self.assertIn("UI", text)
        self.assertIn("click", text)
        self.assertIn("API", text)
        self.assertIn("/api/partitions/state", text)
        self.assertRegex(text, r"(?i)INFO.*API")

    def test_console_copy_and_auto_scroll(self) -> None:
        page = self.open_page()
        page.click("#consoleToggle")
        page.wait_for_selector("#consoleLog", state="visible")
        page.wait_for_function(
            "() => (document.getElementById('consoleLog').textContent || '').length > 0"
        )
        page.wait_for_function(
            "() => { var s = document.getElementById('consoleBody');"
            " return s.scrollTop + s.clientHeight >= s.scrollHeight - 2; }"
        )
        page.click("#copyLog")
        page.wait_for_function(
            "() => (document.getElementById('toastText').textContent || '')"
            ".includes('Copied to clipboard')"
        )
        clipboard = page.evaluate("() => navigator.clipboard.readText()")
        self.assertIn("INFO", clipboard)
        self.assertIn("API", clipboard)


    def test_partition_inventory_groups_render(self) -> None:
        """Modul Partisi dirender dengan state palsu tanpa XMLA.

        Menangkap kesalahan runtime seperti ``partitionRows is not defined``
        yang tidak terlihat oleh tes statis maupun view kosong.
        """

        page = self.open_page()
        self.show_view(page, "partisi")
        rows = [
            {
                "table": "Dates",
                "partition": "Dates",
                "rows": 365,
                "range": "",
                "range_start": "",
                "range_end": "",
                "range_source": "",
                "mode": "Import",
                "source_type": "M",
                "state": "Ready",
                "last_processed": "2026-11-20T10:00:00",
                "modified": "2026-11-20T10:00:00",
            }
        ]
        for index in range(1, 6):
            rows.append(
                {
                    "table": "Sales",
                    "partition": f"2025-{index:02d}",
                    "rows": 1000 * index,
                    "range": f"2025-{index:02d}",
                    "range_start": f"2025-{index:02d}-01",
                    "range_end": f"2025-{index:02d}-28",
                    "range_source": "RangeStart",
                    "mode": "Import",
                    "source_type": "PolicyRangePartitionSource",
                    "state": "Ready",
                    "last_processed": "2026-11-20T10:00:00",
                    "modified": "2026-11-20T10:00:00",
                }
            )

        page.evaluate(
            """async (rows) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/partitions-lineage.js');
                state.partitions = { partitions: rows, loaded_at: '2026-11-22T00:00:00' };
                state.partitionLoaded = true;
                state.partitionSelected = {};
                state.partitionOpen = {};
                view.partitionRender();
            }""",
            rows,
        )

        self.assertTrue(page.is_visible("#partitionTableWrap"))
        self.assertEqual(page.locator("#partitionBody tr.partition-group").count(), 1)
        self.assertEqual(page.locator("#partitionBody tr.partition-child").count(), 0)
        self.assertEqual(
            page.locator("#partitionBody tr.partition-item:not(.partition-child)").count(),
            1,
        )
        self.assertIn("Sales", page.inner_text("#partitionBody tr.partition-group"))
        self.assertIn("5 partitions", page.inner_text("#partitionBody tr.partition-group"))

        page.click("#partitionBody tr.partition-group td:nth-child(4)")
        self.assertEqual(page.locator("#partitionBody tr.partition-child").count(), 5)

        page.check("#partitionBody .partition-group-check")
        self.assertIn("5", page.inner_text("#partitionSelectionSummary"))
        self.assertIn("selected", page.inner_text("#partitionSelectionSummary"))

        page.click("#partitionCollapseAll")
        self.assertEqual(page.locator("#partitionBody tr.partition-child").count(), 0)
        page.click("#partitionExpandAll")
        self.assertEqual(page.locator("#partitionBody tr.partition-child").count(), 5)

    def test_extraction_and_tsd_steps_render(self) -> None:
        page = self.open_page()
        self.show_view(page, "ekstraksi")
        self.assertTrue(page.is_visible("#metaSteps"))
        self.assertEqual(page.locator("#metaSteps [data-meta-step]").count(), 3)
        self.assertTrue(page.is_visible("#runExtract"))
        self.assertTrue(page.is_visible("#runExtractLabel"))
        self.assertEqual(page.inner_text("#runExtractLabel"), "Generate TSD")
        self.assertTrue(page.is_visible("#shotEnabled"))
        self.assertTrue(page.is_hidden("#scope"))
        page.click("#advancedWorkbooks summary")
        self.assertTrue(page.is_visible("#extractionOnly"))
        self.assertEqual(page.locator("#advancedOptions").get_attribute("open"), None)
        # The screenshot target follows Source; there is no separate picker.
        self.assertEqual(page.locator("#shotWorkspace").count(), 0)
        self.assertEqual(page.locator("#shotReport").count(), 0)
        page.click("#advancedOptions summary")
        page.click("#srcBtnDesktop")
        self.assertTrue(page.is_disabled("#shotEnabled"))
        self.assertIn("Desktop", page.inner_text("#shotTarget"))

    def test_workbooks_only_switches_the_action_label(self) -> None:
        page = self.open_page()
        self.show_view(page, "ekstraksi")
        page.click("#advancedWorkbooks summary")
        page.check("#extractionOnly")
        self.assertEqual(page.inner_text("#runExtractLabel"), "Extract workbooks")
        self.assertFalse(page.is_hidden("#scopeRow"))
        self.assertTrue(page.is_hidden("#shotEnabled"))
        page.uncheck("#extractionOnly")
        self.assertEqual(page.inner_text("#runExtractLabel"), "Generate TSD")
        self.assertTrue(page.is_visible("#shotEnabled"))

    def test_run_all_inherits_source_and_report(self) -> None:
        page = self.open_page()
        self.show_view(page, "ekstraksi")
        page.evaluate(
            """async () => {
                const combo = await import('/js/core/combo.js');
                const jobs = await import('/js/core/jobs.js');
                const view = await import('/js/views/metadata-tsd.js');
                document.querySelector('#srcBtnService').click();
                combo.setSelectOptions(
                  'reportWorkspace',
                  [{ value: 'ws', label: 'Workspace', data: { id: 'ws', name: 'Workspace' } }],
                  'Choose a report workspace…'
                );
                combo.setSelectValue('reportWorkspace', 'ws');
                combo.setSelectOptions(
                  'serviceReport',
                  [{ value: 'r1', label: 'Report (r1)', data: {
                    id: 'r1', name: 'Report', dataset_id: 'd1'
                  } }],
                  'Choose a report…'
                );
                combo.setSelectValue('serviceReport', 'r1');
                combo.setSelectOptions(
                  'modelWorkspace',
                  [{ value: 'ws', label: 'Workspace', data: { id: 'ws', name: 'Workspace' } }],
                  'Choose a model workspace…'
                );
                combo.setSelectValue('modelWorkspace', 'ws');
                combo.setSelectOptions(
                  'catalog',
                  [{ value: 'Model', label: 'Model' }],
                  'Choose a dataset…'
                );
                combo.setSelectValue('catalog', 'Model');
                document.querySelector('#outFolder').value = 'C:/out';
                view.renderRunAction();
                window.__pipelineJobs = [];
                jobs.setJobRunner((options) => {
                  window.__pipelineJobs.push(options);
                });
                view.runAll();
            }"""
        )
        job = page.evaluate("() => window.__pipelineJobs[0]")
        self.assertEqual(job["kind"], "pipeline")
        self.assertEqual(job["path"], "/api/tsd/run-all")
        self.assertEqual(job["body"]["metadata"]["report_id"], "r1")
        self.assertEqual(job["body"]["metadata"]["report_workspace_id"], "ws")
        self.assertEqual(job["body"]["tsd"]["report_id"], "r1")
        self.assertEqual(job["body"]["tsd"]["workspace_id"], "ws")
        self.assertTrue(job["body"]["tsd"]["screenshots"])
        self.assertEqual(job["body"]["tsd"]["out_dir"], "C:/out")

    def test_pipeline_result_renders_document_summary(self) -> None:
        page = self.open_page()
        self.show_view(page, "ekstraksi")
        page.evaluate(
            """async () => {
                const jobs = await import('/js/core/jobs.js');
                const combo = await import('/js/core/combo.js');
                const view = await import('/js/views/metadata-tsd.js');
                document.querySelector('#srcBtnService').click();
                combo.setSelectOptions(
                  'reportWorkspace',
                  [{ value: 'ws', label: 'Workspace', data: { id: 'ws', name: 'Workspace' } }],
                  'Choose a report workspace…'
                );
                combo.setSelectValue('reportWorkspace', 'ws');
                combo.setSelectOptions(
                  'serviceReport',
                  [{ value: 'r1', label: 'Report (r1)', data: {
                    id: 'r1', name: 'Report', dataset_id: 'd1'
                  } }],
                  'Choose a report…'
                );
                combo.setSelectValue('serviceReport', 'r1');
                combo.setSelectOptions(
                  'modelWorkspace',
                  [{ value: 'ws', label: 'Workspace', data: { id: 'ws', name: 'Workspace' } }],
                  'Choose a model workspace…'
                );
                combo.setSelectValue('modelWorkspace', 'ws');
                combo.setSelectOptions(
                  'catalog',
                  [{ value: 'Model', label: 'Model' }],
                  'Choose a dataset…'
                );
                combo.setSelectValue('catalog', 'Model');
                document.querySelector('#scope').value = 'report';
                let captured = null;
                jobs.setJobRunner((options) => {
                  captured = options;
                });
                view.runAll();
                captured.onDone({ result: {
                  metadata: {
                    report_out: 'C:/out/Report_Metadata.xlsx',
                    model_out: '',
                    report: { pages: 2 },
                    model: null,
                    batch: []
                  },
                  tsd: {
                    pages: 2,
                    visuals: 3,
                    tables: 4,
                    measures: 5,
                    todos: 0,
                    output: 'C:/out/TSD_Report.html',
                    screenshot_root: null
                  },
                  tsd_error: ''
                } });
            }"""
        )
        self.assertEqual(page.inner_text("#phaseStateDoc"), "Document ready")
        self.assertIn("TSD document", page.inner_text("#extractDoneText"))
        self.assertEqual(page.inner_text("#tsdStatPages"), "2")
        self.assertTrue(page.is_visible("#tsdPreview"))
        logs = page.evaluate(
            """async () => (await import('/js/core/state.js')).state.logs
                .map((entry) => entry.text)"""
        )
        self.assertFalse(
            [line for line in logs if "Cannot set properties" in line],
            logs,
        )

    def test_extraction_page_has_no_runtime_log_errors(self) -> None:
        page = self.open_page()
        self.show_view(page, "ekstraksi")
        page.wait_for_timeout(600)
        logs = page.evaluate(
            """async () => (await import('/js/core/state.js')).state.logs
                .map((entry) => entry.text)"""
        )
        self.assertFalse(
            [line for line in logs if "Cannot set properties" in line],
            logs,
        )
        self.assertTrue(page.is_visible("#tsdOutputState"))

    def test_rls_fields_follow_dataset_status(self) -> None:
        page = self.open_page()
        self.show_view(page, "ekstraksi")
        page.click("#advancedOptions summary")
        page.evaluate(
            """async () => {
                const combo = await import('/js/core/combo.js');
                const stateModule = await import('/js/core/state.js');
                const view = await import('/js/views/metadata-tsd.js');
                document.querySelector('#srcBtnService').click();
                combo.setSelectOptions(
                  'reportWorkspace',
                  [{ value: 'ws', label: 'Workspace', data: { id: 'ws', name: 'Workspace' } }],
                  'Choose a report workspace…'
                );
                combo.setSelectValue('reportWorkspace', 'ws');
                combo.setSelectOptions(
                  'serviceReport',
                  [{ value: 'r1', label: 'Report (r1)', data: {
                    id: 'r1', name: 'Report', dataset_id: 'd1'
                  } }],
                  'Choose a report…'
                );
                combo.setSelectValue('serviceReport', 'r1');
                document.querySelector('#scope').value = 'report';
                stateModule.state.settings = stateModule.state.settings || {};
                stateModule.state.settings.auth = { account: 'tester@example.com' };
                stateModule.state.tsdRlsKey = 'ws|r1';
                stateModule.state.tsdRlsLoading = false;
                stateModule.state.tsdRlsManual = false;
                stateModule.state.tsdRls = {
                  known: true, identity_required: true, roles_required: true
                };
                view.renderRlsState();
            }"""
        )
        self.assertTrue(page.is_visible("#shotRlsFields"))
        self.assertTrue(page.is_checked("#shotDatasetRls"))
        self.assertEqual(page.input_value("#shotRlsUser"), "tester@example.com")

        page.evaluate(
            """async () => {
                const stateModule = await import('/js/core/state.js');
                const view = await import('/js/views/metadata-tsd.js');
                stateModule.state.tsdRls = {
                  known: true, identity_required: false, roles_required: false
                };
                view.renderRlsState();
            }"""
        )
        self.assertFalse(page.is_visible("#shotRlsFields"))
        self.assertFalse(page.is_checked("#shotDatasetRls"))

        page.evaluate(
            """async () => {
                const stateModule = await import('/js/core/state.js');
                const view = await import('/js/views/metadata-tsd.js');
                stateModule.state.tsdRls = { known: false, message: 'no access' };
                view.renderRlsState();
            }"""
        )
        self.assertTrue(page.is_visible("#shotRlsFields"))
        self.assertIn("no access", page.inner_text("#shotRlsStatus"))

    def test_analysis_note_uses_local_timezone(self) -> None:
        """Timestamp UTC ditampilkan dalam zona waktu browser."""

        result = self._analysis_fixture()
        result["analyzed_at"] = "2026-11-27T06:48:26+00:00"
        for zone, expected in (
            ("Asia/Jakarta", "2026-11-27 13:48"),
            ("UTC", "2026-11-27 06:48"),
        ):
            page = self.open_page(timezone_id=zone)
            self.show_view(page, "analisa")
            note = page.evaluate(
                """async (result) => {
                    const view = await import('/js/views/analysis.js');
                    return view.analysisNote(result);
                }""",
                result,
            )
            self.assertIn("Updated " + expected, note, zone)

    def test_compare_reload_buttons_refresh_lists(self) -> None:
        """Tombol Reload di Source/Target menyegarkan instance dan workspace."""

        page = self.open_page()
        calls = {"count": 0}

        def state_payload() -> dict:
            calls["count"] += 1
            instances = [
                {
                    "port": 5000,
                    "catalog": "Model A",
                    "file_name": "sales-a.pbix",
                    "model_name": "Model A",
                    "modified": "",
                    "label": "sales-a.pbix",
                }
            ]
            workspaces = [{"id": "ws1", "label": "Workspace One"}]
            if calls["count"] >= 2:
                instances.append(
                    {
                        "port": 5001,
                        "catalog": "Model B",
                        "file_name": "sales-b.pbix",
                        "model_name": "Model B",
                        "modified": "",
                        "label": "sales-b.pbix",
                    }
                )
                workspaces.append({"id": "ws2", "label": "Workspace Two"})
            return {
                "database": "",
                "hint": "",
                "workspaces": workspaces,
                "instances": instances,
                "instance_hint": "",
            }

        page.route(
            re.compile(r".*/api/compare/state.*"),
            lambda route: route.fulfill(json=state_payload(), status=200),
        )
        self.show_view(page, "compare")
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpSourceDesktop option').length === 2"
        )
        self.assertEqual(calls["count"], 1)

        page.click('[data-cmp-side="source"] [data-cmp-type="desktop"]')
        page.evaluate(
            """async () => {
                const combo = await import('/js/core/combo.js');
                combo.setSelectValue('cmpSourceDesktop', '5000');
            }"""
        )
        page.click("#cmpSourceDesktopReload")
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpSourceDesktop option').length === 3"
        )
        self.assertEqual(calls["count"], 2)
        self.assertEqual(
            page.evaluate("() => document.getElementById('cmpSourceDesktop').value"),
            "5000",
        )
        self.assertFalse(
            page.evaluate("() => document.getElementById('cmpSourceDesktopReload').disabled")
        )

        page.click("#cmpTargetWorkspaceReload")
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpTargetWorkspace option').length === 3"
        )
        self.assertEqual(calls["count"], 3)
        labels = page.evaluate(
            "() => Array.from(document.querySelectorAll('#cmpTargetWorkspace option'))"
            ".map((option) => option.textContent)"
        )
        self.assertIn("Workspace Two", labels)

    def test_compare_model_reload_preserves_selection(self) -> None:
        """Reload semantic model menyegarkan daftar dan mempertahankan pilihan."""

        page = self.open_page()
        calls = {"count": 0}

        def datasets_payload(route) -> None:
            calls["count"] += 1
            items = [{"id": "m1", "label": "Model One"}]
            if calls["count"] >= 2:
                items.append({"id": "m2", "label": "Model Two"})
            route.fulfill(json={"datasets": items}, status=200)

        page.route(
            re.compile(r".*/api/analysis/workspaces/ws1/datasets.*"), datasets_payload
        )
        page.route(
            re.compile(r".*/api/compare/state.*"),
            lambda route: route.fulfill(
                json={
                    "database": "",
                    "hint": "",
                    "workspaces": [{"id": "ws1", "label": "Workspace One"}],
                    "instances": [],
                    "instance_hint": "",
                },
                status=200,
            ),
        )
        self.show_view(page, "compare")
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpSourceWorkspace option').length === 2"
        )
        self.assertTrue(
            page.evaluate("() => document.getElementById('cmpSourceModelReload').disabled")
        )

        page.evaluate(
            """async () => {
                const combo = await import('/js/core/combo.js');
                combo.setSelectValue('cmpSourceWorkspace', 'ws1');
                document.getElementById('cmpSourceWorkspace')
                    .dispatchEvent(new Event('change'));
            }"""
        )
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpSourceModel option').length === 2"
        )
        self.assertFalse(
            page.evaluate("() => document.getElementById('cmpSourceModelReload').disabled")
        )

        page.evaluate(
            """async () => {
                const combo = await import('/js/core/combo.js');
                combo.setSelectValue('cmpSourceModel', 'm1');
            }"""
        )
        page.click("#cmpSourceModelReload")
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpSourceModel option').length === 3"
        )
        self.assertEqual(calls["count"], 2)
        self.assertEqual(
            page.evaluate("() => document.getElementById('cmpSourceModel').value"), "m1"
        )
        self.assertFalse(
            page.evaluate("() => document.getElementById('cmpSourceModelReload').disabled")
        )

    def test_compare_diff_loads_lazily_on_selection(self) -> None:
        """Hasil compare ringan; diff diambil dari endpoint item saat dipilih."""

        page = self.open_page()
        calls = {"detail": 0}

        def detail_payload(route) -> None:
            calls["detail"] += 1
            rows = [
                {
                    "kind": "replace",
                    "block": 1,
                    "source": {"number": 1, "text": "measure Total = 1"},
                    "target": {"number": 1, "text": "measure Total = 2"},
                }
            ]
            for index in range(2, 406):
                rows.append(
                    {
                        "kind": "equal",
                        "block": None,
                        "source": {"number": index, "text": f"line {index}"},
                        "target": {"number": index, "text": f"line {index}"},
                    }
                )
            route.fulfill(
                json={
                    "id": "measure:sales|total",
                    "type": "Measure",
                    "key": "Sales|Total",
                    "name": "Total",
                    "source_name": "Total",
                    "target_name": "Total",
                    "parent": "Sales",
                    "status": "different",
                    "action": "Update",
                    "source_definition": "measure Total = 1",
                    "target_definition": "measure Total = 2",
                    "diff": {
                        "rows": rows,
                        "stats": {
                            "blocks": 1,
                            "added": 0,
                            "removed": 0,
                            "changed": 1,
                            "source_lines": len(rows),
                            "target_lines": len(rows),
                        },
                    },
                },
                status=200,
            )

        page.route(re.compile(r".*/api/compare/state.*"), lambda route: route.fulfill(
            json={
                "database": "",
                "hint": "",
                "workspaces": [],
                "instances": [],
                "instance_hint": "",
            },
            status=200,
        ))
        page.route(re.compile(r".*/api/compare/item.*"), detail_payload)
        self.show_view(page, "compare")
        page.evaluate(
            """async () => {
              const view = await import('/js/views/compare.js');
              view.applyCompareResult({
                options: {},
                items: [{
                  id: 'measure:sales|total',
                  type: 'Measure',
                  key: 'Sales|Total',
                  name: 'Total',
                  source_name: 'Total',
                  target_name: 'Total',
                  parent: 'Sales',
                  status: 'different',
                  action: 'Update'
                }],
                warnings: [],
                stats: {total: 1, same: 0, different: 1, source_only: 0, target_only: 0},
                generated_at: '2026-12-17 10:00:00',
                source: {label: 'Source'},
                target: {label: 'Target'},
                read_only: true
              });
            }"""
        )
        page.wait_for_function(
            "() => document.getElementById('cmpDiffSource').textContent"
            ".indexOf('measure Total = 1') >= 0"
        )
        self.assertEqual(calls["detail"], 1)
        self.assertIn("measure Total = 1", page.inner_text("#cmpDiffSource"))
        self.assertIn("measure Total = 2", page.inner_text("#cmpDiffTarget"))
        self.assertTrue(page.is_visible("#cmpDiffSource [data-compare-diff-more]"))
        self.assertEqual(page.locator("#cmpDiffSource .diff-line").count(), 401)
        page.click("#cmpDiffSource [data-compare-diff-more]")
        page.wait_for_function(
            "() => document.querySelectorAll('#cmpDiffSource .diff-line').length === 405"
        )

    def test_settings_snapshot_auto_refresh_controls(self) -> None:
        """Panel snapshot punya toggle auto-refresh dan tombol Refresh now."""

        page = self.open_page()
        self.show_view(page, "pengaturan")
        page.click("#tab-katalog")
        self.assertTrue(page.is_visible("#snapshotAuto"))
        self.assertTrue(page.is_checked("#snapshotAuto"))
        self.assertIn("Refresh now", page.inner_text("#downloadSnapshot"))
        note = page.inner_text("#set-katalog .note")
        self.assertIn("refreshes it automatically", note)

        with page.expect_request(
            re.compile(r".*/api/settings/shared-db$")
        ) as disabled:
            page.uncheck("#snapshotAuto")
        self.assertFalse(disabled.value.post_data_json["auto_download"])
        with page.expect_request(
            re.compile(r".*/api/settings/shared-db$")
        ) as enabled:
            page.check("#snapshotAuto")
        self.assertTrue(enabled.value.post_data_json["auto_download"])

    def test_interface_is_english_only(self) -> None:
        page = self.open_page()
        self.show_view(page, "pengaturan")
        self.assertEqual(page.get_attribute("html", "lang"), "en")
        self.assertEqual(page.locator(".theme-card[data-language]").count(), 0)
        self.assertEqual(page.inner_text("#titlePengaturan").strip(), "Settings")

    def test_analysis_view_without_credentials_shows_empty_state(self) -> None:
        page = self.open_page()
        self.show_view(page, "analisa")
        self.assertTrue(page.is_visible("#analyzeEmpty"))
        self.assertFalse(page.is_visible("#analyzeTableWrap"))
        text = page.inner_text("#analyzeEmptyText").lower()
        self.assertTrue(text)

    def test_analysis_dax_tab_renders_template_columns(self) -> None:
        """Tab DAX expressions memakai 10 kolom UI (Expression dihapus)."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 1, "measures": 1, "hierarchies": 0, "functions": 1},
            "measures": [
                {
                    "name": "Max Pages",
                    "table": "Pages",
                    "status": "Used",
                    "uses": 2,
                    "has_error": False,
                    "lineage_tag": "measure-guid",
                    "display_folder": "",
                    "description": "",
                    "expression": "MAX('Pages'[Pages])",
                }
            ],
            "columns": [
                {
                    "name": "Day",
                    "table": "Dates",
                    "status": "Used",
                    "uses": 1,
                    "has_error": False,
                    "is_calculated": True,
                    "expression": "DAY(Dates[Dates])",
                    "lineage_tag": "column-guid",
                    "display_folder": "",
                    "description": "",
                }
            ],
            "functions": [
                {
                    "name": "PercentageGrowth",
                    "status": "Used",
                    "uses": 1,
                    "lineage_tag": "function-guid",
                    "description": "",
                    "expression": "(x: SCALAR) => x",
                }
            ],
            "tables": [
                {
                    "name": "Parameter",
                    "is_calculated_table": True,
                    "is_calculation_group": False,
                    "is_field_parameter": False,
                    "expression": "GENERATESERIES(3, 6, 3)",
                    "lineage_tag": "table-guid",
                    "description": "",
                },
                {
                    "name": "Parameter Posisi",
                    "is_calculated_table": True,
                    "is_calculation_group": False,
                    "is_field_parameter": True,
                    "expression": "{\"A\"}",
                    "lineage_tag": "field-guid",
                    "description": "",
                },
                {
                    "name": "Time Intelligence",
                    "is_calculated_table": False,
                    "is_calculation_group": True,
                    "is_field_parameter": False,
                    "expression": "",
                    "lineage_tag": "group-guid",
                    "description": "",
                },
            ],
            "relationships": [],
            "roles": [],
            "reports": [],
            "m_queries": [],
            "coverage": {"complete": True},
            "reports_included": False,
        }
        page.evaluate(
            """async (result) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = result;
                state.analysisTab = 'dax';
                state.analysisOpen = {};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                view.analysisRender();
            }""",
            result,
        )

        self.assertEqual(page.locator("#analyzeHead th").count(), 10)
        headers = [text.lower() for text in page.locator("#analyzeHead th").all_inner_texts()]
        self.assertEqual(headers[0], "name")
        self.assertIn("best practices violations", headers[4])
        self.assertEqual(headers[9], "description")
        self.assertNotIn("expression", headers)
        self.assertEqual(page.locator("#analyzeBody tr").count(), 5)
        self.assertIn("Export DAX expressions", page.inner_text("#exportXlsx"))
        body = page.inner_text("#analyzeBody")
        self.assertIn("PercentageGrowth", body)
        self.assertIn("Parameter Posisi", body)
        self.assertNotIn("GENERATESERIES(3, 6, 3)", body)
        self.assertNotIn("Time Intelligence", body)

    def test_analysis_m_tab_renders_template_columns(self) -> None:
        """Tab M queries memakai 4 kolom UI (Expression dihapus), termasuk duplikat."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 0, "measures": 0, "hierarchies": 0, "functions": 0},
            "measures": [],
            "columns": [],
            "functions": [],
            "tables": [],
            "m_queries": [
                {
                    "name": "Sales",
                    "kind": "Table",
                    "source": "Import",
                    "expression": "let Source = 1 in Source",
                    "warning": "",
                    "detail": "Sales",
                    "entry_key": "table:Sales:p:Sales",
                },
                {
                    "name": "Sales",
                    "kind": "Table",
                    "source": "Import",
                    "expression": "let Source = 1 in Source",
                    "warning": "",
                    "detail": "refresh policy",
                    "entry_key": "table:Sales:z:policy",
                },
                {
                    "name": "Stock Level",
                    "kind": "Table",
                    "source": "Import",
                    "expression": "let Source = 2 in Source",
                    "warning": "evaluationError",
                    "detail": "Stock Level",
                    "entry_key": "table:Stock Level:p:Stock Level",
                },
                {
                    "name": "Pages Testing",
                    "kind": "M Query",
                    "source": "Model",
                    "expression": "let Source = 3 in Source",
                    "warning": "",
                    "detail": "",
                    "entry_key": "query:Pages Testing",
                },
                {
                    "name": "RangeStart",
                    "kind": "M Parameter",
                    "source": "Params",
                    "expression": "#datetime(2026, 1, 1, 0, 0, 0)",
                    "warning": "",
                    "detail": "DateTime",
                    "entry_key": "parameter:RangeStart",
                },
            ],
            "relationships": [],
            "roles": [],
            "reports": [],
            "coverage": {"complete": True},
            "reports_included": False,
        }
        page.evaluate(
            """async (result) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = result;
                state.analysisTab = 'm';
                state.analysisOpen = {'m:table:Sales:p:Sales': true};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                view.analysisRender();
            }""",
            result,
        )

        self.assertEqual(page.locator("#analyzeHead th").count(), 4)
        headers = [text.lower() for text in page.locator("#analyzeHead th").all_inner_texts()]
        self.assertEqual(headers, ["name", "type", "source", "warnings"])
        self.assertNotIn("expression", headers)
        self.assertEqual(page.locator("#analyzeBody tr:not(.code-row)").count(), 5)
        self.assertEqual(page.locator("#analyzeBody tr.code-row").count(), 1)
        self.assertIn("Export M expressions", page.inner_text("#exportXlsx"))
        body = page.inner_text("#analyzeBody")
        self.assertIn("Sales", body)
        self.assertIn("M Query", body)
        self.assertIn("M Parameter", body)
        self.assertIn("Model Uji", body)
        self.assertIn("evaluationError", body)

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenMenu(
                  { kind: 'mtable', table: 'Sales', name: 'm:table:Sales:p:Sales' },
                  { x: 20, y: 20 }
                );
            }"""
        )
        table_menu = page.inner_text("#analysisMenu")
        for label in (
            "View M expression", "View artifacts", "Table details",
            "Table raw data", "Model options", "Exports",
        ):
            self.assertIn(label, table_menu)

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenMenu(
                  { kind: 'mexpression', table: 'm:query:Pages Testing',
                    name: 'Pages Testing' },
                  { x: 20, y: 20 }
                );
            }"""
        )
        expression_menu = page.inner_text("#analysisMenu")
        for label in ("Unloaded table details", "View M expression", "Model options"):
            self.assertIn(label, expression_menu)

    def test_analysis_report_tree_context_menus(self) -> None:
        """Menu report/page/bookmark/visual memakai action yang benar."""

        page = self.open_page()
        self.show_view(page, "analisa")
        page.evaluate(
            """async () => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = {
                  reports: [{ report_id: 'r1', report_name: 'Report Uji',
                    workspace_id: 'ws', report_source: 'Service' }]
                };
                state.reportDetail = { r1: { pages: [], bookmarks: [] } };
            }"""
        )
        checks = [
            ({
                "kind": "report", "table": "r1", "name": "r1",
                "id": "report:r1",
            }, [
                "Report info", "Report definition", "Plot visuals per type",
                "View broken visuals",
            ]),
            ({
                "kind": "page", "table": "r1", "name": "p1",
                "page": "p1", "id": "report:r1:p1",
            }, ["Page definition"]),
            ({
                "kind": "bookmark", "table": "r1", "name": "Bookmark 1",
                "id": "report:r1:bookmark:1",
            }, ["Bookmark details"]),
            ({
                "kind": "visual", "table": "r1", "name": "v1",
                "page": "p1", "id": "report:r1:v1",
            }, [
                "Visual details", "Visual definition",
                "View column lineage graph", "Visual filters",
            ]),
        ]
        for target, labels in checks:
            page.evaluate(
                """async (target) => {
                    const view = await import('/js/views/analysis.js');
                    view.analysisOpenMenu(target, { x: 20, y: 20 });
                }""",
                target,
            )
            menu = page.inner_text("#analysisMenu")
            for label in labels:
                self.assertIn(label, menu)

    def test_analysis_best_practice_tab_renders_flat_template(self) -> None:
        """Tab Best practice memakai 4 kolom template dengan baris datar."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 0, "measures": 0, "hierarchies": 0, "functions": 0},
            "measures": [],
            "columns": [],
            "functions": [],
            "tables": [],
            "m_queries": [],
            "relationships": [],
            "roles": [],
            "reports": [],
            "coverage": {"complete": True},
            "reports_included": True,
            "best_practice": {
                "available": True,
                "score": 42,
                "verdict": "Poor",
                "verdict_key": "poor",
                "rule_count": 71,
                "evaluated": 54,
                "not_evaluated": 17,
                "counts": {"violations": 2, "rules": 1},
                "rules": [],
                "items": [
                    {
                        "rule_id": "OBJECTS_WITH_NO_DESCRIPTION",
                        "rule_name": "[Maintenance] Visible objects with no description",
                        "category": "Maintenance",
                        "severity": 1,
                        "rule_score": 42,
                        "object": "'Sales'[Customer]",
                        "kind": "column",
                        "table": "Sales",
                        "name": "Customer",
                        "detail": "no description",
                        "target": {"kind": "column", "table": "Sales", "name": "Customer"},
                    },
                    {
                        "rule_id": "OBJECTS_WITH_NO_DESCRIPTION",
                        "rule_name": "[Maintenance] Visible objects with no description",
                        "category": "Maintenance",
                        "severity": 1,
                        "rule_score": 42,
                        "object": "Sales (Table)",
                        "kind": "table",
                        "table": "Sales",
                        "name": "Sales",
                        "detail": "no description",
                        "target": {"kind": "table", "table": "Sales"},
                    },
                ],
            },
        }
        page.evaluate(
            """async (result) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = result;
                state.analysisTab = 'bestpractice';
                state.analysisOpen = {};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                view.analysisRender();
            }""",
            result,
        )

        self.assertEqual(page.locator("#analyzeHead th").count(), 4)
        headers = [text.lower() for text in page.locator("#analyzeHead th").all_inner_texts()]
        self.assertEqual(headers, ["rule", "violation score", "severity", "object"])
        self.assertEqual(page.locator("#analyzeBody tr").count(), 2)
        self.assertIn("Export best practice", page.inner_text("#exportXlsx"))
        body = page.inner_text("#analyzeBody")
        self.assertIn("Visible objects with no description", body)
        self.assertIn("'Sales'[Customer]", body)
        self.assertIn("Sales (Table)", body)

    def test_analysis_unloaded_tab_renders_tree_and_menu(self) -> None:
        """Tab Unloaded M queries: 5 kolom, grup pemakaian, dan menu root."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 0, "measures": 0, "hierarchies": 0, "functions": 0},
            "measures": [],
            "columns": [],
            "functions": [],
            "tables": [],
            "m_queries": [],
            "unloaded_queries": [
                {
                    "name": "Pages Testing",
                    "type": "M Query",
                    "source": "Model Uji",
                    "status": "Unused",
                    "uses": 0,
                    "expression": "let Source = 1 in Source",
                    "usages": [],
                },
                {
                    "name": "RangeStart",
                    "type": "M Parameter",
                    "source": "Model Uji",
                    "status": "Used",
                    "uses": 1,
                    "expression": "#datetime(2026, 1, 1, 0, 0, 0)",
                    "usages": [
                        {
                            "name": "Sales",
                            "type": "Table",
                            "source": "Model Uji",
                            "status": "Used 50.0% (1/2)",
                            "uses": 1,
                        }
                    ],
                },
            ],
            "relationships": [],
            "roles": [],
            "reports": [],
            "coverage": {"complete": True},
            "reports_included": False,
        }
        page.evaluate(
            """async (result) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = result;
                state.analysisTab = 'unloaded';
                state.analysisOpen = {'unloaded:RangeStart': true};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                view.analysisRender();
            }""",
            result,
        )

        self.assertEqual(page.locator("#analyzeHead th").count(), 5)
        headers = [text.lower() for text in page.locator("#analyzeHead th").all_inner_texts()]
        self.assertEqual(
            headers, ["name", "type", "source", "status", "# of uses"]
        )
        self.assertEqual(page.locator("#analyzeBody tr").count(), 4)
        body = page.inner_text("#analyzeBody")
        self.assertIn("Pages Testing", body)
        self.assertIn("Used in Power Query", body)
        self.assertIn("Sales", body)
        self.assertIn("Used 50.0% (1/2)", body)
        self.assertIn("Export unloaded power query", page.inner_text("#exportXlsx"))
        self.assertEqual(page.inner_text("#tabCountUnloaded"), "2")

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenMenu(
                  { kind: 'unloaded', table: '', name: 'RangeStart' },
                  { x: 20, y: 20 }
                );
            }"""
        )
        menu = page.inner_text("#analysisMenu")
        self.assertIn("Unloaded table details", menu)
        self.assertIn("View M expression", menu)
        self.assertIn("Model options", menu)

    def test_analysis_health_tab_enables_export(self) -> None:
        """Tab Health memakai 6 kolom UI dan tombol Export health."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 0, "measures": 0, "hierarchies": 0, "functions": 0},
            "measures": [],
            "columns": [],
            "functions": [],
            "tables": [],
            "m_queries": [],
            "unloaded_queries": [],
            "relationships": [],
            "roles": [],
            "reports": [],
            "coverage": {"complete": True},
            "reports_included": True,
            "health": {
                "counts": {"critical": 0, "warning": 0, "info": 1},
                "items": [
                    {
                        "id": "unused_table:old",
                        "rule": "unused_table",
                        "severity": "info",
                        "severity_rank": 2,
                        "area": "model",
                        "object": "Old",
                        "kind": "table",
                        "table": "Old",
                        "name": "Old",
                        "detail": "",
                        "size_bytes": 1024,
                        "metrics": {"columns": 1, "measures": 0},
                        "target": {"kind": "table", "table": "Old"},
                    }
                ],
            },
        }
        page.evaluate(
            """async (result) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = result;
                state.analysisTab = 'health';
                state.analysisOpen = {};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                view.analysisRender();
            }""",
            result,
        )

        self.assertEqual(page.locator("#analyzeHead th").count(), 6)
        self.assertIn("Export health", page.inner_text("#exportXlsx"))
        self.assertIn("1 findings", page.inner_text("#analyzeSummary"))

    def test_analysis_roles_tab_enables_export(self) -> None:
        """Tab Roles memakai pohon 11 kolom dan tombol Export roles."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 0, "measures": 0, "hierarchies": 0, "functions": 0},
            "measures": [],
            "columns": [],
            "functions": [],
            "tables": [],
            "m_queries": [],
            "unloaded_queries": [],
            "relationships": [],
            "reports": [],
            "coverage": {"complete": True},
            "reports_included": True,
            "roles": [
                {
                    "id": 1,
                    "name": "Dealer",
                    "model_permission": "read",
                    "description": "",
                    "modified": "",
                    "members": [
                        {
                            "name": "Dealer A",
                            "member_id": "m1",
                            "member_type": "User",
                            "provider": "AzureAD",
                            "modified": "",
                        }
                    ],
                    "permissions": [
                        {
                            "table": "RLS Dealer",
                            "expression": "[Email] = USERPRINCIPALNAME()",
                            "has_ols": False,
                        }
                    ],
                }
            ],
        }
        page.evaluate(
            """async (result) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = result;
                state.analysisTab = 'roles';
                state.analysisOpen = {'role:1': true};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                view.analysisRender();
            }""",
            result,
        )

        self.assertEqual(page.locator("#analyzeHead th").count(), 11)
        self.assertEqual(page.locator("#analyzeBody tr").count(), 3)
        self.assertIn("Export roles", page.inner_text("#exportXlsx"))
        body = page.inner_text("#analyzeBody")
        self.assertIn("Dealer", body)
        self.assertIn("Dealer A", body)
        self.assertIn("RLS Dealer", body)

    def test_table_sources_page_renders_result_and_export(self) -> None:
        """Halaman Table sources merender hasil mapping dan tombol ekspor sendiri."""

        page = self.open_page()
        self.show_view(page, "table-sources")
        page.evaluate(
            """async () => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/table-sources.js');
                state.tableSources = {
                    rows: [
                        {
                            workspace: 'Workspace',
                            semantic_model: 'Model',
                            power_bi_table: 'Sales',
                            source_table: 'dbo.Sales',
                            connector: 'sql',
                            mode: 'import',
                            warnings: '',
                        },
                    ],
                    failures: [],
                    targets: 1,
                };
                view.tableSourcesRender();
            }"""
        )

        self.assertTrue(page.is_visible("#view-table-sources"))
        self.assertTrue(page.is_visible("#srcPanel"))
        self.assertEqual(page.locator("#srcTableBody tr").count(), 1)
        body = page.inner_text("#srcTableBody")
        self.assertIn("Sales", body)
        self.assertIn("dbo.Sales", body)
        self.assertIn("1 table", page.inner_text("#srcCount"))
        self.assertEqual(
            page.inner_text("#srcExportBtn").strip(), "Export table sources"
        )
        self.assertFalse(
            page.evaluate("() => document.getElementById('srcExportBtn').disabled")
        )
        page.fill("#srcSearch", "nomatch")
        self.assertIn("No matching tables", page.inner_text("#srcTableBody"))
        page.click("#srcSearchClear")
        self.assertEqual(page.locator("#srcTableBody tr").count(), 1)
        self.assertIn("Sales", page.inner_text("#srcTableBody"))
        self.assertFalse(page.locator("#tab-sources").count())

        workspace = "11111111-2222-3333-4444-555555555555"
        dataset = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        page.route(
            re.compile(r".*/api/table-sources/state$"),
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "workspaces": [
                            {
                                "id": workspace,
                                "name": "Workspace",
                                "label": "Workspace (11111111)",
                            }
                        ]
                    }
                ),
            ),
        )
        page.route(
            re.compile(r".*/api/table-sources/workspaces/.*/datasets$"),
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "workspace": {"id": workspace, "name": "Workspace"},
                        "datasets": [
                            {"id": dataset, "name": "Model"}
                        ],
                    }
                ),
            ),
        )
        page.click("#srcScopeBtn")
        page.wait_for_selector("#srcPickerDialog[open]")
        page.locator("#srcWsList label.src-check").first.click()
        page.wait_for_selector("#srcModelList label.src-check")
        page.locator("#srcModelList label.src-check").first.click()
        self.assertFalse(
            page.evaluate(
                "() => document.getElementById('srcPickerApply').disabled"
            )
        )
        page.click("#srcPickerApply")
        page.wait_for_selector("#srcPickerDialog", state="hidden")
        self.assertIn("Workspace / Model", page.inner_text("#srcScopeValue"))

        page.evaluate(
            """async () => {
                const { setJobRunner } = await import('/js/core/jobs.js');
                window.__tsRunOptions = null;
                setJobRunner(function (options) {
                    window.__tsRunOptions = {
                        kind: options.kind,
                        body: options.body,
                    };
                    options.onDone({
                        status: 'done',
                        result: {
                            rows: [
                                {
                                    workspace: 'Workspace',
                                    semantic_model: 'Model',
                                    power_bi_table: 'Sales',
                                    source_table: 'dbo.Sales',
                                    connector: 'sql',
                                    mode: 'import',
                                    warnings: '',
                                },
                            ],
                            failures: [],
                            targets: 1,
                            generated_at: '2026-01-01T00:00:00Z',
                        },
                    });
                });
            }"""
        )
        page.click("#srcBuildBtn")
        self.assertEqual(
            page.evaluate("() => window.__tsRunOptions.kind"), "table-sources"
        )
        self.assertEqual(
            page.evaluate(
                "() => window.__tsRunOptions.body.targets[0].dataset_id"
            ),
            dataset,
        )
        self.assertIn("1 table", page.inner_text("#srcSummary"))

        page.click("#srcScopeBtn")
        page.wait_for_selector("#srcPickerDialog[open]")
        page.click("#srcAllModelsLabel")
        page.click("#srcPickerApply")
        page.wait_for_selector("#srcPickerDialog", state="hidden")
        self.assertIn(
            "Workspace / all semantic models",
            page.inner_text("#srcScopeValue"),
        )
        self.assertIn(
            "Mapping needs a rebuild", page.inner_text("#srcTableBody")
        )
        self.assertTrue(
            page.evaluate(
                "() => document.getElementById('srcExportBtn').disabled"
            )
        )

    def test_analysis_all_results_and_tables_tabs_render(self) -> None:
        """Tab All results dan Tables merender baris, chip status, sort, dan menu."""

        page = self.open_page()
        self.show_view(page, "analisa")
        page.route(
            re.compile(r".*/api/analysis/preferences$"),
            lambda route: route.fulfill(json={"ok": True}, status=200),
        )
        result = self._analysis_fixture()
        result["tables"][0]["table_uses"] = 1234
        result["tables"][0]["partition_count"] = 12
        self._render_analysis(page, result, "all")

        self.assertEqual(page.locator("#analyzeHead th").count(), 11)
        body = page.inner_text("#analyzeBody")
        self.assertIn("Amount", body)
        self.assertIn("Legacy", body)
        self.assertIn("Unused", body)
        self.assertTrue(page.locator("#analyzeBody button[data-analysis-menu]").count())
        self.assertIn("Export Result", page.inner_text("#exportXlsx"))

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisSetSort('size_bytes');
            }"""
        )
        page.wait_for_function(
            "() => Boolean(document.querySelector('#analyzeHead th[data-analysis-sort]'))"
        )
        first_row = page.inner_text("#analyzeBody tr:first-child").lower()
        self.assertIn("amount", first_row)

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisSetTab('tables');
            }"""
        )
        page.wait_for_selector("#analyzeBody tr")
        headers = [text.lower() for text in page.locator("#analyzeHead th").all_inner_texts()]
        self.assertEqual(headers[0], "name")
        self.assertEqual(headers[7], "uses")
        self.assertEqual(headers[10], "partitions")
        self.assertEqual(page.locator("#analyzeBody tr").count(), 1)
        self.assertIn("1,234", page.inner_text("#analyzeBody"))
        alignments = page.evaluate(
            """() => {
                const head = document.querySelectorAll('#analyzeHead th')[7];
                const cell = document.querySelector(
                    '#analyzeBody tr td:nth-child(8)'
                );
                return [
                    getComputedStyle(head).textAlign,
                    getComputedStyle(cell).textAlign
                ];
            }"""
        )
        self.assertEqual(alignments, ["right", "right"])
        self.assertIn("Export tables", page.inner_text("#exportXlsx"))
        self.assertIn("Sales", page.inner_text("#analyzeBody"))

    def test_analysis_context_menu_submenus(self) -> None:
        """Menu baris membuka submenu, dan submenu bertingkat memakai #analysisSubmenu2.

        Seluruh rantai klik dijalankan dalam satu evaluasi supaya render latar
        (bootstrap analisa) tidak menutup menu di antara dua langkah uji.
        """

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")

        column_menu = page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenMenu(
                    {kind: 'column', table: 'Sales', name: 'Amount'}, {x: 32, y: 32}
                );
                return document.getElementById('analysisMenu').textContent;
            }"""
        )
        for label in ("View column lineage graph", "Column details", "Table options", "Exports"):
            self.assertIn(label, column_menu)

        chain = page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenMenu(
                    {kind: 'hierarchy', table: 'Date', name: 'Date Hierarchy'},
                    {x: 32, y: 32}
                );
                const menuText = document.getElementById('analysisMenu').textContent;
                document.querySelector(
                    '#analysisMenu [data-menu-action="table-options"]'
                ).click();
                const sub = document.getElementById('analysisSubmenu');
                const subText = sub.textContent;
                sub.querySelector(
                    '[data-menu-action="mdx-options"]'
                ).click();
                return {
                    menuText,
                    subText,
                    sub2Text: document.getElementById('analysisSubmenu2').textContent
                };
            }"""
        )
        self.assertIn("Table options", chain["menuText"])
        self.assertIn("Table details", chain["subText"])
        self.assertIn("isAvailableInMdx options", chain["subText"])
        self.assertIn("Exports", chain["subText"])
        self.assertIn("isAvailableInMdx enabled table", chain["sub2Text"])
        self.assertIn("Copy isAvailableInMdx columns", chain["sub2Text"])

        page.keyboard.press("Escape")
        page.wait_for_function(
            "() => document.getElementById('analysisSubmenu2').hidden === true"
        )

    def test_analysis_item_details_dialog_with_stub(self) -> None:
        """Dialog detail kolom merender properti dari payload server."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        details = {
            "details": {
                "kind": "column",
                "name": "Amount",
                "table_name": "Sales",
                "model_name": "Model Uji",
                "type": "Data",
                "status": "Used",
                "reason": "",
                "description": "Sales amount",
                "lineage_tag": "column-guid",
                "size": "2 KB",
                "size_data": 1024,
                "size_hierarchy": 0,
                "size_dictionary": 1024,
                "cardinality": 10,
                "is_hidden": False,
                "is_calculated": False,
                "data_type": "Double",
                "format_string": "#,0",
                "summarize_by": "Sum",
                "is_key": False,
                "is_available_in_mdx": True,
                "model_dependencies": [],
                "relationship_dependencies": [],
                "visual_dependencies": [
                    {
                        "report": "Report Uji",
                        "page": "Overview",
                        "visual": "Matrix",
                        "kind": "visual",
                        "detail": "Values",
                        "status": "Used",
                    }
                ],
                "filter_dependencies": [],
                "sort_dependencies": [],
                "hierarchy_dependencies": [],
                "rls_dependencies": [],
                "m_dependencies": [],
                "key_dependencies": [],
                "field_parameter_dependencies": [],
                "unsupported": [],
            }
        }
        page.route(
            re.compile(r".*/api/analysis/details.*"),
            lambda route: route.fulfill(json=details, status=200),
        )

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                view.analysisOpenItemDetails(
                    {kind: 'column', table: 'Sales', name: 'Amount'}, 'properties'
                );
            }"""
        )
        page.wait_for_selector("#analysisItemDialog[open]")
        self.assertEqual(page.inner_text("#analysisItemTitle"), "Column details")
        pane = page.inner_text("#analysisItemPane")
        self.assertIn("Amount", pane)
        self.assertIn("Model Uji", pane)
        self.assertIn("column-guid", pane)
        self.assertIn("Used", pane)
        self.assertGreater(
            page.locator("#analysisItemPane .detail-info[data-tooltip]").count(), 0
        )
        self.assertEqual(
            page.locator("#analysisItemPane .detail-info[title]").count(), 0
        )

        page.click("#analysisItemTabs [data-item-tab='usage']")
        usage = page.inner_text("#analysisItemPane")
        self.assertIn("Visuals", usage)
        page.click("#analysisItemTabs [data-item-tab='dependencies']")
        dependencies = page.inner_text("#analysisItemPane").lower()
        self.assertIn("visuals", dependencies)
        self.assertIn("report uji", dependencies)

    def test_analysis_preview_dialog_renders_rows(self) -> None:
        """Dialog preview nilai menampilkan tabel hasil job dan query."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        payload = {
            "columns": ["EngineNo"],
            "rows": [["JMG1E1125545"], ["JMG1E1125706"]],
            "row_count": 2,
            "limit": 100,
            "truncated": False,
            "query": "EVALUATE TOPN(100, SELECTCOLUMNS('QQ', \"EngineNo\", 'QQ'[EngineNo]))",
        }
        page.evaluate(
            """async (payload) => {
                const jobs = await import('/js/core/jobs.js');
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                jobs.setJobRunner((options) => options.onDone({ result: payload }));
                view.analysisOpenPreview({kind: 'column', table: 'Sales', name: 'Amount'});
                view.analysisRunPreview();
            }""",
            payload,
        )
        self.assertTrue(page.is_visible("#analysisRawDialog"))
        self.assertEqual(page.locator("#analysisRawHead th").count(), 1)
        self.assertEqual(page.locator("#analysisRawBody tr").count(), 2)
        body = page.inner_text("#analysisRawBody")
        self.assertIn("JMG1E1125545", body)
        status = page.evaluate(
            "() => document.getElementById('analysisRawStatus').textContent"
        )
        query = page.evaluate(
            "() => document.getElementById('analysisRawQuery').textContent"
        )
        self.assertIn("2 rows", status)
        self.assertIn("SELECTCOLUMNS", query)

    def test_analysis_table_details_dialog_with_stub(self) -> None:
        """Dialog detail tabel memakai payload kind=table."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        details = {
            "details": {
                "kind": "table",
                "name": "Sales",
                "table_name": "Sales",
                "model_name": "Model Uji",
                "type": "Table",
                "size": "4 KB",
                "size_data": 4096,
                "size_hierarchy": 0,
                "size_dictionary": 0,
                "rows": 10,
                "column_count": 2,
                "measure_count": 1,
                "hierarchy_count": 0,
                "storage_mode": "import",
                "partition_count": 1,
                "is_hidden": False,
                "status": "Used",
                "reason": "",
                "description": "",
                "lineage_tag": "table-guid",
                "annotation": "",
                "used": 2,
                "total": 3,
                "table_uses": 3,
                "usage_groups": [
                    {"label": "Used in visuals", "count": 2},
                    {"label": "Columns", "count": 2},
                ],
            }
        }
        page.route(
            re.compile(r".*/api/analysis/details.*"),
            lambda route: route.fulfill(json=details, status=200),
        )
        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                view.analysisOpenItemDetails(
                    {kind: 'table', table: 'Sales', name: 'Sales'}, 'properties'
                );
            }"""
        )
        page.wait_for_selector("#analysisItemDialog[open]")
        self.assertEqual(page.inner_text("#analysisItemTitle"), "Table details")
        pane = page.inner_text("#analysisItemPane")
        self.assertIn("Sales", pane)
        self.assertIn("import", pane)
        page.click("#analysisItemTabs [data-item-tab='usage']")
        usage = page.inner_text("#analysisItemPane").lower()
        self.assertIn("usage groups", usage)
        self.assertIn("used in visuals", usage)

    def test_analysis_raw_metadata_dialog_with_stub(self) -> None:
        """Dialog raw metadata menampilkan baris TMSCHEMA dari job."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        payload = {
            "dmv": "TMSCHEMA_COLUMNS",
            "table": "QQ",
            "name": "EngineNo",
            "found": True,
            "row": {"ID": 12, "ExplicitName": "EngineNo", "DataType": 2},
        }
        page.evaluate(
            """async (payload) => {
                const jobs = await import('/js/core/jobs.js');
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                let job = null;
                jobs.setJobRunner((options) => {
                    job = options;
                    options.onDone({ result: payload });
                });
                view.analysisOpenRawMetadata(
                    {kind: 'column', table: 'QQ', name: 'EngineNo'}
                );
                window.__rawJob = job;
            }""",
            payload,
        )
        self.assertTrue(page.is_visible("#analysisRawMetaDialog"))
        job = page.evaluate("() => window.__rawJob")
        self.assertEqual(job["path"], "/api/analysis/raw-metadata")
        self.assertEqual(job["body"]["kind"], "column")
        self.assertEqual(job["body"]["name"], "EngineNo")
        status = page.evaluate(
            "() => document.getElementById('analysisRawMetaStatus').textContent"
        )
        body = page.evaluate(
            "() => document.getElementById('analysisRawMetaJson').textContent"
        )
        self.assertIn("TMSCHEMA_COLUMNS", status)
        self.assertIn("EngineNo", status)
        self.assertIn("ExplicitName", body)

    def test_analysis_function_and_hierarchy_details(self) -> None:
        """Dialog detail memakai payload function dan hierarchy."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")

        def route_details(route) -> None:
            url = route.request.url
            if "kind=function" in url:
                payload = {
                    "details": {
                        "kind": "function",
                        "name": "PercentageGrowth",
                        "model_name": "Model Uji",
                        "type": "User-defined function",
                        "id": 7,
                        "is_hidden": False,
                        "status": "Used",
                        "reason": "",
                        "description": "",
                        "lineage_tag": "function-guid",
                    }
                }
            else:
                payload = {
                    "details": {
                        "kind": "hierarchy",
                        "name": "Date Hierarchy",
                        "table_name": "Date",
                        "model_name": "Model Uji",
                        "type": "Hierarchy",
                        "levels": "Year > Month",
                        "level_count": 2,
                        "display_folder": "",
                        "is_hidden": False,
                        "status": "Used",
                        "reason": "",
                        "description": "",
                        "lineage_tag": "hierarchy-guid",
                    }
                }
            route.fulfill(json=payload, status=200)

        page.route(re.compile(r".*/api/analysis/details.*"), route_details)
        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                view.analysisOpenItemDetails(
                    {kind: 'function', table: '', name: 'PercentageGrowth'},
                    'properties'
                );
            }"""
        )
        page.wait_for_selector("#analysisItemDialog[open]")
        page.wait_for_function(
            "() => document.getElementById('analysisItemPane').textContent"
            ".indexOf('PercentageGrowth') !== -1"
        )
        self.assertEqual(
            page.inner_text("#analysisItemTitle"), "User-defined function details"
        )
        pane = page.evaluate(
            "() => document.getElementById('analysisItemPane').textContent"
        )
        self.assertIn("PercentageGrowth", pane)
        self.assertIn("function-guid", pane)

        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenItemDetails(
                    {kind: 'hierarchy', table: 'Date', name: 'Date Hierarchy'},
                    'properties'
                );
            }"""
        )
        page.wait_for_function(
            "() => document.getElementById('analysisItemPane').textContent"
            ".indexOf('Date Hierarchy') !== -1"
        )
        self.assertEqual(
            page.inner_text("#analysisItemTitle"), "Hierarchy details"
        )
        pane = page.evaluate(
            "() => document.getElementById('analysisItemPane').textContent"
        )
        self.assertIn("Date Hierarchy", pane)
        self.assertIn("Year > Month", pane)

    def test_analysis_table_export_submenu_payloads(self) -> None:
        """Submenu Exports tabel mengirim mode dan jenis objek yang benar."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        page.route(
            re.compile(r".*/api/analysis/export/object$"),
            lambda route: route.fulfill(json={"path": "C:/tmp/object.json"}, status=200),
        )
        page.route(
            re.compile(r".*/api/analysis/export/uses$"),
            lambda route: route.fulfill(json={"path": "C:/tmp/uses.xlsx"}, status=200),
        )
        page.route(
            re.compile(r".*/api/files/open$"),
            lambda route: route.fulfill(json={}, status=200),
        )

        with page.expect_request(
            re.compile(r".*/api/analysis/export/object$")
        ) as object_request:
            page.evaluate(
                """async () => {
                    const view = await import('/js/views/analysis.js');
                    view.analysisOpenMenu(
                        {kind: 'mtable', table: 'Sales', name: 'Sales'},
                        {x: 32, y: 32}
                    );
                    document.querySelector(
                        '#analysisMenu [data-menu-action="table-exports"]'
                    ).click();
                    document.querySelector(
                        '#analysisSubmenu [data-menu-action="table-export-object:simple"]'
                    ).click();
                }"""
            )
        body = object_request.value.post_data_json
        self.assertEqual(body["kind"], "table")
        self.assertEqual(body["table"], "Sales")
        self.assertEqual(body["mode"], "simple")

        with page.expect_request(
            re.compile(r".*/api/analysis/export/uses$")
        ) as uses_request:
            page.evaluate(
                """async () => {
                    const view = await import('/js/views/analysis.js');
                    view.analysisOpenMenu(
                        {kind: 'mtable', table: 'Sales', name: 'Sales'},
                        {x: 32, y: 32}
                    );
                    document.querySelector(
                        '#analysisMenu [data-menu-action="table-exports"]'
                    ).click();
                    document.querySelector(
                        '#analysisSubmenu [data-menu-action="table-export-uses-xlsx"]'
                    ).click();
                }"""
            )
        uses = uses_request.value.post_data_json
        self.assertEqual(uses["kind"], "table")
        self.assertEqual(uses["table"], "Sales")

    def test_analysis_rules_dialogs_render(self) -> None:
        """Dialog Rules Health dan Best practice memuat daftar aturan."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                view.analysisOpenHealthRules('large_dictionary');
            }"""
        )
        self.assertTrue(page.is_visible("#analysisHealthRulesDialog"))
        health = page.evaluate(
            "() => document.getElementById('analysisHealthRulesBody').textContent"
        )
        self.assertIn("Large column dictionary", health)

        page.keyboard.press("Escape")
        page.evaluate(
            """async () => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis.best_practice = {
                    rules: [{
                        name: 'Visible objects with no description',
                        category: 'Maintenance',
                        status: 'violation',
                        score: 10,
                        severity: 1
                    }]
                };
                view.analysisOpenBpRules();
            }"""
        )
        self.assertTrue(page.is_visible("#analysisBpRulesDialog"))
        best = page.evaluate(
            "() => document.getElementById('analysisBpRulesBody').textContent"
        )
        self.assertIn("Visible objects with no description", best)

    def test_analysis_lineage_dialog_with_stub_graph(self) -> None:
        """Dialog lineage merender kartu, edge, dan outline dari payload server."""

        page = self.open_page()
        self.show_view(page, "analisa")
        self._render_analysis(page, self._analysis_fixture(), "all")
        graph = {
            "kind": "column",
            "table": "Sales",
            "name": "Amount",
            "direction": "both",
            "category": "all",
            "nodes": [
                {
                    "id": "column:Sales:Amount",
                    "kind": "column",
                    "label": "Amount",
                    "context": "Sales",
                    "x": 40,
                    "y": 40,
                    "w": 190,
                    "h": 58,
                    "side": "root",
                    "group": "model",
                    "column": 0,
                    "status": "Used",
                },
                {
                    "id": "table:Sales",
                    "kind": "table",
                    "label": "Sales",
                    "x": 280,
                    "y": 40,
                    "w": 190,
                    "h": 58,
                    "side": "upstream",
                    "group": "model",
                    "column": -1,
                    "status": "Used",
                },
            ],
            "edges": [
                {"from": "column:Sales:Amount", "to": "table:Sales", "kind": "contain"}
            ],
            "canvas_edges": [
                {"from": "column:Sales:Amount", "to": "table:Sales", "kind": "contain"}
            ],
            "tree_edges": [],
            "artifacts": [],
            "groups": [],
            "width": 2000,
            "height": 1200,
            "outline": {"upstream": [], "downstream": []},
            "notices": [],
            "m_lineage": None,
        }
        page.route(
            re.compile(r".*/api/analysis/lineage\?.*"),
            lambda route: route.fulfill(json=graph, status=200),
        )
        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                view.analysisLineageOpen({kind: 'column', table: 'Sales', name: 'Amount'});
            }"""
        )
        page.wait_for_selector("#analysisLineageDialog[open]")
        page.wait_for_selector("#analysisLineageNodes .lineage-node")
        self.assertEqual(page.locator("#analysisLineageNodes .lineage-node").count(), 2)
        self.assertGreaterEqual(page.locator("#analysisLineageEdges path").count(), 1)
        self.assertIn("Sales", page.inner_text("#analysisLineageSub"))
        self.assertTrue(page.is_visible("#analysisLineageCanvasWrap"))

        page.click(
            "#analysisLineageNodes .lineage-node[data-node-id='column:Sales:Amount']"
        )
        page.wait_for_selector("#analysisLineageSvg.is-raised")
        page.evaluate(
            """async () => {
                const dialog = await import('/js/views/analysis-lineage-dialog.js');
                dialog.analysisLineageClearHighlight();
            }"""
        )
        page.wait_for_function(
            "() => !document.getElementById('analysisLineageSvg')"
            ".classList.contains('is-raised')"
        )

        # Kartu tidak bisa digeser; hanya kanvas kosong yang bisa pan.
        card = page.locator(
            "#analysisLineageNodes .lineage-node[data-node-id='column:Sales:Amount']"
        )
        box = card.bounding_box()
        left_before = card.evaluate("el => el.style.left")
        top_before = card.evaluate("el => el.style.top")
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        page.mouse.move(
            box["x"] + box["width"] / 2 + 140,
            box["y"] + box["height"] / 2 + 90,
            steps=8,
        )
        page.mouse.up()
        self.assertEqual(card.evaluate("el => el.style.left"), left_before)
        self.assertEqual(card.evaluate("el => el.style.top"), top_before)
        self.assertNotIn(
            "is-dragging-item",
            page.get_attribute("#analysisLineageCanvasWrap", "class") or "",
        )

        wrap = page.locator("#analysisLineageCanvasWrap")
        wrap_box = wrap.bounding_box()
        scroll_before = wrap.evaluate("el => [el.scrollLeft, el.scrollTop]")
        page.mouse.move(
            wrap_box["x"] + wrap_box["width"] - 24,
            wrap_box["y"] + wrap_box["height"] - 24,
        )
        page.mouse.down()
        page.mouse.move(
            wrap_box["x"] + wrap_box["width"] - 164,
            wrap_box["y"] + wrap_box["height"] - 124,
            steps=8,
        )
        page.mouse.up()
        scroll_after = wrap.evaluate("el => [el.scrollLeft, el.scrollTop]")
        self.assertNotEqual(scroll_before, scroll_after)

        # Tombol maximize memperbesar dialog dan bisa dikembalikan.
        dialog = page.locator("#analysisLineageDialog")
        width_before = dialog.bounding_box()["width"]
        page.click("#expandLineageGraph")
        self.assertIn("is-max", page.get_attribute("#analysisLineageDialog", "class"))
        self.assertGreater(dialog.bounding_box()["width"], width_before)
        page.click("#expandLineageGraph")
        self.assertNotIn(
            "is-max", page.get_attribute("#analysisLineageDialog", "class")
        )

        page.click("#analysisLineageView [data-lineage-view='outline']")
        self.assertFalse(page.is_visible("#analysisLineageCanvasWrap"))
        self.assertTrue(page.is_visible("#analysisLineageOutline"))

    def test_analysis_all_results_shows_report_measures(self) -> None:
        """Measure level report tampil sebagai baris All results."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = self._analysis_fixture()
        result["totals"]["report_measures"] = 2
        result["report_measures"] = [
            {
                "name": "Testing1",
                "type": "measure",
                "table": "Report level measures",
                "source": "Report A",
                "entity": "Data Revenue",
                "report_id": "r1",
                "report_name": "Report A",
                "data_type": "Double",
                "size": "0 B",
                "status": "Unused",
                "uses": 0,
                "format_string": "",
                "has_error": None,
                "display_folder": "Data Revenue",
                "expression": "COUNTROWS('Data Revenue')",
                "children": [],
            },
            {
                "name": "Testing2",
                "type": "measure",
                "table": "Report level measures",
                "source": "Report A",
                "entity": "Data Revenue",
                "report_id": "r1",
                "report_name": "Report A",
                "data_type": "Double",
                "size": "0 B",
                "status": "Used",
                "uses": 2,
                "format_string": "General Number",
                "has_error": None,
                "display_folder": "Data Revenue",
                "expression": "SUM('Data Revenue'[Amount])",
                "children": [],
            },
        ]
        self._render_analysis(page, result, "all")
        page.fill("#searchAnalyze", "Testing2")
        page.wait_for_timeout(300)

        row = page.locator("#analyzeTable tbody tr").filter(
            has_text="Testing2"
        ).first
        cells = [
            row.locator("td").nth(index).inner_text().strip()
            for index in range(row.locator("td").count())
        ]
        self.assertEqual(cells[0], "Testing2")
        self.assertEqual(cells[1], "Measure")
        self.assertEqual(cells[2], "Report level measures")
        self.assertEqual(cells[3], "Report A")
        self.assertEqual(cells[4], "Double")
        self.assertEqual(cells[5], "0 B")
        self.assertIn("Used", cells[6])
        self.assertEqual(cells[7], "2")
        self.assertEqual(cells[8], "General Number")
        self.assertEqual(cells[9], "\u2014")
        self.assertEqual(cells[10], "Data Revenue")
        self.assertEqual(row.locator(".row-menu-btn").count(), 1)
        row.locator(".row-menu-btn").click()
        page.wait_for_selector("#analysisMenu:not([hidden])")
        menu = page.inner_text("#analysisMenu")
        for label in (
            "View DAX expression",
            "View lineage graph",
            "Report measure details",
        ):
            self.assertIn(label, menu)

    def test_analysis_report_measure_details_and_lineage(self) -> None:
        """Detail dan lineage measure level report memakai report_id."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = self._analysis_fixture()
        result["totals"]["report_measures"] = 1
        result["report_measures"] = [
            {
                "name": "Testing2",
                "type": "measure",
                "table": "Report level measures",
                "source": "Report A",
                "entity": "Data Revenue",
                "report_id": "r1",
                "report_name": "Report A",
                "data_type": "Double",
                "size": "0 B",
                "status": "Used",
                "uses": 2,
                "format_string": "General Number",
                "has_error": None,
                "display_folder": "Data Revenue",
                "description": "",
                "expression": "SUM('Data Revenue'[Amount])",
                "children": [],
            }
        ]
        self._render_analysis(page, result, "all")
        details = {
            "details": {
                "kind": "report-measure",
                "name": "Testing2",
                "model_name": "Model Uji",
                "report_name": "Report A",
                "report_id": "r1",
                "table_name": "Data Revenue",
                "type": "Measure",
                "data_type_str": "Double",
                "format_string": "General Number",
                "display_folder": "Data Revenue",
                "is_hidden": False,
                "status": "Used",
                "reason": "Used at 2 points in this report.",
                "uses": 2,
                "description": "",
                "expression": "SUM('Data Revenue'[Amount])",
                "model_dependencies": [
                    {
                        "kind": "column",
                        "object": "'Data Revenue'[Amount]",
                        "detail": "",
                        "blocking": False,
                        "depth": 1,
                        "target_kind": "column",
                        "target_table": "Data Revenue",
                        "target_name": "Amount",
                    }
                ],
                "visual_dependencies": [
                    {
                        "report": "Report A",
                        "page": "Overview",
                        "visual": "Card",
                        "type": "card",
                        "detail": "Values",
                        "hidden": False,
                    }
                ],
                "page_level_filters_dependencies": [],
                "report_level_filters_dependencies": [],
                "unsupported": [],
            }
        }
        detail_requests = []
        page.route(
            re.compile(r".*/api/analysis/details.*"),
            lambda route: (
                detail_requests.append(route.request.url)
                or route.fulfill(json=details, status=200)
            ),
        )
        page.evaluate(
            """async () => {
                const view = await import('/js/views/analysis.js');
                const select = document.getElementById('modelSelect');
                const option = document.createElement('option');
                option.value = 'ds';
                option.textContent = 'ds';
                select.appendChild(option);
                select.value = 'ds';
                view.analysisOpenItemDetails({
                    kind: 'report-measure',
                    table: 'Report level measures',
                    name: 'Testing2',
                    report: 'r1'
                }, 'properties');
            }"""
        )
        page.wait_for_selector("#analysisItemDialog[open]")
        self.assertEqual(
            page.inner_text("#analysisItemTitle"), "Report measure details"
        )
        pane = page.inner_text("#analysisItemPane")
        self.assertIn("Report A", pane)
        self.assertIn("Data Revenue", pane)
        self.assertIn("General Number", pane)
        self.assertTrue(any("report_id=r1" in url for url in detail_requests))

        page.click("#analysisItemTabs [data-item-tab='dependencies']")
        dependencies = page.inner_text("#analysisItemPane")
        self.assertIn("'Data Revenue'[Amount]", dependencies)

        page.route(
            re.compile(r".*/api/analysis/lineage.*"),
            lambda route: route.fulfill(
                json={
                    "nodes": [],
                    "edges": [],
                    "artifacts": [],
                    "groups": [],
                    "outline": [],
                },
                status=200,
            ),
        )
        with page.expect_request(
            re.compile(r".*/api/analysis/lineage.*")
        ) as lineage_request:
            page.evaluate(
                """async () => {
                    const dialog = await import('/js/views/analysis-lineage-dialog.js');
                    dialog.analysisLineageOpen({
                        kind: 'report-measure',
                        table: 'Report level measures',
                        name: 'Testing2',
                        report: 'r1'
                    });
                }"""
            )
        self.assertIn("report_id=r1", lineage_request.value.url)
        self.assertIn(
            "Report level measures[Testing2]",
            page.inner_text("#analysisLineageSub"),
        )

    def test_analysis_report_results_shows_new_groups(self) -> None:
        """Report results menampilkan report level measures dan custom visuals."""

        page = self.open_page()
        self.show_view(page, "analisa")
        result = self._analysis_fixture()
        result["reports"] = [
            {
                "report_id": "r1",
                "report_name": "Report Uji",
                "workspace_id": "ws",
                "report_source": "Service",
                "status": "ok",
                "container_count": 3,
                "page_count": 1,
            }
        ]
        result["totals"]["report_measures"] = 1
        result["report_measures"] = [
            {
                "name": "Testing2",
                "type": "measure",
                "table": "Report level measures",
                "source": "Report Uji",
                "entity": "Data Revenue",
                "report_id": "r1",
                "report_name": "Report Uji",
                "data_type": "Double",
                "size": "0 B",
                "status": "Used",
                "uses": 1,
                "format_string": "",
                "has_error": None,
                "display_folder": "Data Revenue",
                "description": "",
                "expression": "SUM('Data Revenue'[Amount])",
                "children": [],
            }
        ]
        detail = {
            "pages": [],
            "bookmarks": [],
            "report_filters": [],
            "report_measures": [
                {
                    "name": "Testing2",
                    "entity": "Data Revenue",
                    "report_id": "r1",
                    "uses": 1,
                    "visual_count": 1,
                }
            ],
            "custom_visuals": [
                {
                    "guid": "sankeyGuid",
                    "name": "Sankey Diagram by ChartExpo",
                    "publisher": "ChartExpo",
                    "certified": True,
                    "source": "AppSource",
                    "visual_count": 2,
                }
            ],
        }
        self._render_analysis(page, result, "report")
        page.evaluate(
            """async (detail) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.reportDetail = { r1: detail };
                state.analysisOpen = { 'report:r1': true };
                view.analysisRender();
            }""",
            detail,
        )
        page.wait_for_timeout(200)

        body = page.inner_text("#analyzeTable")
        for label in ("Report level measures", "Custom visuals"):
            self.assertIn(label, body)
        self.assertNotIn("Testing2", body)
        self.assertNotIn("Sankey Diagram by ChartExpo", body)

        page.click('[data-analysis-toggle="report:r1:report-measures"]')
        page.wait_for_timeout(100)
        body = page.inner_text("#analyzeTable")
        for label in ("Testing2", "Report level measure", "Data Revenue"):
            self.assertIn(label, body)

        page.click('[data-analysis-toggle="report:r1:custom-visuals"]')
        page.wait_for_timeout(100)
        body = page.inner_text("#analyzeTable")
        for label in (
            "Sankey Diagram by ChartExpo",
            "AppSource Visual (Certified)",
            "ChartExpo",
        ):
            self.assertIn(label, body)

        page.evaluate(
            """async () => {
                const { state } = await import('/js/core/state.js');
                state.analysisForceOpen = null;
                state.analysisOpen = {};
            }"""
        )
        page.fill("#searchAnalyze", "Testing2")
        page.wait_for_timeout(300)
        self.assertIn("Testing2", page.inner_text("#analyzeTable"))

        row = page.locator("#analyzeTable tbody tr").filter(
            has_text="Testing2"
        ).first
        self.assertEqual(row.locator(".row-menu-btn").count(), 1)
        row.locator(".row-menu-btn").click()
        page.wait_for_selector("#analysisMenu:not([hidden])")
        menu = page.inner_text("#analysisMenu")
        self.assertIn("Report measure details", menu)
        self.assertIn("View lineage graph", menu)

    def test_analysis_export_follows_current_tab(self) -> None:
        """Tombol ekspor mengirim tab aktif dan memakai label per tab."""

        page = self.open_page()
        self.show_view(page, "analisa")
        page.route(
            re.compile(r".*/api/analysis/export$"),
            lambda route: route.fulfill(
                json={"path": "C:/tmp/export.xlsx"}, status=200
            ),
        )
        page.route(
            re.compile(r".*/api/files/open$"),
            lambda route: route.fulfill(json={}, status=200),
        )
        self._render_analysis(page, self._analysis_fixture(), "dax")
        self.assertIn("Export DAX expressions", page.inner_text("#exportXlsx"))

        with page.expect_request(re.compile(r".*/api/analysis/export$")) as request:
            page.evaluate(
                """() => {
                    const select = document.getElementById('modelSelect');
                    const option = document.createElement('option');
                    option.value = 'ds';
                    option.textContent = 'ds';
                    select.appendChild(option);
                    select.value = 'ds';
                    document.getElementById('exportXlsx').click();
                }"""
            )
        self.assertEqual(request.value.post_data_json.get("tab"), "dax")

        for tab, label in (
            ("m", "Export M expressions"),
            ("relationships", "Export relationships"),
            ("unloaded", "Export unloaded power query"),
            ("health", "Export health"),
            ("roles", "Export roles"),
            ("bestpractice", "Export best practice"),
            ("report", "Export reports"),
        ):
            page.evaluate(
                """async (tab) => {
                    const view = await import('/js/views/analysis.js');
                    view.analysisSetTab(tab);
                }""",
                tab,
            )
            self.assertIn(label, page.inner_text("#exportXlsx"))

    def _render_analysis(self, page, result: dict, tab: str) -> None:
        # Tunggu bootstrap /api/analysis/state selesai: respons yang datang
        # belakangan memanggil analysisRender() dan menutup menu/payload uji.
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(150)
        page.evaluate(
            """async (args) => {
                const { state } = await import('/js/core/state.js');
                const view = await import('/js/views/analysis.js');
                state.analysis = args.result;
                state.analysisTab = args.tab;
                state.analysisOpen = {};
                state.analysisForceOpen = null;
                state.analysisSort = 'default';
                state.analysisQueries = {};
                view.analysisRender();
            }""",
            {"result": result, "tab": tab},
        )

    def _analysis_fixture(self) -> dict:
        return {
            "dataset": {"id": "ds", "name": "Model Uji"},
            "totals": {"columns": 2, "measures": 1, "hierarchies": 1, "functions": 0},
            "measures": [
                {
                    "name": "Total Amount",
                    "table": "Sales",
                    "status": "Used",
                    "uses": 2,
                    "has_error": False,
                    "size_bytes": 0,
                    "lineage_tag": "measure-guid",
                    "display_folder": "",
                    "description": "",
                    "expression": "SUM(Sales[Amount])",
                }
            ],
            "columns": [
                {
                    "name": "Amount",
                    "table": "Sales",
                    "status": "Used",
                    "uses": 3,
                    "has_error": False,
                    "is_calculated": False,
                    "expression": "",
                    "lineage_tag": "column-guid",
                    "display_folder": "",
                    "description": "",
                    "size_bytes": 2048,
                    "data_type": "Double",
                    "cardinality": 10,
                },
                {
                    "name": "Legacy",
                    "table": "Sales",
                    "status": "Unused",
                    "uses": 0,
                    "has_error": False,
                    "is_calculated": False,
                    "expression": "",
                    "lineage_tag": "legacy-guid",
                    "display_folder": "",
                    "description": "",
                    "size_bytes": 1024,
                    "data_type": "Text",
                    "cardinality": 3,
                },
            ],
            "hierarchies": [
                {
                    "name": "Date Hierarchy",
                    "table": "Date",
                    "status": "Used",
                    "uses": 1,
                    "levels": 3,
                    "size_bytes": 0,
                }
            ],
            "functions": [],
            "tables": [
                {
                    "name": "Sales",
                    "type_label": "Table",
                    "status": "Used",
                    "column_count": 2,
                    "measure_count": 1,
                    "size_bytes": 4096,
                    "size": "4 KB",
                    "storage_mode": "import",
                    "partition_count": 1,
                    "total_items": 3,
                    "used_items": 2,
                    "table_uses": 3,
                    "has_error": False,
                    "children": [
                        {
                            "label": "Columns",
                            "icon": "column",
                            "count": 2,
                            "rows": [
                                {
                                    "name": "Amount",
                                    "status": "Used",
                                    "uses": 3,
                                    "size_bytes": 2048,
                                    "has_error": False,
                                    "cells": {},
                                    "item": {
                                        "kind": "column",
                                        "table": "Sales",
                                        "name": "Amount",
                                    },
                                },
                                {
                                    "name": "Legacy",
                                    "status": "Unused",
                                    "uses": 0,
                                    "size_bytes": 1024,
                                    "has_error": False,
                                    "cells": {},
                                    "item": {
                                        "kind": "column",
                                        "table": "Sales",
                                        "name": "Legacy",
                                    },
                                },
                            ],
                        }
                    ],
                }
            ],
            "m_queries": [],
            "unloaded_queries": [],
            "relationships": [],
            "roles": [],
            "reports": [],
            "coverage": {"complete": True},
            "reports_included": True,
        }

    def test_relationship_canvas_has_dotted_background(self) -> None:
        page = self.open_page()
        self.show_view(page, "analisa")
        page.evaluate(
            """async () => {
              const s = await import('/js/core/state.js');
              s.state.analysis = {
                tables: [
                  {name: 'Fact', column_count: 3, measure_count: 1},
                  {name: 'Dim', column_count: 2, measure_count: 0}
                ],
                relationships: [{
                  from_table: 'Fact', to_table: 'Dim', is_active: true,
                  type: 'Many to one', cross: 'Single', cardinality: '*:1',
                  auto: 'No', status: 'Used'
                }],
                measures: [], columns: [], m_queries: [], roles: [],
                totals: {}, coverage_complete: true, coverage: '',
                reports_included: true
              };
              s.state.analysisTab = 'relationships';
              const analysis = await import('/js/views/analysis.js');
              analysis.analysisRender();
            }"""
        )
        page.wait_for_selector("#relGraphSvg [data-rel-table]")
        background = page.eval_on_selector(
            "#relGraph .rel-graph-canvas",
            "el => getComputedStyle(el).backgroundImage",
        )
        self.assertIn("radial-gradient", background)
        self.assertEqual(page.locator("#relGraphSvg [data-rel-table]").count(), 2)

    def test_relationship_rows_expand_used_in(self) -> None:
        """Relationship inactive bisa dibuka dan menampilkan measure used_in."""

        page = self.open_page()
        self.show_view(page, "analisa")
        page.evaluate(
            """async () => {
              const s = await import('/js/core/state.js');
              s.state.analysis = {
                dataset: {id: 'ds', name: 'Model Uji'},
                tables: [
                  {name: 'Fact', column_count: 2, measure_count: 1},
                  {name: 'Dim', column_count: 1, measure_count: 0}
                ],
                relationships: [{
                  name: 'rel1', relationship_id: 'rel1',
                  label: "'Fact'[DateKey] N <- 1 'Dim'[DateKey]",
                  from_table: 'Fact', from_column: 'DateKey',
                  to_table: 'Dim', to_column: 'DateKey',
                  is_active: false, cross: 'Single', cardinality: 'N <- 1',
                  auto: 'No', status: 'Used by unused', used: 3,
                  used_in: [
                    {name: 'Ach Sales', type: 'Measure', table: '_Measures',
                     status: 'Used by unused', uses: 1},
                    {name: 'Total Sales', type: 'Measure', table: '_Measures',
                     status: 'Used by unused', uses: 1}
                  ]
                }],
                measures: [], columns: [], m_queries: [], roles: [], reports: [],
                totals: {}, coverage_complete: true, coverage: '',
                reports_included: true
              };
              s.state.analysisTab = 'relationships';
              s.state.relView = 'table';
              s.state.analysisOpen = {'rel:rel1': true, 'rel:rel1:used': true};
              s.state.analysisForceOpen = null;
              s.state.analysisSort = 'default';
              const analysis = await import('/js/views/analysis.js');
              analysis.analysisRender();
            }"""
        )
        headers = [
            text.lower() for text in page.locator("#analyzeHead th").all_inner_texts()
        ]
        self.assertEqual(len(headers), 9)
        self.assertNotIn("id", headers)
        self.assertEqual(
            page.locator("#analyzeBody tr[data-item-kind='measure']").count(), 2
        )
        body = page.inner_text("#analyzeBody")
        self.assertIn("Used in artifacts (2)", body)
        self.assertIn("Used by unused", body)
        self.assertIn("Ach Sales", body)
        self.assertIn("_Measures", body)
        self.assertGreaterEqual(page.locator("#analyzeBody tr.row-warn").count(), 3)

    def test_backup_pbip_result_and_format_selector(self) -> None:
        """Halaman Backup menampilkan pilihan format dan project PBIP."""

        page = self.open_page()
        self.show_view(page, "backup")
        self.assertEqual(
            page.evaluate(
                """async () => {
                  const combo = await import('/js/core/combo.js');
                  return combo.getSelectValue('bakFormat');
                }"""
            ),
            "separate",
        )
        page.evaluate(
            """async () => {
              const { state } = await import('/js/core/state.js');
              const view = await import('/js/views/backup.js');
              state.backup = {
                loaded: true,
                workspaceId: '',
                workspaceName: 'Workspace',
                workspaces: [],
                models: [],
                reports: [],
                selectedModels: {},
                selectedReports: {},
                folder: 'C:/backups',
                prefix: 'Backup',
                format: 'pbip',
                history: [],
                files: [],
                result: {
                  folder: 'C:/backups',
                  run_dir: 'C:/backups/run',
                  manifest: 'm',
                  format: 'pbip',
                  items: [{
                    kind: 'report', id: 'r', name: 'Overview', status: 'ok',
                    file: 'report_Overview.zip', size: 10, source: 'fabric',
                    message: '', dataset_id: ''
                  }],
                  projects: [{
                    slug: 'Overview', variant: 'thick', status: 'ok',
                    report_id: 'r', report_name: 'Overview',
                    model_id: 'm', model_name: 'Sales',
                    root: 'C:/backups/run/pbip/Overview',
                    pbip: 'C:/backups/run/pbip/Overview/Overview.pbip',
                    warnings: [], errors: []
                  }],
                  files: 1, size: 10, ok: 1, failed: 0, skipped: 0,
                  started_at: '', finished_at: '', duration_seconds: 1
                },
                restore: {
                  files: [], workspaceId: '', overwrite: false,
                  validate: true, targets: {models: [], reports: []},
                  result: null
                }
              };
              view.backupRerender();
            }"""
        )
        body = page.inner_text("#bakFileList")
        self.assertIn("PBIP Overview (thick)", body)
        self.assertIn("PBIP projects + restore ZIPs", page.inner_text("#bakStatFormat"))
        self.assertEqual(page.inner_text("#bakStatProjects").strip(), "1 / 1")

    def test_no_failed_assets_and_no_body_overflow(self) -> None:
        failed: list[str] = []
        page = self.open_page()
        page.on(
            "response",
            lambda response: failed.append(
                f"{response.status} {response.url}"
            )
            if response.status >= 400
            and response.request.resource_type
            in {"document", "script", "stylesheet", "image", "font"}
            else None,
        )
        for view in VIEWS:
            self.show_view(page, view)
        self.assertEqual(failed, [], "aset web gagal dimuat")

        for width in (1366, 1600):
            page.set_viewport_size({"width": width, "height": 900})
            self.show_view(page, "analisa")
            overflow = page.evaluate(
                "() => document.body.scrollWidth - document.body.clientWidth"
            )
            self.assertLessEqual(overflow, 1, f"overflow horizontal di {width}px")


if __name__ == "__main__":
    unittest.main()
