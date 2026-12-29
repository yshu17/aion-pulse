"""core/pulse_db/collected_points.py: places collected by NPC name, for NPCs the client gives no place."""

import sqlite3

from core.pulse_db.collected_points import apply_collected


def sample():
    db = sqlite3.connect(":memory:")
    db.executescript("""
        CREATE TABLE npc (id TEXT, name TEXT, listed INTEGER, point_count INTEGER, zone_names TEXT);
        CREATE TABLE npc_point (npc_id TEXT, map_id TEXT, x REAL, y REAL, z REAL, source TEXT);
        CREATE TABLE quest (giver TEXT, ender TEXT, steps TEXT);
        INSERT INTO npc VALUES ('1','Волк',1,0,''), ('2','Волк',1,0,''), ('3','Волк',1,0,''), ('5','Лис',1,0,''),
                               ('4','Лис',1,0,'Своё'), ('6','Страж',1,1,''), ('7','Скрытый',0,0,'');
        INSERT INTO npc_point VALUES ('6','100',1,1,0,'client');
        INSERT INTO quest VALUES ('2', NULL, '[{"npcs":["3"]}]');
    """)
    return db


ROWS = [("Волк", "100", 10.0, 20.0), ("Волк", "999", 1.0, 1.0), ("Лис", "100", 5.0, 5.0), ("Страж", "100", 7.0, 7.0),
        ("Скрытый", "100", 8.0, 8.0), ("Никто", "100", 9.0, 9.0)]


def test_points_go_to_the_quest_npcs_of_a_name_else_to_the_first_id_on_maps_the_database_has():
    db = sample()
    assert apply_collected(db, ROWS, {"100": "Зона"}) == 3
    assert db.execute("SELECT npc_id, map_id, x, y FROM npc_point WHERE source='collected' ORDER BY npc_id").fetchall() == [
        ("2", "100", 10.0, 20.0), ("3", "100", 10.0, 20.0), ("4", "100", 5.0, 5.0)]
    assert db.execute("SELECT point_count, zone_names FROM npc WHERE id IN ('2','4') ORDER BY id").fetchall() == [(1, "Зона"), (1, "Своё")]


def test_a_second_run_adds_nothing():
    db = sample()
    apply_collected(db, ROWS, {"100": "Зона"})
    assert apply_collected(db, ROWS, {"100": "Зона"}) == 0
    assert db.execute("SELECT count(*) FROM npc_point").fetchone()[0] == 4
