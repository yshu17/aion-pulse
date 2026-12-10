"""Fill what data/pulse_legacy.db lacks: from its own points and from Empire's record of the same id.

    python -P tools/fill_legacy_gaps.py            (after trim_50.py; a second run changes nothing more)

What it writes into the Legacy base (Empire's data/pulse.db is only read):
- npc_area, npc_region: the NPC's points grouped into approximate areas (the bestiary's grouping, build_bestiary_data.py);
  an area's name is Empire's region of the same NPC on the same map, else the nearest label of the map
  (data/maps/labels.tsv, within LABEL_REACH game units). Both tables are written anew.
- quest.giver / quest.ender and quest_guide.giver(_name) / ender(_name): Empire's, where Legacy has none and Legacy has that NPC
  (the same id and the same name).
  Legacy's site names only the giver, and where both bases name one they agree on all 1630 quests.
- item.kind: Empire's, where Legacy has none (where both have one they agree on all 8885 items).
- npc.description: Empire's, where Legacy has none and the NPC has the same name.
- skill_damage.text (the skill's text with its numbers, core/pulse_db/skill_text.py): a hole of the site's text («с
  вероятностью %.») filled, and a text for a skill the site has none of when every number is known. The numbers come from
  Legacy's own client (a condition's chance, the cast distance) and from Empire's text only where both clients give the
  effect the same fields and only for the kinds both sites agree on then (stat bonuses, durations, conditions). Damage and
  healing are never Empire's: they differ with the same client fields. A number the Legacy site prints is never replaced.
  The client fields come from the clients' client_skills.xml (client_extract/*_catalog/raw); without them this step is skipped.

    area_rows(points, empire_regions, labels) -> (npc_area rows, npc_region rows)
    nearest_label(labels, x, y) -> the name of the closest label within LABEL_REACH, or None
    fill(legacy, empire, labels_path, legacy_skills=None, empire_skills=None) -> counts of what changed
    read_skill_fields(path) -> {skill id: {client field: value}} of a client_skills.xml
"""
from __future__ import annotations

import json
import math
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT))
from build_bestiary_data import components, hull  # noqa: E402
from core.pulse_db.skill_text import legacy_text  # noqa: E402

LABEL_REACH = 600.0  # game units: a label farther away does not name an area


def nearest_label(labels: list[tuple[float, float, str]], x: float, y: float) -> str | None:
    best = min(((math.hypot(x - lx, y - ly), name) for lx, ly, name in labels), default=None)
    return best[1] if best and best[0] <= LABEL_REACH else None


def area_rows(points: dict[tuple[str, str], list[tuple[float, float]]], empire_regions: dict[tuple[str, str], list[str]],
              labels: dict[str, list[tuple[float, float, str]]]) -> tuple[list[tuple], list[tuple]]:
    areas, regions = [], set()
    for (npc_id, map_id), pts in sorted(points.items()):
        known = sorted(empire_regions.get((npc_id, map_id), []))
        groups = components([{"x": x, "y": y} for x, y in pts])
        for n, group in enumerate(sorted(groups, key=lambda g: (-len(g), g[0]["x"], g[0]["y"])), 1):
            cx = round(sum(p["x"] for p in group) / len(group), 2)
            cy = round(sum(p["y"] for p in group) / len(group), 2)
            label = None if known else nearest_label(labels.get(map_id, []), cx, cy)
            names = known or ([label] if label else [])
            areas.append((npc_id, map_id, f"{npc_id}:{map_id}:{n}", len(group), cx, cy, json.dumps(names, ensure_ascii=False),
                          json.dumps(hull([(p["x"], p["y"]) for p in group]), separators=(",", ":"))))
            regions.update((npc_id, map_id, name) for name in names)
    return areas, sorted(regions)


def read_labels(path: Path) -> dict[str, list[tuple[float, float, str]]]:
    out: dict[str, list[tuple[float, float, str]]] = defaultdict(list)
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not line or line.startswith("#"):
            continue
        map_id, _level, x, y, name = line.split("\t")[:5]
        out[map_id].append((float(x), float(y), name.replace("|", " ")))
    return out


def read_skill_fields(path: Path) -> dict[int, dict[str, str]]:
    """Every skill of a client_skills.xml (UTF-16) with its non-empty fields."""
    import xml.etree.ElementTree as ET
    out: dict[int, dict[str, str]] = {}
    for _event, node in ET.iterparse(path):
        if node.tag != "skill_base_client":
            continue
        fields = {child.tag: (child.text or "").strip() for child in node}
        node.clear()
        if fields.get("id", "").isdigit():
            out[int(fields["id"])] = {k: v for k, v in fields.items() if v}
    return out


def skill_texts(db: sqlite3.Connection, legacy_skills: dict[int, dict], empire_skills: dict[int, dict]) -> tuple[int, int]:
    """skill_damage.text repaired and added as the module docstring says; (repaired, added)."""
    site = dict(db.execute("SELECT skill_id, text FROM main.skill_damage"))
    empire_text = dict(db.execute("SELECT skill_id, text FROM e.skill_damage"))
    empire_template = dict(db.execute("SELECT id, description FROM e.skill"))
    repaired, added = [], []
    for skill_id, template in db.execute("SELECT id, description FROM main.skill WHERE instr(description, '[%') > 0").fetchall():
        fields = legacy_skills.get(skill_id)
        if fields is None:
            continue
        text, whole = legacy_text(template, site.get(skill_id), fields, empire_template.get(skill_id), empire_text.get(skill_id),
                                  empire_skills.get(skill_id))
        if skill_id in site:
            if text != " ".join(site[skill_id].split()):
                repaired.append((text, skill_id))
        elif whole:
            added.append((skill_id, text))
    db.executemany("UPDATE main.skill_damage SET text = ? WHERE skill_id = ?", repaired)
    db.executemany("INSERT INTO main.skill_damage (skill_id, text) VALUES (?, ?)", added)
    return len(repaired), len(added)


def fill(legacy: Path, empire: Path, labels_path: Path, legacy_skills: dict[int, dict] | None = None,
         empire_skills: dict[int, dict] | None = None) -> dict[str, int]:
    db = sqlite3.connect(legacy)
    db.execute("ATTACH ? AS e", (str(empire),))
    stats: dict[str, int] = {}
    # an NPC Legacy has under the same id and the same name: a few ids name another NPC in each base
    own = "SELECT l.id FROM main.npc l JOIN e.npc x ON x.id = l.id AND x.name = l.name"
    stats["quest_giver"] = db.execute(
        f"UPDATE quest SET giver = (SELECT x.giver FROM e.quest x WHERE x.id = quest.id) WHERE coalesce(giver, '') = '' "
        f"AND (SELECT x.giver FROM e.quest x WHERE x.id = quest.id) IN ({own})").rowcount
    stats["quest_ender"] = db.execute(
        f"UPDATE quest SET ender = (SELECT x.ender FROM e.quest x WHERE x.id = quest.id) WHERE coalesce(ender, '') = '' "
        f"AND (SELECT x.ender FROM e.quest x WHERE x.id = quest.id) IN ({own})").rowcount
    for side in ("giver", "ender"):
        db.execute(
            f"UPDATE quest_guide SET {side} = (SELECT x.{side} FROM e.quest_guide x WHERE x.quest_id = quest_guide.quest_id), "
            f"{side}_name = (SELECT x.{side}_name FROM e.quest_guide x WHERE x.quest_id = quest_guide.quest_id) "
            f"WHERE coalesce({side}, '') = '' AND (SELECT x.{side} FROM e.quest_guide x WHERE x.quest_id = quest_guide.quest_id) IN ({own})")
    stats["item_kind"] = db.execute(
        "UPDATE item SET kind = (SELECT x.kind FROM e.item x WHERE x.id = item.id) WHERE kind IS NULL "
        "AND (SELECT x.kind FROM e.item x WHERE x.id = item.id) IS NOT NULL").rowcount
    stats["npc_description"] = db.execute(
        "UPDATE npc SET description = (SELECT x.description FROM e.npc x WHERE x.id = npc.id) WHERE coalesce(description, '') = '' "
        "AND coalesce((SELECT x.description FROM e.npc x WHERE x.id = npc.id), '') <> '' AND name = (SELECT x.name FROM e.npc x WHERE x.id = npc.id)").rowcount

    points: dict[tuple[str, str], list[tuple[float, float]]] = defaultdict(list)
    for npc_id, map_id, x, y in db.execute("SELECT npc_id, map_id, x, y FROM main.npc_point ORDER BY rowid"):
        points[(str(npc_id), str(map_id))].append((float(x), float(y)))
    empire_regions: dict[tuple[str, str], list[str]] = defaultdict(list)
    for npc_id, map_id, name in db.execute(f"SELECT npc_id, map_id, name FROM e.npc_region WHERE npc_id IN ({own})"):
        empire_regions[(str(npc_id), str(map_id))].append(name)
    areas, regions = area_rows(points, empire_regions, read_labels(labels_path))
    db.execute("DELETE FROM main.npc_area")
    db.execute("DELETE FROM main.npc_region")
    db.executemany("INSERT INTO main.npc_area (npc_id, map_id, area_id, point_count, center_x, center_y, names, polygon) "
                   "VALUES (?,?,?,?,?,?,?,?)", areas)
    db.executemany("INSERT INTO main.npc_region (npc_id, map_id, name) VALUES (?,?,?)", regions)
    stats["npc_area"], stats["npc_region"] = len(areas), len(regions)
    if legacy_skills is not None and empire_skills is not None:
        stats["skill_text_repaired"], stats["skill_text_added"] = skill_texts(db, legacy_skills, empire_skills)
    db.commit()
    db.execute("DETACH e")
    db.close()
    return stats


if __name__ == "__main__":
    clients = ROOT / "client_extract"
    legacy_xml, empire_xml = clients / "legacy_catalog/raw/client_skills.xml", clients / "fresh_catalog/raw/client_skills.xml"
    skills = (read_skill_fields(legacy_xml), read_skill_fields(empire_xml)) if legacy_xml.is_file() and empire_xml.is_file() else (None, None)
    print(json.dumps(fill(ROOT / "data" / "pulse_legacy.db", ROOT / "data" / "pulse.db", ROOT / "data" / "maps" / "labels.tsv", *skills),
                     ensure_ascii=False))
