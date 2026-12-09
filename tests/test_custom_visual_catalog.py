"""Uji katalog custom visual AppSource (tanpa network)."""

from __future__ import annotations

import unittest

from core.custom_visual_catalog import load_catalog, lookup


class CustomVisualCatalogTests(unittest.TestCase):
    def test_catalog_loads(self) -> None:
        catalog = load_catalog()
        self.assertGreater(len(catalog), 1000)
        self.assertTrue(all(entry.guid for entry in catalog.values()))

    def test_lookup_by_guid_and_name(self) -> None:
        guid = "PowerSlicerA96234ADB8D143D1837FEC426BB34781"
        entry = lookup(guid)
        self.assertIsNotNone(entry)
        self.assertEqual(entry.name, "Filter by Powerviz")
        self.assertEqual(entry.publisher, "TRUVIZ INC")
        self.assertTrue(entry.certified)
        self.assertIn("appsource.microsoft.com", entry.url)

        by_name = lookup("Filter by Powerviz")
        self.assertIsNotNone(by_name)
        self.assertEqual(by_name.guid, guid)

    def test_unknown_visual(self) -> None:
        self.assertIsNone(lookup("not-a-real-visual-guid"))
        self.assertIsNone(lookup(""))
