"""Uji lineage kolom model untuk partisi incremental (refresh policy)."""

from __future__ import annotations

import unittest

from core.model import LiveModel, build_columns, build_data_sources, build_tables


class FakeClient:
    endpoint = "powerbi://test"
    catalog = "Model"
    server_version = "17.0"
    catalog_info = {}

    def __init__(self, rows):
        self.rows = rows

    def query(self, dmv):
        return self.rows.get(dmv, [])


INCREMENTAL_QUERY = """let
    Source = Sql.Database(ServerURL, Datamart),
    dbo_ocrkk = Source{[Schema="dbo",Item="ocrkk"]}[Data],
    #"Renamed Columns" = Table.RenameColumns(dbo_ocrkk,{
        {"stnkrequestdate", "STNK Request Date"},
        {"customertypedescription", "Customer Type"}
    })
in
    #"Renamed Columns"
"""

NORMAL_QUERY = """let
    Source = Sql.Database(ServerURL, Datamart),
    dbo_ocrkk = Source{[Schema="dbo",Item="ocrkk"]}[Data],
    #"Renamed Columns" = Table.RenameColumns(dbo_ocrkk,{
        {"stnkrequestdate", "STNK Request Date"}
    })
in
    #"Renamed Columns"
"""


def model(
    *,
    partition_query: str | None,
    source_expression: str | None,
) -> LiveModel:
    rows = {
        "TMSCHEMA_MODEL": [{"ID": 1, "Name": "Model", "CompatibilityLevel": 1600}],
        "TMSCHEMA_TABLES": [{"ID": 2, "Name": "OCRKK"}],
        "TMSCHEMA_COLUMNS": [
            {
                "ID": 10,
                "TableID": 2,
                "ExplicitName": "STNK Request Date",
                "Type": 1,
                "ExplicitDataType": 2,
                "SourceColumn": "STNK Request Date",
            },
            {
                "ID": 11,
                "TableID": 2,
                "ExplicitName": "Customer Type",
                "Type": 1,
                "ExplicitDataType": 2,
                "SourceColumn": "Customer Type",
            },
        ],
        "TMSCHEMA_PARTITIONS": [
            {
                "ID": 100,
                "TableID": 2,
                "Name": "2019Q103",
                "Type": 3,
                "QueryDefinition": partition_query,
                "State": 1,
            }
        ],
        "TMSCHEMA_REFRESH_POLICIES": [
            {
                "TableID": 2,
                "PolicyType": 1,
                "SourceExpression": source_expression,
            }
        ],
    }
    return LiveModel(FakeClient(rows))


class IncrementalLineageTests(unittest.TestCase):
    def test_source_expression_is_used_for_incremental_columns(self) -> None:
        columns, _excluded, warnings = build_columns(
            model(partition_query=None, source_expression=INCREMENTAL_QUERY)
        )
        by_name = {row["column"]: row for row in columns}
        self.assertEqual(by_name["STNK Request Date"]["source_column"], "stnkrequestdate")
        self.assertEqual(by_name["Customer Type"]["source_column"], "customertypedescription")
        self.assertEqual(
            by_name["STNK Request Date"]["engine_source_column"],
            "STNK Request Date",
        )
        self.assertEqual(by_name["STNK Request Date"]["m_source_object"], "dbo.ocrkk")
        self.assertEqual(by_name["STNK Request Date"]["m_lineage_status"], "renamed")
        self.assertFalse(warnings)

    def test_query_definition_still_wins_for_normal_partitions(self) -> None:
        columns, _excluded, warnings = build_columns(
            model(partition_query=NORMAL_QUERY, source_expression=None)
        )
        by_name = {row["column"]: row for row in columns}
        self.assertEqual(by_name["STNK Request Date"]["source_column"], "stnkrequestdate")
        self.assertEqual(by_name["STNK Request Date"]["m_source_object"], "dbo.ocrkk")
        self.assertFalse(warnings)

    def test_no_query_keeps_engine_source_column(self) -> None:
        columns, _excluded, _warnings = build_columns(
            model(partition_query=None, source_expression=None)
        )
        by_name = {row["column"]: row for row in columns}
        self.assertEqual(
            by_name["STNK Request Date"]["source_column"], "STNK Request Date"
        )
        self.assertEqual(
            by_name["STNK Request Date"]["m_lineage_status"], "direct_assumed"
        )

    def test_incremental_data_source_uses_refresh_policy_query(self) -> None:
        sources = build_data_sources(
            model(partition_query=None, source_expression=INCREMENTAL_QUERY)
        )
        partition = next(row for row in sources if row["table"] == "OCRKK")
        self.assertEqual(partition["connector"], "Sql.Database")


def tables_model(
    entries: list[dict[str, object]],
    *,
    expressions: list[dict[str, object]] | None = None,
) -> LiveModel:
    table_rows: list[dict[str, object]] = []
    partition_rows: list[dict[str, object]] = []
    for index, entry in enumerate(entries, start=1):
        table_row: dict[str, object] = {"ID": index, "Name": entry["name"]}
        if entry.get("calculation_group"):
            table_row["CalculationGroupID"] = 900 + index
        table_rows.append(table_row)
        partition_rows.append(
            {
                "ID": 100 + index,
                "TableID": index,
                "Name": entry["name"],
                "Type": entry.get("type", 4),
                "QueryDefinition": entry.get("query", ""),
                "State": 1,
            }
        )
    rows = {
        "TMSCHEMA_MODEL": [{"ID": 1, "Name": "Model", "CompatibilityLevel": 1600}],
        "TMSCHEMA_TABLES": table_rows,
        "TMSCHEMA_COLUMNS": [],
        "TMSCHEMA_PARTITIONS": partition_rows,
        "TMSCHEMA_REFRESH_POLICIES": [],
        "TMSCHEMA_EXPRESSIONS": expressions or [],
    }
    return LiveModel(FakeClient(rows))


class TableSourceTests(unittest.TestCase):
    def by_name(self, rows: list[dict[str, object]]) -> dict[str, dict[str, object]]:
        return {str(row["table"]): row for row in rows}

    def test_sql_and_dataflow_sources(self) -> None:
        rows = build_tables(
            tables_model(
                [
                    {
                        "name": "Sales",
                        "query": (
                            "let\n"
                            '    Source = Sql.Database("srv", "db"),\n'
                            '    T = Source{[Schema="dbo", Item="Sales"]}[Data]\n'
                            "in\n    T"
                        ),
                    },
                    {
                        "name": "Kategori",
                        "query": (
                            "let\n"
                            "    Source = PowerBI.Dataflows(null),\n"
                            '    E = Source{[entity="Attribusi"]}[Data]\n'
                            "in\n    E"
                        ),
                    },
                ]
            )
        )
        by_name = self.by_name(rows)
        self.assertEqual(by_name["Sales"]["source_table"], "dbo.Sales")
        self.assertEqual(by_name["Sales"]["source_origin"], "sql")
        self.assertEqual(by_name["Kategori"]["source_table"], "Attribusi")
        self.assertEqual(by_name["Kategori"]["source_origin"], "dataflow")

    def test_file_sources_keep_file_name(self) -> None:
        rows = build_tables(
            tables_model(
                [
                    {
                        "name": "Penjualan",
                        "query": (
                            "let\n"
                            '    Source = Excel.Workbook(File.Contents("Book1.xlsx"), null, true),\n'
                            '    S = Source{[Item="Sheet1", Kind="Sheet"]}[Data]\n'
                            "in\n    S"
                        ),
                    },
                    {
                        "name": "Rates",
                        "query": (
                            "let\n"
                            '    Source = Csv.Document(File.Contents("sales.csv"), '
                            '[Delimiter=","])\n'
                            "in\n    Source"
                        ),
                    },
                ]
            )
        )
        by_name = self.by_name(rows)
        self.assertEqual(by_name["Penjualan"]["source_table"], "Book1.xlsx[Sheet1]")
        self.assertEqual(by_name["Penjualan"]["source_origin"], "file")
        self.assertEqual(by_name["Rates"]["source_table"], "sales.csv")
        self.assertEqual(by_name["Rates"]["source_origin"], "file")

    def test_inline_and_calculated_tables(self) -> None:
        rows = build_tables(
            tables_model(
                [
                    {
                        "name": "Mapping",
                        "query": (
                            "let\n"
                            '    Source = #table({"A"}, {{1}})\n'
                            "in\n    Source"
                        ),
                    },
                    {"name": "Calc Summary", "type": 2, "query": 'ROW("x", 1)'},
                    {"name": "Calc Group", "type": 7, "calculation_group": True},
                ]
            )
        )
        by_name = self.by_name(rows)
        self.assertEqual(by_name["Mapping"]["source_table"], "inline")
        self.assertEqual(by_name["Mapping"]["source_origin"], "inline")
        self.assertEqual(by_name["Calc Summary"]["source_table"], "calculated")
        self.assertEqual(by_name["Calc Summary"]["source_origin"], "calculated")
        self.assertEqual(by_name["Calc Group"]["source_table"], "calculated")
        self.assertEqual(by_name["Calc Group"]["source_origin"], "calculated")

    def test_shared_query_is_resolved(self) -> None:
        rows = build_tables(
            tables_model(
                [
                    {
                        "name": "Orders",
                        "query": 'let\n    Source = #"Shared Query"\nin\n    Source',
                    }
                ],
                expressions=[
                    {
                        "ID": 50,
                        "Name": "Shared Query",
                        "Expression": (
                            "let\n"
                            '    Source = Sql.Database("srv", "db"),\n'
                            '    T = Source{[Schema="dbo", Item="Orders"]}[Data]\n'
                            "in\n    T"
                        ),
                    }
                ],
            )
        )
        row = self.by_name(rows)["Orders"]
        self.assertEqual(row["source_table"], "dbo.Orders")
        self.assertEqual(row["source_origin"], "sql")

    def test_missing_query_stays_blank(self) -> None:
        row = self.by_name(build_tables(tables_model([{"name": "Empty"}])))["Empty"]
        self.assertEqual(row["source_table"], "")
        self.assertEqual(row["source_origin"], "")
