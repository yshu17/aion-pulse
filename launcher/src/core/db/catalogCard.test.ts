import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { entityCard, itemDrops, itemSkill, itemSources, linkParts } from "./catalogCard";
import type { All } from "./npcPoints";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");

/** The ids packed as steps (core/pulse_db/build.py pack_ids, delta=True). */
function pack(ids: number[]): Uint8Array {
  const out: number[] = [];
  let last = 0;
  for (const id of ids) {
    let n = id - last;
    last = id;
    while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n = Math.floor(n / 0x80); }
    out.push(n);
  }
  return Uint8Array.from(out);
}

function sample(): All {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  db.exec(`
    INSERT INTO npc (id, name, name_key, source) VALUES ('100', 'Кабан', 'кабан', 'client'), ('200', 'Волк', 'волк', 'client'),
      ('300', 'Торговец', 'торговец', 'client');
    INSERT INTO item (id, name, name_key) VALUES (1, 'Меч', 'меч'), (2, 'Слиток', 'слиток'), (3, 'Книга', 'книга'), (4, 'Стигма', 'стигма');
    INSERT INTO recipe (id, name, name_key, product, count, profession, level) VALUES (10, 'Меч', 'меч', 1, 1, 'weaponsmith', 120);
    INSERT INTO recipe_part (recipe_id, ord, item_id, count) VALUES (10, 0, 2, 3);
    INSERT INTO vendor_item (npc_id, item_id, kind) VALUES ('300', 2, 'trade_info');
    INSERT INTO npc_zone VALUES ('300', '210050000', '');
    INSERT INTO skill (id, internal_name, name, name_key, description, icon, stigma) VALUES
      (5, 'P_Boost', 'Укрепление I', 'укрепление i', 'Больше защиты.', 'skills/p_boost', 0), (6, 'Stigma_Heal', 'Свет', 'свет', NULL, NULL, 1);
    INSERT INTO skill_book (item_id, skill, skill_id, classes) VALUES (3, 'p_boost', 5, '{"fighter": 5}');
    INSERT INTO stigma (item_id, skill, skill_id, gain_level) VALUES (4, 'Stigma_Heal', 6, 9);
    INSERT INTO title (id, name, name_key, race, stats) VALUES (1, 'Хранитель', 'хранитель', 'pc_light', '{"bonus":["maxHp 20"]}');
  `);
  db.prepare("UPDATE item SET dropped_by = ? WHERE id = 2").run(pack([100, 200]));
  return async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[];
}

describe("a guide's line", () => {
  it("is cut at the names it links, the longest first, every occurrence", () => {
    const npc = { kind: "npcs" as const, id: "1", name: "Муранес" };
    const long = { kind: "npcs" as const, id: "2", name: "Рогатый керубим" };
    const short = { kind: "items" as const, id: "3", name: "керубим" };
    expect(linkParts("Возвращайтесь к Муранес.", [npc])).toEqual(["Возвращайтесь к ", npc, "."]);
    expect(linkParts("Убейте: Рогатый керубим, керубим.", [short, long])).toEqual(["Убейте: ", long, ", ", short, "."]);
    expect(linkParts("Без имён.", [npc])).toEqual(["Без имён."]);
  });
});

describe("the database card's sources", () => {
  it("name the NPCs that drop an item, the recipes that make it and need it, and who sells it", async () => {
    const all = sample();
    const bar = await itemSources(all, 2);
    expect(bar.drops.map((n) => n.name)).toEqual(["Волк", "Кабан"]);
    expect(bar.dropTotal).toBe(2);
    expect(bar.usedIn).toBe(1);
    expect(bar.vendors).toEqual([{ id: "300", name: "Торговец", kind: "trade_info", map_id: "210050000" }]);
    const sword = await itemSources(all, 1);
    expect(sword.recipes.map((r) => r.name)).toEqual(["Меч"]);
    expect(sword.dropTotal).toBe(0);
  });

  it("name the recipes whose critical result is an item, and the quests that give it (task 41)", async () => {
    const all = sample();
    await all("INSERT INTO item (id, name, name_key) VALUES (7, 'Сияющий меч', 'сияющий меч')");
    await all("UPDATE recipe SET combo = '[7]', race = 'pc_dark' WHERE id = 10");
    await all("INSERT INTO quest (id, name, name_key, min_level, race, rewards) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)", [
      30, "Старый долг", "старый долг", 20, "pc_light", JSON.stringify([{ type: "item", group: "reward_item1_1", item: "7", amount: 3 }]),
      31, "Выбор героя", "выбор героя", 25, "pc_dark", JSON.stringify([{ type: "item", group: "fighter_selectable_item@fighter_selectable_reward", item: "7", amount: 1 },
        { type: "item", group: "knight_selectable_item@knight_selectable_reward", item: 7, amount: 1 }]),
      32, "Чужое", "чужое", 10, "", JSON.stringify([{ type: "item", group: "reward_item1_1", item: 77, amount: 1 }]),
    ]);
    const shiny = await itemSources(all, 7);
    expect(shiny.crits.map((r) => [r.id, r.name, r.race])).toEqual([["10", "Меч", "pc_dark"]]);
    expect(shiny.quests).toEqual([
      { id: "30", name: "Старый долг", level: 20, race: "pc_light", choice: false, amount: 3 },
      { id: "31", name: "Выбор героя", level: 25, race: "pc_dark", choice: true, amount: 1 },
    ]);
    const bar = await itemSources(all, 2);
    expect(bar.crits).toEqual([]);
    expect(bar.quests).toEqual([]);
  });

  it("show the first 8 NPCs that drop an item, and all of them when asked (task 29), technical records left out", async () => {
    const all = sample();
    const names = ["Альфа", "Бета", "Гамма", "Дельта", "Эпсилон", "Зета", "Эта", "Тета", "Йота", "Каппа"];
    for (const [i, name] of names.entries()) await all("INSERT INTO npc (id, name, name_key, source) VALUES (?, ?, ?, 'client')", [String(500 + i), name, name.toLowerCase()]);
    await all("INSERT INTO npc (id, name, name_key, source) VALUES ('600', 'DF4_Квест_Тест', 'df4_квест_тест', 'client')");
    await all("UPDATE item SET dropped_by = ? WHERE id = 1", [pack([...names.map((_, i) => 500 + i), 600])]);
    const sword = await itemSources(all, 1);
    expect(sword.drops).toHaveLength(8);
    expect(sword.dropTotal).toBe(11);
    expect(sword.dropNamed).toBe(10);
    const every = await itemDrops(all, 1);
    expect(every.map((n) => n.name)).toEqual([...names].sort((a, b) => (a < b ? -1 : 1)));
    expect(await itemDrops(all, 3)).toEqual([]);
  });

  it("give the skill a book teaches and a stigma gives", async () => {
    const all = sample();
    expect(await itemSkill(all, 3)).toEqual({ kind: "book", name: "Укрепление I", description: "Больше защиты.", damage: null, icon: "skills/p_boost",
      level: null, classes: { fighter: 5 } });
    expect(await itemSkill(all, 4)).toMatchObject({ kind: "stigma", name: "Свет", level: 9 });
    expect(await itemSkill(all, 1)).toBeNull();
  });

  it("read a title as a card; an unknown entity gives nothing", async () => {
    const all = sample();
    expect(await entityCard(all, "title", 1)).toMatchObject({ name: "Хранитель", race: "pc_light" });
    expect(await entityCard(all, "nope", 1)).toBeNull();
  });
});
