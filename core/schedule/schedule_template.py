"""The default schedule that comes with a server's game database (launcher/src/core/schedule/template.ts reads it).

The author keeps one set of the launcher's «Расписание» per server, titled after it («Empire», «Legacy»). The set's own and
hidden events, in the shape of schedule_custom.json ({"added": [...], "removed": ["day|start|name", ...]}), go to the
database's meta row «schedule_template»; every program that downloads the database shows them as server events.

    pick_template(presets_text, custom_text, title) -> {"added", "removed"} | None
        presets_text: schedule_presets.json; custom_text: schedule_custom.json (the working copy of the active set, which
        is newer than its copy in the presets file); title: the set's title, case not important. None: no such set.
    put_template(db_path, template) -> bool
        writes the meta row; False (and the file untouched) when it already holds the same template.
"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

KEY = "schedule_template"


def _clean(custom: object) -> dict | None:
    if not isinstance(custom, dict) or not isinstance(custom.get("added"), list) or not isinstance(custom.get("removed"), list):
        return None
    return {"added": custom["added"], "removed": [k for k in custom["removed"] if isinstance(k, str)]}


def pick_template(presets_text: str, custom_text: str | None, title: str) -> dict | None:
    try:
        store = json.loads(presets_text)
        sets = store["presets"]
    except (ValueError, TypeError, KeyError):
        return None
    for index, preset in enumerate(sets):
        if not isinstance(preset, dict) or str(preset.get("title", "")).strip().lower() != title.strip().lower():
            continue
        if index == store.get("active") and custom_text is not None:
            try:
                return _clean(json.loads(custom_text))
            except ValueError:
                return None
        return _clean((preset.get("state") or {}).get("custom"))
    return None


def put_template(db_path: Path, template: dict) -> bool:
    text = json.dumps(template, ensure_ascii=False, separators=(",", ":"))
    con = sqlite3.connect(db_path)
    try:
        row = con.execute("SELECT value FROM meta WHERE key = ?", (KEY,)).fetchone()
        if row and row[0] == text:
            return False
        with con:
            con.execute("INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)", (KEY, text))
        return True
    finally:
        con.close()
