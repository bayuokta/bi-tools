"""Uji normalisasi PBIR-Legacy menjadi folder PBIR (tanpa jaringan)."""

from __future__ import annotations

import json
import tempfile
import unittest
import zipfile
from pathlib import Path

import pandas as pd

from core.legacy_report import (
    decode_legacy_report,
    normalize_legacy_report,
    write_legacy_definition,
)
from core.metadata_common import scan_report_usage
from core.pbix import detect_pbix_source, extract_pbix_definition
from core.report import run_report


def _position(x: float, y: float, width: float, height: float) -> dict:
    return {"x": x, "y": y, "z": 1, "width": width, "height": height}


def _visual(
    name: str,
    visual_type: str,
    *,
    position: dict,
    parent: str = "",
    group: dict | None = None,
    projections: dict | None = None,
    select: list | None = None,
    order_by: list | None = None,
    objects: dict | None = None,
    vc_objects: dict | None = None,
    filters: list | None = None,
    sync: dict | None = None,
) -> dict:
    config: dict = {
        "name": name,
        "layouts": [{"id": 0, "position": position}],
    }
    if parent:
        config["parentGroupName"] = parent
    if group is not None:
        config["singleVisualGroup"] = group
    else:
        visual: dict = {"visualType": visual_type}
        if projections:
            visual["projections"] = projections
        if select:
            visual["prototypeQuery"] = {
                "From": [{"Name": "s", "Entity": "Sales", "Type": 0}],
                "Select": select,
                "Version": 2,
            }
            if order_by:
                visual["prototypeQuery"]["OrderBy"] = order_by
        if objects:
            visual["objects"] = objects
        if vc_objects:
            visual["vcObjects"] = vc_objects
        config["singleVisual"] = visual
    if sync:
        config["syncGroup"] = sync
    return {
        "config": json.dumps(config),
        "filters": json.dumps(filters or []),
        "x": position["x"],
        "y": position["y"],
        "z": position["z"],
        "width": position["width"],
        "height": position["height"],
    }


def legacy_report() -> dict:
    column = {
        "Column": {
            "Expression": {"SourceRef": {"Source": "s"}},
            "Property": "Customer",
        }
    }
    measure = {
        "Measure": {
            "Expression": {"SourceRef": {"Source": "s"}},
            "Property": "Total Sales",
        }
    }
    aggregation = {
        "Aggregation": {
            "Expression": {
                "Column": {
                    "Expression": {"SourceRef": {"Source": "s"}},
                    "Property": "Qty",
                }
            },
            "Function": 0,
        }
    }
    title = {
        "title": [
            {
                "properties": {
                    "text": {
                        "expr": {"Literal": {"Value": "'Customer list'"}}
                    }
                }
            }
        ]
    }
    visual_filters = [
        {
            "name": "Filter1",
            "expression": {
                "Column": {
                    "Expression": {"SourceRef": {"Source": "s"}},
                    "Property": "Channel",
                }
            },
            "type": "Advanced",
            "values": [{"Literal": {"Value": "'Online'"}}],
            "howCreated": 0,
        }
    ]
    report_filters = [
        {
            "name": "ReportFilter",
            "expression": {
                "Column": {
                    "Expression": {"SourceRef": {"Entity": "Sales"}},
                    "Property": "Region",
                }
            },
            "type": "Categorical",
            "values": [{"Literal": {"Value": "'EU'"}}],
            "howCreated": 1,
        }
    ]
    page_filters = [
        {
            "name": "PageFilter",
            "expression": {
                "Column": {
                    "Expression": {"SourceRef": {"Entity": "Sales"}},
                    "Property": "Year",
                }
            },
            "type": "Categorical",
            "values": [{"Literal": {"Value": "2026"}}],
        }
    ]

    return {
        "config": json.dumps(
            {
                "version": "5.51",
                "activeSectionIndex": 1,
                "themeCollection": {
                    "baseTheme": {"name": "CY24SU02", "version": "5.51"}
                },
                "bookmarks": [
                    {
                        "name": "Bookmark1",
                        "displayName": "Open",
                        "explorationState": {
                            "activeSection": "p1",
                            "sections": {
                                "p1": {
                                    "visualContainers": {
                                        "v1": {
                                            "singleVisual": {
                                                "display": {"mode": "hidden"}
                                            }
                                        }
                                    }
                                }
                            },
                        },
                        "options": {
                            "targetVisualNames": ["v1"],
                            "suppressData": True,
                        },
                    }
                ],
            }
        ),
        "sections": [
            {
                "name": "p1",
                "displayName": "Overview",
                "displayOption": 1,
                "width": 1280,
                "height": 720,
                "config": json.dumps(
                    {
                        "relationships": [
                            {"source": "s1", "target": "v1", "type": 3}
                        ]
                    }
                ),
                "filters": json.dumps(page_filters),
                "visualContainers": [
                    _visual(
                        "g1",
                        "",
                        position=_position(10, 10, 600, 300),
                        group={"displayName": "Filter Pane", "groupMode": 0},
                    ),
                    _visual(
                        "v1",
                        "tableEx",
                        position=_position(20, 30, 500, 200),
                        parent="g1",
                        projections={
                            "Values": [
                                {"queryRef": "Sales.Customer"},
                                {"queryRef": "Sales.Total Sales"},
                                {"queryRef": "Sum(Sales.Qty)"},
                            ]
                        },
                        select=[
                            {**column, "Name": "Sales.Customer"},
                            {**measure, "Name": "Sales.Total Sales"},
                            {**aggregation, "Name": "Sum(Sales.Qty)"},
                        ],
                        order_by=[
                            {
                                "Direction": 2,
                                "Expression": {
                                    "Column": {
                                        "Expression": {"SourceRef": {"Source": "s"}},
                                        "Property": "Customer",
                                    }
                                },
                            }
                        ],
                        vc_objects=title,
                        filters=visual_filters,
                    ),
                    _visual(
                        "s1",
                        "slicer",
                        position=_position(650, 10, 300, 80),
                        projections={"Values": [{"queryRef": "Sales.Customer"}]},
                        select=[{**column, "Name": "Sales.Customer"}],
                        objects={
                            "data": [
                                {
                                    "properties": {
                                        "mode": {
                                            "expr": {
                                                "Literal": {"Value": "'Dropdown'"}
                                            }
                                        }
                                    }
                                }
                            ]
                        },
                        sync={
                            "name": "SyncGroup1",
                            "fieldChanges": True,
                            "filterChanges": True,
                        },
                    ),
                ],
            },
            {
                "name": "p2",
                "displayName": "Hidden page",
                "displayOption": 2,
                "visibility": 1,
                "width": 1280,
                "height": 720,
                "config": "{}",
                "filters": "[]",
                "visualContainers": [],
            },
        ],
        "filters": json.dumps(report_filters),
    }


class LegacyNormalizeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.files = normalize_legacy_report(legacy_report())

    def test_pages_and_report_meta(self) -> None:
        pages = self.files["definition/pages/pages.json"]
        self.assertEqual(pages["pageOrder"], ["p1", "p2"])
        self.assertEqual(pages["activePageName"], "p2")
        page = self.files["definition/pages/p2/page.json"]
        self.assertEqual(page["visibility"], "HiddenInViewMode")
        self.assertEqual(page["displayOption"], "FitToWidth")
        meta = self.files["definition/report.json"]
        self.assertEqual(
            meta["themeCollection"]["baseTheme"]["name"], "CY24SU02"
        )
        self.assertEqual(len(meta["filterConfig"]["filters"]), 1)
        self.assertEqual(
            meta["filterConfig"]["filters"][0]["field"]["Column"]["Property"],
            "Region",
        )

    def test_page_interactions_and_filters(self) -> None:
        page = self.files["definition/pages/p1/page.json"]
        self.assertEqual(
            page["visualInteractions"],
            [{"source": "s1", "target": "v1", "type": "NoFilter"}],
        )
        filters = page["filterConfig"]["filters"]
        self.assertEqual(filters[0]["field"]["Column"]["Property"], "Year")
        self.assertNotIn("howCreated", filters[0])

    def test_visual_fields_sort_and_group(self) -> None:
        visual = self.files[
            "definition/pages/p1/visuals/v1/visual.json"
        ]
        self.assertEqual(visual["parentGroupName"], "g1")
        self.assertEqual(visual["position"]["x"], 20)
        query = visual["visual"]["query"]
        projections = query["queryState"]["Values"]["projections"]
        self.assertEqual(len(projections), 3)
        self.assertEqual(
            projections[0]["field"]["Column"]["Expression"]["SourceRef"][
                "Entity"
            ],
            "Sales",
        )
        self.assertEqual(
            projections[2]["field"]["Aggregation"]["Function"], 0
        )
        self.assertEqual(
            query["sortDefinition"]["sort"][0]["direction"], "Descending"
        )
        self.assertEqual(
            visual["visual"]["visualContainerObjects"]["title"][0][
                "properties"
            ]["text"]["expr"]["Literal"]["Value"],
            "'Customer list'",
        )
        filters = visual["filterConfig"]["filters"]
        self.assertEqual(filters[0]["field"]["Column"]["Property"], "Channel")
        self.assertEqual(filters[0]["howCreated"], "User")
        self.assertEqual(
            filters[0]["filter"], [{"Literal": {"Value": "'Online'"}}]
        )

    def test_group_and_sync_slicer(self) -> None:
        group = self.files["definition/pages/p1/visuals/g1/visual.json"]
        self.assertEqual(group["visualGroup"]["displayName"], "Filter Pane")
        self.assertEqual(group["visualGroup"]["groupMode"], "ScaleMode")
        slicer = self.files["definition/pages/p1/visuals/s1/visual.json"]
        self.assertEqual(
            slicer["visual"]["syncGroup"],
            {
                "groupName": "SyncGroup1",
                "fieldChanges": True,
                "filterChanges": True,
            },
        )

    def test_bookmarks(self) -> None:
        meta = self.files["definition/bookmarks/bookmarks.json"]
        self.assertEqual(meta["items"][0]["name"], "Bookmark1")
        bookmark = self.files[
            "definition/bookmarks/Bookmark1.bookmark.json"
        ]
        self.assertEqual(bookmark["displayName"], "Open")
        self.assertTrue(bookmark["options"]["suppressData"])


class LegacyWorkbookTests(unittest.TestCase):
    def test_run_report_from_normalized_definition(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = write_legacy_definition(legacy_report(), Path(tmp))
            output = Path(tmp) / "Report_Metadata.xlsx"
            result = run_report(
                root,
                "legacy test",
                {},
                [],
                "none",
                output,
                report_kind="Power BI Service",
                log=lambda _message: None,
            )
            self.assertEqual(result["pages"], 2)
            self.assertEqual(result["visuals"], 2)
            with pd.ExcelFile(output) as book:
                pages = pd.read_excel(book, sheet_name="01_Pages")
                fields = pd.read_excel(book, sheet_name="04_Visual_Fields")
                visuals = pd.read_excel(book, sheet_name="08_Visual_Summary")
                filters = pd.read_excel(book, sheet_name="07_Filters")
                sync = pd.read_excel(book, sheet_name="06_Sync_Slicers")
                bookmarks = pd.read_excel(book, sheet_name="02_Bookmarks")
                interactions = pd.read_excel(book, sheet_name="03_Interactions")
            self.assertEqual(pages["page_name"].tolist(), ["Overview", "Hidden page"])
            self.assertEqual(bool(pages.loc[1, "is_hidden"]), True)
            self.assertEqual(len(fields), 4)
            self.assertEqual(
                fields["aggregation"].fillna("").tolist(),
                ["", "", "", "Sum"],
            )
            self.assertEqual(
                visuals["visual_name"].tolist(),
                ["(untitled) slicer s1", "Customer list"],
            )
            self.assertGreaterEqual(len(filters), 3)
            self.assertEqual(sync.iloc[0]["sync_group"], "SyncGroup1")
            self.assertEqual(bookmarks.iloc[0]["status"], "OK")
            self.assertEqual(interactions.iloc[0]["interaction_type"], "NoFilter")

    def test_scan_report_usage_from_normalized_definition(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = write_legacy_definition(legacy_report(), Path(tmp))
            measures, columns = scan_report_usage(root)
            self.assertIn("Total Sales", measures)
            self.assertIn(("Sales", "Customer"), columns)
            self.assertIn(("Sales", "Qty"), columns)
            self.assertEqual(
                sorted(columns[("Sales", "Qty")]["aggregations"]), ["Sum"]
            )


class LegacyPbixTests(unittest.TestCase):
    def test_detect_and_extract_layout(self) -> None:
        report = legacy_report()
        with tempfile.TemporaryDirectory() as tmp:
            pbix = Path(tmp) / "legacy.pbix"
            with zipfile.ZipFile(pbix, "w") as archive:
                archive.writestr("DataModel", b"")
                archive.writestr(
                    "Report/Layout",
                    json.dumps(report).encode("utf-16-le"),
                )
            info = detect_pbix_source(pbix)
            self.assertTrue(info.has_legacy_report)
            self.assertTrue(info.has_report)
            self.assertEqual(info.report_format, "PBIR-Legacy")
            definition = extract_pbix_definition(pbix, Path(tmp) / "work")
            self.assertEqual(definition, Path(tmp) / "work" / "Report" / "definition")
            self.assertTrue((definition / "pages" / "pages.json").exists())

    def test_decode_utf16_layout(self) -> None:
        raw = json.dumps(legacy_report()).encode("utf-16-le")
        report = decode_legacy_report(raw)
        self.assertEqual(len(report["sections"]), 2)


if __name__ == "__main__":
    unittest.main()
