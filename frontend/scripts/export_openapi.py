"""Tulis skema OpenAPI FastAPI ke frontend/src/api/openapi.json.

Jalankan dari root repo:

    python frontend/scripts/export_openapi.py
    cd frontend; npm run api:types
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.app import create_app  # noqa: E402
from server.jobs import JobManager  # noqa: E402
from server.settings_store import SettingsStore  # noqa: E402

OUT = ROOT / "frontend" / "src" / "api" / "openapi.json"


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        store = SettingsStore(root / "settings.json", registry_reader=lambda: {})
        app = create_app(settings_store=store, job_manager=JobManager())
        schema = app.openapi()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(schema, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
