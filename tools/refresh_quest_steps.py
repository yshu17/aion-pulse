"""The quests' steps of the built databases again, with every NPC of a step (core/pulse_db/quest_steps.py), then the
places and sources taken in the game (data/own_points.json).

The Legacy build names its NPCs after the steps are made, so this is its last step (tools/fill_legacy_gaps.py calls it).
Close Pulse+ first. Usage: python tools/refresh_quest_steps.py [empire] [legacy]   (default: both)
"""

from __future__ import annotations

import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.pulse_db.catalog import read_client  # noqa: E402
from core.pulse_db.own_points import apply_own  # noqa: E402
from core.pulse_db.quest_steps import refresh_steps  # noqa: E402

CLIENTS = ROOT / "client_extract"
SERVERS = {  # database, the client's export, its quest tables
    "empire": (ROOT / "data" / "pulse.db", CLIENTS / "fresh_catalog" / "catalog.sqlite", CLIENTS / "raw" / "Data" / "quest"),
    "legacy": (ROOT / "data" / "pulse_legacy.db", CLIENTS / "legacy_catalog" / "catalog.sqlite", CLIENTS / "legacy_catalog" / "raw" / "quest"),
}


def refresh(server: str) -> str:
    path, catalog, quest_dir = SERVERS[server]
    if not (path.is_file() and catalog.is_file() and quest_dir.is_dir()):
        return f"{server}: a source file is missing, nothing done"
    client = read_client(catalog, ROOT / "data" / "icons")
    own = json.loads((ROOT / "data" / "own_points.json").read_text(encoding="utf-8"))
    with closing(sqlite3.connect(path)) as db, db:
        count = refresh_steps(db, quest_dir, client)
        apply_own(db, own)
    return f"{server}: {count} quests with steps"


if __name__ == "__main__":
    for name in sys.argv[1:] or list(SERVERS):
        print(refresh(name))
