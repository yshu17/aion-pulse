import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { areas, detail, locations, search } from "./bestiary";
import type { All } from "./npcPoints";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");

/** A small pulse.db in memory with the real schema: three listed NPCs, a technical one, a map marker. */
function sample(): All {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  db.exec(`
    INSERT INTO npc (id, name, name_key, kind, rank, level, race, faction, role, icon, source, listed, category, title, description,
                     search_text, sort_key, zone_names, hp_bar, has_profile, service, point_count, drop_count, profile) VALUES
      ('100', 'Лесной руфиллин', 'лесной руфиллин', 'Монстр', 'Обычный', 49, 'Зверь', 'Другие', '', 'npc/m.jpg', 'bestiary', 1, 'monster',
       NULL, NULL, 'лесной руфиллин 100', 'лесной руфиллин', 'Брустхонин', 1, 1, 0, 2, 1, '{"stats":{"Макс. ХП":"11578"},"kb_status":"loaded"}'),
      ('200', 'Ёлка-торговец', 'елка-торговец', 'Торговец', 'Обычный', 55, 'Эльф', 'Элийцы', 'merchant', 'npc/t.jpg', 'bestiary', 1, 'npc',
       'Лавка', 'Продаёт предметы.', 'ёлка-торговец 200', 'елка-торговец', 'Сарфан', 1, 1, 0, 0, 0, '{"trade_tabs":[]}'),
      ('300', 'Аргус', 'аргус', 'Монстр', 'Легендарный', 30, 'Дракан', 'Балауры', '', '', 'bestiary', 1, 'monster',
       NULL, NULL, 'аргус 300', 'аргус', '', 4, 0, 0, 0, 0, '{}'),
      ('400', 'Служебный', 'служебный', NULL, NULL, NULL, NULL, NULL, '', '', 'bestiary', 1, 'npc',
       NULL, NULL, 'служебный 400', 'служебный', '', NULL, 0, 1, 0, 0, '{}'),
      ('poi:Аргус', 'Аргус', 'аргус', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'map', 0, NULL, NULL, NULL, 'аргус poi:Аргус', 'аргус', '', NULL, 0, 0, 1, 0, NULL);
    INSERT INTO item (id, name, name_key, grade, icon, drop_icon, dropped_by)
      VALUES (1, 'Сверкающие когти', 'сверкающие когти', 'common', 'icon_item_claw', 'icon_item_claw.png', X'64'); -- dropped by NPC 100
    UPDATE npc SET drops = X'01' WHERE id = '100'; -- drops item 1
    INSERT INTO item (id, name, name_key, icon) VALUES (9, 'Зелье жизни', 'зелье жизни', 'icon_potion');
    INSERT INTO npc_stock VALUES ('200', 0, '9', 'Зелье жизни', 'зелье жизни', 'common', '1', 'client/potion.png', 'Бакалея', 'Покупка');
    INSERT INTO npc_zone VALUES ('100', '220050000', 'Брустхонин');
    INSERT INTO npc_area VALUES ('100', '220050000', 'a1', 2, 650, 1690, '["Броунир"]', '[[1,2],[3,4]]');
    INSERT INTO npc_alias VALUES ('poi:Аргус', '300');
    INSERT INTO npc_point (npc_id, map_id, x, y, z, source) VALUES
      ('100', '220050000', 653.2, 1692.4, 10, 'map'), ('100', '220050000', 1000, 1000, 1, 'bestiary'), ('poi:Аргус', '210050000', 5, 6, 0, 'map');
  `);
  return async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[];
}

describe("the bestiary from pulse.db", () => {
  it("lists only the bestiary's records, not technical ones or the map's markers, by level from the highest", async () => {
    const [rows, total] = await search(sample(), { order: "level_desc" });
    expect(total).toBe(3);
    expect(rows.map((r) => r.id)).toEqual(["200", "100", "300"]);
    expect(rows[1]).toMatchObject({ name: "Лесной руфиллин", level: 49, icon_asset: "npc/m.jpg", point_count: 2, sold: "", dropped: "" });
  });

  it("filters by class, level and finds by name (any case, «ё» as «е»), by a sold or a dropped item", async () => {
    const all = sample();
    expect((await search(all, { rank: "Легендарный" }))[0].map((r) => r.id)).toEqual(["300"]);
    expect((await search(all, { min_level: 40, max_level: 50 }))[0].map((r) => r.id)).toEqual(["100"]);
    expect((await search(all, { text: "ЕЛКА" }))[0].map((r) => r.id)).toEqual(["200"]);
    const [sold] = await search(all, { text: "зелье" });
    expect(sold.map((r) => [r.id, r.sold])).toEqual([["200", "Зелье жизни"]]);
    const [dropped] = await search(all, { text: "когти" });
    expect(dropped.map((r) => [r.id, r.dropped])).toEqual([["100", "Сверкающие когти"]]);
    expect((await search(all, { category: "service" }))[0].map((r) => r.id)).toEqual(["400"]);
    // the group and the role: monsters or NPCs, and the service of an NPC
    expect((await search(all, { category: "monster" }))[0].map((r) => r.id).sort()).toEqual(["100", "300"]);
    expect((await search(all, { category: "npc" }))[0].map((r) => r.id)).toEqual(["200"]);
    expect((await search(all, { role: "merchant" }))[0].map((r) => r.id)).toEqual(["200"]);
    expect((await search(all, { role: "teleport" }))[0]).toEqual([]);
  });

  it("filters by location: by the zone list and by the points (an alias's too), and names the zones that have NPCs", async () => {
    const all = sample();
    const ids = async (map_id: string) => (await search(all, { map_id }))[0].map((r) => r.id).sort();
    expect(await ids("220050000")).toEqual(["100"]);
    expect(await ids("210050000")).toEqual(["300"]); // only a point of the map's marker of its name
    expect(await ids("600020000")).toEqual([]);
    expect((await locations(all)).sort()).toEqual(["210050000", "220050000"]);
  });

  it("gives the card as before: its fields, the profile, goods, drops and the one table's points", async () => {
    const all = sample();
    const card = await detail(all, "100");
    expect(card).toMatchObject({ id: "100", name: "Лесной руфиллин", rank: "Обычный", level: 49, hp_bar: 1, category: "monster",
      icon_asset: "npc/m.jpg", stats: { "Макс. ХП": "11578" }, kb_status: "loaded", stock: [] });
    expect(card!.drops).toEqual([{ item_id: "1", name: "Сверкающие когти", rarity: "common", icon: "icon_item_claw.png", catalog_icon: "icon_item_claw", in_db: true }]);
    expect(card!.points.map((p: any) => [p.map_id, p.gx, p.gy, p.source])).toEqual([["220050000", 653.2, 1692.4, "map"], ["220050000", 1000, 1000, "bestiary"]]);
    const shop = await detail(all, "200");
    expect(shop!.stock).toEqual([{ item_id: "9", name: "Зелье жизни", rarity: "common", level: "1", icon_asset: "client/potion.png", catalog_icon: "icon_potion", group: "Бакалея", trade_mode: "Покупка", in_db: true, sale: null }]);
    expect((await detail(all, "300"))!.points.map((p: any) => p.map_id)).toEqual(["210050000"]); // the map's marker of its name
    expect(await detail(all, "nobody")).toBeNull();
  });

  it("says which goods and drops have a record in «База данных» (their link opens it)", async () => {
    const all = sample();
    await all("INSERT INTO npc_stock VALUES ('200', 1, '777', 'Нет в базе', 'нет в базе', 'common', '1', NULL, NULL, NULL)");
    expect((await detail(all, "200"))!.stock.map((s: any) => s.in_db)).toEqual([true, false]);
  });

  it("takes the goods from the client's lists when the bestiary has none (Legacy), grouped by the kind of trade", async () => {
    const all = sample();
    await all("INSERT INTO item (id, name, name_key, grade, level, icon) VALUES (5, 'Порошок', 'порошок', 'rare', 12, 'icon_dust')");
    await all("INSERT INTO vendor_item VALUES ('100', 5, 'trade_info'), ('100', 9, 'abyss_trade_info'), ('100', 404, 'trade_info')");
    expect((await detail(all, "100"))!.stock).toEqual([
      { item_id: "5", name: "Порошок", rarity: "rare", level: 12, icon_asset: "", catalog_icon: "icon_dust", group: "Товары", trade_mode: null, in_db: true, sale: null },
      { item_id: "9", name: "Зелье жизни", rarity: null, level: null, icon_asset: "", catalog_icon: "icon_potion", group: "За очки Бездны", trade_mode: null, in_db: true, sale: null },
    ]); // an item the base does not have is left out
    expect((await detail(all, "200"))!.stock.map((s: any) => s.name)).toEqual(["Зелье жизни"]); // the bestiary's goods stay first
    const [found] = await search(all, { text: "порошок" }); // a seller is found by such goods too
    expect(found.map((r) => [r.id, r.sold])).toEqual([["100", "Порошок"]]);
  });

  it("adds the client's price and class levels to a good (item_price), the medal and coin by name", async () => {
    const all = sample();
    await all("INSERT INTO item (id, name, name_key, level) VALUES (5, 'Порошок', 'порошок', 12), (6, 'Медаль', 'медаль', 1)");
    await all("INSERT INTO item_price (item_id, price, unit, abyss_point, abyss_item, abyss_count, extra_item, extra_count, quality, classes, book) VALUES (5, 400, 0, 120, 6, 3, NULL, 0, 2, '9,9,0,0,0,0,9,0', 0)");
    await all("INSERT INTO vendor_item VALUES ('100', 5, 'abyss_trade_info')");
    expect((await detail(all, "100"))!.stock[0].sale).toEqual({ price: 400, unit: 0, ap: 120, abyssName: "Медаль", abyssCount: 3, extraName: "",
      extraCount: 0, quality: 2, rate: 1000, classes: [9, 9, 0, 0, 0, 0, 9, 0], book: false, itemLevel: 12, wear: false });
  });

  it("gives a good the merchant's own price rate (npc_price_rate); no table or no row is the usual 1000", async () => {
    const all = sample();
    await all("INSERT INTO item (id, name, name_key) VALUES (5, 'Порошок', 'порошок')");
    await all("INSERT INTO vendor_item VALUES ('100', 5, 'trade_info')");
    await all("INSERT INTO item_price (item_id, price, unit, abyss_point, abyss_item, abyss_count, extra_item, extra_count, quality, classes, book) VALUES (5, 400, 0, 120, 6, 3, NULL, 0, 2, '9,9,0,0,0,0,9,0', 0)");
    const first = async () => ((await detail(all, "100"))!.stock[0].sale as { rate: number }).rate;
    expect(await first()).toBe(1000);
    await all("INSERT INTO npc_price_rate VALUES ('100', 5, 60000)");
    expect(await first()).toBe(60000);
    await all("DROP TABLE npc_price_rate");
    expect(await first()).toBe(1000);
  });

  it("the role «ap_merchant» keeps who sells for Abyss points, by the bestiary's goods or the client's lists", async () => {
    const all = sample();
    const found = async () => (await search(all, { role: "ap_merchant" }))[0].map((r) => r.id);
    expect(await found()).toEqual([]);
    await all("INSERT INTO npc_stock VALUES ('200', 1, '9', 'Зелье жизни', 'зелье жизни', 'common', '1', '', 'Оружие', 'Очки Бездны')");
    expect(await found()).toEqual(["200"]);
    await all("INSERT INTO item (id, name, name_key) VALUES (5, 'Порошок', 'порошок')");
    await all("INSERT INTO vendor_item VALUES ('100', 5, 'abyss_trade_info')");
    expect((await found()).sort()).toEqual(["100", "200"]);
  });

  it("gives the goods without prices from a database that has no item_price (packed before it)", async () => {
    const all = sample();
    await all("DROP TABLE item_price");
    expect((await detail(all, "200"))!.stock.map((s: any) => [s.name, s.sale])).toEqual([["Зелье жизни", null]]);
  });

  it("gives the shared world drop apart from the NPC's own drops (Legacy)", async () => {
    const all = sample();
    await all("UPDATE npc SET world_drops = X'0901' WHERE id = '100'"); // items 9 and 1
    const card = await detail(all, "100");
    expect(card!.world_drops.map((d: any) => [d.item_id, d.name])).toEqual([["9", "Зелье жизни"], ["1", "Сверкающие когти"]]);
    expect(card!.drops.map((d: any) => d.item_id)).toEqual(["1"]);
    expect((await detail(all, "300"))!.world_drops).toEqual([]);
  });

  it("gives the approximate areas of an NPC", async () => {
    expect(await areas(sample(), "100")).toEqual([{ map_id: "220050000", area_id: "a1", point_count: 2, center: [650, 1690], names: ["Броунир"], polygon: [[1, 2], [3, 4]] }]);
  });
});
