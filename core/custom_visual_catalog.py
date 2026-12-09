"""Katalog custom visual AppSource (snapshot statis).

Katalog dibuat oleh ``sync_custom_visual_catalog.py`` dan disimpan di
``rules/custom_visuals.json``. Modul ini hanya membaca aset tersebut; tidak ada
network saat runtime.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache

from core.paths import RULES_DIR

CATALOG_PATH = RULES_DIR / "custom_visuals.json"


@dataclass(frozen=True)
class CustomVisualEntry:
    """Metadata satu custom visual dari katalog AppSource."""

    guid: str
    name: str
    publisher: str = ""
    certified: bool | None = None
    version: str = ""
    url: str = ""
    release_date: str = ""


@lru_cache(maxsize=1)
def load_catalog() -> dict[str, CustomVisualEntry]:
    """Peta GUID/nama visual (casefold) -> metadata katalog."""
    if not CATALOG_PATH.exists():
        return {}
    try:
        data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    entries: dict[str, CustomVisualEntry] = {}
    for item in data.get("visuals") or []:
        if not isinstance(item, dict):
            continue
        guid = str(item.get("guid") or "").strip()
        name = str(item.get("name") or "").strip()
        if not guid and not name:
            continue
        entry = CustomVisualEntry(
            guid=guid,
            name=name or guid,
            publisher=str(item.get("publisher") or ""),
            certified=(
                bool(item.get("certified"))
                if item.get("certified") is not None
                else None
            ),
            version=str(item.get("version") or ""),
            url=str(item.get("appsource_url") or ""),
            release_date=str(item.get("release_date") or ""),
        )
        for key in (guid, name):
            if key:
                entries.setdefault(key.casefold(), entry)
    return entries


def lookup(value: str) -> CustomVisualEntry | None:
    """Cari metadata berdasarkan GUID atau nama visual (case-insensitive)."""
    key = str(value or "").strip().casefold()
    if not key:
        return None
    return load_catalog().get(key)
