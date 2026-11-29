"""Uji lineage kolom model untuk partisi incremental (refresh policy)."""

from __future__ import annotations

import unittest

from core.model import LiveModel, build_columns, build_data_sources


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
