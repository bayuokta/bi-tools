"""Cache worker proses anak berbatas LRU dengan observability umur.

Dipakai bersama ``core.xmla_worker_client`` dan ``core.tom_worker_client``.
Eviction dan terminasi selalu di luar lock global supaya login/IPC yang lama
tidak menahan worker lain. Worker yang sedang melayani request (``in_use``)
tidak dipilih sebagai korban.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from typing import Any, Callable, Iterable

DEFAULT_MAX_WORKERS = 4


def _terminate(worker: Any) -> None:
    try:
        worker.terminate()
    except Exception:  # noqa: BLE001 - pembersihan cache tidak boleh gagal
        pass


def _is_busy(worker: Any, busy: Callable[[Any], bool] | None) -> bool:
    if busy is not None:
        try:
            return bool(busy(worker))
        except Exception:  # noqa: BLE001
            return False
    method = getattr(worker, "in_use", None)
    if callable(method):
        try:
            return bool(method())
        except Exception:  # noqa: BLE001
            return False
    return False


def get_cached_worker(
    cache: "OrderedDict[tuple[str, str], Any]",
    lock: threading.RLock,
    key: tuple[str, str],
    alive: Callable[[Any], bool],
    *,
    started: dict[Any, float] | None = None,
) -> Any | None:
    """Ambil worker hidup dari cache; worker mati dibuang dan dihentikan."""
    stale: Any = None
    with lock:
        worker = cache.get(key)
        if worker is None:
            return None
        if alive(worker):
            cache.move_to_end(key)
            return worker
        cache.pop(key, None)
        if started is not None:
            started.pop(key, None)
        stale = worker
    _terminate(stale)
    return None


def put_cached_worker(
    cache: "OrderedDict[tuple[str, str], Any]",
    lock: threading.RLock,
    key: tuple[str, str],
    worker: Any,
    *,
    limit: int = DEFAULT_MAX_WORKERS,
    busy: Callable[[Any], bool] | None = None,
    started: dict[Any, float] | None = None,
) -> list[Any]:
    """Simpan worker dan evict LRU di luar lock; kembalikan key korban."""
    limit = max(1, int(limit))
    with lock:
        cache[key] = worker
        cache.move_to_end(key)
        if started is not None:
            started[key] = time.monotonic()
        victims: list[tuple[tuple[str, str], Any]] = []
        while len(cache) > limit:
            victim_key = None
            for candidate in cache:
                if candidate == key:
                    continue
                if _is_busy(cache[candidate], busy):
                    continue
                victim_key = candidate
                break
            if victim_key is None:
                break
            victims.append((victim_key, cache.pop(victim_key)))
            if started is not None:
                started.pop(victim_key, None)
    for _victim_key, victim in victims:
        _terminate(victim)
    return [victim_key for victim_key, _victim in victims]


def remove_cached_worker(
    cache: "OrderedDict[tuple[str, str], Any]",
    lock: threading.RLock,
    key: tuple[str, str],
    *,
    started: dict[Any, float] | None = None,
) -> Any | None:
    with lock:
        worker = cache.pop(key, None)
        if started is not None:
            started.pop(key, None)
    if worker is not None:
        _terminate(worker)
    return worker


def stop_cached_workers(
    cache: "OrderedDict[tuple[str, str], Any]",
    lock: threading.RLock,
    *,
    started: dict[Any, float] | None = None,
) -> None:
    """Hentikan semua worker; lock tidak ditahan saat terminate."""
    with lock:
        workers = list(cache.values())
        cache.clear()
        if started is not None:
            started.clear()
    for worker in workers:
        _terminate(worker)


def cache_stats(
    cache: "OrderedDict[tuple[str, str], Any]",
    lock: threading.RLock,
    *,
    label: str,
    limit: int,
    started: dict[Any, float] | None = None,
) -> dict[str, Any]:
    """Jumlah dan umur worker aktif (untuk log/diagnosa)."""
    now = time.monotonic()
    with lock:
        entries = [
            {
                "endpoint": key[0],
                "catalog": key[1],
                "age_seconds": round(now - started[key], 1)
                if started is not None and key in started
                else 0.0,
            }
            for key in cache
        ]
    return {"label": label, "active": len(entries), "limit": int(limit), "workers": entries}


def iter_workers(cache: Iterable[Any]) -> list[Any]:
    return list(cache)
