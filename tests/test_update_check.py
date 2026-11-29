"""Uji pemeriksaan pembaruan GitHub tanpa network."""

from __future__ import annotations

import unittest
from datetime import datetime, timezone
from typing import Any

from core.update_check import LATEST_RELEASE_PATH, check_for_update


class FakeTransport:
    def __init__(self, data: Any = None, error: Exception | None = None):
        self.data = data
        self.error = error
        self.paths: list[str] = []
        self.closed = False

    def json(self, method: str, path: str, **kwargs: Any) -> Any:
        self.paths.append(path)
        if self.error is not None:
            raise self.error
        return self.data

    def close(self) -> None:
        self.closed = True


class UpdateCheckTests(unittest.TestCase):
    def release(self, tag: str, *, draft: bool = False, prerelease: bool = False) -> dict:
        return {
            "tag_name": tag,
            "html_url": f"https://github.com/bayuokta/bi-tools/releases/tag/{tag}",
            "published_at": "2026-11-29T00:00:00Z",
            "body": "Release notes",
            "draft": draft,
            "prerelease": prerelease,
        }

    def test_newer_release_is_available(self) -> None:
        transport = FakeTransport(self.release("v0.10.0"))
        info = check_for_update(
            "0.9.0",
            transport=transport,
            now=datetime(2026, 11, 29, tzinfo=timezone.utc),
        )
        self.assertTrue(info.available)
        self.assertEqual(info.latest, "0.10.0")
        self.assertIn("v0.10.0", info.url)
        self.assertEqual(info.notes, "Release notes")
        self.assertEqual(info.checked_at, "2026-11-29T00:00:00+00:00")
        self.assertIn(LATEST_RELEASE_PATH, transport.paths)

    def test_same_or_older_release_is_not_available(self) -> None:
        for tag in ("v0.9.0", "v0.8.0"):
            info = check_for_update("0.9.0", transport=FakeTransport(self.release(tag)))
            self.assertFalse(info.available)

    def test_draft_and_prerelease_are_ignored(self) -> None:
        for kwargs in ({"draft": True}, {"prerelease": True}):
            info = check_for_update(
                "0.9.0",
                transport=FakeTransport(self.release("v0.10.0", **kwargs)),
            )
            self.assertFalse(info.available)
            self.assertEqual(info.error, "")

    def test_network_error_is_returned_as_status(self) -> None:
        info = check_for_update(
            "0.9.0", transport=FakeTransport(error=RuntimeError("offline"))
        )
        self.assertFalse(info.available)
        self.assertIn("offline", info.error)

    def test_invalid_release_is_reported(self) -> None:
        info = check_for_update("0.9.0", transport=FakeTransport({"tag_name": "bad"}))
        self.assertFalse(info.available)
        self.assertIn("could not be compared", info.error)


if __name__ == "__main__":
    unittest.main()
