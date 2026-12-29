"""Put data/own_points.json (places and quest sources taken in the game) into the built game databases.

The database build does this itself (core/pulse_db/own_points.py); this saves a full rebuild after the file changes.
Close Pulse+ first. Usage: python tools/apply_own_points.py [database ...]   (default: data/pulse.db, data/pulse_legacy.db)
"""

from __future__ import annotations

import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.pulse_db.own_points import apply_own  # noqa: E402


def main(argv: list[str]) -> int:
    own = json.loads((ROOT / "data" / "own_points.json").read_text(encoding="utf-8"))
    for path in [Path(a) for a in argv] or [ROOT / "data" / "pulse.db", ROOT / "data" / "pulse_legacy.db"]:
        if not path.is_file():
            print(f"{path}: no file")
            continue
        with closing(sqlite3.connect(path)) as db, db:
            print(f"{path}: {apply_own(db, own)} points added")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
