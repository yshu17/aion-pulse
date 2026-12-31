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
- item.name: the client's Russian strings are older than what the game and legacy.aiondb.ru show («Свиток ускорения» is
  «Свиток ускорения III», «Улучшенный свиток огня» is «Свиток огня IV»). Where Legacy and Empire differ the site agrees with
  Empire on 298 names of 303: those are data/site_names_legacy.tsv (id, name; from the saved pages). For an item the site
  does not show, Empire's name when only the rank is written differently, or in the CHECKED groups when a word is common.
  The card, the calculator's gear, the traders' goods and the recipe follow: a recipe finds its scroll by the name.
- item.spec, catalog_ord: Empire's card for an item of the same name without one («Свиток перерождения III»): the lists show
  only items with a card.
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
    numbered_name(legacy, empire) -> Empire's name when it differs from Legacy's only in how the rank is written, else None
    stone_slots(grade, optional) -> (manastone slots, of them optional) or None
    read_slot_bonus(catalog) -> {item id: the client's option_slot_bonus}
    gear_card(blocks, gear, item_type) -> the card's blocks in Empire's frame
    read_item_types(catalog) -> {item id: the client's item_type}

- gear_item.stones / stones_bonus (the calculator's manastone slots; the Legacy site's cards give none): Empire's card of the
  same item of the same grade, else the grade's count plus the client's optional slots (option_slot_bonus). On Empire's cards
  the rule holds for 92 % of the items up to level 50; the rest are items with 6 slots whatever their grade.
- item.spec of gear (the item card): the Legacy site's cards lack blocks Empire's show, so they get Empire's frame from the
  Legacy data: the rank (client item_type), the weapon's speed (hit count), «Усиление 0/15» and the manastone slots
  (gear_item.stones) with their level limit (Empire: item level 45-54 -> 60, 55-64 -> 70).
"""
from __future__ import annotations

import json
import math
import re
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT))
from build_bestiary_data import components, hull  # noqa: E402
from core.pulse_db.build import name_key, pack_spec, unpack_spec  # noqa: E402
from core.pulse_db.catalog import is_test_item  # noqa: E402
from core.pulse_db.collected_points import apply_collected  # noqa: E402
from core.pulse_db.skill_text import legacy_text  # noqa: E402

# The id groups (first three digits) where the Legacy site names every item it shows as Empire does: skill stones, recipe scrolls,
# potions, scrolls, boosters, manastones, godstones
CHECKED = {140, 152, 162, 164, 166, 167, 168}
_RANK_WORD = re.compile(r"\b(?:улучшенн|элитн)(?:ый|ая|ое|ые) ", re.I)
_RANK_TAIL = re.compile(r"(?: \([а-яё]+\)| [IVX]+)$")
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


# the manastone slots of an item of this grade without the optional ones (Empire's cards: common 1 … epic 5)
GRADE_SLOTS = {"common": 1, "rare": 2, "legend": 3, "unique": 4, "epic": 5}
STONE_GROUPS = ("sword", "mace", "dagger", "greatsword", "polearm", "staff", "bow", "spellbook", "orb", "shield")
STONE_PARTS = ("torso", "pants", "shoulder", "glove", "shoes")


def stone_slots(grade: str | None, optional: int) -> tuple[int, int] | None:
    base = GRADE_SLOTS.get(str(grade or ""))
    return None if base is None else (base + optional, optional)


def read_slot_bonus(catalog: Path) -> dict[int, int]:
    db = sqlite3.connect(f"file:{catalog.as_posix()}?mode=ro", uri=True)
    try:
        return {int(i): int(json.loads(f).get("option_slot_bonus") or 0)
                for i, f in db.execute("SELECT id, fields_json FROM entries WHERE section = 'items'")}
    finally:
        db.close()


def gear_stones(db: sqlite3.Connection, slot_bonus: dict[int, int]) -> tuple[int, int]:
    takes = lambda grp: grp in STONE_GROUPS or grp.rsplit("_", 1)[-1] in STONE_PARTS  # noqa: E731
    empire = {i: (g, s, b) for i, g, s, b in db.execute("SELECT id, grade, stones, stones_bonus FROM e.gear_item WHERE stones IS NOT NULL")}
    copied, ruled = [], []
    for item_id, grade, grp in db.execute("SELECT id, grade, grp FROM main.gear_item WHERE stones IS NULL").fetchall():
        if not takes(str(grp)):
            continue
        twin = empire.get(item_id)
        if twin and twin[0] == grade:
            copied.append((twin[1], twin[2] or 0, item_id))
        elif (slots := stone_slots(grade, slot_bonus.get(item_id, 0))):
            ruled.append((*slots, item_id))
    db.executemany("UPDATE main.gear_item SET stones = ?, stones_bonus = ? WHERE id = ?", copied + ruled)
    return len(copied), len(ruled)


RANKS = {"normal": "Обычный", "abyss": "Бездна", "draconic": "Драконий", "devanion": "Даэванион"}
SPEEDS = {1: "Быстрое", 2: "Обычное", 3: "Медленное", 4: "Очень медленное"}
ENCHANT_MAX = 15  # every Empire card with manastones says «Усиление 0/15»


def gear_card(blocks: list[dict], gear: dict, item_type: str | None) -> list[dict]:
    """A Legacy card in Empire's frame: rank, the weapon's speed, enchanting and manastones, from the Legacy data.

    gear: {"level", "basic" (dict), "stones", "stones_bonus", "enchant"} of gear_item; item_type: the client's item_type.
    What the card already has stays; a second run adds nothing.
    """
    out = [dict(b) for b in blocks]
    texts = [b.get("text", "") for b in out if b["kind"] == "text"]
    rank = RANKS.get(str(item_type or ""))
    if rank:
        pairs = next((b for b in out if b["kind"] == "pairs"), None)
        if pairs is None:
            out.insert(0, {"kind": "pairs", "rows": [["Ранг", f"[{rank}]"]]})
        elif not any(row[0] == "Ранг" for row in pairs["rows"]):
            pairs["rows"] = [["Ранг", f"[{rank}]"], *pairs["rows"]]
    speed = SPEEDS.get(int((gear.get("basic") or {}).get("hitcount") or 0))
    if speed and not any("кол-во ударов" in t for t in texts):
        first = next((i for i, b in enumerate(out) if b["kind"] == "hr"), None)
        if first is not None and first + 1 < len(out) and out[first + 1]["kind"] == "grid":
            out.insert(first + 1, {"kind": "text", "text": f"{speed} оружие, кол-во ударов: {int(gear['basic']['hitcount'])}",
                                   "style": "normal"})
    if gear.get("stones") and not any(b["kind"] == "stones" for b in out):
        if gear.get("enchant"):
            out += [{"kind": "hr"}, {"kind": "grid", "pairs": [["Усиление", f"0/{ENCHANT_MAX}"]], "dim": False}]
        top = (int(gear.get("level") or 1) + 5) // 10 * 10 + 10  # Empire: 45-54 -> 60, 55-64 -> 70
        out += [{"kind": "hr"},
                {"kind": "text", "text": f"Можно усилить магическими камнями {top}-го уровня и ниже.", "style": "normal"},
                {"kind": "stones", "count": int(gear["stones"]), "bonus": int(gear.get("stones_bonus") or 0)}]
    return out


def read_item_types(catalog: Path) -> dict[int, str]:
    db = sqlite3.connect(f"file:{catalog.as_posix()}?mode=ro", uri=True)
    try:
        return {int(i): str(json.loads(f).get("item_type") or "")
                for i, f in db.execute("SELECT id, fields_json FROM entries WHERE section = 'items'")}
    finally:
        db.close()


def gear_cards(db: sqlite3.Connection, item_types: dict[int, str]) -> int:
    """Puts every Legacy gear card with a description into Empire's frame (gear_card); returns the cards changed."""
    row = db.execute("SELECT value FROM main.meta WHERE key = 'spec_dict'").fetchone()
    if not row:
        return 0
    dictionary = bytes(row[0])
    changed = []
    query = ("SELECT g.id, g.level, g.basic, g.stones, g.stones_bonus, g.enchant, i.spec FROM main.gear_item g "
             "JOIN main.item i ON i.id = g.id WHERE i.spec IS NOT NULL")
    for item_id, level, basic, stones, bonus, enchant, blob in db.execute(query).fetchall():
        spec = unpack_spec(blob, dictionary)
        gear = {"level": level, "basic": json.loads(basic or "{}"), "stones": stones, "stones_bonus": bonus, "enchant": enchant}
        blocks = gear_card(spec.get("blocks", []), gear, item_types.get(item_id))
        if blocks != spec.get("blocks"):
            spec["blocks"] = blocks
            changed.append((pack_spec(json.dumps(spec, ensure_ascii=False, separators=(",", ":")), dictionary), item_id))
    db.executemany("UPDATE main.item SET spec = ? WHERE id = ?", changed)
    return len(changed)


def read_collected(path: Path) -> list[tuple[str, str, float, float]]:
    rows = [line.split("\t") for line in path.read_text(encoding="utf-8").splitlines() if line]
    return [(name, map_id, float(x), float(y)) for name, map_id, x, y in rows]


def numbered_name(legacy: str, empire: str) -> str | None:
    def bare(name: str) -> str:
        return name_key(_RANK_TAIL.sub("", _RANK_WORD.sub("", name, count=1)))
    return empire if legacy != empire and re.search(r" [IVX]+$", empire) and bare(legacy) == bare(empire) else None


def _words(name: str) -> set[str]:
    return {w[:4] for w in re.findall(r"[а-яa-z]{4,}", name_key(name))}


def item_names(db: sqlite3.Connection, site: dict[int, str]) -> int:
    """Give the items the names the game shows everywhere they are written; returns the items changed."""
    row = db.execute("SELECT value FROM main.meta WHERE key = 'spec_dict'").fetchone()
    dictionary = row[0].encode() if row and isinstance(row[0], str) else bytes(row[0]) if row else b""
    changed = 0
    for item_id, old, empire, spec in db.execute("SELECT i.id, i.name, x.name, i.spec FROM main.item i JOIN e.item x ON x.id = i.id "
                                                 "WHERE x.name <> i.name AND x.name <> ''").fetchall():
        name = site.get(item_id) or numbered_name(old, empire)
        if name is None and item_id // 1000000 in CHECKED and _words(old) & _words(empire):
            name = empire
        if name is None or name == old:
            continue
        changed += 1
        card = unpack_spec(spec, dictionary)
        if card and card.get("name"):
            spec = pack_spec(json.dumps(card | {"name": name}, ensure_ascii=False, separators=(",", ":")), dictionary)
        db.execute("UPDATE main.item SET name = ?, name_key = ?, spec = ? WHERE id = ?", (name, name_key(name), spec, item_id))
        db.execute("UPDATE main.gear_item SET name = ?, name_key = ? WHERE id = ?", (name, name_key(name), item_id))
        db.execute("UPDATE main.recipe SET name = ?, name_key = ? WHERE product = ? AND name = ?", (name, name_key(name), item_id, old))
        db.execute("UPDATE main.npc_stock SET name = ?, name_key = ? WHERE item_id = ?", (name, name_key(name), str(item_id)))
    return changed


def item_cards(db: sqlite3.Connection) -> int:
    """Empire's card for an item of the same name that Legacy has none for; such an item is not in the lists. Returns the cards added."""
    dictionaries = []
    for base in ("main", "e"):
        row = db.execute(f"SELECT value FROM {base}.meta WHERE key = 'spec_dict'").fetchone()
        if not row:
            return 0
        dictionaries.append(row[0].encode() if isinstance(row[0], str) else bytes(row[0]))
    last = db.execute("SELECT coalesce(max(catalog_ord), -1) FROM main.item").fetchone()[0]
    rows = [r for r in db.execute("SELECT i.id, i.name, x.spec, x.desc_key, x.category, x.kind, x.icon FROM main.item i JOIN e.item x ON x.id = i.id AND x.name = i.name "
                                  "WHERE i.spec IS NULL AND x.spec IS NOT NULL AND x.catalog_ord IS NOT NULL ORDER BY i.id").fetchall() if not is_test_item(r[1])]
    for step, (item_id, _name, spec, desc, category, kind, icon) in enumerate(rows, 1):
        text = json.dumps(unpack_spec(spec, dictionaries[1]), ensure_ascii=False, separators=(",", ":"))
        db.execute("UPDATE main.item SET spec = ?, desc_key = ?, catalog_ord = ?, category = coalesce(category, ?), kind = coalesce(kind, ?), icon = coalesce(icon, ?) WHERE id = ?",
                   (pack_spec(text, dictionaries[0]), desc, last + step, category, kind, icon, item_id))
    return len(rows)


def fill(legacy: Path, empire: Path, labels_path: Path, legacy_skills: dict[int, dict] | None = None,
         empire_skills: dict[int, dict] | None = None, slot_bonus: dict[int, int] | None = None,
         item_types: dict[int, str] | None = None, collected: Path | None = None, site_names: Path | None = None) -> dict[str, int]:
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
    site = {}
    if site_names is not None:
        site = {int(i): name for i, name in (line.split("\t", 1) for line in site_names.read_text(encoding="utf-8").splitlines() if "\t" in line)}
    stats["item_names"] = item_names(db, site)
    stats["item_cards"] = item_cards(db)
    stats["npc_description"] = db.execute(
        "UPDATE npc SET description = (SELECT x.description FROM e.npc x WHERE x.id = npc.id) WHERE coalesce(description, '') = '' "
        "AND coalesce((SELECT x.description FROM e.npc x WHERE x.id = npc.id), '') <> '' AND name = (SELECT x.name FROM e.npc x WHERE x.id = npc.id)").rowcount

    if collected is not None:  # before the areas: they are made from the points
        names = dict(line.split("\t")[:2] for line in (ROOT / "data" / "map_names.tsv").read_text(encoding="utf-8-sig").splitlines() if "\t" in line)
        stats["collected_points"] = apply_collected(db, read_collected(collected), names)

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
    if slot_bonus is not None:
        stats["gear_stones_empire"], stats["gear_stones_rule"] = gear_stones(db, slot_bonus)
    if item_types is not None:
        stats["gear_cards"] = gear_cards(db, item_types)
    db.commit()
    db.execute("DETACH e")
    db.close()
    return stats


if __name__ == "__main__":
    clients = ROOT / "client_extract"
    legacy_xml, empire_xml = clients / "legacy_catalog/raw/client_skills.xml", clients / "fresh_catalog/raw/client_skills.xml"
    skills = (read_skill_fields(legacy_xml), read_skill_fields(empire_xml)) if legacy_xml.is_file() and empire_xml.is_file() else (None, None)
    catalog = clients / "legacy_catalog/catalog.sqlite"
    bonus = read_slot_bonus(catalog) if catalog.is_file() else None
    types = read_item_types(catalog) if catalog.is_file() else None
    print(json.dumps(fill(ROOT / "data" / "pulse_legacy.db", ROOT / "data" / "pulse.db", ROOT / "data" / "maps" / "labels.tsv", *skills,
                          slot_bonus=bonus, item_types=types,
                          collected=ROOT / "data" / "collected_points_legacy.tsv", site_names=ROOT / "data" / "site_names_legacy.tsv"),
                     ensure_ascii=False))
    from refresh_quest_steps import refresh  # the NPCs have their names now
    print(refresh("legacy"))
