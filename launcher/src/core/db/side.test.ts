import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { All } from "./npcPoints";
import { loadSides, sideLabel, sideOfRace, traderSide, zoneSide } from "./side";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");

function sample(): All {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  db.exec(`
    INSERT INTO item (id, name, name_key) VALUES
      (901, 'Сапоги', 'сапоги'), (902, 'Сияющие сапоги', 'сияющие сапоги'), (903, 'Зелье', 'зелье'), (904, 'Кольцо задания', 'кольцо задания'),
      (905, 'Зелье торговца', 'зелье торговца'), (152200654, 'Рецепт: Сапоги', 'рецепт: сапоги'), (700, 'Рецепт: Шлем', 'рецепт: шлем'),
      (906, 'Без следов', 'без следов');
    INSERT INTO quest (id, name, name_key, race, rewards) VALUES
      (11, 'Светлое', 'светлое', 'pc_light', '[{"type":"item","item":"904"},{"type":"item","item":"905"}]'),
      (12, 'Тёмное', 'темное', 'pc_dark', '[{"type":"item","item":"903"}]'),
      (13, 'Светлое зелье', 'светлое зелье', 'pc_light', '[{"type":"item","item":"903"},{"type":"gold","amount":5}]'),
      (14, 'Общее', 'общее', 'pc_light,pc_dark', NULL);
    INSERT INTO title (id, name, name_key, race) VALUES (1, 'Хранитель', 'хранитель', 'pc_light'), (2, 'Чемпион', 'чемпион', 'pc_light,pc_dark');
    INSERT INTO recipe VALUES (155000654, 'Сапоги', 'сапоги', 901, 1, 'tailoring', 400, 'pc_light', '[902]'),
      (155009999, 'Хлеб', 'хлеб', NULL, 1, 'cooking', 1, 'all', NULL);
    INSERT INTO npc (id, name, name_key, faction, source) VALUES ('400', 'Торговец', 'торговец', 'Асмодиане', 'client');
    INSERT INTO vendor_item VALUES ('400', 905, 'trade_info'), ('400', 700, 'trade_info');
    INSERT INTO npc (id, name, name_key, faction, source) VALUES ('401', 'Бродяга', 'бродяга', 'Другие', 'client'),
      ('402', 'Меняла', 'меняла', 'Другие', 'client'), ('403', 'Балаур', 'балаур', 'Балауры', 'client'), ('404', 'Прохожий', 'прохожий', 'Элийцы', 'client'),
      ('405', 'Торговец', 'торговец', 'Элийцы', 'client');
    INSERT INTO vendor_item VALUES ('401', 1, 'trade_info'), ('402', 1, 'trade_info'), ('403', 1, 'trade_info'), ('405', 1, 'trade_info');
    INSERT INTO npc_zone VALUES ('400', '600020000', ''), ('401', '210050000', '');
    INSERT INTO npc_point (npc_id, map_id, x, y, source) VALUES ('402', '210050000', 1, 1, 'map'), ('402', '220070000', 1, 1, 'map'),
      ('403', '600020000', 1, 1, 'map'), ('405', '600020000', 1, 1, 'map');
  `);
  return async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[];
}

describe("whose an item, a quest, a title or a recipe is", () => {
  it("reads every way the database writes a race", () => {
    expect(["pc_light", "pc_dark", "pc_light,pc_dark", "pc_light pc_dark", "all", "", null].map(sideOfRace))
      .toEqual(["light", "dark", "both", "both", "both", "", ""]);
  });

  it("takes the side of quests, titles (by id and by name) and recipes from their race", async () => {
    const sides = await loadSides(sample());
    expect([11, 12, 14].map((id) => sides.of("quest", id))).toEqual(["light", "dark", "both"]);
    expect([sides.of("title", 1), sides.of("title", "Чемпион")]).toEqual(["light", "both"]);
    expect([sides.of("recipe", 155000654), sides.of("recipe", 155009999)]).toEqual(["light", "both"]);
  });

  it("finds an item's side in the recipe that makes it, its lucky result and its scroll", async () => {
    const sides = await loadSides(sample());
    expect([901, 902, 152200654].map((id) => sides.of("item", id))).toEqual(["light", "light", "light"]);
  });

  it("gives a scroll without a matching recipe the side of its merchants", async () => {
    expect((await loadSides(sample())).of("item", 700)).toBe("dark");
  });

  it("trusts a quest reward only when the item is neither sold nor dropped", async () => {
    const sides = await loadSides(sample());
    expect(sides.of("item", 904)).toBe("light");
    expect(sides.of("item", 903)).toBe("both"); // rewarded on both sides
    expect(sides.of("item", 905)).toBe("");     // a merchant sells it too
    expect(sides.of("item", 906)).toBe("");     // nothing says: no badge
  });

  it("writes a side short or in full", () => {
    expect((["light", "dark", "both"] as const).map((s) => sideLabel(s, false))).toEqual(["Элы", "Асмо", "Все"]);
    expect((["light", "dark", "both"] as const).map((s) => sideLabel(s, true))).toEqual(["Элийцы", "Асмодиане", "Все"]);
  });

  it("gives a zone its side; Inggison and Gelkmaros belong to one though the map data shares them", () => {
    expect([zoneSide("210030000", "light"), zoneSide("220030000", "dark"), zoneSide("600020000", "")]).toEqual(["light", "dark", "both"]);
    expect([zoneSide("210050000", ""), zoneSide("220070000", "")]).toEqual(["light", "dark"]);
  });

  it("takes a merchant's side from its faction, else from the zones it stands in", async () => {
    const sides = await loadSides(sample());
    expect(["400", "401", "402", "403"].map((id) => sides.of("npc", id))).toEqual(["dark", "light", "both", ""]);
    expect(sides.of("npc", "404")).toBe(""); // sells nothing: no badge
  });

  it("finds the side of a merchant of the map by its zone and name", async () => {
    const sides = await loadSides(sample());
    expect(sides.of("trader", "210050000|Бродяга")).toBe("light");
    expect(sides.of("trader", "600020000|Торговец")).toBe("both"); // two of that name, one of each side
    expect(sides.of("trader", "600020000|Никто")).toBe("");
  });
});

describe("the side of a merchant's icon on the map", () => {
  it("is the point's own, else the database's, else the zone's when the zone has one side", async () => {
    const sides = await loadSides(sample());
    expect(traderSide(sides, "210050000", "Бродяга", "dark", "light")).toBe("dark");
    expect(traderSide(sides, "210050000", "Бродяга", "", "both")).toBe("light");
    expect(traderSide(sides, "210030000", "Никто", "", "light")).toBe("light");
    expect(traderSide(sides, "600020000", "Никто", "", "both")).toBe("");
    expect(traderSide(null, "600020000", "Никто", "", "both")).toBe("");
  });
});
