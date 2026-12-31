"""core/pulse_db/prices.py: the client's price and class levels of an item."""

import sqlite3
import zipfile
from contextlib import closing

from core.pulse_db.prices import put_prices, read_prices

XML = """<?xml version="1.0"?><items>
<client_item><id>1</id><name>medal_a</name><price>0</price><quality>common</quality></client_item>
<client_item><id>2</id><name>sword_b</name><price>400</price><unit_sell_count>1</unit_sell_count><abyss_point>120</abyss_point>
  <abyss_item>MEDAL_A</abyss_item><abyss_item_count>3</abyss_item_count><quality>epic</quality><fighter>30</fighter><knight>35</knight>
  <bonus_attr1>maxhp 100</bonus_attr1><bonus_attr2>Pvpattackratio 5</bonus_attr2></client_item>
<client_item><id>3</id><name>book_c</name><price>50</price><skill_to_learn>X</skill_to_learn><priest>9</priest><cleric>0</cleric><chanter>0</chanter>
  <expire_time>4321</expire_time><bonus_attr_a1>pvpdefendratio 5</bonus_attr_a1></client_item>
<client_item><id>2</id><name>sword_dup</name><price>1</price></client_item>
</items>"""


def test_reads_prices_costs_and_class_levels(tmp_path):
    path = tmp_path / "items.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("client_items.xml", XML)
    rows = {row[0]: row for row in read_prices(path)}
    assert sorted(rows) == [1, 2, 3]  # the second record of an id is ignored
    assert rows[2] == (2, 400, 1, 120, 1, 3, None, 0, 4, "30,35,0,0,0,0,0,0", 0, 1, 0)  # the medal is found by its internal name
    assert rows[3][9] == "0,0,0,0,0,0,9,9" and rows[3][10] == 1  # «priest» only: both support classes, a skill book
    assert rows[3][11:] == (0, 4321)  # a random option line is not the item's own PvP; the item lasts 4321 minutes
    assert rows[1][11:] == (0, 0)


def test_puts_prices_into_an_existing_database_once(tmp_path):
    path = tmp_path / "items.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("client_items.xml", XML)
    db = tmp_path / "legacy.db"
    with closing(sqlite3.connect(db)) as connection, connection:
        connection.execute("CREATE TABLE item (id INTEGER PRIMARY KEY)")
        connection.execute("INSERT INTO item VALUES (2), (3)")
    assert put_prices(db, path) is True
    with closing(sqlite3.connect(db)) as connection:
        assert [r[:2] for r in connection.execute("SELECT * FROM item_price ORDER BY item_id")] == [(2, 400), (3, 50)]
    assert put_prices(db, path) is False  # the same rows: the file is not rewritten


def test_puts_the_merchants_own_price_rates_into_a_database(tmp_path):
    from core.pulse_db.prices import put_rates
    tsv = tmp_path / "vendor_prices.tsv"
    tsv.write_text("npc_id\titem_id\tsell_price_rate\n7\t2\t60000\n7\t3\t\n8\t2\t1500\n", encoding="utf-8")
    db = tmp_path / "pulse.db"
    assert put_rates(db, tsv) is True
    with closing(sqlite3.connect(db)) as connection:
        assert connection.execute("SELECT * FROM npc_price_rate ORDER BY npc_id").fetchall() == [("7", 2, 60000), ("8", 2, 1500)]
    assert put_rates(db, tsv) is False


def test_puts_the_divine_power_of_morph_recipes_into_a_database(tmp_path):
    from core.pulse_db.prices import put_recipe_dp
    xml = tmp_path / "client_combine_recipe.xml"
    xml.write_text("""<?xml version="1.0" encoding="utf-16"?><client_combine_recipes>
<client_combine_recipe><id>5</id><name>a</name><require_dp>200</require_dp></client_combine_recipe>
<client_combine_recipe><id>6</id><name>b</name></client_combine_recipe>
<client_combine_recipe><id>7</id><require_dp>4000</require_dp></client_combine_recipe></client_combine_recipes>""", encoding="utf-16")
    db = tmp_path / "pulse.db"
    with closing(sqlite3.connect(db)) as connection, connection:
        connection.execute("CREATE TABLE recipe (id INTEGER PRIMARY KEY)")
        connection.execute("INSERT INTO recipe VALUES (5), (6)")
    assert put_recipe_dp(db, xml) is True
    with closing(sqlite3.connect(db)) as connection:
        assert connection.execute("SELECT * FROM recipe_dp").fetchall() == [(5, 200)]  # only the recipes the database has
    assert put_recipe_dp(db, xml) is False


def test_gives_a_merchant_without_a_list_the_goods_the_site_names(tmp_path):
    from core.pulse_db.prices import put_site_goods
    tsv = tmp_path / "site_goods.tsv"
    tsv.write_text("npc_id\titem_id\n7\t2\n7\t99\n8\t2\n9\t2\n", encoding="utf-8")
    db = tmp_path / "pulse.db"
    with closing(sqlite3.connect(db)) as connection, connection:
        connection.execute("CREATE TABLE item (id INTEGER PRIMARY KEY)")
        connection.execute("CREATE TABLE npc (id TEXT PRIMARY KEY)")
        connection.execute("CREATE TABLE vendor_item (npc_id TEXT, item_id INTEGER, kind TEXT)")
        connection.execute("INSERT INTO item VALUES (2), (3)")
        connection.execute("INSERT INTO npc VALUES ('7'), ('8')")
        connection.execute("INSERT INTO vendor_item VALUES ('8', 3, 'trade_info')")
    assert put_site_goods(db, tsv) is True
    with closing(sqlite3.connect(db)) as connection:  # 8 has the client's own list, 9 and item 99 are not in the database
        assert connection.execute("SELECT * FROM vendor_item ORDER BY npc_id").fetchall() == [("7", 2, "site_trade"), ("8", 3, "trade_info")]
    assert put_site_goods(db, tsv) is False
