import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { expireText, itemMarks } from "./itemMarks";
import type { All } from "./npcPoints";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");

describe("the marks of a list's items: PvP, temporary, the price", () => {
  it("reads the flags and the merchants' price of each item; a currency nobody pays is not listed", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(SCHEMA);
    db.exec(`
      INSERT INTO item (id, name, name_key) VALUES (1, 'Молот', 'молот'), (2, 'Булава', 'булава'), (3, 'Кость', 'кость');
      INSERT INTO item_price (item_id, price, unit, abyss_point, abyss_count, extra_count, quality, classes, book, pvp, expire) VALUES
        (1, 10, 0, 922200, 0, 0, 4, '', 0, 1, 0), (2, 1000, 0, 0, 0, 0, 1, '', 0, 0, 10080);
      INSERT INTO vendor_item (npc_id, item_id, kind) VALUES ('n', 1, 'abyss_trade_info'), ('m', 2, 'trade_info');
    `);
    const all: All = async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[];
    const got = await itemMarks(all, [1, 2, 3]);
    expect(got.get(1)).toMatchObject({ pvp: true, expire: 0 });
    expect(got.get(1)!.money.map((m) => [m.key, m.count])).toEqual([["ap", 922200]]);
    expect(got.get(2)).toMatchObject({ pvp: false, expire: 10080 });
    expect(got.get(2)!.money.map((m) => [m.key, m.count])).toEqual([["kinah", 1210]]);
    expect(got.get(3)).toMatchObject({ pvp: false, expire: 0, money: [] });
  });
});

describe("the time a temporary item lasts", () => {
  it("is said in days, hours or minutes", () => {
    expect(expireText(10080)).toBe("7 дн.");
    expect(expireText(4321)).toBe("3 дн.");
    expect(expireText(61)).toBe("1 ч");
    expect(expireText(30)).toBe("30 мин");
    expect(expireText(0)).toBe("");
  });
});
