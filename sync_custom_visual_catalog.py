"""Sinkronkan katalog custom visual AppSource (dev-only).

Jalankan manual saat katalog berubah:

    python sync_custom_visual_catalog.py

Menulis ``rules/custom_visuals.json``. Runtime aplikasi tidak melakukan
network; katalog dibaca dari aset yang di-commit. Sumber data adalah katalog
publik DataChant/PowerBI-Visuals-AppSource yang berisi nama, publisher, status
certified, versi, dan link AppSource untuk setiap GUID visual.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import sys
import urllib.request
from pathlib import Path

SOURCE_URL = (
    "https://raw.githubusercontent.com/DataChant/PowerBI-Visuals-AppSource/"
    "master/Visuals%20Summary.csv"
)
DEFAULT_OUT = Path(__file__).resolve().parent / "rules" / "custom_visuals.json"


def fetch_text(url: str) -> str:
    request = urllib.request.Request(
        url, headers={"User-Agent": "bi-tools-custom-visual-catalog"}
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8-sig")


def build_catalog(text: str, source: str) -> dict[str, object]:
    """Ubah CSV katalog menjadi JSON ringkas dan deterministik."""
    entries: dict[str, dict[str, object]] = {}
    reader = csv.DictReader(io.StringIO(text))
    for row in reader:
        guid = str(row.get("Visual GUID") or "").strip()
        if not guid:
            continue
        name = str(row.get("Custom Visual") or "").strip()
        entries.setdefault(
            guid.casefold(),
            {
                "guid": guid,
                "name": name or guid,
                "publisher": str(row.get("Publisher") or "").strip(),
                "certified": (
                    str(row.get("Is Certified") or "").strip().casefold()
                    == "certified"
                ),
                "version": str(row.get("Version") or "").strip(),
                "appsource_url": str(row.get("AppSource Link") or "").strip(),
                "release_date": str(row.get("Release Date") or "").strip(),
            },
        )
    visuals = sorted(
        entries.values(),
        key=lambda item: (
            str(item.get("name") or "").casefold(),
            str(item.get("guid") or "").casefold(),
        ),
    )
    return {
        "source": source,
        "generated": dt.date.today().isoformat(),
        "visuals": visuals,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=SOURCE_URL, help="URL CSV katalog")
    parser.add_argument(
        "--csv", default="", help="Baca CSV lokal (tanpa network)"
    )
    parser.add_argument(
        "--out", default=str(DEFAULT_OUT), help="Berkas JSON tujuan"
    )
    args = parser.parse_args(argv)

    if args.csv:
        text = Path(args.csv).read_text(encoding="utf-8-sig")
        source = str(Path(args.csv))
    else:
        text = fetch_text(args.url)
        source = args.url

    catalog = build_catalog(text, source)
    target = Path(args.out)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(
        f"{len(catalog['visuals'])} custom visuals -> {target}",
        file=sys.stdout,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
