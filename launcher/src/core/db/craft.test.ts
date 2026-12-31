import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { gamePrice } from "../bestiary/stock";
import { craftData, craftSpeeds } from "./craft";
import type { All } from "./npcPoints";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");
const DICT = Buffer.from('{"blocks":[{"kind":"grid","pairs":[["Скорость атаки","+');

/** A dark sword of ore and ether, its lucky copy, the light twin; merchants: 1 dark, 2 light, 3 a test one without a point, 4 neutral. */
function sample(): { all: All; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  db.exec(`
    INSERT INTO item (id, name, name_key, grade, icon, level, category, kind) VALUES
      (10, 'Меч', 'меч', 'rare', 'sw', 50, 'Оружие', 'Меч'), (11, 'Сияющий меч', 'сияющий меч', 'legend', 'sw', 50, 'Оружие', 'Меч'),
      (20, 'Руда', 'руда', 'common', 'ore', NULL, NULL, 'Материалы'), (21, 'Эфир', 'эфир', 'common', 'eth', NULL, NULL, 'Материалы'),
      (22, 'Алмаз', 'алмаз', 'common', NULL, NULL, NULL, NULL), (30, 'Свиток ускорения', 'свиток ускорения', 'common', 's', 10, 'Прочее', 'Магич. предметы'),
      (31, 'Сок чико', 'сок чико', 'common', 'f', 10, 'Прочее', NULL), (160000001, 'Котлета из тетры', 'котлета из тетры', 'common', 'k', NULL, NULL, NULL),
      (152200100, 'Рецепт: Меч', 'рецепт: меч', 'common', NULL, NULL, NULL, NULL), (152205100, 'Рецепт: Меч', 'рецепт: меч', 'common', NULL, NULL, NULL, NULL);
    INSERT INTO gear_item (id, name, name_key, icon, grade, level, slot, grp, races, classes, basic, bonus, enchant) VALUES
      (10, 'Меч', 'меч', 'sw', 'rare', 50, 'main', 'sword', '', '[]', '{}', '[["attackdelay",18,true],["maxhp",5,false]]', 1);
    INSERT INTO recipe VALUES (155000100, 'Меч', 'меч', 10, 1, 'weaponsmith', 450, 'pc_light', '[11]'), (155005100, 'Меч', 'меч', 10, 1, 'weaponsmith', 450, 'pc_dark', '[11]'),
      (155005101, 'Меч', 'меч', 10, 10, 'weaponsmith', 450, 'pc_dark', '[11]'), (155005102, 'Свиток', 'свиток', 30, 1, 'convert', 1, 'all', NULL),
      (155005103, 'Сок', 'сок', 31, 1, 'cooking', 1, 'all', NULL), (155005104, 'Котлета', 'котлета', 160000001, 1, 'cooking', 1, 'all', NULL);
    INSERT INTO recipe_part (recipe_id, ord, item_id, count) VALUES (155000100, 0, 20, 2), (155005100, 0, 20, 2), (155005100, 1, 21, 1), (155005101, 0, 20, 20), (155005101, 1, 21, 10), (155005102, 0, 22, 1), (155005103, 0, 22, 1), (155005104, 0, 22, 1);
    INSERT INTO recipe_dp VALUES (155005102, 200);
    INSERT INTO item_price (item_id, price, unit, abyss_point, abyss_count, extra_count, quality, classes, book) VALUES
      (20, 100, 1, 0, 0, 0, 0, '', 0), (21, 53, 100, 0, 0, 0, 0, '', 0), (22, 400, 1, 0, 0, 0, 0, '', 0), (152205100, 5000, 1, 0, 0, 0, 0, '', 0), (152200100, 7000, 1, 0, 0, 0, 0, '', 0);
    INSERT INTO vendor_item (npc_id, item_id, kind) VALUES ('1', 20, 'trade_info'), ('1', 152205100, 'trade_info'), ('2', 20, 'trade_info'), ('2', 152200100, 'trade_info'),
      ('3', 20, 'trade_info'), ('3', 22, 'trade_info'), ('4', 21, 'trade_info'), ('1', 21, 'trade_info');
    INSERT INTO npc_price_rate VALUES ('1', 21, 72000), ('4', 21, 60000);
    INSERT INTO npc_point (npc_id, map_id, x, y, z, source) VALUES ('1', '120010000', 5, 6, 0, 's'), ('2', '110010000', 1, 2, 0, 's'), ('4', '400010000', 7, 8, 0, 's');
  `);
  const npc = db.prepare("INSERT INTO npc (id, name, name_key, race, source) VALUES (?, ?, ?, ?, 's')");
  for (const [id, name, race] of [["1", "Грат", "Асмодианин"], ["2", "Дариус", "Элиос"], ["3", "Лавка", "Асмодианин"], ["4", "Биленг", "Гуманоид"]]) npc.run(id, name, name.toLowerCase(), race);
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('spec_dict', ?)").run(DICT);
  db.prepare("UPDATE item SET spec = ? WHERE id = 30").run(deflateSync(Buffer.from('{"blocks":[{"kind":"grid","pairs":[["Скорость атаки","+9%"],["Скорость","+22%"],["Скорость атаки","1.4"]]}]}'), { dictionary: DICT }));
  return { db, all: async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[] };
}
const anywhere = () => true;

describe("the craft calculator's data", () => {
  it("reads the recipes of one side with their parts, divine power and lucky results", async () => {
    const { book } = await craftData(sample().all, "dark", anywhere);
    const [sword] = book.recipes.get(10)!;
    expect(sword).toMatchObject({ id: 155005100, n: 1, prof: "weaponsmith", lvl: 450, combo: [11], dp: 0, parts: [[20, 2], [21, 1]] });
    expect(book.recipes.get(10)).toHaveLength(1); // «ten at once» for ten times the parts is the same recipe
    expect(book.recipes.get(30)![0].dp).toBe(200);
    expect(book.lucky.get(11)).toBe(10);
    expect((await craftData(sample().all, "light", anywhere)).book.recipes.get(10)![0].id).toBe(155000100);
  });
  it("finds a recipe's scroll by its number when the scroll is named otherwise", async () => {
    const { db, all } = sample();
    db.exec("INSERT INTO item (id, name, name_key, grade) VALUES (152205102, 'Рецепт: Свиток быстроты', 'рецепт: свиток быстроты', 'common'), (152205104, 'Рецепт: Маг. камень', 'рецепт: маг. камень', 'common'), (152205103, 'Сок', 'сок', 'common')");
    const { book } = await craftData(all, "dark", anywhere);
    expect(book.recipes.get(30)![0].scroll?.id).toBe(152205102);
    expect(book.recipes.get(31)![0].scroll).toBeNull(); // that number is not a recipe scroll
    expect(book.recipes.get(160000001)![0].scroll).toBeNull(); // that one teaches another thing
  });
  it("prices a thing as the buy window of the cheapest merchant of the side does, with the merchant's own rate", async () => {
    const data = await craftData(sample().all, "dark", anywhere);
    expect(data.book.shop(20)).toBe(gamePrice(100));
    expect(data.book.shop(21)).toBe(gamePrice(53, 60000)); // Биленг is cheaper than Грат
    expect(data.sellers.get(21)).toEqual(["4", "1"]);
    expect(data.npcs.get("4")).toEqual({ id: "4", name: "Биленг", map_id: "400010000", at: [7, 8] });
  });
  it("names only merchants of the side who are on the map; what only the others sell has no price", async () => {
    const data = await craftData(sample().all, "dark", anywhere);
    expect(data.sellers.get(20)).toEqual(["1"]); // not the light one, not the one without a point
    expect(data.sellers.get(22)).toBeUndefined();
    expect(data.book.shop(22)).toBeNull(); // a shop of the developers: monsters drop it, players sell it
    const closed = await craftData(sample().all, "dark", (map) => map !== "400010000");
    expect(closed.sellers.get(21)).toEqual(["1"]);
  });
  it("gives a recipe the scroll sold on its side", async () => {
    const dark = (await craftData(sample().all, "dark", anywhere)).book.recipes.get(10)![0];
    expect(dark.scroll).toEqual({ id: 152205100, price: gamePrice(5000), ap: 0, sellers: ["1"] });
    const light = (await craftData(sample().all, "light", anywhere)).book.recipes.get(10)![0];
    expect(light.scroll).toMatchObject({ id: 152200100, sellers: ["2"] });
    expect((await craftData(sample().all, "dark", anywhere)).book.recipes.get(30)![0].scroll).toBeNull();
    const nobody = (await craftData(sample().all, "dark", (map) => map !== "120010000")).book.recipes.get(10)![0];
    expect(nobody.scroll).toEqual({ id: 152205100, price: gamePrice(5000), ap: 0, sellers: [] }); // its price stays, for reference
  });
  it("sorts the products into the filters and lists the scrolls first", async () => {
    const { items, start } = await craftData(sample().all, "dark", anywhere);
    expect([10, 30, 31, 20, 160000001].map((id) => items.get(id)!.group)).toEqual(["weapon", "scroll", "drink", null, "food"]);
    expect(start).toEqual([30, 10, 31, 160000001]);
  });
  it("reads the speeds of gear from its bonuses and of scrolls from their card", async () => {
    const speeds = await craftSpeeds(sample().all, [10, 30, 20]);
    expect(speeds.get(10)).toEqual({ atk: 18 });
    expect(speeds.get(30)).toEqual({ atk: 9, run: 22 });
    expect(speeds.has(20)).toBe(false);
  });
  it("works on a database without the additions to the schema", async () => {
    const { db, all } = sample();
    db.exec("DROP TABLE item_price; DROP TABLE npc_price_rate; DROP TABLE recipe_dp;");
    const { book } = await craftData(all, "dark", anywhere);
    expect([book.shop(20), book.recipes.get(30)![0].dp]).toEqual([null, 0]);
  });
});
