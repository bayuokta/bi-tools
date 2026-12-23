"""Orkestrasi snapshot TOM untuk halaman Compare.

Modul ini **tidak** memuat TOM. Snapshot dibuat oleh proses CLI anak
(``compare --snapshot-json``) karena TOM dan ADOMD tidak boleh berada dalam
satu proses server. Token dikirim lewat stdin.
"""

from __future__ import annotations

import json
from typing import Any, Callable, Mapping

from .auth import EntraTokens
from .cli_process import run_json, token_payload
from .errors import ExtractionError
from .paths import cli_argv

TOM_TIMEOUT = 300


def _cli_command(*, endpoint: str = "", catalog: str = "", port: int = 0) -> list[str]:
    command = ["compare", "--snapshot-json", "--catalog", catalog]
    if port:
        command.extend(["--port", str(int(port))])
    else:
        command.extend(["--endpoint", endpoint])
    return cli_argv(command)


def read_snapshot(
    *,
    endpoint: str = "",
    catalog: str,
    port: int = 0,
    tokens: EntraTokens | None = None,
    options: Mapping[str, Any] | None = None,
    interactive: bool = False,
    should_stop: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    """Baca snapshot TOM lewat proses anak (read-only)."""
    name = str(catalog or "").strip()
    if not name:
        raise ExtractionError("Empty semantic model catalog.")
    if not port and not str(endpoint or "").strip():
        raise ExtractionError("Empty XMLA endpoint.")
    if interactive:
        from .tom_worker_client import get_tom_worker

        return get_tom_worker(endpoint, name).snapshot(dict(options or {}))
    payload: dict[str, Any] = {
        "options": dict(options or {}),
        **token_payload(tokens, interactive),
    }
    stdout = run_json(
        _cli_command(endpoint=endpoint, catalog=name, port=port),
        json.dumps(payload),
        timeout=TOM_TIMEOUT,
        should_stop=should_stop,
    )
    try:
        data = json.loads(stdout or "{}")
    except ValueError as exc:
        raise ExtractionError(f"Invalid TOM snapshot output: {exc}") from exc
    if not isinstance(data, dict) or not data.get("objects"):
        raise ExtractionError("The TOM snapshot contains no comparable objects.")
    return data
