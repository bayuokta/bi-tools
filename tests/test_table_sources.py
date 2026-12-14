"""Uji peta tabel Power BI ke tabel sumber (sheet 24 + tab Table sources)."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import pandas as pd

from core.table_sources import (
    EXPORT_COLUMNS,
    rows_from_m_queries,
    rows_from_partitions,
    write_table_sources,
)

SQL_QUERY = """let
    Source = Sql.Database("srv", "db"),
    dbo_Sales = Source{[Schema="dbo",Item="Sales"]}[Data]
in
    dbo_Sales"""


class TableSourceRowsTests(unittest.TestCase):
    def test_sql_table_mapping(self):
        rows = rows_from_m_queries(
            [{"name": "Sales", "kind": "Table", "source": "import", "expression": SQL_QUERY}],
            semantic_model="Model",
            workspace="Workspace",
        )
        self.assertEqual(
            rows,
            [
                {
                    "workspace": "Workspace",
                    "semantic_model": "Model",
                    "power_bi_table": "Sales",
                    "source_table": "dbo.Sales",
                    "connector": "sql",
                    "mode": "import",
                    "warnings": "",
                }
            ],
        )

    def test_shared_query_reference_is_resolved(self):
        rows = rows_from_m_queries(
            [
                {"name": "Base", "kind": "M Query", "expression": SQL_QUERY},
                {
                    "name": "Sales",
                    "kind": "Table",
                    "source": "import",
                    "expression": 'let Source = #"Base" in Source',
                },
            ]
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["source_table"], "dbo.Sales")
        self.assertEqual(rows[0]["connector"], "sql")

    def test_odbc_native_query_resolves_variable_sql(self):
        rows = rows_from_m_queries(
            [
                {
                    "name": "VT00050001",
                    "kind": "Table",
                    "source": "import",
                    "expression": (
                        'let SqlQuery = "select * from '
                        '[TSO].[VT00050001_BIC_AZST01_M012]", '
                        'Source = Odbc.Query("dsn=WarehouseDSN;Pwd=secret", '
                        "SqlQuery) in Source"
                    ),
                },
            ]
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["source_table"], "TSO.VT00050001_BIC_AZST01_M012")
        self.assertEqual(rows[0]["connector"], "odbc")
        self.assertNotIn("secret", rows[0]["source_table"])
        self.assertNotIn("secret", rows[0]["warnings"])

    def test_odbc_native_query_resolves_concatenated_shared_query(self):
        rows = rows_from_m_queries(
            [
                {
                    "name": "SQL Query",
                    "kind": "M Query",
                    "expression": '"""TSO"".""VT00050001_BIC_AZST01_M012"""',
                },
                {
                    "name": "VT00050001",
                    "kind": "Table",
                    "source": "import",
                    "expression": (
                        'let Source = Odbc.Query("dsn=WarehouseDSN;Pwd=secret", '
                        '"select * from " & #"SQL Query") in Source'
                    ),
                },
            ]
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["source_table"], "TSO.VT00050001_BIC_AZST01_M012")
        self.assertEqual(rows[0]["connector"], "odbc")
        self.assertNotIn("secret", rows[0]["source_table"])
        self.assertNotIn("secret", rows[0]["warnings"])

    def test_odbc_native_query_resolves_parameter_value(self):
        rows = rows_from_m_queries(
            [
                {
                    "name": "dsn",
                    "kind": "M Parameter",
                    "expression": '"AISO4W_Prodlike" meta [IsParameterQuery=true, '
                    'Type="Text", IsParameterQueryRequired=true]',
                },
                {
                    "name": "DECTable",
                    "kind": "M Parameter",
                    "expression": '"V_ZRBISMPMCDIDT00037_" meta [IsParameterQuery=true, '
                    'Type="Text", IsParameterQueryRequired=true]',
                },
                {
                    "name": "Data DEC",
                    "kind": "Table",
                    "source": "import",
                    "expression": (
                        'let Source = Odbc.Query("dsn=" & dsn, '
                        '"\nSELECT\n    ""businessareacode"" AS ""BusinessAreaCode""\n'
                        'FROM ""TSO_REJUVE""." & DECTable & "\n") in Source'
                    ),
                },
            ]
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(
            rows[0]["source_table"], "TSO_REJUVE.V_ZRBISMPMCDIDT00037_"
        )
        self.assertEqual(rows[0]["connector"], "odbc")

    def test_first_partition_wins_for_incremental_table(self):
        rows = rows_from_m_queries(
            [
                {"name": "Sales", "kind": "Table", "source": "import", "expression": SQL_QUERY},
                {
                    "name": "Sales",
                    "kind": "Table",
                    "source": "import",
                    "expression": SQL_QUERY + "\n// refresh policy",
                },
            ]
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["source_table"], "dbo.Sales")

    def test_rows_from_partitions_uses_m_query_rows(self):
        rows = rows_from_partitions(
            [
                {
                    "table": "Sales",
                    "partition": "Sales-2024",
                    "mode": "import",
                    "source": SQL_QUERY,
                    "source_type": "m",
                    "state": "Ready",
                }
            ],
            [
                {
                    "name": "RangeStart",
                    "kind": "Parameter",
                    "expression": "#datetime(2024,1,1,0,0,0)",
                    "data_type": "DateTime",
                    "is_required": True,
                }
            ],
            semantic_model="Model",
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["power_bi_table"], "Sales")
        self.assertEqual(rows[0]["source_table"], "dbo.Sales")
        self.assertEqual(rows[0]["semantic_model"], "Model")

    def test_calculated_partition_is_skipped(self):
        rows = rows_from_partitions(
            [
                {
                    "table": "Calc",
                    "partition": "Calc",
                    "source": "ROW(\"Value\", 1)",
                    "source_type": "calculated",
                }
            ],
            [],
        )
        self.assertEqual(rows, [])


class TableSourceExportTests(unittest.TestCase):
    def test_write_table_sources_writes_all_columns(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "Table_Source_Mapping.xlsx"
            rows = [
                {
                    "workspace": "Workspace",
                    "semantic_model": "Model",
                    "power_bi_table": "Sales",
                    "source_table": "dbo.Sales",
                    "connector": "sql",
                    "mode": "import",
                    "warnings": "",
                }
            ]
            written = write_table_sources(rows, target)
            self.assertEqual(written, target)
            frame = pd.read_excel(target)
            self.assertEqual(list(frame.columns), list(EXPORT_COLUMNS.values()))
            self.assertEqual(frame.iloc[0]["Power BI table"], "Sales")
            self.assertEqual(frame.iloc[0]["Source table"], "dbo.Sales")


if __name__ == "__main__":
    unittest.main()
