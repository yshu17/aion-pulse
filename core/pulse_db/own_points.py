"""Places and quest sources written down by hand (data/own_points.json), put into a game database.

The client files hold no places for some NPCs (a chest the server puts out), so they are taken in the game («[pos:…]» in
the chat). ``apply_own`` runs at the end of the database build and can run again on a built database: a second run adds
nothing. An NPC the database does not hold is skipped.

    {"points": [{"npc": "212956", "map": "220020000", "x": 2146.0, "y": 387.0, "z": 0}],
     "quest_sources": [{"quest": 2463, "item": 182204237, "npc": "212956"}]}   # the NPC the quest item comes from

``apply_own(db, own) -> number of points added``. The caller commits.
"""

from __future__ import annotations

import json
import sqlite3


def apply_own(db: sqlite3.Connection, own: dict) -> int:
    names = dict(db.execute("SELECT id, name FROM npc"))
    added = 0
    for point in own.get("points", []):
        npc, map_id, x, y = str(point["npc"]), str(point["map"]), float(point["x"]), float(point["y"])
        if npc not in names or db.execute("SELECT 1 FROM npc_point WHERE npc_id = ? AND map_id = ? AND x = ? AND y = ?",
                                          (npc, map_id, x, y)).fetchone():
            continue
        db.execute("INSERT INTO npc_point (npc_id, map_id, x, y, z, source) VALUES (?,?,?,?,?,'own')",
                   (npc, map_id, x, y, float(point.get("z", 0))))
        db.execute("UPDATE npc SET point_count = coalesce(point_count, 0) + 1 WHERE id = ?", (npc,))
        added += 1
    for source in own.get("quest_sources", []):
        npc = str(source["npc"])
        if npc in names:
            _name_source(db, int(source["quest"]), int(source["item"]), npc, names[npc])
    return added


def _name_source(db: sqlite3.Connection, quest: int, item: int, npc: str, name: str) -> None:
    row = db.execute("SELECT steps FROM quest WHERE id = ?", (quest,)).fetchone()
    if row and row[0]:
        steps = json.loads(row[0])
        for step in steps:
            if step.get("item") != item:
                continue
            step["npcs"] = list(dict.fromkeys(step.get("npcs", []) + [npc]))
            if all(known[0] != npc for known in step.get("from", [])):
                step.setdefault("from", []).append([npc, name])
                step["more"] = max(step.get("more", 0) - 1, 0)  # it was one of the unnamed
        db.execute("UPDATE quest SET steps = ? WHERE id = ?", (json.dumps(steps, ensure_ascii=False, separators=(",", ":")), quest))
    row = db.execute("SELECT steps FROM quest_guide WHERE quest_id = ?", (quest,)).fetchone()
    if row and row[0]:
        steps = json.loads(row[0])
        for step in steps:
            links = step.setdefault("links", [])
            if name.lower() in step.get("text", "").lower() and all(link.get("id") != int(npc) for link in links):
                links.append({"kind": "npcs", "id": int(npc), "name": name})
        db.execute("UPDATE quest_guide SET steps = ? WHERE quest_id = ?",
                   (json.dumps(steps, ensure_ascii=False, separators=(",", ":")), quest))
