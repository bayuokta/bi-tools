"""Pemeriksaan pembaruan aplikasi dari GitHub Releases."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from .api.transport import Transport
from .version import APP_NAME, REPOSITORY, __version__

GITHUB_API = "https://api.github.com"
LATEST_RELEASE_PATH = f"repos/{REPOSITORY}/releases/latest"
DEFAULT_TIMEOUT = 5.0
MAX_NOTES_CHARS = 20000

_VERSION_RE = re.compile(r"^[vV]?(\d+)\.(\d+)\.(\d+)")


@dataclass(frozen=True)
class UpdateInfo:
    """Hasil satu kali pemeriksaan rilis."""

    current: str = __version__
    latest: str = ""
    available: bool = False
    url: str = ""
    published_at: str = ""
    notes: str = ""
    error: str = ""
    checked_at: str = ""

    def payload(self) -> dict[str, Any]:
        return {
            "checked": not bool(self.error),
            "current": self.current,
            "latest": self.latest,
            "available": self.available,
            "url": self.url,
            "published_at": self.published_at,
            "notes": self.notes,
            "error": self.error,
            "checked_at": self.checked_at,
        }


def _version_key(value: str) -> tuple[int, int, int] | None:
    match = _VERSION_RE.match(str(value or "").strip())
    if not match:
        return None
    return tuple(int(part) for part in match.groups())  # type: ignore[return-value]


def _checked_at(now: datetime | None = None) -> str:
    value = now or datetime.now(timezone.utc)
    return value.astimezone(timezone.utc).isoformat(timespec="seconds")


def check_for_update(
    current: str = __version__,
    *,
    timeout: float = DEFAULT_TIMEOUT,
    transport: Any | None = None,
    now: datetime | None = None,
) -> UpdateInfo:
    """Baca rilis stabil terbaru; kegagalan jaringan dikembalikan sebagai ``error``."""
    checked_at = _checked_at(now)
    client = transport
    owns_client = client is None
    if client is None:
        client = Transport(
            None,
            GITHUB_API,
            timeout=timeout,
            max_retries=2,
            max_retry_after=10,
            default_headers={
                "User-Agent": f"{APP_NAME}/{__version__}",
                "Accept": "application/vnd.github+json",
            },
        )
    try:
        data = client.json("GET", LATEST_RELEASE_PATH)
    except Exception as exc:  # noqa: BLE001 - offline/rate limit bukan error aplikasi
        return UpdateInfo(
            current=current,
            checked_at=checked_at,
            error=str(exc).splitlines()[0][:300],
        )
    finally:
        if owns_client:
            client.close()

    if not isinstance(data, dict):
        return UpdateInfo(
            current=current,
            checked_at=checked_at,
            error="The release response is not a JSON object.",
        )

    latest = str(data.get("tag_name") or "").strip().lstrip("vV")
    url = str(data.get("html_url") or "").strip()
    published_at = str(data.get("published_at") or "").strip()
    notes = str(data.get("body") or "").strip()[:MAX_NOTES_CHARS]
    if data.get("draft") or data.get("prerelease"):
        return UpdateInfo(
            current=current,
            latest=latest,
            url=url,
            published_at=published_at,
            notes=notes,
            checked_at=checked_at,
        )

    current_key = _version_key(current)
    latest_key = _version_key(latest)
    if current_key is None or latest_key is None:
        return UpdateInfo(
            current=current,
            latest=latest,
            url=url,
            published_at=published_at,
            notes=notes,
            checked_at=checked_at,
            error="The application or release version could not be compared.",
        )
    return UpdateInfo(
        current=current,
        latest=latest,
        available=latest_key > current_key,
        url=url,
        published_at=published_at,
        notes=notes,
        checked_at=checked_at,
    )


__all__ = ["DEFAULT_TIMEOUT", "LATEST_RELEASE_PATH", "UpdateInfo", "check_for_update"]
