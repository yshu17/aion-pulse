"""The default schedule of a server's database: the author's set taken from the launcher's files, kept in meta."""

import json
import sqlite3

from core.schedule.schedule_template import pick_template, put_template

OWN = {"added": [{"day": "fri", "start": "17:00", "end": "21:00", "name": "Рифты"}], "removed": ["sat|15:00|Potato"]}
OLD = {"added": [{"day": "mon", "start": "20:00", "end": "21:00", "name": "ПВП"}], "removed": []}


def presets(active):
    return json.dumps({"active": active, "presets": [{"title": "Empire", "state": {"custom": OLD}}, {"title": "Legacy", "state": {"custom": {"added": [], "removed": []}}}]})


def test_a_set_that_is_not_active_comes_from_the_presets_file():
    assert pick_template(presets(1), json.dumps(OWN), "empire") == OLD


def test_the_active_set_comes_from_the_working_copy():
    assert pick_template(presets(1), json.dumps(OWN), "Legacy") == OWN


def test_no_set_with_that_title():
    assert pick_template(presets(0), json.dumps(OWN), "Hybrid") is None
    assert pick_template("{", json.dumps(OWN), "Empire") is None


def test_put_writes_meta_once(tmp_path):
    db = tmp_path / "x.db"
    with sqlite3.connect(db) as con:
        con.execute("CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT)")
    assert put_template(db, OWN) is True
    assert put_template(db, OWN) is False
    with sqlite3.connect(db) as con:
        assert json.loads(con.execute("SELECT value FROM meta WHERE key = 'schedule_template'").fetchone()[0]) == OWN
