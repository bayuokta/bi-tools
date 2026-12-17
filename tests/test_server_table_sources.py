"""Uji presenter/endpoint halaman Table sources (tanpa jaringan)."""

from __future__ import annotations

import tempfile
import time
import unittest
import warnings
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

warnings.filterwarnings(
    "ignore", message="Using `httpx` with `starlette.testclient` is deprecated"
)

from fastapi.testclient import TestClient  # noqa: E402

from core.errors import ExtractionError  # noqa: E402
from core.xmla_client import XmlaError  # noqa: E402
from server.app import create_app  # noqa: E402
from server.presenters import table_sources as presenter  # noqa: E402
from server.settings_store import SettingsStore  # noqa: E402
from tests.helpers import use_user  # noqa: E402

WORKSPACE = "11111111-2222-3333-4444-555555555555"
DATASET = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"

TABLE_M_SQL = """let
    Source = Sql.Database("srv", "db"),
    dbo_Sales = Source{[Schema="dbo",Item="Sales"]}[Data]
in
    dbo_Sales"""


def table_source_result() -> SimpleNamespace:
    return SimpleNamespace(
        dataset_name="Model",
        workspace_name="Workspace",
        m_queries=[
            {
                "name": "Sales",
                "kind": "Table",
                "source": "import",
                "expression": TABLE_M_SQL,
            }
        ],
    )


def wait_until(predicate, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return False


class TableSourcesPresenterTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.store = SettingsStore(
            self.root / "settings.json", registry_reader=lambda: {}
        )
        self.store.set_shared_db_local(
            str(self.root / "shared" / "bi_tools.db")
        )
        use_user(self.store)
        self.store.set_lineage_db(self.root / "katalog.db")
        self.addCleanup(presenter.reset)

    def test_run_table_sources_job_maps_rows(self) -> None:
        cancel = SimpleNamespace(is_set=lambda: False)
        with patch(
            "core.table_sources_service.analyze_dataset",
            return_value=table_source_result(),
        ) as analyze:
            data = presenter.run_table_sources_job(
                self.store,
                {
                    "targets": [
                        {
                            "workspace_id": WORKSPACE,
                            "workspace_name": "Workspace",
                            "dataset_id": DATASET,
                            "dataset_name": "Model",
                        }
                    ]
                },
                lambda _message: None,
                cancel,
            )
        self.assertEqual(data["targets"], 1)
        self.assertEqual(len(data["rows"]), 1)
        self.assertEqual(data["rows"][0]["source_table"], "dbo.Sales")
        self.assertEqual(data["rows"][0]["semantic_model"], "Model")
        kwargs = analyze.call_args.kwargs
        self.assertFalse(kwargs["include_reports"])
        self.assertIn("client_factory", kwargs)
        self.assertEqual(presenter._TABLE_SOURCE_ROWS, data["rows"])

    def test_run_table_sources_job_continues_after_xmla_error(self) -> None:
        targets = [
            {
                "workspace_id": WORKSPACE,
                "workspace_name": "Workspace",
                "dataset_id": f"{index:08d}-0000-0000-0000-000000000000",
                "dataset_name": f"Model {index}",
            }
            for index in (1, 2)
        ]
        with patch(
            "core.table_sources_service.analyze_dataset",
            side_effect=[XmlaError("database does not exist"), table_source_result()],
        ):
            data = presenter.run_table_sources_job(
                self.store,
                {"targets": targets},
                lambda _message: None,
                SimpleNamespace(is_set=lambda: False),
            )
        self.assertEqual(data["targets"], 2)
        self.assertEqual(len(data["rows"]), 1)
        self.assertEqual(len(data["failures"]), 1)
        self.assertIn("does not exist", data["failures"][0]["message"])

    def test_export_table_sources_writes_xlsx(self) -> None:
        with patch(
            "core.table_sources_service.analyze_dataset",
            return_value=table_source_result(),
        ):
            presenter.run_table_sources_job(
                self.store,
                {
                    "targets": [
                        {
                            "workspace_id": WORKSPACE,
                            "workspace_name": "Workspace",
                            "dataset_id": DATASET,
                            "dataset_name": "Model",
                        }
                    ]
                },
                lambda _message: None,
                SimpleNamespace(is_set=lambda: False),
            )
        target = self.root / "mapping.xlsx"
        with patch.object(presenter, "outputs_dir", return_value=self.root):
            data = presenter.export_table_sources(
                self.store, {"output": str(target)}
            )
        self.assertTrue(target.exists())
        self.assertEqual(data["rows"], 1)
        self.assertTrue(data["path"].endswith("mapping.xlsx"))

    def test_export_table_sources_rejects_path_outside_outputs(self) -> None:
        with patch(
            "core.table_sources_service.analyze_dataset",
            return_value=table_source_result(),
        ):
            presenter.run_table_sources_job(
                self.store,
                {
                    "targets": [
                        {
                            "workspace_id": WORKSPACE,
                            "workspace_name": "Workspace",
                            "dataset_id": DATASET,
                            "dataset_name": "Model",
                        }
                    ]
                },
                lambda _message: None,
                SimpleNamespace(is_set=lambda: False),
            )
        outside = self.root.parent / "outside.xlsx"
        with patch.object(presenter, "outputs_dir", return_value=self.root):
            with self.assertRaises(ExtractionError) as caught:
                presenter.export_table_sources(
                    self.store, {"output": str(outside)}
                )
        self.assertIn("outputs folder", str(caught.exception))
        with patch.object(presenter, "outputs_dir", return_value=self.root):
            with self.assertRaises(ExtractionError):
                presenter.export_table_sources(
                    self.store, {"output": str(self.root / "mapping.txt")}
                )

    def test_table_source_targets_expands_workspace_datasets(self) -> None:
        contents = {
            "workspace": {
                "name": "Workspace",
                "endpoint": "powerbi://api.powerbi.com/v1.0/myorg/Workspace",
            },
            "datasets": [{"id": DATASET, "name": "Model"}],
        }
        with patch(
            "server.presenters.table_sources.metadata_presenter.contents_payload",
            return_value=contents,
        ):
            targets = presenter._table_source_targets(
                self.store,
                {
                    "all_datasets": True,
                    "workspaces": [{"id": WORKSPACE, "name": "Workspace"}],
                },
                SimpleNamespace(tenant_id="tenant"),
                lambda _message: None,
            )
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0]["dataset_id"], DATASET)
        self.assertEqual(targets[0]["endpoint"], contents["workspace"]["endpoint"])

    def test_table_source_targets_limit(self) -> None:
        targets = [
            {
                "workspace_id": WORKSPACE,
                "workspace_name": "Workspace",
                "dataset_id": f"00000000-0000-0000-0000-{index:012d}",
                "dataset_name": f"Model {index}",
            }
            for index in range(101)
        ]
        with self.assertRaises(ExtractionError) as caught:
            presenter._table_source_targets(
                self.store,
                {"targets": targets},
                SimpleNamespace(tenant_id="tenant"),
                lambda _message: None,
            )
        self.assertIn("limit", str(caught.exception).casefold())


class TableSourcesEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        web = self.root / "web"
        web.mkdir()
        (web / "index.html").write_text("ok", encoding="utf-8")
        self.store = SettingsStore(
            self.root / "settings.json", registry_reader=lambda: {}
        )
        self.store.set_shared_db_local(
            str(self.root / "shared" / "bi_tools.db")
        )
        use_user(self.store)
        self.store.set_lineage_db(self.root / "katalog.db")
        self.app = create_app(settings_store=self.store, web_root=web)
        self.client = TestClient(self.app)
        self.addCleanup(presenter.reset)

    def test_state_endpoint_delegates(self) -> None:
        with patch.object(
            presenter,
            "build_state",
            return_value={"workspaces": [], "hint": ""},
        ) as build:
            response = self.client.get("/api/table-sources/state")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"workspaces": [], "hint": ""})
        build.assert_called_once()

    def test_datasets_endpoint_delegates(self) -> None:
        payload = {
            "workspace": {"id": WORKSPACE, "name": "Workspace"},
            "datasets": [{"id": DATASET, "name": "Model"}],
        }
        with patch.object(
            presenter, "datasets_payload", return_value=payload
        ) as datasets:
            response = self.client.get(
                f"/api/table-sources/workspaces/{WORKSPACE}/datasets"
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), payload)
        datasets.assert_called_once_with(self.store, WORKSPACE)

    def test_run_endpoint(self) -> None:
        payload = {
            "targets": [{"workspace_id": WORKSPACE, "dataset_id": DATASET}]
        }
        with patch(
            "server.api.table_sources.submit_job",
            return_value={"job_id": "job-1"},
        ) as submit:
            response = self.client.post("/api/table-sources/run", json=payload)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["job_id"], "job-1")
        self.assertEqual(submit.call_args.args[1], "table-sources")

    def test_run_endpoint_requires_selection(self) -> None:
        response = self.client.post("/api/table-sources/run", json={})
        self.assertEqual(response.status_code, 400)
        response = self.client.post(
            "/api/table-sources/run",
            json={"all_datasets": True, "workspaces": []},
        )
        self.assertEqual(response.status_code, 400)

    def test_run_endpoint_validates_guids(self) -> None:
        with patch("server.api.table_sources.submit_job") as submit:
            response = self.client.post(
                "/api/table-sources/run",
                json={
                    "targets": [
                        {"workspace_id": "not-a-guid", "dataset_id": DATASET}
                    ]
                },
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn("GUID", response.json()["detail"])
            response = self.client.post(
                "/api/table-sources/run",
                json={
                    "all_datasets": True,
                    "workspaces": [{"id": "../elsewhere", "name": "Bad"}],
                },
            )
            self.assertEqual(response.status_code, 400)
            submit.assert_not_called()

    def test_export_endpoint(self) -> None:
        with patch.object(
            presenter,
            "export_table_sources",
            return_value={"path": "C:/mapping.xlsx", "rows": 2},
        ) as export:
            response = self.client.post("/api/table-sources/export", json={})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["rows"], 2)
        self.assertEqual(export.call_args.args[1], {})

    def test_export_endpoint_rejects_missing_result(self) -> None:
        with patch.object(
            presenter,
            "export_table_sources",
            side_effect=ExtractionError("No table source mapping yet."),
        ):
            response = self.client.post("/api/table-sources/export", json={})
        self.assertEqual(response.status_code, 400)
        self.assertIn("mapping", response.json()["detail"])


if __name__ == "__main__":
    unittest.main()
