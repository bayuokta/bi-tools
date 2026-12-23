"""Uji cache snapshot bersama: salin otomatis, status, dan kegagalan aman."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from core.lineage_service import database_summary
from core.lineage_store import connect, initialize
from core.snapshot import (
    checksum_path,
    publish_snapshot,
    snapshot_changed,
)
from server.shared_db import (
    active_database_path,
    download_snapshot,
    ensure_local_snapshot,
    local_snapshot_path,
    snapshot_status,
)
from server.settings_store import SettingsStore


def publish(target: Path, *, extra: dict[str, str] | None = None) -> dict:
    """Buat snapshot valid (skema lineage + meta + checksum) di ``target``."""
    target.parent.mkdir(parents=True, exist_ok=True)
    source = target.parent / "publish-source.db"
    conn = connect(source)
    initialize(conn)
    conn.close()
    return publish_snapshot(source, target, extra_meta=extra)


class SharedDatabaseTests(unittest.TestCase):
    def setUp(self) -> None:
        self._folder = tempfile.TemporaryDirectory()
        self.folder = Path(self._folder.name)
        self.source = self.folder / "sync" / "bi_tools_snapshot.db"
        self.local = self.folder / "data" / "shared" / "bi_tools.db"
        self.store = SettingsStore(self.folder / "settings.json")
        self.store.set_shared_db_source(str(self.source))
        self.store.set_shared_db_local(str(self.local))
        publish(self.source)

    def tearDown(self) -> None:
        self._folder.cleanup()

    def test_ensure_copies_missing_local_copy(self) -> None:
        self.assertFalse(self.local.exists())

        result = ensure_local_snapshot(self.store)

        self.assertTrue(result["updated"], result)
        self.assertTrue(self.local.exists())
        self.assertTrue(database_summary(self.local).readable)
        status = snapshot_status(self.store)
        self.assertTrue(status["exists"])
        self.assertTrue(status["auto"])
        self.assertFalse(status["stale"])
        self.assertEqual(status["error"], "")
        self.assertTrue(status["generated_at"])

    def test_ensure_skips_unchanged_source(self) -> None:
        ensure_local_snapshot(self.store)

        result = ensure_local_snapshot(self.store)

        self.assertFalse(result["updated"])
        self.assertEqual(result["reason"], "current")

    def test_ensure_copies_when_source_changes(self) -> None:
        ensure_local_snapshot(self.store)
        publish(self.source, extra={"revision": "2"})

        result = ensure_local_snapshot(self.store)

        self.assertTrue(result["updated"], result)
        self.assertTrue(checksum_path(self.local).exists())

    def test_snapshot_changed_uses_checksum_sidecar(self) -> None:
        first = self.folder / "a.db"
        second = self.folder / "b.db"
        first.write_bytes(b"abc")
        second.write_bytes(b"xyz")
        stamp = 1_700_000_000_000_000_000
        os.utime(first, ns=(stamp, stamp))
        os.utime(second, ns=(stamp, stamp))
        checksum_path(first).write_text("a" * 64 + "\n", encoding="ascii")
        checksum_path(second).write_text("b" * 64 + "\n", encoding="ascii")

        self.assertTrue(snapshot_changed(first, second))

        checksum_path(second).write_text("a" * 64 + "\n", encoding="ascii")
        self.assertFalse(snapshot_changed(first, second))

    def test_snapshot_changed_falls_back_to_stat_without_sidecar(self) -> None:
        first = self.folder / "a.db"
        second = self.folder / "b.db"
        first.write_bytes(b"abc")
        second.write_bytes(b"abc")
        stamp = 1_700_000_000_000_000_000
        os.utime(first, ns=(stamp, stamp))
        os.utime(second, ns=(stamp, stamp))

        self.assertFalse(snapshot_changed(first, second))

        second.write_bytes(b"abcd")
        self.assertTrue(snapshot_changed(first, second))

    def test_auto_off_skips_copy_and_reports_stale(self) -> None:
        self.store.set_shared_db_auto(False)

        result = ensure_local_snapshot(self.store)

        self.assertEqual(result["reason"], "auto-off")
        self.assertFalse(self.local.exists())
        status = snapshot_status(self.store)
        self.assertFalse(status["auto"])
        self.assertTrue(status["stale"])

    def test_checksum_mismatch_keeps_previous_copy(self) -> None:
        ensure_local_snapshot(self.store)
        before = self.local.read_bytes()
        publish(self.source, extra={"revision": "2"})
        checksum = Path(str(self.source) + ".sha256")
        checksum.write_text("0" * 64 + "\n", encoding="ascii")

        result = ensure_local_snapshot(self.store, force=True)

        self.assertEqual(result["reason"], "failed")
        self.assertEqual(self.local.read_bytes(), before)
        self.assertTrue(database_summary(self.local).readable)
        status = snapshot_status(self.store)
        self.assertTrue(status["error"])
        self.assertTrue(status["stale"])

    def test_force_refresh_copies_current_source(self) -> None:
        ensure_local_snapshot(self.store)

        result = download_snapshot(self.store)

        self.assertTrue(result["updated"], result)
        self.assertTrue(result["exists"])

    def test_active_database_path_uses_local_cache(self) -> None:
        path = active_database_path(self.store)

        self.assertEqual(path, self.local)
        self.assertTrue(path.exists())

    def test_missing_source_is_reported_without_raising(self) -> None:
        self.source.unlink()

        result = ensure_local_snapshot(self.store)

        self.assertEqual(result["reason"], "missing")
        self.assertFalse(self.local.exists())
        status = snapshot_status(self.store)
        self.assertIn("not found", status["error"].lower())
        self.assertTrue(status["stale"])

    def test_refresh_without_source_raises(self) -> None:
        store = SettingsStore(self.folder / "other.json")
        with self.assertRaises(Exception) as caught:
            download_snapshot(store)
        self.assertIn("not set", str(caught.exception).lower())

    def test_local_snapshot_path_defaults_to_data_folder(self) -> None:
        store = SettingsStore(self.folder / "empty.json")

        path = local_snapshot_path(store)

        self.assertEqual(path.name, "bi_tools.db")
        self.assertEqual(path.parent.name, "shared")


if __name__ == "__main__":
    unittest.main()
