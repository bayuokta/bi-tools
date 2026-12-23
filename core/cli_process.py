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
from typing import Any, Callable

from .auth import POWERBI_SCOPE, EntraTokens
from .errors import (
    ExtractionError,
    application_control_message,
    is_application_control_error,
)
from .paths import APP_DIR

Log = Callable[[str], None]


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
    command: list[str], payload: str, *, timeout: int | None
) -> str:
    """Jalankan proses anak tanpa streaming log (inventaris/DMV/snapshot)."""
    try:
        completed = subprocess.run(
            command,
            input=payload,
            capture_output=True,
            text=True,
            encoding="utf-8",
            cwd=str(APP_DIR),
            env=cli_env(),
            timeout=timeout,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except OSError as exc:
        if is_application_control_error(exc):
            target = command[0] if command else "the CLI executable"
            raise ExtractionError(application_control_message(target)) from exc
        raise
    if completed.returncode != 0:
        line = error_line(completed.stderr or completed.stdout)
        raise ExtractionError(line or "The CLI process failed without a message.")
    return completed.stdout or ""


def run_stream(
    command: list[str], payload: str, log: Log, *, timeout: int | None = None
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

    def read_stdout() -> None:
        try:
            chunks.append(process.stdout.read() if process.stdout else "")
        except Exception:  # noqa: BLE001 - proses mungkin ditutup
            chunks.append("")

    reader = threading.Thread(target=read_stdout, daemon=True)
    reader.start()
    errors: list[str] = []
    try:
        if process.stdin is not None:
            try:
                process.stdin.write(payload)
                process.stdin.close()
            except (BrokenPipeError, OSError):
                pass
        if process.stderr is not None:
            for line in process.stderr:
                text = line.rstrip()
                if not text:
                    continue
                errors.append(text)
                log(text)
        process.wait(timeout=timeout)
    finally:
        reader.join(timeout=10)
        if process.poll() is None:
            process.kill()
    if process.returncode != 0:
        line = error_line("\n".join(errors))
        raise ExtractionError(line or "The CLI process failed without a message.")
    return "".join(chunks)
