"""Client JSON-IPC untuk worker CLI interaktif (TOM dan ADOMD).

Worker dijalankan sebagai proses terpisah dengan message loop Tk supaya dialog
login MSOLAP bisa tampil tanpa memblokir server. Protokolnya satu JSON per
baris: klien menulis permintaan ke stdin, worker membalas ``{"ok": ...}`` di
stdout, dan stderr dipakai untuk progres/error.

Kelas ini menampung bagian yang identik pada kedua worker: spawn proses, thread
pembaca stdout/stderr, timeout, dan penghentian. Subclass hanya menyiapkan
``label``/``error_cls`` dan operasi domainnya.
"""

from __future__ import annotations

import json
import os
import queue
import subprocess
import threading
import time
from typing import Any

from .errors import (
    ExtractionError,
    application_control_message,
    is_application_control_error,
)
from .paths import APP_DIR


class JsonWorkerClient:
    """Proses worker Tk + IPC JSON baris-per-baris."""

    label = "worker"
    error_cls = ExtractionError
    timeout_hint = ""

    def __init__(self, command: list[str]) -> None:
        self._lock = threading.RLock()
        self._lines: "queue.Queue[str | None]" = queue.Queue()
        self._stderr: list[str] = []
        try:
            self._process = subprocess.Popen(
                command,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                bufsize=1,
                cwd=str(APP_DIR),
                env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError as exc:
            if is_application_control_error(exc):
                target = command[0] if command else self.label
                raise self.error_cls(application_control_message(target)) from exc
            raise
        threading.Thread(target=self._read_stdout, daemon=True).start()
        threading.Thread(target=self._read_stderr, daemon=True).start()

    # -- pembaca ---------------------------------------------------------
    def _read_stdout(self) -> None:
        assert self._process.stdout is not None
        for line in self._process.stdout:
            self._lines.put(line)
        self._lines.put(None)

    def _read_stderr(self) -> None:
        assert self._process.stderr is not None
        for line in self._process.stderr:
            text = line.rstrip()
            if text:
                self._stderr.append(text)
                if len(self._stderr) > 80:
                    del self._stderr[:20]

    # -- pesan -----------------------------------------------------------
    def _stopped_message(self) -> str:
        detail = self._stderr[-1] if self._stderr else "No details."
        return f"The {self.label} stopped. {detail}"

    def _timeout_message(self, override: str = "") -> str:
        if override:
            return override
        message = f"The {self.label} did not respond in time."
        if self.timeout_hint:
            message += f" {self.timeout_hint}"
        return message

    def _request(
        self,
        payload: dict[str, Any],
        *,
        timeout: float,
        timeout_message: str = "",
    ) -> dict[str, Any]:
        message = self._timeout_message(timeout_message)
        with self._lock:
            if self._process.poll() is not None:
                raise self.error_cls(self._stopped_message())
            assert self._process.stdin is not None
            try:
                self._process.stdin.write(json.dumps(payload) + "\n")
                self._process.stdin.flush()
            except OSError as exc:
                raise self.error_cls(
                    f"The {self.label} could not be written to: {exc}"
                ) from exc
            deadline = time.monotonic() + float(timeout)
            response: dict[str, Any] | None = None
            while response is None:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise self.error_cls(message)
                try:
                    line = self._lines.get(timeout=remaining)
                except queue.Empty as exc:
                    raise self.error_cls(message) from exc
                if line is None:
                    raise self.error_cls(self._stopped_message())
                try:
                    value = json.loads(line)
                except ValueError:
                    # Baris non-JSON (mis. peringatan pythonnet) diabaikan.
                    self._stderr.append(line.strip())
                    continue
                if not isinstance(value, dict):
                    self._stderr.append(line.strip())
                    continue
                response = value
            if not response.get("ok"):
                raise self.error_cls(
                    str(response.get("error") or f"The {self.label} failed.")
                )
            return response

    # -- siklus hidup ----------------------------------------------------
    def in_use(self) -> bool:
        """True bila request sedang berjalan pada worker ini."""
        try:
            if self._lock.acquire(blocking=False):
                self._lock.release()
                return False
        except Exception:  # noqa: BLE001
            return False
        return True

    def exclusive(self) -> threading.RLock:
        """Lock request worker (dipakai saat change_catalog)."""
        return self._lock

    def close(self) -> None:
        """Worker dipakai ulang untuk dataset yang sama selama server hidup."""
        return None

    def terminate(self) -> None:
        process = getattr(self, "_process", None)
        if process is None:
            return
        try:
            if process.stdin:
                process.stdin.close()
        except Exception:  # noqa: BLE001
            pass
        try:
            process.terminate()
        except Exception:  # noqa: BLE001
            pass

    def __enter__(self) -> "JsonWorkerClient":
        return self

    def __exit__(self, *exc_info: Any) -> None:
        self.close()
