"""Places collected by NPC name (data/collected_points_legacy.tsv: name, map id, x, y), for NPCs that have none.

``apply_collected(db, rows, map_names) -> number of points added``. Only listed NPCs without places of their own, and only
on maps the database already has places on. A name may belong to several ids and the list does not say which: the ids some
quest needs take the places, else the first id. The NPC's empty «zone_names» gets the maps' names. Adds nothing on a
second run; the caller commits.
"""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict


def _quest_npcs(db: sqlite3.Connection) -> set[str]:
    needed: set[str] = set()
    for giver, ender, steps in db.execute("SELECT giver, ender, steps FROM quest"):
        needed.update(str(i) for i in (giver, ender) if i)
        for step in json.loads(steps or "[]"):
            needed.update(step.get("npcs", []))
    return needed


def apply_collected(db: sqlite3.Connection, rows: list[tuple[str, str, float, float]], map_names: dict[str, str]) -> int:
    maps = {r[0] for r in db.execute("SELECT DISTINCT map_id FROM npc_point WHERE source <> 'collected'")}
    placed = {r[0] for r in db.execute("SELECT DISTINCT npc_id FROM npc_point")}
    free: dict[str, list[str]] = defaultdict(list)
    for npc_id, name in db.execute("SELECT id, name FROM npc WHERE listed = 1 AND name <> ''"):
        if npc_id not in placed:
            free[name].append(npc_id)
    done = {r[0] for r in db.execute("SELECT n.name FROM npc n JOIN npc_point p ON p.npc_id = n.id WHERE p.source = 'collected'")}
    places: dict[str, set[tuple[str, float, float]]] = defaultdict(set)
    for name, map_id, x, y in rows:
        if name in free and name not in done and map_id in maps:
            places[name].add((map_id, x, y))
    needed, added = _quest_npcs(db), 0
    for name, found in places.items():
        for npc_id in [i for i in free[name] if i in needed] or [min(free[name], key=lambda i: (len(i), i))]:
            db.executemany("INSERT INTO npc_point (npc_id, map_id, x, y, z, source) VALUES (?,?,?,?,0,'collected')",
                           [(npc_id, *p) for p in sorted(found)])
            zones = ", ".join(dict.fromkeys(map_names[p[0]] for p in sorted(found) if p[0] in map_names))
            db.execute("UPDATE npc SET point_count = coalesce(point_count, 0) + ?, "
                       "zone_names = CASE WHEN coalesce(zone_names, '') = '' THEN ? ELSE zone_names END WHERE id = ?",
                       (len(found), zones, npc_id))
            added += len(found)
    return added
