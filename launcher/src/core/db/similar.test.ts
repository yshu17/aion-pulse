import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { All } from "./npcPoints";
import { similarItems } from "./similar";

const SCHEMA = readFileSync(join(__dirname, "..", "..", "..", "..", "core", "pulse_db", "schema.sql"), "utf8");

describe("the items like the chosen one", () => {
  it("lists the same type and category near its level, the closest level first, one per name, without the item or its copies", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(SCHEMA);
    db.exec(`INSERT INTO item (id, name, name_key, level, category, grade, kind, icon) VALUES
      (1, 'Молот', 'молот', 50, 'Оружие', 'epic', 'Булава', 'a'), (2, 'Булава 48', 'булава 48', 48, 'Оружие', 'rare', 'Булава', 'b'),
      (3, 'Булава 55', 'булава 55', 55, 'Оружие', 'epic', 'Булава', 'c'), (4, 'Булава 30', 'булава 30', 30, 'Оружие', 'epic', 'Булава', 'd'),
      (5, 'Меч 50', 'меч 50', 50, 'Оружие', 'epic', 'Меч', 'e'), (6, 'Булава 51', 'булава 51', 51, 'Оружие', 'epic', 'Булава', NULL),
      (7, 'Булава 51', 'булава 51', 51, 'Оружие', 'epic', 'Булава', NULL), (8, 'Молот', 'молот', 50, 'Оружие', 'epic', 'Булава', 'a')`);
    const all: All = async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Record<string, any>[];
    expect((await similarItems(all, 1)).map((r) => r.id)).toEqual([6, 2, 3]);
    expect((await similarItems(all, 1, 2)).map((r) => r.id)).toEqual([6, 2]);
    expect(await similarItems(all, 99)).toEqual([]);
  });
});
