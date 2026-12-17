"""Uji perakit project PBIP dari definisi hasil backup (tanpa jaringan)."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
from pathlib import Path

from core.fabric_api import DefinitionPart, ReportDefinition
from core.pbip_project import PbipInput, build_pbip_projects

WORKSPACE = "11111111-2222-3333-4444-555555555555"
REPORT = "22222222-3333-4444-5555-666666666666"
MODEL = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
CONNECTION = (
    'Data Source="powerbi://api.powerbi.com/v1.0/myorg/Data";'
    f"initial catalog=Sales;integrated security=ClaimsToken;semanticmodelid={MODEL}"
)


def json_part(path: str, value: object) -> DefinitionPart:
    return DefinitionPart(path, json.dumps(value).encode("utf-8"))


def pbir_report(
    name: str = "Overview",
    *,
    model_id: str = MODEL,
    connection: str = CONNECTION,
) -> ReportDefinition:
    return ReportDefinition(
        report_format="PBIR",
        parts=(
            json_part(
                "definition.pbir",
                {
                    "$schema": (
                        "https://developer.microsoft.com/json-schemas/fabric/item/"
                        "report/definitionProperties/2.0.0/schema.json"
                    ),
                    "version": "4.0",
                    "datasetReference": {
                        "byConnection": {"connectionString": connection}
                    },
                },
            ),
            json_part("definition/version.json", {"version": "2.0.0"}),
            json_part(
                "definition/report.json",
                {
                    "themeCollection": {
                        "baseTheme": {"name": "CY24SU10", "type": "SharedResources"}
                    }
                },
            ),
            json_part(
                "definition/pages/pages.json",
                {"pageOrder": ["page1"], "activePageName": "page1"},
            ),
            json_part(
                "definition/pages/page1/page.json",
                {
                    "name": "page1",
                    "displayName": f"{name} Page",
                    "displayOption": "FitToPage",
                    "width": 1280,
                    "height": 720,
                },
            ),
        ),
    )


def tmdl_model(name: str = "Sales") -> ReportDefinition:
    return ReportDefinition(
        report_format="TMDL",
        parts=(
            DefinitionPart("definition/model.tmdl", b"model Model\n"),
            DefinitionPart("definition/database.tmdl", b"database Model\n"),
            json_part("definition.pbism", {"version": "4.0", "settings": {}}),
        ),
    )


def legacy_report() -> ReportDefinition:
    report = {
        "config": {"activeSection": "Page1"},
        "sections": [
            {
                "name": "Page1",
                "displayName": "Legacy Page",
                "displayOption": 1,
                "width": 1280,
                "height": 720,
                "visualContainers": [],
            }
        ],
    }
    return ReportDefinition(
        report_format="PBIR-Legacy",
        parts=(
            DefinitionPart(
                "report.json", json.dumps(report).encode("utf-8")
            ),
            DefinitionPart(
                "StaticResources/SharedResources/BaseThemes/CY24SU10.json",
                b"{}",
            ),
        ),
    )


def report_input(
    name: str = "Overview",
    *,
    item_id: str = REPORT,
    dataset_id: str = MODEL,
    definition: ReportDefinition | None = None,
) -> PbipInput:
    return PbipInput(
        kind="report",
        item_id=item_id,
        name=name,
        definition=definition if definition is not None else pbir_report(name),
        dataset_id=dataset_id,
    )


def model_input(
    name: str = "Sales",
    *,
    item_id: str = MODEL,
    definition: ReportDefinition | None = None,
) -> PbipInput:
    return PbipInput(
        kind="model",
        item_id=item_id,
        name=name,
        definition=definition if definition is not None else tmdl_model(name),
    )


class PbipProjectTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.out = self.root / "pbip"

    def read_json(self, path: Path) -> dict:
        return json.loads(path.read_text(encoding="utf-8"))

    def test_thick_report_uses_by_path_and_writes_model(self) -> None:
        results = build_pbip_projects(
            [report_input(), model_input()], self.out
        )
        self.assertEqual(len(results), 1)
        project = results[0]
        self.assertEqual(project.status, "ok")
        self.assertEqual(project.variant, "thick")
        self.assertEqual(project.slug, "Overview")
        self.assertEqual(project.report_id, REPORT)
        self.assertEqual(project.model_id, MODEL)
        root = Path(project.root)
        self.assertEqual(Path(project.pbip), root / "Overview.pbip")
        pbip = self.read_json(root / "Overview.pbip")
        self.assertEqual(pbip["artifacts"][0]["report"]["path"], "Report.Report")
        pbir = self.read_json(root / "Report.Report" / "definition.pbir")
        self.assertEqual(
            pbir["datasetReference"], {"byPath": {"path": "../Model.SemanticModel"}}
        )
        self.assertTrue(
            (root / "Model.SemanticModel" / "definition" / "model.tmdl").is_file()
        )
        self.assertTrue(
            (root / "Model.SemanticModel" / "definition" / "database.tmdl").is_file()
        )
        self.assertTrue(
            (root / "Model.SemanticModel" / "definition.pbism").is_file()
        )
        report_platform = self.read_json(root / "Report.Report" / ".platform")
        model_platform = self.read_json(root / "Model.SemanticModel" / ".platform")
        self.assertEqual(report_platform["metadata"]["type"], "Report")
        self.assertEqual(report_platform["metadata"]["displayName"], "Overview")
        self.assertEqual(model_platform["metadata"]["type"], "SemanticModel")
        self.assertEqual(model_platform["config"]["logicalId"], MODEL)

    def test_pairing_reads_semantic_model_id_from_pbir(self) -> None:
        results = build_pbip_projects(
            [report_input(dataset_id=""), model_input()], self.out
        )
        self.assertEqual(results[0].status, "ok")
        self.assertEqual(results[0].variant, "thick")

    def test_thin_report_keeps_by_connection_and_has_no_model(self) -> None:
        results = build_pbip_projects([report_input()], self.out)
        project = results[0]
        self.assertEqual(project.status, "ok")
        self.assertEqual(project.variant, "thin")
        root = Path(project.root)
        self.assertFalse((root / "Model.SemanticModel").exists())
        pbir = self.read_json(root / "Report.Report" / "definition.pbir")
        connection = pbir["datasetReference"]["byConnection"]["connectionString"]
        self.assertEqual(connection, CONNECTION)
        self.assertIn("not selected", " ".join(project.warnings))

    def test_model_only_creates_stub_report(self) -> None:
        results = build_pbip_projects([model_input()], self.out)
        project = results[0]
        self.assertEqual(project.status, "ok")
        self.assertEqual(project.variant, "model-only")
        root = Path(project.root)
        report_dir = root / "Report.Report"
        self.assertFalse(project.report_id)
        self.assertEqual(project.model_id, MODEL)
        pbir = self.read_json(report_dir / "definition.pbir")
        self.assertEqual(
            pbir["datasetReference"], {"byPath": {"path": "../Model.SemanticModel"}}
        )
        report_json = self.read_json(report_dir / "definition" / "report.json")
        self.assertEqual(
            report_json["themeCollection"]["baseTheme"]["name"], "CY25SU11"
        )
        pages = self.read_json(report_dir / "definition" / "pages" / "pages.json")
        page_id = pages["pageOrder"][0]
        self.assertEqual(pages["activePageName"], page_id)
        self.assertTrue(
            (
                report_dir
                / "definition"
                / "pages"
                / page_id
                / "page.json"
            ).is_file()
        )
        platform = self.read_json(report_dir / ".platform")
        self.assertEqual(platform["metadata"]["type"], "Report")

    def test_legacy_report_is_normalized_for_thick_project(self) -> None:
        legacy = report_input(
            "Legacy Report",
            item_id=REPORT.replace("2", "3"),
            definition=legacy_report(),
        )
        results = build_pbip_projects([legacy, model_input()], self.out)
        project = results[0]
        self.assertEqual(project.status, "ok")
        self.assertEqual(project.variant, "thick")
        root = Path(project.root)
        report_dir = root / "Report.Report"
        self.assertFalse((report_dir / "report.json").exists())
        self.assertTrue((report_dir / "definition" / "report.json").is_file())
        self.assertTrue((report_dir / "definition" / "version.json").is_file())
        pages = self.read_json(report_dir / "definition" / "pages" / "pages.json")
        self.assertEqual(pages["pageOrder"], ["Page1"])
        self.assertTrue((report_dir / "definition" / "pages" / "Page1" / "page.json").is_file())
        pbir = self.read_json(report_dir / "definition.pbir")
        self.assertEqual(
            pbir["datasetReference"], {"byPath": {"path": "../Model.SemanticModel"}}
        )
        self.assertTrue(
            (
                report_dir
                / "StaticResources"
                / "SharedResources"
                / "BaseThemes"
                / "CY24SU10.json"
            ).is_file()
        )

    def test_legacy_thin_report_fails_without_blocking_other_projects(self) -> None:
        legacy = report_input(
            "Legacy Thin",
            item_id=REPORT.replace("2", "3"),
            dataset_id="",
            definition=legacy_report(),
        )
        results = build_pbip_projects(
            [legacy, model_input()], self.out
        )
        by_variant = {project.variant: project for project in results}
        failed = by_variant["thin"]
        self.assertEqual(failed.status, "failed")
        self.assertIn("Legacy report", " ".join(failed.errors))
        self.assertFalse((self.out / failed.slug).exists())
        self.assertEqual(by_variant["model-only"].status, "ok")

    def test_display_name_fallback_and_unique_slugs(self) -> None:
        no_model_id = (
            'Data Source="powerbi://api.powerbi.com/v1.0/myorg/Data";'
            "initial catalog=Sales;"
        )
        first = report_input(
            "Same Name",
            item_id=REPORT.replace("2", "3"),
            dataset_id="",
            definition=pbir_report("Same Name", connection=no_model_id),
        )
        second = report_input(
            "Same Name",
            item_id=REPORT.replace("2", "4"),
            dataset_id="",
            definition=pbir_report("Same Name", connection=no_model_id),
        )
        model = model_input("Same Name", item_id=MODEL)
        results = build_pbip_projects([first, second, model], self.out)
        slugs = sorted(project.slug for project in results)
        self.assertEqual(slugs, ["Same Name", "Same Name (2)"])
        self.assertTrue(any("display name" in " ".join(p.warnings) for p in results))

    def test_validation_failure_removes_project_folder(self) -> None:
        broken_report = PbipInput(
            kind="report",
            item_id=REPORT,
            name="Broken",
            dataset_id=MODEL,
            definition=ReportDefinition(
                report_format="PBIR",
                parts=(
                    json_part(
                        "definition.pbir",
                        {
                            "$schema": "schema",
                            "version": "4.0",
                            "datasetReference": {
                                "byConnection": {"connectionString": CONNECTION}
                            },
                        },
                    ),
                    json_part("definition/version.json", {"version": "2.0.0"}),
                ),
            ),
        )
        results = build_pbip_projects([broken_report, model_input()], self.out)
        failed = next(project for project in results if project.variant == "thick")
        self.assertEqual(failed.status, "failed")
        self.assertTrue(any("missing" in error for error in failed.errors))
        self.assertFalse((self.out / failed.slug).exists())

    def test_cancel_marks_remaining_projects_skipped(self) -> None:
        cancel = threading.Event()
        cancel.set()
        results = build_pbip_projects(
            [report_input(), model_input()], self.out, cancel=cancel
        )
        self.assertTrue(results)
        self.assertTrue(all(project.status == "skipped" for project in results))
        self.assertFalse(self.out.exists())


if __name__ == "__main__":
    unittest.main()
