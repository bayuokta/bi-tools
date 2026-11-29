"""Uji alur gabungan extraction + TSD (tanpa XMLA/network)."""

from __future__ import annotations

import tempfile
import time
import unittest
import warnings
from pathlib import Path
from unittest.mock import patch

warnings.filterwarnings(
    "ignore", message="Using `httpx` with `starlette.testclient` is deprecated"
)

from fastapi.testclient import TestClient  # noqa: E402

from core.errors import ExtractionError  # noqa: E402
from server.app import create_app  # noqa: E402
from server.presenters import pipeline  # noqa: E402
from server.settings_store import SettingsStore  # noqa: E402
from tests.helpers import use_user  # noqa: E402

WORKSPACE = "11111111-2222-3333-4444-555555555555"
REPORT = "66666666-7777-8888-9999-000000000000"


def wait_until(predicate, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return False


class PipelinePresenterTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.out_dir = self.root / "out"
        self.out_dir.mkdir()
        self.store = SettingsStore(
            self.root / "settings.json", registry_reader=lambda: {}
        )
        use_user(self.store)
        self.template = self.root / "template.html"
        self.template.write_text("<html></html>", encoding="utf-8")

    def metadata(self, **changes: object) -> dict[str, object]:
        data: dict[str, object] = {
            "source": "service",
            "scope": "report",
            "report_workspace_id": WORKSPACE,
            "report_workspace_name": "Workspace",
            "report_id": REPORT,
            "report_name": "Report Uji",
        }
        data.update(changes)
        return data

    def tsd(self, **changes: object) -> dict[str, object]:
        data: dict[str, object] = {
            "template_path": str(self.template),
            "out_dir": str(self.out_dir),
            "report_name": "Report Uji",
            "screenshots": False,
        }
        data.update(changes)
        return data

    def test_validate_rejects_model_only(self) -> None:
        with self.assertRaises(ExtractionError) as ctx:
            pipeline.validate(
                self.store,
                {"metadata": self.metadata(scope="model"), "tsd": self.tsd()},
            )
        self.assertIn("Report or Report + semantic model", str(ctx.exception))

    def test_validate_rejects_batch(self) -> None:
        with self.assertRaises(ExtractionError) as ctx:
            pipeline.validate(
                self.store,
                {
                    "metadata": self.metadata(report_ids=[REPORT]),
                    "tsd": self.tsd(),
                },
            )
        self.assertIn("Batch extraction", str(ctx.exception))

    def test_validate_rejects_screenshots_without_target(self) -> None:
        with patch.object(
            pipeline.metadata_presenter, "build_request", return_value=None
        ):
            with self.assertRaises(ExtractionError) as ctx:
                pipeline.validate(
                    self.store,
                    {
                        "metadata": self.metadata(report_id=""),
                        "tsd": self.tsd(screenshots=True),
                    },
                )
        self.assertIn("report workspace and report", str(ctx.exception))

    def test_validate_rejects_desktop_screenshots(self) -> None:
        with patch.object(
            pipeline.metadata_presenter, "build_request", return_value=None
        ):
            with self.assertRaises(ExtractionError) as ctx:
                pipeline.validate(
                    self.store,
                    {
                        "metadata": {
                            "source": "local",
                            "scope": "report",
                            "pbix": "report.pbix",
                        },
                        "tsd": self.tsd(screenshots=True),
                    },
                )
        self.assertIn("Desktop sources", str(ctx.exception))

    def test_run_job_inherits_metadata_paths_and_ids(self) -> None:
        summary = {
            "report_out": str(self.out_dir / "Report_Metadata.xlsx"),
            "model_out": str(self.out_dir / "Semantic_Model_Metadata.xlsx"),
            "out_dir": str(self.out_dir),
            "workspace_id": WORKSPACE,
            "report_id": REPORT,
        }
        captured: dict[str, object] = {}

        def fake_tsd(store, payload, log, cancel):
            captured.update(payload)
            return {"pages": 2}

        with patch.object(
            pipeline.metadata_presenter, "run_job", return_value=summary
        ), patch.object(pipeline.tsd_presenter, "run_job", fake_tsd):
            result = pipeline.run_job(
                self.store,
                {"metadata": self.metadata(), "tsd": self.tsd(screenshots=True)},
                log=lambda _message: None,
                cancel=None,
            )

        self.assertEqual(result["tsd"], {"pages": 2})
        self.assertEqual(result["tsd_error"], "")
        self.assertEqual(captured["report_workbook"], summary["report_out"])
        self.assertEqual(captured["model_workbook"], summary["model_out"])
        self.assertEqual(captured["out_dir"], str(self.out_dir))
        self.assertEqual(captured["workspace_id"], WORKSPACE)
        self.assertEqual(captured["report_id"], REPORT)
        self.assertTrue(captured["screenshots"])

    def test_run_job_forces_screenshots_off_for_desktop(self) -> None:
        summary = {
            "report_out": str(self.out_dir / "Report_Metadata.xlsx"),
            "model_out": "",
            "out_dir": str(self.out_dir),
            "report_id": REPORT,
        }
        captured: dict[str, object] = {}

        def fake_tsd(store, payload, log, cancel):
            captured.update(payload)
            return {"pages": 1}

        with patch.object(
            pipeline.metadata_presenter, "run_job", return_value=summary
        ), patch.object(pipeline.tsd_presenter, "run_job", fake_tsd):
            pipeline.run_job(
                self.store,
                {
                    "metadata": {
                        "source": "local",
                        "scope": "report",
                        "pbix": str(self.root / "Sales Report.pbix"),
                    },
                    "tsd": self.tsd(screenshots=True, report_name=""),
                },
                log=lambda _message: None,
                cancel=None,
            )

        self.assertFalse(captured["screenshots"])
        self.assertEqual(captured["report_name"], "Sales Report")
        self.assertEqual(captured.get("report_id", ""), "")

    def test_run_job_returns_partial_result_when_tsd_fails(self) -> None:
        summary = {
            "report_out": str(self.out_dir / "Report_Metadata.xlsx"),
            "model_out": "",
            "out_dir": str(self.out_dir),
        }
        with patch.object(
            pipeline.metadata_presenter, "run_job", return_value=summary
        ), patch.object(
            pipeline.tsd_presenter,
            "run_job",
            side_effect=ExtractionError("render failed"),
        ):
            result = pipeline.run_job(
                self.store,
                {"metadata": self.metadata(), "tsd": self.tsd()},
                log=lambda _message: None,
                cancel=None,
            )

        self.assertEqual(result["metadata"], summary)
        self.assertIsNone(result["tsd"])
        self.assertEqual(result["tsd_error"], "render failed")


class PipelineEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.out_dir = self.root / "out"
        self.out_dir.mkdir()
        self.store = SettingsStore(
            self.root / "settings.json", registry_reader=lambda: {}
        )
        use_user(self.store)
        self.template = self.root / "template.html"
        self.template.write_text("<html></html>", encoding="utf-8")
        web = self.root / "web"
        web.mkdir()
        (web / "index.html").write_text("ok", encoding="utf-8")
        self.app = create_app(settings_store=self.store, web_root=web)
        self.client = TestClient(self.app)

    def payload(self, **metadata: object) -> dict[str, object]:
        meta: dict[str, object] = {
            "source": "service",
            "scope": "report",
            "report_workspace_id": WORKSPACE,
            "report_workspace_name": "Workspace",
            "report_id": REPORT,
            "report_name": "Report Uji",
        }
        meta.update(metadata)
        return {
            "metadata": meta,
            "tsd": {
                "template_path": str(self.template),
                "out_dir": str(self.out_dir),
                "screenshots": False,
            },
        }

    def test_run_all_rejects_model_only(self) -> None:
        response = self.client.post(
            "/api/tsd/run-all", json=self.payload(scope="model")
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Report or Report + semantic model", response.json()["detail"])

    def test_run_all_rejects_batch(self) -> None:
        response = self.client.post(
            "/api/tsd/run-all", json=self.payload(report_ids=[REPORT])
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Batch extraction", response.json()["detail"])

    def test_run_all_starts_pipeline_job(self) -> None:
        with patch.object(pipeline, "run_job", return_value={"ok": True}):
            response = self.client.post("/api/tsd/run-all", json=self.payload())
            self.assertEqual(response.status_code, 202)
            self.assertEqual(response.json()["kind"], "pipeline")
            job_id = response.json()["job_id"]
            self.assertTrue(
                wait_until(
                    lambda: self.client.get(f"/api/jobs/{job_id}").json()["status"]
                    != "running"
                )
            )
        self.assertEqual(
            self.client.get(f"/api/jobs/{job_id}").json()["result"], {"ok": True}
        )
