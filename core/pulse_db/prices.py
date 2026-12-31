"""The client's own prices and class levels of every item, for data/pulse.db (table ``item_price``).

    rows = read_prices(Path("client_extract/bestiary/items.zip"))   # [(item_id, price, ..., classes)], sorted by item id

Nothing is inferred: the client keeps one base price per item (kinah, plus Abyss points / a medal / a coin item) and, for every
class, the character level from which the class may use the item (0: it may not). ``classes`` is those eight levels joined by
commas in the order of ``CLASS_ORDER``; an item the client lists only for the archetype «priest» counts for both of its classes.
``pvp`` is 1 when the item's own bonus lines (``bonus_attrN``, not the random ``bonus_attr_a/b`` ones) add PvP attack or
defence; ``expire`` is the client's ``expire_time``, the minutes the item lasts (0: forever). The database's «Особые» filter.
"""

from __future__ import annotations

import csv
import re
import sqlite3
import xml.etree.ElementTree as ET
import zipfile
from contextlib import closing
from pathlib import Path

# the order the launcher shows classes in (the gear calculator's CLASSES): Гладиатор, Страж, Убийца, Стрелок, Волшебник, Заклинатель, Чародей, Целитель
CLASS_ORDER = ("fighter", "knight", "assassin", "ranger", "wizard", "elementalist", "chanter", "cleric")
QUALITY = {"junk": 0, "common": 0, "rare": 1, "legend": 2, "unique": 3, "epic": 4, "mythic": 5}


def _int(text: str | None) -> int:
    try:
        return int((text or "").strip() or 0)
    except ValueError:
        return 0


def class_levels(read) -> list[int]:
    """The eight class levels of an item; ``read(field)`` gives a client field's text."""
    levels = [_int(read(name)) for name in CLASS_ORDER]
    priest = _int(read("priest"))
    if priest:  # listed for the archetype only: both support classes
        for name in ("chanter", "cleric"):
            if not levels[CLASS_ORDER.index(name)]:
                levels[CLASS_ORDER.index(name)] = priest
    return levels


_OWN_BONUS = re.compile(r"bonus_attr\d+$")


def _pvp(fields: dict) -> bool:
    """True when one of the item's own bonus lines is PvP attack or PvP defence."""
    return any(_OWN_BONUS.match(k) and str(v).casefold().startswith(("pvpattackratio", "pvpdefendratio")) for k, v in fields.items())


def read_prices(items_zip: Path) -> list[tuple]:
    """(item_id, price, unit, abyss_point, abyss_item, abyss_count, extra_item, extra_count, quality, classes, book, pvp, expire) per item.

    ``abyss_item`` / ``extra_item`` are item ids (None: no such cost or its item is not in the client); ``book`` is 1 for a skill book.
    """
    nodes: list[dict] = []
    by_name: dict[str, int] = {}
    with zipfile.ZipFile(items_zip) as archive, archive.open("client_items.xml") as stream:
        for _, node in ET.iterparse(stream, events=("end",)):
            if node.tag != "client_item":
                continue
            item_id = _int(node.findtext("id"))
            if item_id:
                fields = {child.tag: (child.text or "").strip() for child in node}
                fields["id"] = item_id
                nodes.append(fields)
                by_name.setdefault(fields.get("name", "").casefold(), item_id)
            node.clear()
    rows, seen = [], set()
    for f in nodes:
        if f["id"] in seen:
            continue
        seen.add(f["id"])
        levels = class_levels(f.get)
        abyss_item = by_name.get(f.get("abyss_item", "").casefold()) if f.get("abyss_item") else None
        extra_item = by_name.get(f.get("extra_currency_item", "").casefold()) if f.get("extra_currency_item") else None
        rows.append((f["id"], _int(f.get("price")), _int(f.get("unit_sell_count")), _int(f.get("abyss_point")), abyss_item,
                     _int(f.get("abyss_item_count")), extra_item, _int(f.get("extra_currency_item_count")),
                     QUALITY.get(f.get("quality", ""), 0), ",".join(map(str, levels)), 1 if f.get("skill_to_learn") else 0,
                     1 if _pvp(f) else 0, _int(f.get("expire_time"))))
    return sorted(rows)


def put_prices(db: Path, items_zip: Path) -> bool:
    """Write ``item_price`` into an existing database (the Legacy one is not built by build.py), for the items it has.

    True when the database changed; the same rows again leave the file untouched, so its pack stays the same.
    """
    schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
    start = schema.index("CREATE TABLE item_price")
    create = schema[start:schema.index("\n);", start) + 3]
    with closing(sqlite3.connect(db)) as connection:
        known = {row[0] for row in connection.execute("SELECT id FROM item")}
        rows = [row for row in read_prices(items_zip) if row[0] in known]
        there = connection.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'item_price'").fetchone()
        if there and connection.execute("SELECT * FROM item_price ORDER BY item_id").fetchall() == rows:
            return False
        with connection:
            connection.execute("DROP TABLE IF EXISTS item_price")
            connection.execute(create)
            connection.executemany("INSERT INTO item_price VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
    return True


def read_rates(vendor_prices: Path) -> list[tuple]:
    """(npc_id, item_id, rate) of the goods with a price rate of the merchant's own (tools/export_item_prices.py), sorted."""
    with vendor_prices.open(encoding="utf-8", newline="") as stream:
        rows = {(r["npc_id"], int(r["item_id"]), int(r["sell_price_rate"]))
                for r in csv.DictReader(stream, delimiter="\t", quoting=csv.QUOTE_NONE) if r["sell_price_rate"]}
    return sorted(rows)


def put_rates(db: Path, vendor_prices: Path) -> bool:
    """Write ``npc_price_rate`` into a database. True when it changed; the same rows again leave the file untouched."""
    schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
    start = schema.index("CREATE TABLE npc_price_rate")
    create = schema[start:schema.index("\n);", start) + 3]
    rows = read_rates(vendor_prices)
    with closing(sqlite3.connect(db)) as connection:
        there = connection.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'npc_price_rate'").fetchone()
        if there and connection.execute("SELECT * FROM npc_price_rate ORDER BY npc_id, item_id").fetchall() == rows:
            return False
        with connection:
            connection.execute("DROP TABLE IF EXISTS npc_price_rate")
            connection.execute(create)
            connection.executemany("INSERT INTO npc_price_rate VALUES (?,?,?)", rows)
    return True


def put_recipe_dp(db: Path, recipes_xml: Path) -> bool:
    """Write ``recipe_dp`` (the divine power of the morphs) for the recipes a database has. True when it changed."""
    schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
    start = schema.index("CREATE TABLE recipe_dp")
    create = schema[start:schema.index("\n);", start) + 3]
    with closing(sqlite3.connect(db)) as connection:
        known = {row[0] for row in connection.execute("SELECT id FROM recipe")}
        found = {_int(node.findtext("id")): _int(node.findtext("require_dp")) for node in ET.parse(recipes_xml).getroot()}
        rows = sorted((recipe, dp) for recipe, dp in found.items() if dp and recipe in known)
        there = connection.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'recipe_dp'").fetchone()
        if there and connection.execute("SELECT * FROM recipe_dp ORDER BY recipe_id").fetchall() == rows:
            return False
        with connection:
            connection.execute("DROP TABLE IF EXISTS recipe_dp")
            connection.execute(create)
            connection.executemany("INSERT INTO recipe_dp VALUES (?,?)", rows)
    return True


def put_site_goods(db: Path, site_goods: Path) -> bool:
    """Add the goods of the merchants the client gives no list of (``vendor_item.kind`` ``site_trade``), as legacy.aiondb.ru names them.

    data/site_goods.tsv: the merchants of Reshanta (fortress quartermasters and base shops). True when the database changed.
    """
    with site_goods.open(encoding="utf-8", newline="") as stream:
        listed = {(r["npc_id"], int(r["item_id"])) for r in csv.DictReader(stream, delimiter="\t")}
    with closing(sqlite3.connect(db)) as connection:
        items = {row[0] for row in connection.execute("SELECT id FROM item")}
        npcs = {row[0] for row in connection.execute("SELECT id FROM npc")}
        npcs -= {row[0] for row in connection.execute("SELECT DISTINCT npc_id FROM vendor_item WHERE kind <> 'site_trade'")}
        there = set(connection.execute("SELECT npc_id, item_id FROM vendor_item WHERE kind = 'site_trade'").fetchall())
        rows = sorted((npc, item) for npc, item in listed - there if npc in npcs and item in items)
        if not rows:
            return False
        with connection:
            connection.executemany("INSERT INTO vendor_item (npc_id, item_id, kind) VALUES (?,?,'site_trade')", rows)
    return True
