"""Uji tampilan timestamp: UTC dikonversi ke waktu lokal, naive dibiarkan."""

from __future__ import annotations

import unittest
from zoneinfo import ZoneInfo

from server.presenters.formatting import format_local, format_time, parse_timestamp

JAKARTA = ZoneInfo("Asia/Jakarta")


class FormatTimeTests(unittest.TestCase):
    def test_utc_is_converted_to_requested_zone(self) -> None:
        self.assertEqual(
            format_local("2026-11-27T06:48:26+00:00", tz=JAKARTA),
            "2026-11-27 13:48",
        )

    def test_z_suffix_and_milliseconds_are_supported(self) -> None:
        self.assertEqual(
            format_local("2026-11-29T06:15:49.000Z", tz=JAKARTA),
            "2026-11-29 13:15",
        )

    def test_naive_timestamp_is_left_unchanged(self) -> None:
        self.assertEqual(
            format_local("2026-11-27 10:00:00", tz=JAKARTA),
            "2026-11-27 10:00",
        )

    def test_empty_and_invalid_values(self) -> None:
        self.assertEqual(format_time(""), "")
        self.assertEqual(format_time("not-a-date"), "not-a-date")
        self.assertIsNone(parse_timestamp("  "))
        self.assertIsNone(parse_timestamp("2026-13-40"))

    def test_format_time_uses_machine_local_zone(self) -> None:
        value = "2026-11-27T06:48:26+00:00"
        self.assertEqual(format_time(value), format_local(value))

    def test_custom_format(self) -> None:
        self.assertEqual(
            format_local("2026-11-27T06:48:26Z", "%d/%m/%Y", tz=JAKARTA),
            "27/11/2026",
        )


if __name__ == "__main__":
    unittest.main()
