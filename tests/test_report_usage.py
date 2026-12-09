"""Uji scanner pemakaian field: PBIR dan PBIR-Legacy (tanpa jaringan)."""

from __future__ import annotations

import json
import unittest

from core.fabric_api import PBIR, PBIR_LEGACY, DefinitionPart, ReportDefinition
from core.report_usage import (
    USAGE_BOOKMARK,
    USAGE_CALCULATION,
    USAGE_FIELD,
    USAGE_FILTER_PAGE,
    USAGE_FILTER_REPORT,
    USAGE_FILTER_VISUAL,
    USAGE_FORMAT,
    USAGE_QUERY_FILTER,
    USAGE_SORT,
    scan_definition,
)


def definition(report_format: str, parts: dict[str, object]) -> ReportDefinition:
    return ReportDefinition(
        report_format=report_format,
        parts=tuple(
            DefinitionPart(path=path, payload=json.dumps(payload).encode("utf-8"))
            for path, payload in parts.items()
        ),
    )


def column(entity: str, prop: str) -> dict:
    return {"Column": {"Expression": {"SourceRef": {"Entity": entity}}, "Property": prop}}


def measure(entity: str, prop: str) -> dict:
    return {"Measure": {"Expression": {"SourceRef": {"Entity": entity}}, "Property": prop}}


def aggregation(entity: str, prop: str, function: int = 0) -> dict:
    return {
        "Aggregation": {
            "Expression": {"Column": column(entity, prop)["Column"]},
            "Function": function,
        }
    }


def pbir_parts() -> dict[str, object]:
    return {
        "definition/report.json": {
            "filterConfig": {
                "filters": [
                    {
                        "field": column("Sales", "Region"),
                        "filter": {
                            "From": [{"Name": "s", "Entity": "Sales", "Type": 0}],
                            "Where": [],
                        },
                        "type": "Advanced",
                    }
                ]
            }
        },
        "definition/pages/pages.json": {"pageOrder": ["p1"], "activePageName": "p1"},
        "definition/pages/p1/page.json": {
            "displayName": "Overview",
            "filterConfig": {
                "filters": [{"field": column("Sales", "Segment"), "type": "Categorical"}]
            },
        },
        "definition/pages/p1/visuals/v1/visual.json": {
            "name": "v1",
            "visual": {
                "visualType": "tableEx",
                "query": {
                    "queryState": {
                        "Values": {
                            "projections": [
                                {"field": column("Sales", "Customer"), "queryRef": "Sales.Customer"},
                                {"field": measure("Sales", "Total Sales"), "queryRef": "Sales.Total Sales"},
                                {
                                    "field": aggregation("Sales", "Qty"),
                                    "queryRef": "Sum(Sales.Qty)",
                                },
                            ]
                        }
                    },
                    "sortDefinition": {
                        "sort": [
                            {
                                "field": column("Sales", "Customer"),
                                "direction": "Ascending",
                            }
                        ]
                    },
                },
                "visualContainerObjects": {
                    "title": [
                        {"properties": {"text": {"expr": {"Literal": {"Value": "'Customer list'"}}}}}
                    ]
                },
                "objects": {
                    "labels": [
                        {
                            "properties": {
                                "color": {
                                    "solid": {
                                        "color": {
                                            "expr": measure("Sales", "Highlight")
                                        }
                                    }
                                }
                            }
                        }
                    ]
                },
            },
            "filterConfig": {
                "filters": [{"field": column("Sales", "Year"), "type": "Advanced"}]
            },
        },
        "definition/pages/p1/visuals/g1/visual.json": {
            "name": "g1",
            "visualGroup": {"displayName": "Filter Pane"},
            "isHidden": True,
        },
        "definition/pages/p1/visuals/v2/visual.json": {
            "name": "v2",
            "parentGroupName": "g1",
            "visual": {
                "visualType": "slicer",
                "query": {
                    "queryState": {
                        "Values": {
                            "projections": [
                                {"field": column("Sales", "Country"), "queryRef": "Sales.Country"}
                            ]
                        }
                    }
                },
            },
        },
        "definition/pages/p1/visuals/v3/visual.json": {
            "name": "v3",
            "visual": {
                "visualType": "tableEx",
                "query": {
                    "queryState": {
                        "Values": {
                            "projections": [
                                {
                                    "field": {
                                        "NativeVisualCalculation": {
                                            "Name": "Running Qty",
                                            "Expression": "SUMX ( Sales, Sales[Qty] )",
                                        }
                                    },
                                    "queryRef": "Running Qty",
                                }
                            ]
                        }
                    }
                },
            },
        },
    }


def legacy_parts() -> dict[str, object]:
    def legacy_title() -> dict:
        return {
            "title": [
                {"properties": {"text": {"expr": {"Literal": {"Value": "'Customer list'"}}}}}
            ]
        }

    config = {
        "name": "v1",
        "singleVisual": {
            "visualType": "tableEx",
            "projections": {
                "Values": [
                    {"queryRef": "Sales.Customer"},
                    {"queryRef": "Sales.Total Sales"},
                    {"queryRef": "Sum(Sales.Qty)"},
                ]
            },
            "prototypeQuery": {
                "From": [{"Name": "s", "Entity": "Sales", "Type": 0}],
                "Select": [
                    {"Column": column("Sales", "Customer")["Column"], "Name": "Sales.Customer"},
                    {
                        "Measure": measure("Sales", "Total Sales")["Measure"],
                        "Name": "Sales.Total Sales",
                    },
                    {
                        "Aggregation": aggregation("Sales", "Qty")["Aggregation"],
                        "Name": "Sum(Sales.Qty)",
                    },
                ],
                "Where": [
                    {
                        "Condition": {
                            "Comparison": {
                                "ComparisonKind": 0,
                                "Left": {
                                    "Column": {
                                        "Expression": {
                                            "SourceRef": {"Source": "s"}
                                        },
                                        "Property": "Channel",
                                    }
                                },
                                "Right": {"Literal": {"Value": "'Online'"}},
                            }
                        }
                    }
                ],
                "Version": 2,
            },
            "sortDefinition": {
                "sort": [{"field": column("Sales", "Customer"), "direction": "Ascending"}]
            },
            "vcObjects": legacy_title(),
            "objects": {
                "labels": [
                    {
                        "properties": {
                            "color": {
                                "solid": {
                                    "color": {"expr": measure("Sales", "Highlight")}
                                }
                            }
                        }
                    }
                ]
            },
        },
    }
    group_config = {"name": "g1", "singleVisualGroup": {"displayName": "Filter Pane"}}
    report = {
        "config": json.dumps({"version": "5.43"}),
        "sections": [
            {
                "name": "s1",
                "displayName": "Overview",
                "displayOption": 2,
                "filters": json.dumps(
                    [{"expression": column("Sales", "Segment"), "type": "Categorical"}]
                ),
                "visualContainers": [
                    {
                        "config": json.dumps(config),
                        "filters": json.dumps(
                            [{"expression": column("Sales", "Year"), "type": "Advanced"}]
                        ),
                    },
                    {"config": json.dumps(group_config)},
                ],
            }
        ],
        "filters": json.dumps(
            [{"expression": column("Sales", "Region"), "type": "Advanced"}]
        ),
    }
    return {"report.json": report}


class PbirScanTests(unittest.TestCase):
    def setUp(self) -> None:
        self.usage = scan_definition(
            definition(PBIR, pbir_parts()), table_names=["Sales"]
        )

    def test_counts(self) -> None:
        self.assertEqual(self.usage.report_format, PBIR)
        self.assertEqual(self.usage.pages, 1)
        self.assertEqual(self.usage.visuals, 3)

    def test_pages_and_theme(self) -> None:
        parts = pbir_parts()
        parts["definition/report.json"]["themeCollection"] = {
            "baseTheme": {"name": "Corporate"}
        }
        parts["definition/pages/pages.json"]["pageOrder"] = ["p1", "p2"]
        parts["definition/pages/p2/page.json"] = {
            "displayName": "Arsip",
            "visibility": "HiddenInViewMode",
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        self.assertEqual(usage.theme, "Corporate")
        self.assertEqual(usage.pages, 2)
        pages = {row["page_name"]: row for row in usage.page_rows}
        self.assertFalse(pages["Overview"]["is_hidden"])
        self.assertTrue(pages["Arsip"]["is_hidden"])
        self.assertEqual(pages["Overview"]["visual_count"], 3)

    def test_visual_fields(self) -> None:
        fields = [
            (row.field_kind, row.table, row.field, row.aggregation)
            for row in self.usage.records
            if row.usage_kind == USAGE_FIELD and row.visual_id == "v1"
        ]
        self.assertIn(("Column", "Sales", "Customer", ""), fields)
        self.assertIn(("Measure", "Sales", "Total Sales", ""), fields)
        self.assertIn(("Aggregation", "Sales", "Qty", "Sum"), fields)

    def test_auto_date_hierarchy_uses_base_column(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]
        visual["visual"]["query"]["queryState"]["Values"]["projections"] = [
            {
                "field": {
                    "HierarchyLevel": {
                        "Expression": {
                            "Hierarchy": {
                                "Expression": {
                                    "PropertyVariationSource": {
                                        "Expression": {
                                            "SourceRef": {"Entity": "Sales"}
                                        },
                                        "Name": "Variation",
                                        "Property": "Order Date",
                                    }
                                },
                                "Hierarchy": "Date Hierarchy",
                            }
                        },
                        "Level": "Year",
                    }
                },
                "queryRef": "Sales.Order Date.Variation.Date Hierarchy.Year",
            }
        ]
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        fields = [
            (row.field_kind, row.table, row.field)
            for row in usage.records
            if row.usage_kind == USAGE_FIELD
        ]
        self.assertIn(("Column", "Sales", "Order Date"), fields)

    def test_arithmetic_uses_underlying_field_table(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]
        visual["visual"]["query"]["queryState"]["Values"]["projections"] = [
            {
                "field": {
                    "Arithmetic": {
                        "Left": aggregation("Sales", "Qty"),
                        "Right": {
                            "ScopedEval": {
                                "Expression": aggregation("Sales", "Qty"),
                                "Scope": [{"RoleRef": {"Role": "Columns"}}],
                            }
                        },
                        "Operator": 3,
                    }
                },
                "queryRef": "Divide(Sum(Sales.Qty), ScopedEval(Sum(Sales.Qty), [Role.Columns]))",
            }
        ]
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        fields = [
            (row.field_kind, row.table, row.field)
            for row in usage.records
            if row.usage_kind == USAGE_FIELD
        ]
        self.assertIn(("Arithmetic", "Sales", "Qty"), fields)

    def test_filters_report_page_visual(self) -> None:
        kinds = {row.usage_kind for row in self.usage.records}
        self.assertIn(USAGE_FILTER_REPORT, kinds)
        self.assertIn(USAGE_FILTER_PAGE, kinds)
        self.assertIn(USAGE_FILTER_VISUAL, kinds)
        visual = [
            row for row in self.usage.records if row.usage_kind == USAGE_FILTER_VISUAL
        ][0]
        self.assertEqual((visual.table, visual.field), ("Sales", "Year"))

    def test_sort_and_formatting(self) -> None:
        sorts = [row for row in self.usage.records if row.usage_kind == USAGE_SORT]
        self.assertEqual([(row.field, row.detail) for row in sorts], [("Customer", "Ascending")])
        formats = [row for row in self.usage.records if row.usage_kind == USAGE_FORMAT]
        self.assertEqual([(row.field_kind, row.field) for row in formats], [("Measure", "Highlight")])

    def test_formatting_is_skipped_when_field_already_used_in_visual(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]["visual"]
        visual["objects"] = {
            "labels": [
                {
                    "properties": {
                        "color": {
                            "solid": {"color": {"expr": column("Sales", "Customer")}}
                        },
                        "fill": {
                            "solid": {
                                "color": {"expr": measure("Sales", "Total Sales")}
                            }
                        },
                        "highlight": {
                            "solid": {"color": {"expr": measure("Sales", "Highlight")}}
                        },
                    }
                }
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        formats = sorted(
            row.field for row in usage.records if row.usage_kind == USAGE_FORMAT
        )
        self.assertEqual(formats, ["Highlight"])

    def test_formatting_kept_when_field_is_used_in_other_visual(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v3/visual.json"]["visual"]
        visual["objects"] = {
            "labels": [
                {
                    "properties": {
                        "color": {
                            "solid": {"color": {"expr": column("Sales", "Customer")}}
                        }
                    }
                }
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        formats = sorted(
            (row.field, row.visual_id)
            for row in usage.records
            if row.usage_kind == USAGE_FORMAT
        )
        self.assertIn(("Customer", "v3"), formats)
        self.assertNotIn(("Customer", "v1"), formats)

    def test_formatting_counts_each_property(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]["visual"]
        visual["objects"] = {
            "labels": [
                {
                    "properties": {
                        "lineColor": {
                            "solid": {
                                "color": {"expr": measure("Sales", "Highlight")}
                            }
                        },
                        "fillColor": {
                            "solid": {
                                "color": {"expr": measure("Sales", "Highlight")}
                            }
                        },
                    }
                }
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        formats = [
            row
            for row in usage.records
            if row.usage_kind == USAGE_FORMAT and row.field == "Highlight"
        ]
        self.assertEqual(len(formats), 2)
        self.assertEqual(
            {row.detail for row in formats},
            {"labels > lineColor > color", "labels > fillColor > color"},
        )

    def test_filter_v2_without_field_is_read_from_where(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]
        visual["filterConfig"] = {
            "filters": [
                {
                    "type": "Categorical",
                    "filter": {
                        "From": [{"Name": "s", "Entity": "Sales"}],
                        "Where": [
                            {
                                "Condition": {
                                    "In": {
                                        "Expressions": [
                                            {
                                                "Column": {
                                                    "Expression": {
                                                        "SourceRef": {"Source": "s"}
                                                    },
                                                    "Property": "Customer",
                                                }
                                            }
                                        ],
                                        "Values": [["A"]],
                                    }
                                }
                            }
                        ],
                    },
                }
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        filters = [
            row
            for row in usage.records
            if row.usage_kind == USAGE_FILTER_VISUAL
        ]
        self.assertIn(("Sales", "Customer"), {(r.table, r.field) for r in filters})

    def test_filter_objects_on_one_visual_are_counted_separately(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]
        visual["filterConfig"] = {
            "filters": [
                {
                    "name": "Filter1",
                    "field": column("Sales", "Customer"),
                    "type": "Categorical",
                },
                {
                    "name": "Filter2",
                    "field": column("Sales", "Customer"),
                    "type": "Categorical",
                },
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])
        rows = [
            row
            for row in usage.records
            if row.usage_kind == USAGE_FILTER_VISUAL
            and row.field == "Customer"
        ]
        self.assertEqual(len(rows), 2)

    def test_filter_with_same_name_is_not_double_counted(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]
        visual["filterConfig"] = {
            "filters": [
                {
                    "name": "Filter1",
                    "field": column("Sales", "Customer"),
                    "type": "Categorical",
                },
                {
                    "name": "Filter1",
                    "field": column("Sales", "Customer"),
                    "type": "Categorical",
                },
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])
        rows = [
            row
            for row in usage.records
            if row.usage_kind == USAGE_FILTER_VISUAL
            and row.field == "Customer"
        ]
        self.assertEqual(len(rows), 1)

    def test_field_parameters_are_counted_as_visual_usage(self) -> None:
        parts = pbir_parts()
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]["visual"]
        visual["query"]["queryState"]["Values"]["fieldParameters"] = [
            {
                "parameterExpr": column("Sales", "Segment"),
                "index": 0,
                "length": 1,
            }
        ]
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])

        records = [
            row
            for row in usage.records
            if row.field == "Segment" and row.detail == "field parameter"
        ]
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0].usage_kind, USAGE_FIELD)

    def test_hidden_group_inheritance(self) -> None:
        slicer = [
            row
            for row in self.usage.records
            if row.usage_kind == USAGE_FIELD and row.visual_id == "v2"
        ]
        self.assertEqual(len(slicer), 1)
        self.assertTrue(slicer[0].is_hidden)

    def test_visual_calculation_references_model_column(self) -> None:
        calculations = [
            row for row in self.usage.records if row.usage_kind == USAGE_CALCULATION
        ]
        self.assertEqual(
            [(row.table, row.field, row.detail) for row in calculations],
            [("Sales", "Qty", "Running Qty")],
        )

    def test_title_falls_back_to_type(self) -> None:
        slicer = [
            row
            for row in self.usage.records
            if row.usage_kind == USAGE_FIELD and row.visual_id == "v2"
        ][0]
        self.assertTrue(slicer.visual_title.startswith("(untitled) slicer"))

    def test_report_level_measures_and_extension_usage(self) -> None:
        parts = pbir_parts()
        parts["definition/reportExtensions.json"] = {
            "name": "extension",
            "entities": [
                {
                    "name": "Data Revenue",
                    "measures": [
                        {
                            "name": "Testing1",
                            "dataType": "Double",
                            "expression": "COUNTROWS('Data Revenue')",
                        },
                        {
                            "name": "Testing2",
                            "dataType": "Double",
                            "expression": "SUM('Data Revenue'[Amount])",
                            "formatString": "General Number",
                            "displayFolder": "QA",
                            "description": "Report measure",
                            "hidden": True,
                        },
                    ],
                }
            ],
        }
        visual = parts["definition/pages/p1/visuals/v1/visual.json"]
        visual["visual"]["query"]["queryState"]["Values"]["projections"] = [
            {
                "field": {
                    "Measure": {
                        "Expression": {
                            "SourceRef": {
                                "Entity": "Data Revenue",
                                "Schema": "extension",
                            }
                        },
                        "Property": "Testing2",
                    }
                },
                "queryRef": "Data Revenue.Testing2",
            }
        ]
        usage = scan_definition(definition(PBIR, parts))

        self.assertEqual(
            [item.name for item in usage.report_measures],
            ["Testing1", "Testing2"],
        )
        second = usage.report_measures[1]
        self.assertEqual(second.entity, "Data Revenue")
        self.assertEqual(second.data_type, "Double")
        self.assertEqual(second.format_string, "General Number")
        self.assertEqual(second.display_folder, "QA")
        self.assertEqual(second.description, "Report measure")
        self.assertTrue(second.is_hidden)
        records = [row for row in usage.records if row.field == "Testing2"]
        self.assertTrue(records)
        self.assertTrue(all(row.is_report_measure for row in records))
        self.assertFalse(
            any(
                row.is_report_measure
                for row in usage.records
                if row.field == "Total Sales"
            )
        )


    def test_custom_visuals_from_report_and_package(self) -> None:
        parts = pbir_parts()
        report = parts["definition/report.json"]
        report["publicCustomVisuals"] = [
            "PowerSlicerA96234ADB8D143D1837FEC426BB34781",
            "SankeyDiagramforPowerBICertifiedbyChartExpo116316f40989457aa791c76496d0e3c6",
        ]
        report["organizationCustomVisuals"] = [
            {
                "name": "orgVisualGuid",
                "path": "OrganizationalCustomVisuals/orgVisualGuid",
                "disabled": True,
            }
        ]
        parts["StaticResources/RegisteredResources/private.pbiviz.json"] = {
            "visual": {
                "guid": "privateGuid",
                "name": "privateVisual",
                "displayName": "Private Card",
                "version": "1.0.0.0",
            },
            "author": {
                "name": "Contoso",
                "email": "support@contoso.com",
            },
        }

        usage = scan_definition(definition(PBIR, parts))
        visuals = {item["guid"]: item for item in usage.custom_visuals}

        power_slicer = visuals["PowerSlicerA96234ADB8D143D1837FEC426BB34781"]
        self.assertEqual(power_slicer["name"], "Filter by Powerviz")
        self.assertEqual(power_slicer["publisher"], "TRUVIZ INC")
        self.assertTrue(power_slicer["certified"])
        self.assertEqual(power_slicer["source"], "AppSource")

        sankey = visuals[
            "SankeyDiagramforPowerBICertifiedbyChartExpo116316f40989457aa791c76496d0e3c6"
        ]
        self.assertEqual(sankey["name"], "Sankey Diagram by ChartExpo")
        self.assertTrue(sankey["certified"])

        organizational = visuals["orgVisualGuid"]
        self.assertEqual(organizational["source"], "Organizational")
        self.assertTrue(organizational["disabled"])
        self.assertEqual(
            organizational["path"],
            "OrganizationalCustomVisuals/orgVisualGuid",
        )

        private = visuals["privateGuid"]
        self.assertEqual(private["source"], "Private")
        self.assertEqual(private["name"], "Private Card")
        self.assertEqual(private["visual_name"], "privateVisual")
        self.assertEqual(private["publisher"], "Contoso")
        self.assertEqual(private["publisher_email"], "support@contoso.com")
        self.assertEqual(private["version"], "1.0.0.0")


class LegacyScanTests(unittest.TestCase):
    def setUp(self) -> None:
        self.usage = scan_definition(
            definition(PBIR_LEGACY, legacy_parts()), table_names=["Sales"]
        )

    def test_counts(self) -> None:
        self.assertEqual(self.usage.report_format, PBIR_LEGACY)
        self.assertEqual(self.usage.pages, 1)
        self.assertEqual(self.usage.visuals, 1)

    def test_resolves_select_to_model_fields(self) -> None:
        fields = [
            (row.field_kind, row.table, row.field, row.aggregation)
            for row in self.usage.records
            if row.usage_kind == USAGE_FIELD
        ]
        self.assertIn(("Column", "Sales", "Customer", ""), fields)
        self.assertIn(("Measure", "Sales", "Total Sales", ""), fields)
        self.assertIn(("Aggregation", "Sales", "Qty", "Sum"), fields)

    def test_groups_are_not_counted_as_visuals(self) -> None:
        self.assertFalse(
            any(row.visual_id == "g1" for row in self.usage.records)
        )

    def test_report_and_container_filters(self) -> None:
        report_filter = [
            row for row in self.usage.records if row.usage_kind == USAGE_FILTER_REPORT
        ]
        visual_filter = [
            row for row in self.usage.records if row.usage_kind == USAGE_FILTER_VISUAL
        ]
        page_filter = [
            row for row in self.usage.records if row.usage_kind == USAGE_FILTER_PAGE
        ]
        self.assertEqual([row.field for row in report_filter], ["Region"])
        self.assertEqual([row.field for row in page_filter], ["Segment"])
        self.assertEqual([row.field for row in visual_filter], ["Year"])

    def test_sort_and_formatting(self) -> None:
        sorts = [row for row in self.usage.records if row.usage_kind == USAGE_SORT]
        self.assertEqual([(row.field, row.detail) for row in sorts], [("Customer", "Ascending")])
        formats = [row for row in self.usage.records if row.usage_kind == USAGE_FORMAT]
        self.assertEqual([(row.field_kind, row.field) for row in formats], [("Measure", "Highlight")])

    def test_query_where_resolves_alias(self) -> None:
        query_filters = [
            row for row in self.usage.records if row.usage_kind == USAGE_QUERY_FILTER
        ]
        self.assertEqual(
            [(row.table, row.field, row.detail) for row in query_filters],
            [("Sales", "Channel", "query Where")],
        )


class ParityTests(unittest.TestCase):
    def test_core_usage_matches_between_formats(self) -> None:
        core_kinds = {
            USAGE_FIELD,
            USAGE_FILTER_REPORT,
            USAGE_FILTER_PAGE,
            USAGE_FILTER_VISUAL,
            USAGE_SORT,
            USAGE_FORMAT,
        }

        def rows(definition_part: ReportDefinition) -> set[tuple]:
            usage = scan_definition(definition_part, table_names=["Sales"])
            return {
                (
                    row.usage_kind,
                    row.field_kind,
                    row.table,
                    row.field,
                    row.aggregation,
                )
                for row in usage.records
                if row.usage_kind in core_kinds
            }

        pbir_rows = rows(definition(PBIR, pbir_parts()))
        legacy_rows = rows(definition(PBIR_LEGACY, legacy_parts()))
        # Objek yang sengaja berbeda: PBIR punya group/slicer & visual
        # calculation, legacy tidak. Sisa pemakaian inti harus identik.
        expected = {
            (USAGE_FIELD, "Column", "Sales", "Customer", ""),
            (USAGE_FIELD, "Measure", "Sales", "Total Sales", ""),
            (USAGE_FIELD, "Aggregation", "Sales", "Qty", "Sum"),
            (USAGE_FILTER_REPORT, "Column", "Sales", "Region", ""),
            (USAGE_FILTER_PAGE, "Column", "Sales", "Segment", ""),
            (USAGE_FILTER_VISUAL, "Column", "Sales", "Year", ""),
            (USAGE_SORT, "Column", "Sales", "Customer", ""),
            (USAGE_FORMAT, "Measure", "Sales", "Highlight", ""),
        }
        self.assertTrue(expected.issubset(pbir_rows))
        self.assertTrue(expected.issubset(legacy_rows))


class LegacyEdgeCaseTests(unittest.TestCase):
    def test_visual_calculation_select_is_not_unresolved(self) -> None:
        config = {
            "name": "v1",
            "singleVisual": {
                "visualType": "tableEx",
                "projections": {
                    "Values": [
                        {"queryRef": "Sales.Customer"},
                        {"queryRef": "select"},
                    ]
                },
                "prototypeQuery": {
                    "From": [{"Name": "s", "Entity": "Sales", "Type": 0}],
                    "Select": [
                        {
                            "Column": column("Sales", "Customer")["Column"],
                            "Name": "Sales.Customer",
                        },
                        {
                            "NativeVisualCalculation": {
                                "Name": "Running Qty",
                                "Expression": "SUMX ( Sales, Sales[Qty] )",
                            },
                            "Name": "select",
                        },
                    ],
                },
            },
        }
        report = {
            "sections": [
                {
                    "name": "s1",
                    "displayName": "Page 1",
                    "visualContainers": [{"config": json.dumps(config)}],
                }
            ]
        }

        usage = scan_definition(
            definition(PBIR_LEGACY, {"report.json": report}),
            table_names=["Sales"],
        )

        self.assertEqual(usage.unresolved, [])
        calculations = [
            (row.table, row.field) for row in usage.records
            if row.usage_kind == USAGE_CALCULATION
        ]
        self.assertEqual(calculations, [("Sales", "Qty")])

    def test_query_ref_with_parentheses_is_not_treated_as_function(self) -> None:
        config = {
            "name": "v1",
            "singleVisual": {
                "visualType": "tableEx",
                "projections": {
                    "Values": [{"queryRef": "Sales.Total Unit (STNK Date)"}]
                },
                "prototypeQuery": {
                    "From": [{"Name": "s", "Entity": "Sales", "Type": 0}],
                    "Select": [],
                },
            },
        }
        report = {
            "sections": [
                {
                    "name": "s1",
                    "displayName": "Page 1",
                    "visualContainers": [{"config": json.dumps(config)}],
                }
            ]
        }

        usage = scan_definition(
            definition(PBIR_LEGACY, {"report.json": report}),
            table_names=["Sales"],
        )

        self.assertEqual(usage.unresolved, [])
        fields = [
            (row.table, row.field, row.field_kind) for row in usage.records
            if row.usage_kind == USAGE_FIELD
        ]
        self.assertEqual(
            fields, [("Sales", "Total Unit (STNK Date)", "Field")]
        )


    def test_bookmark_scope_rows(self) -> None:
        parts = pbir_parts()
        parts["definition/bookmarks/bookmarks.json"] = {
            "items": [{"name": "Bookmark1"}]
        }
        parts["definition/bookmarks/Bookmark1.bookmark.json"] = {
            "name": "Bookmark1",
            "displayName": "Bookmark 1",
            "options": {"targetVisualNames": []},
            "explorationState": {
                "activeSection": "p1",
                "sections": {"p1": {"visualContainers": {"v1": {}}}},
            },
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])
        rows = [
            (row.table, row.field)
            for row in usage.records
            if row.usage_kind == USAGE_BOOKMARK
        ]
        self.assertEqual(
            rows,
            [
                ("All visuals", "True"),
                ("Current page", "True"),
                ("Data", "True"),
                ("Display", "True"),
                ("Selected visuals", "False"),
            ],
        )
        affected = [
            (row.visual_id, row.page_id, row.visual_type)
            for row in usage.records
            if row.usage_kind == "bookmark-visual"
        ]
        self.assertEqual(affected, [("v1", "p1", "tableEx")])
        pages = [
            (row.page_id, row.page_name)
            for row in usage.records
            if row.usage_kind == "bookmark-page"
        ]
        self.assertEqual(pages, [("p1", "Overview")])

    def test_filter_without_fields_is_kept(self) -> None:
        parts = pbir_parts()
        parts["definition/pages/p1/visuals/v1/visual.json"]["filterConfig"] = {
            "filters": [
                {
                    "name": "FilterCross",
                    "type": "Exclude",
                    "filter": {
                        "Version": 2,
                        "From": [
                            {"Name": "s", "Entity": "Sales", "Type": 0},
                            {"Name": "p", "Entity": "Product", "Type": 0},
                        ],
                        "Where": [],
                    },
                }
            ]
        }
        usage = scan_definition(definition(PBIR, parts), table_names=["Sales"])
        rows = [
            row
            for row in usage.records
            if row.usage_kind == USAGE_FILTER_VISUAL
        ]
        self.assertEqual(
            [(row.field, row.detail) for row in rows],
            [("", "Exclude \u00b7 FilterCross")],
        )


class UnsupportedFormatTests(unittest.TestCase):
    def test_unknown_format_reports_reason(self) -> None:
        usage = scan_definition(ReportDefinition(report_format="unknown", parts=()))

        self.assertEqual(usage.records, [])
        self.assertTrue(any("Unknown" in line for line in usage.unresolved))


if __name__ == "__main__":
    unittest.main()
