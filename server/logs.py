"""Log sesi server: ring buffer + SSE untuk console log web.

Job logs tetap memakai aliran SSE per job. Modul ini menangani log di luar job
(request API, error server) dan bisa dipakai untuk menambahkan catatan dari
lapisan mana pun lewat ``SessionLog.log()``.

Format baris: ``LEVEL|SOURCE|message`` (mis. ``INFO|API|GET /api/health -> 200``).
Baris lama tanpa prefix tetap diterima oleh parser UI sebagai ``INFO|APP``.
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from typing import Any, Iterator

MAX_LOG_LINES = 5000


class SessionLog:
    """Ring buffer thread-safe dengan stream SSE."""

    def __init__(self, *, max_lines: int = MAX_LOG_LINES) -> None:
        self._lines: list[str] = []
        self._max_lines = max(1, int(max_lines))
        self._condition = threading.Condition()
        self._stopping = threading.Event()

    @property
    def stopping(self) -> bool:
        return self._stopping.is_set()

    def stop(self) -> None:
        """Hentikan semua aliran SSE aktif (dipakai saat server shutdown)."""
        self._stopping.set()
        with self._condition:
            self._condition.notify_all()

    def log(self, level: str, source: str, message: str) -> None:
        text = str(message)
        line = (
            f"{str(level or 'INFO').strip().upper()}|"
            f"{str(source or 'APP').strip().upper()}|{text}"
        )
        with self._condition:
            self._lines.append(line)
            if len(self._lines) > self._max_lines:
                del self._lines[: len(self._lines) - self._max_lines]
            self._condition.notify_all()

    def lines(self) -> list[str]:
        with self._condition:
            return list(self._lines)

    def stream(self, start: int = 0, *, ping: float = 15.0) -> Iterator[str]:
        index = max(0, int(start))
        last_ping = time.monotonic()
        while True:
            with self._condition:
                lines = self._lines[index:]
                index += len(lines)
                if not lines:
                    if self._stopping.is_set():
                        return
                    self._condition.wait(min(ping, 0.5))
                    if self._stopping.is_set():
                        return
                    lines = self._lines[index:]
                    index += len(lines)
            if lines:
                last_ping = time.monotonic()
            for offset, line in enumerate(lines):
                yield format_event(
                    "log", {"index": index - len(lines) + offset, "line": line}
                )
            if not lines:
                now = time.monotonic()
                if now - last_ping >= ping:
                    last_ping = now
                    yield ": ping\n\n"


def format_event(event: str, payload: Any) -> str:
    data = json.dumps(payload, ensure_ascii=False)
    return f"event: {event}\ndata: {data}\n\n"


_SKIP_PREFIXES = (
    "/api/logs/stream",
    "/api/jobs/",
    "/api/health",
)


class RequestLogMiddleware:
    """Catat request ``/api/*`` ke console log sesi.

    Middleware ini hanya mencatat method, path, status, dan durasi. Query
    string tidak ditulis karena beberapa endpoint membawa path/token. Header
    ``X-Request-ID`` dipasang agar error di UI bisa dicocokkan dengan log
    server.
    """

    def __init__(self, app: Any, *, log: SessionLog) -> None:
        self.app = app
        self.log = log

    async def __call__(self, scope: Any, receive: Any, send: Any) -> Any:
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        path = str(scope.get("path") or "")
        if not path.startswith("/api/") or path.startswith(_SKIP_PREFIXES):
            return await self.app(scope, receive, send)

        method = str(scope.get("method") or "GET").upper()
        request_id = uuid.uuid4().hex[:8]
        started = time.perf_counter()
        status = 500

        async def send_with_request_id(message: dict[str, Any]) -> None:
            nonlocal status
            if message.get("type") == "http.response.start":
                status = int(message.get("status") or 500)
                headers = list(message.get("headers") or [])
                headers.append((b"x-request-id", request_id.encode("ascii")))
                message = dict(message, headers=headers)
            await send(message)

        try:
            response = await self.app(scope, receive, send_with_request_id)
        except Exception as exc:  # noqa: BLE001 - dicatat lalu diteruskan
            elapsed = (time.perf_counter() - started) * 1000
            self.log.log(
                "ERROR",
                "API",
                f"{method} {path} -> 500 ({elapsed:.0f} ms, rid={request_id}) "
                f"{type(exc).__name__}: {exc}",
            )
            raise
        elapsed = (time.perf_counter() - started) * 1000
        self.log.log(
            "INFO",
            "API",
            f"{method} {path} -> {status} ({elapsed:.0f} ms, rid={request_id})",
        )
        return response
