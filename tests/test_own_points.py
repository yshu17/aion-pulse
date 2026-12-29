"""Places and quest sources written down by hand (data/own_points.json), put into a game database."""

import json
import sqlite3
from pathlib import Path

from core.pulse_db.own_points import apply_own

SCHEMA = Path(__file__).resolve().parent.parent / "core" / "pulse_db" / "schema.sql"
OWN = {
    "points": [{"npc": "212956", "map": "220020000", "x": 2146.0, "y": 387.0},
               {"npc": "212956", "map": "220020000", "x": 2298.0, "y": 446.6},
               {"npc": "999999", "map": "220020000", "x": 1.0, "y": 1.0}],  # not in this database
    "quest_sources": [{"quest": 2463, "item": 182204237, "npc": "212956"}],
}


def database() -> sqlite3.Connection:
    db = sqlite3.connect(":memory:")
    db.executescript(SCHEMA.read_text(encoding="utf-8"))
    db.execute("INSERT INTO npc (id, name, name_key, source) VALUES ('212956', 'Красный деревянный ящик', '', 'client')")
    steps = [{"do": "loot", "item": 186000029, "count": 50, "from": [], "more": 47},
             {"do": "loot", "item": 182204237, "count": 1, "from": [], "more": 16}]
    db.execute("INSERT INTO quest (id, name, name_key, steps) VALUES (2463, 'О сокровищах', '', ?)", (json.dumps(steps),))
    guide = [{"text": "Найдите красный деревянный ящик.", "links": []}]
    db.execute("INSERT INTO quest_guide (quest_id, steps) VALUES (2463, ?)", (json.dumps(guide, ensure_ascii=False),))
    return db


def test_points_go_in_once_and_are_counted():
    db = database()
    apply_own(db, OWN)
    apply_own(db, OWN)  # a second run adds nothing
    rows = db.execute("SELECT x, y, source FROM npc_point WHERE npc_id = '212956' ORDER BY x").fetchall()
    assert rows == [(2146.0, 387.0, "own"), (2298.0, 446.6, "own")]
    assert db.execute("SELECT point_count FROM npc WHERE id = '212956'").fetchone() == (2,)
    assert db.execute("SELECT count(*) FROM npc_point WHERE npc_id = '999999'").fetchone() == (0,)


def test_the_quest_names_the_source_of_its_item():
    db = database()
    apply_own(db, OWN)
    apply_own(db, OWN)
    hair, boots = json.loads(db.execute("SELECT steps FROM quest WHERE id = 2463").fetchone()[0])
    assert hair["from"] == [] and hair["more"] == 47  # other steps stay
    assert boots["from"] == [["212956", "Красный деревянный ящик"]] and boots["more"] == 15
    assert boots["npcs"] == ["212956"]
    (step,) = json.loads(db.execute("SELECT steps FROM quest_guide WHERE quest_id = 2463").fetchone()[0])
    assert step["links"] == [{"kind": "npcs", "id": 212956, "name": "Красный деревянный ящик"}]
