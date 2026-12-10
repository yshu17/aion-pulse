"""tools/fill_legacy_gaps.py: what the Legacy base lacks, filled from its own points and from Empire's same records."""

import sqlite3
from pathlib import Path

from tools.fill_legacy_gaps import area_rows, fill, gear_card, nearest_label

SCHEMA = (Path(__file__).resolve().parents[1] / "core" / "pulse_db" / "schema.sql").read_text(encoding="utf-8")


def test_nearest_label_is_the_closest_name_within_reach():
    labels = [(0.0, 0.0, "Деревня"), (500.0, 0.0, "Лес")]
    assert nearest_label(labels, 40, 10) == "Деревня"
    assert nearest_label(labels, 460, 0) == "Лес"
    assert nearest_label(labels, 5000, 5000) is None
    assert nearest_label([], 0, 0) is None


def test_areas_group_close_points_and_take_empire_names_first_then_the_map_label():
    points = {("1", "100"): [(0.0, 0.0), (10.0, 5.0), (20.0, 0.0), (900.0, 900.0)], ("2", "100"): [(500.0, 0.0)]}
    labels = {"100": [(0.0, 0.0, "Деревня"), (500.0, 0.0, "Лес"), (900.0, 900.0, "Скала")]}
    areas, regions = area_rows(points, {("1", "100"): ["Старая роща"]}, labels)
    by_id = {a[2]: a for a in areas}
    assert sorted(by_id) == ["1:100:1", "1:100:2", "2:100:1"]
    first = by_id["1:100:1"]
    assert first[:4] == ("1", "100", "1:100:1", 3) and first[6] == '["Старая роща"]'  # Empire's name for this NPC on this map
    assert by_id["2:100:1"][6] == '["Лес"]'  # an NPC Empire does not name: the nearest label of the map
    assert sorted(regions) == [("1", "100", "Старая роща"), ("2", "100", "Лес")]


def _base(path: Path, rows: str) -> None:
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    db.executescript(rows)
    db.commit()
    db.close()


def test_fill_takes_only_what_legacy_lacks_and_only_for_npcs_it_has(tmp_path):
    legacy, empire = tmp_path / "legacy.db", tmp_path / "empire.db"
    _base(legacy, """
        INSERT INTO npc (id, name, name_key, source) VALUES ('10', 'Майер', 'майер', 'client'), ('11', 'Кабан', 'кабан', 'client');
        INSERT INTO npc_point (npc_id, map_id, x, y, z, source) VALUES ('11', '100', 0, 0, 0, 'client'), ('11', '100', 10, 0, 0, 'client');
        INSERT INTO item (id, name, name_key, kind) VALUES (1, 'Меч', 'меч', NULL), (2, 'Щит', 'щит', 'Щит');
        INSERT INTO quest (id, name, name_key, giver, ender) VALUES (5, 'Носки', 'носки', NULL, NULL), (6, 'Чужое', 'чужое', '10', NULL), (7, 'Подмена', 'подмена', NULL, NULL);
        INSERT INTO quest_guide (quest_id, giver, ender) VALUES (5, NULL, NULL);
    """)
    _base(empire, """
        INSERT INTO npc (id, name, name_key, source, description) VALUES ('10', 'Майер', 'майер', 'client', 'Юная даэв'),
          ('99', 'Нет в Legacy', 'нет', 'client', ''), ('11', 'Другой NPC', 'другой npc', 'client', 'Чужое описание');
        INSERT INTO npc_region (npc_id, map_id, name) VALUES ('11', '100', 'Поле');
        INSERT INTO item (id, name, name_key, kind) VALUES (1, 'Меч', 'меч', 'Меч'), (2, 'Щит', 'щит', 'Другой');
        INSERT INTO quest (id, name, name_key, giver, ender) VALUES (5, 'Носки', 'носки', '10', '10'), (6, 'Чужое', 'чужое', '10', '99'), (7, 'Подмена', 'подмена', '11', '11');
        INSERT INTO quest_guide (quest_id, giver, giver_name, ender, ender_name) VALUES (5, '10', 'Майер', '10', 'Майер');
    """)
    labels = tmp_path / "labels.tsv"
    labels.write_text("# labels\n100\tmain\t0\t0\tДеревня\n", encoding="utf-8")
    stats = fill(legacy, empire, labels)
    db = sqlite3.connect(legacy)
    # 99 is not in Legacy; 11 is another NPC there (another name): neither is taken
    assert db.execute("SELECT giver, ender FROM quest ORDER BY id").fetchall() == [("10", "10"), ("10", None), (None, None)]
    assert db.execute("SELECT description FROM npc WHERE id = '11'").fetchone() == (None,)
    assert db.execute("SELECT giver, giver_name, ender, ender_name FROM quest_guide").fetchall() == [("10", "Майер", "10", "Майер")]
    assert db.execute("SELECT kind FROM item ORDER BY id").fetchall() == [("Меч",), ("Щит",)]  # its own kind stays
    assert db.execute("SELECT description FROM npc WHERE id = '10'").fetchone() == ("Юная даэв",)
    # Empire's 11 is another NPC: its region is not taken, the map's label names the area
    assert db.execute("SELECT npc_id, map_id, name FROM npc_region").fetchall() == [("11", "100", "Деревня")]
    assert db.execute("SELECT npc_id, point_count FROM npc_area").fetchall() == [("11", 2)]
    assert stats["quest_giver"] == 1 and stats["quest_ender"] == 1 and stats["item_kind"] == 1
    assert fill(legacy, empire, labels)["quest_giver"] == 0  # a second run changes nothing more


def test_fill_repairs_skill_texts_from_the_clients_and_empire(tmp_path):
    legacy, empire = tmp_path / "legacy.db", tmp_path / "empire.db"
    tpl = "Яд с вероятностью [%e1.Provoker.ConditionProb]%%. Атака +[%e2.StatUp.Value]."
    _base(legacy, f"""
        INSERT INTO skill (id, internal_name, name, name_key, description) VALUES (1, 'AS_A', 'Яд', 'яд', '{tpl}'),
          (2, 'AS_B', 'Сила', 'сила', 'Атака +[%e1.StatUp.Value].'), (3, 'AS_C', 'Иное', 'иное', 'Атака +[%e1.StatUp.Value].');
        INSERT INTO skill_damage (skill_id, text) VALUES (1, 'Яд с вероятностью %. Атака +5.');
    """)
    _base(empire, """
        INSERT INTO skill (id, internal_name, name, name_key, description) VALUES (2, 'AS_B', 'Сила', 'сила', 'Атака +[%e1.StatUp.Value].'),
          (3, 'AS_C', 'Иное', 'иное', 'Атака +[%e1.StatUp.Value].');
        INSERT INTO skill_damage (skill_id, text) VALUES (2, 'Атака +32.'), (3, 'Атака +40.');
    """)
    labels = tmp_path / "labels.tsv"
    labels.write_text("", encoding="utf-8")
    legacy_fields = {1: {"effect1_reserved_cond1_prob2": "20"}, 2: {"effect1_reserved2": "32"}, 3: {"effect1_reserved2": "41"}}
    empire_fields = {2: {"effect1_reserved2": "32"}, 3: {"effect1_reserved2": "40"}}
    stats = fill(legacy, empire, labels, legacy_fields, empire_fields)
    db = sqlite3.connect(legacy)
    assert db.execute("SELECT skill_id, text FROM skill_damage ORDER BY skill_id").fetchall() == [
        (1, "Яд с вероятностью 20%. Атака +5."),  # the hole from Legacy's own client, the site's 5 stays
        (2, "Атака +32."),                         # the same effect in both clients: Empire's number
    ]                                              # 3: the clients differ (41 / 40): nothing
    assert stats["skill_text_repaired"] == 1 and stats["skill_text_added"] == 1
    again = fill(legacy, empire, labels, legacy_fields, empire_fields)
    assert again["skill_text_repaired"] == 0 and again["skill_text_added"] == 0


def test_stone_slots_are_the_grade_s_count_and_the_client_s_optional_slots():
    from tools.fill_legacy_gaps import stone_slots
    assert stone_slots("common", 0) == (1, 0)
    assert stone_slots("rare", 1) == (3, 1)
    assert stone_slots("legend", 0) == (3, 0)
    assert stone_slots("unique", 2) == (6, 2)
    assert stone_slots("epic", 1) == (6, 1)
    assert stone_slots("junk", 0) is None  # a grade the rule does not know: no slots rather than a guess


def test_fill_gives_gear_its_stone_slots_from_empire_first_then_from_the_grade(tmp_path):
    legacy, empire = tmp_path / "legacy.db", tmp_path / "empire.db"
    gear = "INSERT INTO gear_item (id, name, name_key, grade, level, slot, grp, classes, basic, bonus, stones, stones_bonus, enchant) VALUES "
    _base(empire, gear + "(1, 'Меч', 'меч', 'unique', 50, 'main', 'sword', '[]', '{}', '[]', 6, 0, 1),"
                         "(2, 'Посох', 'посох', 'rare', 50, 'main', 'staff', '[]', '{}', '[]', 2, 0, 1);")
    _base(legacy, gear + "(1, 'Меч', 'меч', 'unique', 50, 'main', 'sword', '[]', '{}', '[]', NULL, NULL, 1),"
                         "(2, 'Посох', 'посох', 'legend', 50, 'main', 'staff', '[]', '{}', '[]', NULL, NULL, 1),"
                         "(3, 'Лук', 'лук', 'rare', 40, 'main', 'bow', '[]', '{}', '[]', NULL, NULL, 1),"
                         "(4, 'Серьга', 'серьга', 'rare', 40, 'earring', 'earring', '[]', '{}', '[]', NULL, NULL, 0);")
    labels = tmp_path / "labels.tsv"
    labels.write_text("", encoding="utf-8")
    stats = fill(legacy, empire, labels, slot_bonus={2: 1, 3: 1, 4: 1})
    db = sqlite3.connect(legacy)
    got = dict((i, (s, b)) for i, s, b in db.execute("SELECT id, stones, stones_bonus FROM gear_item"))
    assert got[1] == (6, 0)  # Empire's card of the same item and grade
    assert got[2] == (4, 1)  # Empire's item has another grade: the rule, legend 3 + the client's optional one
    assert got[3] == (3, 1)
    assert got[4] == (None, None)  # jewellery takes no manastones
    assert stats["gear_stones_empire"] == 1 and stats["gear_stones_rule"] == 2


SPEAR = [{"kind": "pairs", "rows": [["Тип", "Копье"]]},
         {"kind": "warning", "text": "Можно использовать с 50-го уровня."},
         {"kind": "hr"},
         {"kind": "grid", "pairs": [["Атака", "251-467"]], "dim": False},
         {"kind": "hr"},
         {"kind": "grid", "pairs": [["Физ. атака", "+36"]], "dim": False}]


def test_gear_card_gets_empire_s_frame_from_the_legacy_data():
    gear = {"level": 50, "basic": {"hitcount": 4}, "stones": 5, "stones_bonus": 0, "enchant": 1}
    blocks = gear_card(SPEAR, gear, "normal")
    assert blocks[0] == {"kind": "pairs", "rows": [["Ранг", "[Обычный]"], ["Тип", "Копье"]]}
    assert blocks[3] == {"kind": "text", "text": "Очень медленное оружие, кол-во ударов: 4", "style": "normal"}
    assert blocks[4]["pairs"] == [["Атака", "251-467"]]
    assert blocks[-5:] == [
        {"kind": "hr"},
        {"kind": "grid", "pairs": [["Усиление", "0/15"]], "dim": False},
        {"kind": "hr"},
        {"kind": "text", "text": "Можно усилить магическими камнями 60-го уровня и ниже.", "style": "normal"},
        {"kind": "stones", "count": 5, "bonus": 0},
    ]
    assert gear_card(blocks, gear, "normal") == blocks  # a second run adds nothing


def test_gear_card_stone_level_rank_and_what_it_leaves_out():
    sword = [{"kind": "pairs", "rows": [["Тип", "Меч"]]}, {"kind": "hr"}, {"kind": "grid", "pairs": [], "dim": False}]
    blocks = gear_card(sword, {"level": 55, "basic": {"hitcount": 2}, "stones": 3, "stones_bonus": 1, "enchant": 1}, "abyss")
    assert blocks[0]["rows"][0] == ["Ранг", "[Бездна]"]
    assert {"kind": "text", "text": "Обычное оружие, кол-во ударов: 2", "style": "normal"} in blocks
    assert blocks[-2]["text"] == "Можно усилить магическими камнями 70-го уровня и ниже."
    assert blocks[-1] == {"kind": "stones", "count": 3, "bonus": 1}
    ring = [{"kind": "pairs", "rows": [["Тип", "Кольцо"]]}, {"kind": "hr"}, {"kind": "grid", "pairs": [], "dim": False}]
    plain = gear_card(ring, {"level": 30, "basic": {}, "stones": None, "stones_bonus": None, "enchant": 0}, None)
    assert plain == ring  # no rank known, no hits, no stones: nothing to add
