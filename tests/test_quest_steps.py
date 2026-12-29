"""core/pulse_db/quest_steps.py: a quest's steps from the client's quest tables, nothing guessed."""

import json
import sqlite3

from core.pulse_db.quest_steps import quest_steps, refresh_steps


def test_steps_from_kills_drops_gathering_crafting_and_earlier_quests(tmp_path):
    (tmp_path / "quest_script_monster.csv").write_text(
        "questId,progress,item,sourceType,sourceName,num,monsters_gathers_npcs_list\n"
        "1001,Progress(2),,killedByUser,,3,WCherubimL_3_n,Unknown_Mob\n"
        "1001,Progress(2),,killedByUser,,3,WCherubimL_3_n,Unknown_Mob\n", encoding="utf-8")  # the same step twice: once
    (tmp_path / "quest_monster.csv").write_text(
        "questId, questProgress, item, sourceType, sourceName, num, monsters_gathers_npcs_list\n"
        "1001,1,quest_1001A,questItemDropMonster,,1,wcherubiml_4_n\n"
        "1001,2,quest_1001a,questItemDropMonster,,1,wcherubiml_3_n\n"   # the same item from more monsters: one step
        "1001,3,quest_1001b,simpleQuest,,1,\n"          # the quest gives it: no step
        "1002,1,herb_a,gatherSource,herb,2,gather_herb\n"
        "short,row\n", encoding="utf-8")
    npcs = {"wcherubiml_3_n": ("700001", "Керубим"), "wcherubiml_4_n": ("700002", "Злой керубим")}
    items = {"quest_1001a": 182200001, "herb_a": 152000001}
    fields = {1001: {"name": "Q1001", "collect_item1": "quest_1001a 5"}, 1003: {"name": "Q1003", "combineskill": "alchemy", "combine_skillpoint": "100",
                                              "finished_quest_cond1": "Q1001"}}
    steps = quest_steps(tmp_path, fields, npcs, items, {"Q1001": 1001, "Q1003": 1003})
    assert steps[1001] == [
        {"do": "loot", "item": 182200001, "count": 5, "from": [["700002", "Злой керубим"], ["700001", "Керубим"]], "more": 0, "npcs": ["700002", "700001"]},  # progress 1 first
        {"do": "kill", "from": [["700001", "Керубим"]], "more": 1, "npcs": ["700001"]},  # one mob pulse.db does not know: counted
    ]
    assert steps[1002] == [{"do": "gather", "item": 152000001, "count": None, "from": [], "more": 1, "npcs": []}]  # no wanted count known
    assert steps[1003] == [{"do": "after", "quests": [1001]}, {"do": "craft", "skill": "alchemy", "level": 100}]


def test_no_tables_give_only_the_quest_fields(tmp_path):
    assert quest_steps(None, {5: {"name": "Q5"}}, {}, {}, {}) == {}


def test_every_npc_of_a_step_is_kept_beyond_the_shown_four_and_without_a_name(tmp_path):
    names = [f"mob_{i}" for i in range(6)]
    (tmp_path / "quest_monster.csv").write_text(
        "questId,questProgress,item,sourceType,sourceName,num,list\n" + f"1,1,x,questItemDropMonster,,6,{','.join(names)}\n", encoding="utf-8")
    npcs = {name: (str(700 + i), "" if i == 0 else f"Моб {i}") for i, name in enumerate(names)}
    (step,) = quest_steps(tmp_path, {1: {}}, npcs, {"x": 5}, {})[1]
    assert step["npcs"] == ["700", "701", "702", "703", "704", "705"]
    assert len(step["from"]) == 4 and step["more"] == 2


def test_a_built_database_gets_its_steps_again_from_the_npcs_it_holds(tmp_path):
    (tmp_path / "quest_monster.csv").write_text(
        "questId,questProgress,item,sourceType,sourceName,num,list\n1,1,x,questItemDropMonster,,1,mob_a\n", encoding="utf-8")
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE npc (id TEXT, name TEXT, internal_name TEXT)")
    db.execute("CREATE TABLE quest (id INTEGER, steps TEXT)")
    db.execute("INSERT INTO npc VALUES ('700', 'Керубим', 'Mob_A')")
    db.execute("INSERT INTO quest VALUES (1, NULL)")
    assert refresh_steps(db, tmp_path, {"quest_fields": {1: {}}, "item_internal": {"x": 5}}) == 1
    (step,) = json.loads(db.execute("SELECT steps FROM quest").fetchone()[0])
    assert step["from"] == [["700", "Керубим"]]
