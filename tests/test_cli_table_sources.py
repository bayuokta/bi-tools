"""Uji CLI ``bi-tools-cli table-sources`` (tanpa jaringan)."""

from __future__ import annotations

import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pandas as pd

from cli import table_sources as cli
from core.xmla_client import XmlaError

WORKSPACE = "11111111-2222-3333-4444-555555555555"
DATASET = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
DATASET2 = "bbbbbbbb-cccc-dddd-eeee-ffffffffffff"

SQL_QUERY = """let
    Source = Sql.Database("srv", "db"),
    dbo_Sales = Source{[Schema="dbo",Item="Sales"]}[Data]
in
    dbo_Sales"""


def fake_principal() -> SimpleNamespace:
    return SimpleNamespace(
        tenant_id="tenant",
        validate=lambda: None,
        is_user=False,
    )


def source_result() -> SimpleNamespace:
    return SimpleNamespace(
        dataset_name="Model",
        workspace_name="Workspace",
        m_queries=[
            {
                "name": "Sales",
                "kind": "Table",
                "source": "import",
                "expression": SQL_QUERY,
            }
        ],
    )


class CliTableSourcesTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.out = self.root / "mapping.xlsx"

    def _run(self, argv: list[str]) -> tuple[int, str, str]:
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch(
            "cli.table_sources.ServicePrincipal.from_env",
            return_value=fake_principal(),
        ):
            with redirect_stdout(stdout), redirect_stderr(stderr):
                code = cli.main(argv)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_requires_dataset_or_all_datasets(self) -> None:
        code, _stdout, stderr = self._run(
            ["--workspace-id", WORKSPACE, "--out", str(self.out)]
        )
        self.assertEqual(code, 2)
        self.assertIn("--dataset-id", stderr)

    def test_rejects_mixing_dataset_ids_and_all_datasets(self) -> None:
        code, _stdout, stderr = self._run(
            [
                "--workspace-id", WORKSPACE,
                "--dataset-id", DATASET,
                "--all-datasets",
            ]
        )
        self.assertEqual(code, 2)
        self.assertIn("not both", stderr)

    def test_rejects_dataset_name_with_all_datasets(self) -> None:
        code, _stdout, stderr = self._run(
            [
                "--workspace-id", WORKSPACE,
                "--all-datasets",
                "--dataset-name", "Model",
            ]
        )
        self.assertEqual(code, 2)
        self.assertIn("--all-datasets", stderr)

    def test_explicit_dataset_writes_workbook(self) -> None:
        with patch(
            "core.table_sources_service.analyze_dataset",
            return_value=source_result(),
        ) as analyze:
            code, stdout, _stderr = self._run(
                [
                    "--workspace-id", WORKSPACE,
                    "--dataset-id", DATASET,
                    "--workspace-name", "Workspace",
                    "--dataset-name", "Model",
                    "--out", str(self.out),
                    "--db", str(self.root / "missing.db"),
                ]
            )
        self.assertEqual(code, 0)
        self.assertTrue(self.out.is_file())
        frame = pd.read_excel(self.out)
        self.assertEqual(frame.iloc[0]["Source table"], "dbo.Sales")
        self.assertIn("Tables mapped   : 1", stdout)
        kwargs = analyze.call_args.kwargs
        self.assertFalse(kwargs["include_reports"])
        self.assertIsNone(kwargs["client_factory"])
        self.assertEqual(kwargs["workspace_name"], "Workspace")
        self.assertEqual(kwargs["dataset_name"], "Model")

    def test_partial_failure_still_writes_workbook_and_returns_one(self) -> None:
        with patch(
            "core.table_sources_service.analyze_dataset",
            side_effect=[XmlaError("database does not exist"), source_result()],
        ):
            code, stdout, _stderr = self._run(
                [
                    "--workspace-id", WORKSPACE,
                    "--dataset-id", DATASET,
                    "--dataset-id", DATASET2,
                    "--workspace-name", "Workspace",
                    "--dataset-name", "Model One",
                    "--dataset-name", "Model Two",
                    "--out", str(self.out),
                ]
            )
        self.assertEqual(code, 1)
        self.assertTrue(self.out.is_file())
        self.assertIn("Failures        : 1", stdout)
        self.assertIn("database does not exist", stdout)

    def test_all_datasets_expands_workspace_models(self) -> None:
        class FakeLineageClient:
            def __init__(self, principal: object) -> None:
                self.closed = False

            def datasets_in_group(self, workspace_id: str):
                return [{"id": DATASET, "name": "Model"}]

            def close(self) -> None:
                self.closed = True

        with patch(
            "cli.table_sources.PowerBILineageClient",
            FakeLineageClient,
        ), patch(
            "core.table_sources_service.analyze_dataset",
            return_value=source_result(),
        ) as analyze:
            code, _stdout, _stderr = self._run(
                [
                    "--workspace-id", WORKSPACE,
                    "--all-datasets",
                    "--workspace-name", "Workspace",
                    "--out", str(self.out),
                ]
            )
        self.assertEqual(code, 0)
        self.assertTrue(self.out.is_file())
        kwargs = analyze.call_args.kwargs
        self.assertEqual(kwargs["dataset_id"], DATASET)
        self.assertEqual(kwargs["dataset_name"], "Model")
        self.assertEqual(kwargs["workspace_name"], "Workspace")

    def test_json_output_includes_rows_and_path(self) -> None:
        with patch(
            "core.table_sources_service.analyze_dataset",
            return_value=source_result(),
        ):
            code, stdout, stderr = self._run(
                [
                    "--workspace-id", WORKSPACE,
                    "--dataset-id", DATASET,
                    "--workspace-name", "Workspace",
                    "--dataset-name", "Model",
                    "--out", str(self.out),
                    "--json",
                ]
            )
        self.assertEqual(code, 0)
        payload = json.loads(stdout)
        self.assertEqual(payload["rows"][0]["source_table"], "dbo.Sales")
        self.assertEqual(payload["out"], str(self.out.resolve()))
        self.assertIn("Tables mapped", stderr)

    def test_unresolved_names_return_error_without_calling_analyze(self) -> None:
        with patch(
            "core.table_sources_service.analyze_dataset"
        ) as analyze:
            code, _stdout, stderr = self._run(
                [
                    "--workspace-id", WORKSPACE,
                    "--dataset-id", DATASET,
                    "--out", str(self.out),
                    "--db", str(self.root / "missing.db"),
                ]
            )
        self.assertEqual(code, 2)
        self.assertIn("Cannot resolve", stderr)
        analyze.assert_not_called()

    def test_missing_credentials_return_error(self) -> None:
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch(
            "cli.table_sources.ServicePrincipal.from_env",
            side_effect=cli.ExtractionError("Missing credentials"),
        ):
            with redirect_stdout(stdout), redirect_stderr(stderr):
                code = cli.main(["--workspace-id", WORKSPACE, "--dataset-id", DATASET])
        self.assertEqual(code, 2)
        self.assertIn("Missing credentials", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
