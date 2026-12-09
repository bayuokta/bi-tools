"""Uji objek detail kolom/measure (flag, dependency, field tak terdeteksi)."""

from __future__ import annotations

import unittest
from types import SimpleNamespace

from core.analysis_details import item_details


def ref(kind: str, obj: str, detail: str = "") -> SimpleNamespace:
    return SimpleNamespace(
        kind=kind, object=obj, detail=detail, blocking=False
    )


def column_fixture() -> tuple[SimpleNamespace, SimpleNamespace]:
    column = SimpleNamespace(
        table="Sales",
        column="Amount",
        column_id=10,
        data_type="Double",
        format_string="0.00",
        display_folder="Measures",
        is_hidden=False,
        is_calculated=False,
        expression="",
        rows=100,
        size_total_bytes=2048,
        size_data_bytes=1024,
        size_hierarchy_bytes=512,
        size_dictionary_bytes=512,
        cardinality=1234,
    )
    analysis = SimpleNamespace(
        column=column,
        status="Used",
        reason="Used di 2 titik.",
        model_refs=[
            ref("measure", "'KPI'[Total]"),
            ref("relationship", "'Dim Date'[Date]"),
            ref("sort by", "'Sales'[Amount Sort]"),
            ref("hierarchy", "'Sales'[Geography]"),
            ref("RLS", "role 'Reader'"),
            ref("field parameter", "'Param'"),
            ref("calculation item", "calculation item 'YTD'"),
            ref("KPI", "KPI 'Target'"),
            ref("langkah M", "query 'Sales'"),
        ],
        report_records=[
            {
                "usage_kind": "field",
                "report_name": "Report Uji",
                "page_name": "Halaman 1",
                "visual_title": "Tabel",
                "visual_type": "tableEx",
                "detail": "Values",
                "is_hidden": False,
            },
            {
                "usage_kind": "filter-page",
                "report_name": "Report Uji",
                "page_name": "Halaman 1",
                "visual_title": "",
                "visual_type": "",
                "detail": "Categorical",
                "is_hidden": True,
            },
        ],
    )
    result = SimpleNamespace(
        dataset_name="Model Uji",
        relationships=[
            {
                "name": "Rel",
                "from_table": "Sales",
                "from_column": "Amount",
                "to_table": "Dim Date",
                "to_column": "Date",
                "is_active": True,
                "from_cardinality": "many",
                "to_cardinality": "one",
            },
            {
                "name": "Rel2",
                "from_table": "Dim Date",
                "from_column": "Date",
                "to_table": "Sales",
                "to_column": "Amount",
                "is_active": False,
                "from_cardinality": "one",
                "to_cardinality": "many",
            },
        ],
    )
    return result, analysis


class ColumnDetailsTests(unittest.TestCase):
    def test_flags_and_properties(self) -> None:
        result, analysis = column_fixture()
        details = item_details(result, analysis, kind="column")
        self.assertEqual(details["name"], "Amount")
        self.assertEqual(details["table_name"], "Sales")
        self.assertEqual(details["type"], "Column")
        self.assertEqual(details["size"], 2048)
        self.assertEqual(details["cardinality"], 1234)
        self.assertEqual(details["id"], 10)
        self.assertEqual(details["is_used"], "Used")
        self.assertTrue(details["is_used_relationships"])
        self.assertTrue(details["is_used_sorting"])
        self.assertTrue(details["is_used_hierarchy"])
        self.assertTrue(details["is_used_row_level_security"])
        self.assertTrue(details["is_used_field_parameters"])
        self.assertTrue(details["is_used_calculation_items"])
        self.assertTrue(details["is_used_kpis"])
        self.assertTrue(details["is_used_power_query"])
        self.assertTrue(details["is_used_visuals"])
        self.assertTrue(details["is_used_page_level_filters"])
        self.assertIsNone(details["is_used_excel"])
        self.assertIn("is_used_excel", details["unsupported"])

    def test_dependencies(self) -> None:
        result, analysis = column_fixture()
        details = item_details(result, analysis, kind="column")
        self.assertEqual(details["model_dependencies"][0]["object"], "'KPI'[Total]")
        self.assertEqual(
            details["model_dependencies"][0]["target_kind"], "measure"
        )
        self.assertEqual(
            details["model_dependencies"][0]["target_name"], "Total"
        )
        self.assertEqual(len(details["relationship_dependencies"]), 2)
        self.assertEqual(
            details["relationship_dependencies"][0]["relationship_type"],
            "Active Many to One",
        )
        self.assertEqual(
            details["relationship_dependencies"][0]["target_kind"], "column"
        )
        self.assertTrue(
            details["relationship_dependencies"][0]["target_table"]
        )
        self.assertEqual(details["key_column_dependencies"], [])
        self.assertFalse(details["is_used_key"])
        self.assertEqual(details["visual_dependencies"][0]["page"], "Halaman 1")
        self.assertEqual(
            details["page_level_filters_dependencies"][0]["detail"], "Categorical"
        )
        self.assertIsNone(details["mobile_layout_dependencies"])

    def test_key_columns_require_is_key_reference(self) -> None:
        result, analysis = column_fixture()
        analysis.model_refs.append(ref("key column", "'Sales'[Amount]"))
        details = item_details(result, analysis, kind="column")
        self.assertTrue(details["is_used_key"])
        self.assertEqual(
            {row["table"] for row in details["key_column_dependencies"]},
            {"Dim Date"},
        )


class FunctionHierarchyDetailsTests(unittest.TestCase):
    def function_fixture(self) -> SimpleNamespace:
        caller_measure = SimpleNamespace(
            measure=SimpleNamespace(table="Sales", measure="Caller"),
            report_records=[
                {
                    "usage_kind": "field",
                    "report_name": "R",
                    "page_name": "P",
                    "visual_title": "V",
                    "visual_type": "tableEx",
                    "is_hidden": False,
                }
            ],
        )
        caller_column = SimpleNamespace(
            column=SimpleNamespace(table="Sales", column="Calc"),
            report_records=[
                {
                    "usage_kind": "filter-visual",
                    "report_name": "R",
                    "page_name": "P",
                    "visual_title": "V2",
                    "visual_type": "slicer",
                    "is_hidden": False,
                }
            ],
        )
        target = SimpleNamespace(
            function=SimpleNamespace(
                name="PercentageGrowth",
                function_id=56708,
                expression="(x) => x",
                description="Growth",
                lineage_tag="tag",
                is_hidden=False,
            ),
            status="Used",
            reason="Used by model objects: measure.",
            model_refs=[
                ref("measure", "'Sales'[Caller]"),
                ref("calculated column", "'Sales'[Calc]"),
                ref("user-defined function", "function 'Helper'"),
            ],
        )
        helper = SimpleNamespace(
            function=SimpleNamespace(name="Helper"),
            model_refs=[ref("measure", "'Sales'[Caller]")],
        )
        return SimpleNamespace(
            dataset_name="Model",
            measures=[caller_measure],
            columns=[caller_column],
            functions=[target, helper],
            relationships=[],
        )

    def test_function_details(self) -> None:
        result = self.function_fixture()
        analysis = result.functions[0]
        details = item_details(result, analysis, kind="function")
        self.assertEqual(details["kind"], "function")
        self.assertEqual(details["type"], "User-defined function")
        self.assertEqual(details["name"], "PercentageGrowth")
        self.assertEqual(details["expression"], "(x) => x")
        self.assertEqual(len(details["model_dependencies"]), 3)
        self.assertEqual(len(details["visual_dependencies"]), 1)
        self.assertEqual(len(details["visual_level_filters_dependencies"]), 1)
        self.assertTrue(details["is_used_visuals"])

    def test_hierarchy_details(self) -> None:
        analysis = SimpleNamespace(
            hierarchy={
                "table": "Dates",
                "hierarchy": "Date",
                "levels": "Year > Month",
                "level_count": 2,
                "display_folder": "",
                "is_hidden": False,
                "description": "Date hierarchy",
                "lineage_tag": "tag",
            },
            status="Used",
            reason="Used at 1 point.",
            report_records=[
                {
                    "usage_kind": "field",
                    "report_name": "R",
                    "page_name": "P",
                    "visual_title": "V",
                    "visual_type": "tableEx",
                    "is_hidden": False,
                }
            ],
        )
        result = SimpleNamespace(dataset_name="Model", relationships=[])
        details = item_details(result, analysis, kind="hierarchy")
        self.assertEqual(details["kind"], "hierarchy")
        self.assertEqual(details["type"], "Hierarchy")
        self.assertEqual(details["levels"], "Year > Month")
        self.assertEqual(details["level_count"], 2)
        self.assertEqual(len(details["visual_dependencies"]), 1)


class MeasureDetailsTests(unittest.TestCase):
    def test_measure_details(self) -> None:
        measure = SimpleNamespace(
            table="KPI",
            measure="Total",
            data_type="Double",
            format_string="0",
            display_folder="KPI",
            is_hidden=False,
            expression="SUM('Sales'[Amount])",
        )
        analysis = SimpleNamespace(
            measure=measure,
            status="Must keep",
            reason="Dirujuk objek model.",
            model_refs=[
                ref("measure", "'KPI'[Other]"),
                ref("calculation item", "calculation item 'YTD'"),
                ref("KPI", "KPI 'Target'"),
            ],
            report_records=[],
        )
        result = SimpleNamespace(dataset_name="Model Uji", relationships=[])
        details = item_details(result, analysis, kind="measure")
        self.assertEqual(details["type"], "Measure")
        self.assertEqual(details["size"], 0)
        self.assertEqual(details["expression"], "SUM('Sales'[Amount])")
        self.assertEqual(details["is_used"], "Must keep")
        self.assertEqual(details["model_dependencies"][0]["object"], "'KPI'[Other]")
        self.assertEqual(len(details["calculation_item_dependencies"]), 1)
        self.assertEqual(len(details["kpi_dependencies"]), 1)
        self.assertFalse(details["is_used_visuals"])


if __name__ == "__main__":
    unittest.main()


class TableDetailsTests(unittest.TestCase):
    def test_table_properties_and_dependencies(self) -> None:
        table = SimpleNamespace(
            table="Sales",
            table_id=1,
            column_count=2,
            rows=100,
            size_data_bytes=1024,
            size_hierarchy_bytes=512,
            size_dictionary_bytes=256,
            storage_mode="Import",
            measure_count=1,
            partition_count=2,
            is_hidden=False,
            data_category="",
            description="Sales fact table",
            is_calculated_table=False,
            is_calculation_group=False,
            expression="",
            lineage_tag="lineage-1",
            annotations="PBI_ResultType = Table",
        )
        result = SimpleNamespace(
            dataset_name="Model Uji",
            columns=[],
            measures=[],
            hierarchies=[],
            stats=SimpleNamespace(tables=[table]),
            table_dependencies=[
                {
                    "TABLE": "KPI",
                    "OBJECT": "Total",
                    "OBJECT_TYPE": "MEASURE",
                    "REFERENCED_TABLE": "Sales",
                    "REFERENCED_OBJECT": "Sales",
                    "REFERENCED_OBJECT_TYPE": "TABLE",
                }
            ],
            relationships=[],
            roles=[],
            m_queries=[
                {
                    "kind": "Table",
                    "name": "Sales",
                    "expression": "let Source = Sql.Database(\"srv\", \"db\") in Source",
                }
            ],
        )

        details = item_details(result, table, kind="table")

        self.assertEqual(details["kind"], "table")
        self.assertEqual(details["name"], "Sales")
        self.assertEqual(details["model_name"], "Model Uji")
        self.assertEqual(details["type"], "Table")
        self.assertEqual(details["rows"], 100)
        self.assertEqual(details["size_data"], 1024)
        self.assertEqual(details["description"], "Sales fact table")
        self.assertEqual(details["annotation"], "PBI_ResultType = Table")
        self.assertEqual(
            details["model_dependencies"][0]["object"], "'KPI'[Total]"
        )
        self.assertIn("let Source", details["m_expression"])

class ReportMeasureDetailsTests(unittest.TestCase):
    def fixture(self) -> tuple[SimpleNamespace, SimpleNamespace]:
        analysis = SimpleNamespace(
            name="Testing2",
            entity="Data Revenue",
            report_id="report-1",
            report_name="Report Uji",
            workspace_id="ws",
            expression="SUM('Data Revenue'[Amount Sales Out Het])",
            data_type="Double",
            format_string="#,0.00",
            display_folder="Report Measures",
            description="Report measure",
            is_hidden=False,
            status="Used",
            reason="Used at 2 points in this report.",
            dependencies=[
                ref("measure", "'KPI'[Total]"),
                ref("column", "'Data Revenue'[Amount Sales Out Het]"),
            ],
            report_records=[
                {
                    "usage_kind": "field",
                    "report_id": "report-1",
                    "report_name": "Report Uji",
                    "page_name": "Halaman 1",
                    "visual_title": "Kartu",
                    "visual_type": "card",
                    "detail": "Values",
                    "is_hidden": False,
                },
                {
                    "usage_kind": "filter-report",
                    "report_id": "report-1",
                    "report_name": "Report Uji",
                    "page_name": "",
                    "visual_title": "",
                    "visual_type": "",
                    "detail": "Categorical",
                    "is_hidden": False,
                },
            ],
        )
        result = SimpleNamespace(dataset_name="Model Uji")
        return result, analysis

    def test_properties_and_usage(self) -> None:
        result, analysis = self.fixture()
        details = item_details(result, analysis, kind="report-measure")
        self.assertEqual(details["kind"], "report-measure")
        self.assertEqual(details["name"], "Testing2")
        self.assertEqual(details["table_name"], "Data Revenue")
        self.assertEqual(details["report_name"], "Report Uji")
        self.assertEqual(details["report_id"], "report-1")
        self.assertEqual(details["type"], "Measure")
        self.assertEqual(details["format_string"], "#,0.00")
        self.assertEqual(details["uses"], 2)
        self.assertEqual(details["reports"], 1)
        self.assertEqual(details["status"], "Used")
        self.assertIn("SUM(", details["expression"])
        self.assertTrue(details["is_used_visuals"])
        self.assertTrue(details["is_used_report_level_filters"])

    def test_dependencies_and_unsupported(self) -> None:
        result, analysis = self.fixture()
        details = item_details(result, analysis, kind="report_measure")
        objects = [row["object"] for row in details["model_dependencies"]]
        self.assertIn("'KPI'[Total]", objects)
        self.assertIn("'Data Revenue'[Amount Sales Out Het]", objects)
        self.assertEqual(
            details["model_dependencies"][1]["target_kind"], "column"
        )
        self.assertEqual(
            details["model_dependencies"][1]["target_name"],
            "Amount Sales Out Het",
        )
        self.assertEqual(
            details["visual_dependencies"][0]["visual"], "Kartu"
        )
        self.assertEqual(
            details["report_level_filters_dependencies"][0]["detail"],
            "Categorical",
        )
        self.assertIsNone(details["is_used_excel"])
        self.assertIn("is_used_excel", details["unsupported"])
