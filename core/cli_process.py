"""Helper proses CLI anak untuk halaman Compare dan Partisi.

Semua pemanggilan executable CLI dari proses server terkonsentrasi di sini
supaya environment, encoding, pesan error, dan window flag konsisten. Token
tetap dikirim lewat stdin, tidak pernah menjadi argumen atau file. Modul ini
tidak memuat TOM/ADOMD; proses anak yang memuatnya.
"""

from __future__ import annotations

import os
import subprocess
import threading
import time
from typing import Any, Callable

from .auth import POWERBI_SCOPE, EntraTokens
from .errors import (
    ExtractionError,
    application_control_message,
    is_application_control_error,
)
from .paths import APP_DIR

Log = Callable[[str], None]
ShouldStop = Callable[[], bool]
CANCEL_MESSAGE = "The CLI operation was cancelled."
POLL_SECONDS = 0.1


def _read_pipe(stream: Any, chunks: list[str]) -> None:
    try:
        chunks.append(stream.read() if stream is not None else "")
    except Exception:  # noqa: BLE001 - proses bisa ditutup saat dibatalkan
        chunks.append("")


def _terminate_process(process: Any) -> None:
    """Hentikan proses anak dengan terminate lalu kill bila perlu."""
    try:
        if process.poll() is not None:
            return
        process.terminate()
    except OSError:
        return
    try:
        process.wait(timeout=2)
    except (subprocess.TimeoutExpired, OSError):
        try:
            process.kill()
        except OSError:
            pass
        try:
            process.wait(timeout=2)
        except (subprocess.TimeoutExpired, OSError):
            pass


def token_payload(
    tokens: EntraTokens | None, interactive: bool = False
) -> dict[str, Any]:
    """Payload autentikasi untuk proses anak (token atau mode interaktif)."""
    if interactive or tokens is None:
        return {"interactive": True}
    token = tokens.get(POWERBI_SCOPE)
    return {"token": token.value, "expires_on": token.expires_on}


def cli_env() -> dict[str, str]:
    """Environment proses anak dengan stdout UTF-8."""
    return {**os.environ, "PYTHONIOENCODING": "utf-8"}


def error_line(text: str) -> str:
    """Ambil baris error pertama dari stdout/stderr proses anak."""
    detail = (text or "").strip()
    line = next((item.strip() for item in detail.splitlines() if item.strip()), "")
    if line.upper().startswith("ERROR:"):
        return line[len("ERROR:") :].strip()
    return line


def run_json(
    command: list[str],
    payload: str,
    *,
    timeout: int | None,
    should_stop: ShouldStop | None = None,
) -> str:
    """Jalankan proses anak tanpa streaming log (inventaris/DMV/snapshot)."""
    try:
        process = subprocess.Popen(
            command,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            cwd=str(APP_DIR),
            env=cli_env(),
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except OSError as exc:
        if is_application_control_error(exc):
            target = command[0] if command else "the CLI executable"
            raise ExtractionError(application_control_message(target)) from exc
        raise
    out_chunks: list[str] = []
    err_chunks: list[str] = []
    readers = [
        threading.Thread(
            target=_read_pipe, args=(process.stdout, out_chunks), daemon=True
        ),
        threading.Thread(
            target=_read_pipe, args=(process.stderr, err_chunks), daemon=True
        ),
    ]
    for reader in readers:
        reader.start()
    deadline = None if timeout is None else time.monotonic() + float(timeout)
    try:
        if process.stdin is not None:
            try:
                process.stdin.write(payload)
                process.stdin.close()
            except (BrokenPipeError, OSError):
                pass
        while process.poll() is None:
            if should_stop is not None and should_stop():
                _terminate_process(process)
                raise ExtractionError(CANCEL_MESSAGE)
            if deadline is not None:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    _terminate_process(process)
                    raise subprocess.TimeoutExpired(command, timeout)
                time.sleep(min(POLL_SECONDS, remaining))
            else:
                time.sleep(POLL_SECONDS)
    finally:
        if process.poll() is None:
            _terminate_process(process)
        for reader in readers:
            reader.join(timeout=10)
    if process.returncode != 0:
        line = error_line("".join(err_chunks) or "".join(out_chunks))
        raise ExtractionError(line or "The CLI process failed without a message.")
    return "".join(out_chunks)


def run_stream(
    command: list[str],
    payload: str,
    log: Log,
    *,
    timeout: int | None = None,
    should_stop: ShouldStop | None = None,
) -> str:
    """Jalankan proses anak sambil meneruskan stderr sebagai log job."""
    try:
        process = subprocess.Popen(
            command,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            cwd=str(APP_DIR),
            env=cli_env(),
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except OSError as exc:
        if is_application_control_error(exc):
            target = command[0] if command else "the CLI executable"
            raise ExtractionError(application_control_message(target)) from exc
        raise
    chunks: list[str] = []
    errors: list[str] = []

    def read_stderr() -> None:
        try:
            if process.stderr is None:
                return
            for line in process.stderr:
                text = line.rstrip()
                if not text:
                    continue
                errors.append(text)
                log(text)
        except Exception:  # noqa: BLE001 - proses mungkin ditutup
            pass

    readers = [
        threading.Thread(
            target=_read_pipe, args=(process.stdout, chunks), daemon=True
        ),
        threading.Thread(target=read_stderr, daemon=True),
    ]
    for reader in readers:
        reader.start()
    deadline = None if timeout is None else time.monotonic() + float(timeout)
    cancelled = False
    timed_out = False
    try:
        if process.stdin is not None:
            try:
                process.stdin.write(payload)
                process.stdin.close()
            except (BrokenPipeError, OSError):
                pass
        while process.poll() is None:
            if should_stop is not None and should_stop():
                cancelled = True
                break
            if deadline is not None:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    timed_out = True
                    break
                time.sleep(min(POLL_SECONDS, remaining))
            else:
                time.sleep(POLL_SECONDS)
        if cancelled or timed_out:
            _terminate_process(process)
    finally:
        if process.poll() is None:
            _terminate_process(process)
        for reader in readers:
            reader.join(timeout=10)
    if cancelled:
        raise ExtractionError(CANCEL_MESSAGE)
    if timed_out:
        raise subprocess.TimeoutExpired(command, timeout)
    if process.returncode != 0:
        line = error_line("\n".join(errors))
        raise ExtractionError(line or "The CLI process failed without a message.")
    return "".join(chunks)
