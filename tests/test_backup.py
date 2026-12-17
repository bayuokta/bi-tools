"""Uji backup definisi model/report tanpa TOM, XMLA, atau jaringan."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from core.auth import ServicePrincipal
from core.backup import (
    BackupItem,
    BackupOptions,
    history,
    run_backup,
    safe_name,
    write_report_parts,
    write_zip,
)
from core.errors import ExtractionError
from core.fabric_api import DefinitionPart, ReportDefinition
from core.requests import BackupRequest

WORKSPACE = "11111111-2222-3333-4444-555555555555"
MODEL = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
REPORT = "22222222-3333-4444-5555-666666666666"
PRINCIPAL = ServicePrincipal.from_values("tenant", "client", "secret")


def item(kind: str, item_id: str, name: str, **kwargs: object) -> BackupItem:
    return BackupItem(kind=kind, item_id=item_id, name=name, **kwargs)


class SafeNameTests(unittest.TestCase):
    def test_strips_invalid_characters(self) -> None:
        self.assertEqual(safe_name('a/b:c*?"<>|'), "a_b_c_")
        self.assertEqual(safe_name("  Laporan  "), "Laporan")
        self.assertEqual(safe_name(""), "item")


class ZipTests(unittest.TestCase):
    def test_write_zip_keeps_relative_paths(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        (root / "definition" / "pages").mkdir(parents=True)
        (root / "definition" / "pages" / "pages.json").write_text("{}", encoding="utf-8")
        (root / "model.bim").write_text("{}", encoding="utf-8")
        target = root / "out.zip"
        size = write_zip(root, target)
        self.assertGreater(size, 0)
        with zipfile.ZipFile(target) as archive:
            self.assertEqual(
                sorted(archive.namelist()),
                ["definition/pages/pages.json", "model.bim"],
            )

    def test_empty_folder_is_rejected(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        with self.assertRaises(ExtractionError):
            write_zip(root / "missing", root / "out.zip")


class ReportPartTests(unittest.TestCase):
    def test_writes_parts_and_rejects_traversal(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        definition = ReportDefinition(
            report_format="PBIR",
            parts=(
                DefinitionPart("definition/pages/pages.json", b"{}"),
                DefinitionPart("StaticResources/RegisteredResources/a.png", b"png"),
            ),
        )
        self.assertEqual(write_report_parts(definition, root), 2)
        self.assertTrue((root / "definition" / "pages" / "pages.json").is_file())

        unsafe = ReportDefinition(
            report_format="PBIR",
            parts=(DefinitionPart("../evil.json", b"{}"),),
        )
        with self.assertRaises(ExtractionError):
            write_report_parts(unsafe, root)


class RequestTests(unittest.TestCase):
    def test_requires_items_and_absolute_folder(self) -> None:
        with self.assertRaises(ExtractionError):
            BackupRequest.from_payload({"workspace_id": WORKSPACE, "items": []})
        with self.assertRaises(ExtractionError):
            BackupRequest.from_payload(
                {
                    "workspace_id": WORKSPACE,
                    "items": [{"kind": "model", "id": MODEL, "name": "Sales"}],
                    "folder": "relatif",
                }
            )

    def test_rejects_bad_kind_and_guid(self) -> None:
        with self.assertRaises(ExtractionError):
            item("dataset", MODEL, "Sales")
        with self.assertRaises(ExtractionError):
            BackupRequest.from_payload(
                {
                    "workspace_id": WORKSPACE,
                    "items": [{"kind": "model", "id": "bukan-guid", "name": "Sales"}],
                    "folder": "C:/backup",
                }
            ).to_options()

    def test_options_are_built(self) -> None:
        request = BackupRequest.from_payload(
            {
                "workspace_id": WORKSPACE,
                "workspace_name": "Data",
                "items": [
                    {"kind": "model", "id": MODEL, "name": "Sales"},
                    {"kind": "report", "id": REPORT, "name": "Overview"},
                ],
                "folder": "C:/backup",
            }
        )
        options = request.to_options()
        self.assertEqual(options.workspace_name, "Data")
        self.assertEqual(len(options.items), 2)
        self.assertEqual(options.items[0].kind, "model")
        self.assertEqual(options.format, "separate")

    def test_format_defaults_to_separate_and_accepts_pbip(self) -> None:
        base = {
            "workspace_id": WORKSPACE,
            "items": [{"kind": "report", "id": REPORT, "name": "Overview"}],
            "folder": "C:/backup",
        }
        self.assertEqual(
            BackupRequest.from_payload(base).to_options().format, "separate"
        )
        options = BackupRequest.from_payload(
            {**base, "format": " PBIP "}
        ).to_options()
        self.assertEqual(options.format, "pbip")
        with self.assertRaises(ExtractionError):
            BackupRequest.from_payload({**base, "format": "zip"}).to_options()


class RunBackupTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.folder = self.root / "backups"

    def test_model_and_report_are_zipped_then_manifest_written(self) -> None:
        class FakeClient:
            def __init__(self, *args: object, **kwargs: object) -> None:
                pass

            def get_semantic_model_definition(self, workspace_id, model_id):
                return ReportDefinition(
                    report_format="TMDL",
                    parts=(
                        DefinitionPart("definition/model.tmdl", b"model Model"),
                        DefinitionPart("definition.pbism", b"{}"),
                    ),
                )

            def get_report_definition(self, service: object) -> ReportDefinition:
                return ReportDefinition(
                    report_format="PBIR",
                    parts=(
                        DefinitionPart("definition/pages/pages.json", b"{}"),
                        DefinitionPart("definition/report.json", b"{}"),
                    ),
                )

            def close(self) -> None:
                pass

        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data Platform",
            items=(
                item("model", MODEL, "Sales"),
                item("report", REPORT, "Overview"),
            ),
            folder=self.folder,
            prefix="Backup",
        )
        with patch("core.backup.FabricReportClient", FakeClient):
            result = run_backup(options, PRINCIPAL)

        self.assertEqual(result.ok_count, 2)
        names = sorted(row["file"] for row in result.payload()["items"])
        self.assertEqual(
            names,
            ["report_Overview_22222222.zip", "semantic_model_Sales_aaaaaaaa.zip"],
        )
        for row in result.payload()["items"]:
            self.assertTrue((result.run_dir / row["file"]).is_file())
        manifest = json.loads(result.manifest.read_text(encoding="utf-8"))
        self.assertEqual(manifest["workspace"]["name"], "Data Platform")
        self.assertEqual(manifest["totals"]["ok"], 2)
        with zipfile.ZipFile(result.run_dir / "semantic_model_Sales_aaaaaaaa.zip") as z:
            names = z.namelist()
        self.assertIn("definition/model.tmdl", names)
        self.assertIn("definition.pbism", names)
        self.assertNotIn("model.bim", names)

    def test_model_uses_fabric_definition_only(self) -> None:
        class FakeClient:
            def __init__(self, *args: object, **kwargs: object) -> None:
                pass

            def get_semantic_model_definition(self, workspace_id, model_id):
                return ReportDefinition(
                    report_format="TMDL",
                    parts=(
                        DefinitionPart("definition/model.tmdl", b"model Model"),
                        DefinitionPart("definition.pbism", b"{}"),
                        DefinitionPart(".platform", b"{}"),
                    ),
                )

            def close(self) -> None:
                pass

        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data",
            items=(item("model", MODEL, "Sales"),),
            folder=self.folder,
        )
        with patch("core.backup.FabricReportClient", FakeClient):
            result = run_backup(options, PRINCIPAL)
        entry = result.payload()["items"][0]
        self.assertEqual(entry["source"], "fabric")
        with zipfile.ZipFile(result.run_dir / entry["file"]) as archive:
            names = archive.namelist()
        self.assertIn("definition/model.tmdl", names)
        self.assertIn("definition.pbism", names)
        self.assertIn(".platform", names)
        self.assertNotIn("model.bim", names)
        self.assertNotIn("_tom/definition/model.tmdl", names)

    def test_model_definition_failure_marks_item_failed(self) -> None:
        class FakeClient:
            def __init__(self, *args: object, **kwargs: object) -> None:
                pass

            def get_semantic_model_definition(self, workspace_id, model_id):
                raise ExtractionError("Fabric definition is not available")

            def close(self) -> None:
                pass

        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data",
            items=(item("model", MODEL, "Sales"),),
            folder=self.folder,
        )
        with patch("core.backup.FabricReportClient", FakeClient):
            result = run_backup(options, PRINCIPAL)
        entry = result.payload()["items"][0]
        self.assertEqual(entry["status"], "failed")
        self.assertIn("Fabric", entry["message"])

    def test_failed_item_does_not_stop_others(self) -> None:
        class FakeClient:
            def __init__(self, *args: object, **kwargs: object) -> None:
                pass

            def get_semantic_model_definition(self, workspace_id, model_id):
                raise ExtractionError("Fabric model definition is not available")

            def get_report_definition(self, service: object) -> ReportDefinition:
                return ReportDefinition(
                    report_format="PBIR",
                    parts=(DefinitionPart("definition/report.json", b"{}"),),
                )

            def close(self) -> None:
                pass

        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data",
            items=(
                item("model", MODEL, "Sales"),
                item("report", REPORT, "Overview"),
            ),
            folder=self.folder,
        )
        with patch("core.backup.FabricReportClient", FakeClient):
            result = run_backup(options, PRINCIPAL)

        statuses = {row["kind"]: row["status"] for row in result.payload()["items"]}
        self.assertEqual(statuses, {"model": "failed", "report": "ok"})
        self.assertIn("Fabric", result.payload()["items"][0]["message"])

    def test_cancel_marks_remaining_items_skipped(self) -> None:
        event = threading.Event()
        event.set()

        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data",
            items=(item("model", MODEL, "Sales"),),
            folder=self.folder,
        )
        result = run_backup(options, PRINCIPAL, cancel=event)
        self.assertEqual(result.items[0].status, "skipped")

    def test_history_reads_manifest(self) -> None:
        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data",
            items=(item("report", REPORT, "Overview"),),
            folder=self.folder,
        )

        class FakeClient:
            def __init__(self, *args: object, **kwargs: object) -> None:
                pass

            def get_report_definition(self, service: object) -> ReportDefinition:
                return ReportDefinition(
                    report_format="PBIR",
                    parts=(DefinitionPart("definition/report.json", b"{}"),),
                )

            def close(self) -> None:
                pass

        with patch("core.backup.FabricReportClient", FakeClient):
            run_backup(options, PRINCIPAL)
        rows = history(self.folder)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["workspace"], "Data")
        self.assertEqual(rows[0]["items"], 1)

    def test_pbip_format_keeps_legacy_zip_and_builds_project(self) -> None:
        connection = (
            'Data Source="powerbi://api.powerbi.com/v1.0/myorg/Data";'
            f"initial catalog=Sales;integrated security=ClaimsToken;"
            f"semanticmodelid={MODEL}"
        )
        pbir = {
            "$schema": "schema",
            "version": "4.0",
            "datasetReference": {"byConnection": {"connectionString": connection}},
        }

        class FakeClient:
            def __init__(self, *args: object, **kwargs: object) -> None:
                pass

            def get_semantic_model_definition(self, workspace_id, model_id):
                return ReportDefinition(
                    report_format="TMDL",
                    parts=(
                        DefinitionPart("definition/model.tmdl", b"model Model\n"),
                        DefinitionPart(
                            "definition/database.tmdl", b"database Model\n"
                        ),
                        DefinitionPart(
                            "definition.pbism",
                            json.dumps({"version": "4.0", "settings": {}}).encode(),
                        ),
                    ),
                )

            def get_report_definition(self, service: object) -> ReportDefinition:
                return ReportDefinition(
                    report_format="PBIR",
                    parts=(
                        DefinitionPart(
                            "definition.pbir",
                            json.dumps(pbir).encode("utf-8"),
                        ),
                        DefinitionPart(
                            "definition/version.json",
                            json.dumps({"version": "2.0.0"}).encode(),
                        ),
                        DefinitionPart(
                            "definition/report.json", b"{}"
                        ),
                        DefinitionPart(
                            "definition/pages/pages.json",
                            json.dumps(
                                {
                                    "pageOrder": ["page1"],
                                    "activePageName": "page1",
                                }
                            ).encode(),
                        ),
                        DefinitionPart(
                            "definition/pages/page1/page.json",
                            json.dumps({"name": "page1"}).encode(),
                        ),
                    ),
                )

            def close(self) -> None:
                pass

        options = BackupOptions(
            workspace_id=WORKSPACE,
            workspace_name="Data Platform",
            items=(
                item("model", MODEL, "Sales"),
                item("report", REPORT, "Overview", dataset_id=MODEL),
            ),
            folder=self.folder,
            format="pbip",
        )
        with patch("core.backup.FabricReportClient", FakeClient):
            result = run_backup(options, PRINCIPAL)

        self.assertEqual(result.format, "pbip")
        self.assertEqual(result.ok_count, 2)
        self.assertEqual(len(result.projects), 1)
        project = result.projects[0]
        self.assertEqual(project.status, "ok")
        self.assertEqual(project.variant, "thick")
        self.assertTrue(Path(project.pbip).is_file())
        self.assertTrue(
            (result.run_dir / "pbip" / "Overview" / "Overview.pbip").is_file()
        )
        names = sorted(row["file"] for row in result.payload()["items"])
        self.assertEqual(
            names,
            ["report_Overview_22222222.zip", "semantic_model_Sales_aaaaaaaa.zip"],
        )
        manifest = json.loads(result.manifest.read_text(encoding="utf-8"))
        self.assertEqual(manifest["format"], "pbip")
        self.assertEqual(manifest["projects"][0]["variant"], "thick")
        self.assertEqual(manifest["projects"][0]["status"], "ok")
        report_entry = next(
            row for row in manifest["items"] if row["kind"] == "report"
        )
        self.assertEqual(report_entry["dataset_id"], MODEL)
        self.assertEqual(result.payload()["projects"][0]["slug"], "Overview")


if __name__ == "__main__":
    unittest.main()
