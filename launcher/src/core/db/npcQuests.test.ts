import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { filterNpcQuests, itemQuests, npcQuests } from "./npcQuests";
import type { All } from "./npcPoints";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");

function sample(): All {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  db.exec(`
    INSERT INTO npc (id, name, name_key, source, listed, point_count) VALUES
      ('1', 'Вотан', 'вотан', 'bestiary', 1, 1), ('2', 'Энир', 'энир', 'bestiary', 1, 1), ('3', 'Тихий', 'тихий', 'bestiary', 1, 1);
    INSERT INTO item (id, name, name_key, icon) VALUES (141000001, 'Осколок стигмы', 'осколок стигмы', 'icon_item_crystal'), (114100810, 'Меч', 'меч', 'icon_item_sword');
    INSERT INTO quest (id, name, name_key, min_level, category, repeatable, giver, ender, rewards) VALUES
      (20, 'Защитники', 'защитники', 46, 'quest | Арэшурат', 1, '2', '1', NULL),
      (10, 'Встреча', 'встреча', 25, 'quest | Арэшурат', 0, '1', NULL,
        '[{"type":"exp","amount":33500},{"type":"gold","amount":0},{"type":"abyss_point","amount":80},{"type":"item","group":"reward_item1_1","item":"141000001","amount":10},{"type":"item","group":"selectable_reward_item1_1","item":"114100810","amount":1}]'),
      (30, 'Туда и обратно', 'туда и обратно', 40, 'event', 0, '1', '1', NULL);
  `);
  return async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[];
}

describe("an NPC's quests", () => {
  it("lists what it gives and what it takes by level, with the zone, the mark, the rewards (no zero money, no items to choose) and the one who gives a taken quest", async () => {
    expect(await npcQuests(sample(), "1")).toEqual([
      { id: "10", name: "Встреча", level: 25, zone: "Арэшурат", repeat: false, tags: ["gives"], need: 0, choice: false, giver: "", mark: "blue",
        rewards: [{ kind: "exp", amount: 33500, icon: "icon_quest_xp_reward", name: "Опыт" }, { kind: "ap", amount: 80, icon: "icon_quest_ap01", name: "Очки Бездны" },
          { kind: "item", amount: 10, icon: "icon_item_crystal", name: "Осколок стигмы" }] },
      { id: "30", name: "Туда и обратно", level: 40, zone: "", repeat: false, tags: ["gives"], need: 0, choice: false, giver: "", mark: "pink", rewards: [] },
      { id: "20", name: "Защитники", level: 46, zone: "Арэшурат", repeat: true, tags: ["takes"], need: 0, choice: false, giver: "Энир", mark: "blue", rewards: [] },
    ]);
  });

  it("is empty for an NPC without quests", async () => {
    expect(await npcQuests(sample(), "3")).toEqual([]);
  });

  it("finds the quests that need the NPC on the way: by a step's full NPC list and by a guide's link", async () => {
    const all = sample();
    await all(`UPDATE quest SET steps = '[{"do":"kill","from":[],"more":5,"npcs":["3"]},{"do":"loot","item":141000001,"count":4,"from":[["3","Тихий"]],"more":0}]' WHERE id = 20`);
    await all(`INSERT INTO quest_guide (quest_id, steps) VALUES (30, '[{"text":"Найдите Тихого.","links":[{"kind":"npcs","id":3,"name":"Тихий"},{"kind":"npcs","id":1,"name":"Вотан"}]}]')`);
    expect((await npcQuests(all, "1")).find((q) => q.id === "30")?.tags).toEqual(["gives"]); // its giver is not also «по ходу»
    expect((await npcQuests(all, "3")).map((q) => [q.id, q.tags])).toEqual([["30", ["step"]], ["20", ["loot", "kill"]]]);
  });

  it("lists the quests that need an item or give it, with the count wanted", async () => {
    const all = sample();
    await all(`UPDATE quest SET steps = '[{"do":"loot","item":141000001,"count":4,"from":[],"more":1,"npcs":[]}]' WHERE id = 20`);
    expect((await itemQuests(all, 141000001)).map((q) => [q.id, q.tags, q.need])).toEqual([["10", ["reward"], 0], ["20", ["need"], 4]]);
    expect(await itemQuests(all, 999)).toEqual([]);
    expect((await itemQuests(all, 114100810)).map((q) => [q.id, q.choice])).toEqual([["10", true]]);
  });

  it("filters by the role and by a part of the name, ignoring case and «ё»", async () => {
    const list = await npcQuests(sample(), "1");
    expect(filterNpcQuests(list, "takes", "").map((q) => q.id)).toEqual(["20"]);
    expect(filterNpcQuests(list, "gives", "").map((q) => q.id)).toEqual(["10", "30"]);
    expect(filterNpcQuests(list, "all", "ВСТРЕЧ").map((q) => q.id)).toEqual(["10"]);
  });
});
