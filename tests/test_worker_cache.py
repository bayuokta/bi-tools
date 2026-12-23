"""Uji cache worker berbatas LRU (tanpa proses .NET/Tk sungguhan)."""

from __future__ import annotations

import threading
import unittest
from collections import OrderedDict
from unittest.mock import patch

from core import tom_worker_client, xmla_worker_client
from core.worker_cache import (
    cache_stats,
    get_cached_worker,
    put_cached_worker,
    stop_cached_workers,
)


class _FakeProcess:
    def __init__(self, *, running: bool = True) -> None:
        self.running = running

    def poll(self):
        return None if self.running else 0


class _FakeWorker:
    def __init__(self, name: str, *, running: bool = True) -> None:
        self.name = name
        self.catalog = ""
        self._process = _FakeProcess(running=running)
        self.terminated = 0
        self.busy = False
        self.log: list[str] = []

    def terminate(self) -> None:
        self.terminated += 1
        self._process.running = False

    def in_use(self) -> bool:
        return self.busy

    def exclusive(self):
        return threading.RLock()

    def change_catalog(self, catalog: str) -> None:
        self.catalog = catalog
        self.log.append(catalog)


class WorkerCacheTests(unittest.TestCase):
    def test_put_evicts_oldest_lru_and_terminates_outside(self) -> None:
        cache: OrderedDict = OrderedDict()
        lock = threading.RLock()
        started: dict = {}
        workers = []
        for index in range(4):
            worker = _FakeWorker(str(index))
            workers.append(worker)
            put_cached_worker(
                cache, lock, ("ws", str(index)), worker, limit=4, started=started
            )
        # Akses worker pertama sehingga worker kedua menjadi LRU.
        self.assertIs(
            get_cached_worker(
                cache, lock, ("ws", "0"), lambda w: w._process.poll() is None,
                started=started,
            ),
            workers[0],
        )
        newest = _FakeWorker("4")
        evicted = put_cached_worker(
            cache, lock, ("ws", "4"), newest, limit=4, started=started
        )
        self.assertEqual(evicted, [("ws", "1")])
        self.assertEqual(workers[1].terminated, 1)
        self.assertEqual(workers[0].terminated, 0)
        self.assertEqual(len(cache), 4)
        self.assertNotIn(("ws", "1"), started)
        stats = cache_stats(cache, lock, label="test", limit=4, started=started)
        self.assertEqual(stats["active"], 4)
        self.assertEqual(stats["limit"], 4)
        self.assertEqual(len(stats["workers"]), 4)

    def test_dead_worker_is_removed_and_terminated(self) -> None:
        cache: OrderedDict = OrderedDict()
        lock = threading.RLock()
        dead = _FakeWorker("dead", running=False)
        cache[("ws", "dead")] = dead
        found = get_cached_worker(
            cache, lock, ("ws", "dead"), lambda w: w._process.poll() is None
        )
        self.assertIsNone(found)
        self.assertEqual(dead.terminated, 1)
        self.assertEqual(len(cache), 0)

    def test_busy_worker_is_skipped_during_eviction(self) -> None:
        cache: OrderedDict = OrderedDict()
        lock = threading.RLock()
        busy = _FakeWorker("busy")
        busy.busy = True
        idle = _FakeWorker("idle")
        put_cached_worker(cache, lock, ("ws", "busy"), busy, limit=1)
        put_cached_worker(
            cache, lock, ("ws", "idle"), idle, limit=1, busy=lambda w: w.in_use()
        )
        # Kandidat sibuk tidak dibunuh; batas boleh terlampaui sementara.
        self.assertEqual(busy.terminated, 0)
        self.assertEqual(len(cache), 2)
        self.assertIn(("ws", "busy"), cache)
        third = _FakeWorker("third")
        busy.busy = False
        evicted = put_cached_worker(
            cache, lock, ("ws", "third"), third, limit=1, busy=lambda w: w.in_use()
        )
        self.assertEqual(evicted, [("ws", "busy"), ("ws", "idle")])
        self.assertEqual(busy.terminated, 1)
        self.assertEqual(idle.terminated, 1)
        self.assertEqual(list(cache), [("ws", "third")])

    def test_stop_cached_workers_clears_and_terminates(self) -> None:
        cache: OrderedDict = OrderedDict()
        lock = threading.RLock()
        started: dict = {}
        workers = [_FakeWorker("a"), _FakeWorker("b")]
        for index, worker in enumerate(workers):
            put_cached_worker(
                cache, lock, ("ws", str(index)), worker, started=started
            )
        stop_cached_workers(cache, lock, started=started)
        self.assertEqual(len(cache), 0)
        self.assertEqual(started, {})
        for worker in workers:
            self.assertEqual(worker.terminated, 1)


class ModuleWorkerCacheTests(unittest.TestCase):
    def setUp(self) -> None:
        with xmla_worker_client._WORKERS_LOCK:
            xmla_worker_client._WORKERS.clear()
            xmla_worker_client._WORKER_STARTED.clear()
        with tom_worker_client._LOCK:
            tom_worker_client._WORKERS.clear()
            tom_worker_client._WORKER_STARTED.clear()
        self.addCleanup(xmla_worker_client.stop_workers)
        self.addCleanup(tom_worker_client.stop_workers)

    def test_xmla_worker_cache_is_bounded_and_logs_eviction(self) -> None:
        created: list[_FakeWorker] = []

        def factory(endpoint: str, catalog: str) -> _FakeWorker:
            worker = _FakeWorker(f"{endpoint}/{catalog}")
            created.append(worker)
            return worker

        lines: list[str] = []
        with patch.object(xmla_worker_client, "WorkerXmlaClient", factory):
            for index in range(xmla_worker_client.MAX_WORKERS + 1):
                xmla_worker_client.get_worker_client(
                    "ep", f"model-{index}", log=lines.append
                )
        self.assertEqual(len(created), xmla_worker_client.MAX_WORKERS + 1)
        self.assertEqual(len(xmla_worker_client._WORKERS), xmla_worker_client.MAX_WORKERS)
        self.assertEqual(created[0].terminated, 1)
        self.assertTrue(
            any("evicted" in line for line in lines),
            lines,
        )
        stats = xmla_worker_client.worker_cache_stats()
        self.assertEqual(stats["active"], xmla_worker_client.MAX_WORKERS)
        self.assertTrue(all("age_seconds" in item for item in stats["workers"]))

    def test_tom_worker_cache_is_bounded(self) -> None:
        created: list[_FakeWorker] = []

        def factory(endpoint: str, catalog: str) -> _FakeWorker:
            worker = _FakeWorker(f"{endpoint}/{catalog}")
            created.append(worker)
            return worker

        with patch.object(tom_worker_client, "TomWorkerClient", factory):
            for index in range(tom_worker_client.MAX_WORKERS + 1):
                tom_worker_client.get_tom_worker("ep", f"model-{index}")
        self.assertEqual(len(tom_worker_client._WORKERS), tom_worker_client.MAX_WORKERS)
        self.assertEqual(created[0].terminated, 1)
        self.assertEqual(
            tom_worker_client.worker_cache_stats()["active"],
            tom_worker_client.MAX_WORKERS,
        )

    def test_workspace_change_catalog_does_not_hold_global_lock(self) -> None:
        started = threading.Event()
        release = threading.Event()

        class SlowWorker(_FakeWorker):
            def change_catalog(self, catalog: str) -> None:
                started.set()
                release.wait(2)
                super().change_catalog(catalog)

        worker = SlowWorker("workspace")
        with xmla_worker_client._WORKERS_LOCK:
            xmla_worker_client._WORKERS[("ep", "*")] = worker
        errors: list[BaseException] = []

        def call() -> None:
            try:
                xmla_worker_client.get_workspace_worker_client("ep", "Model")
            except BaseException as exc:  # noqa: BLE001
                errors.append(exc)

        thread = threading.Thread(target=call, daemon=True)
        thread.start()
        self.assertTrue(started.wait(2))
        acquired = xmla_worker_client._WORKERS_LOCK.acquire(timeout=0.5)
        if acquired:
            xmla_worker_client._WORKERS_LOCK.release()
        release.set()
        thread.join(timeout=2)
        self.assertTrue(acquired, "lock global masih ditahan saat change_catalog")
        self.assertEqual(errors, [])
        self.assertEqual(worker.catalog, "Model")
        self.assertFalse(thread.is_alive())


if __name__ == "__main__":
    unittest.main()
