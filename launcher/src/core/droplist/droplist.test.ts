import { describe, expect, it } from "vitest";

import { alphabetical, buildSearch, groupRows, openRows, type DropData } from "./droplist";

// npcs: [id, name, level, in Legacy, rank, zone]; items: [id, name, grade, icon, in Legacy, level]; rows: [npc, item, min, max, chance, known]
const DATA: DropData = {
  npcs: [[1, "Надзиратель Туагуру", 10, 1, "", "Фэота"], [2, "Элитный копьеносец Кайдана", 38, 1, "элит.", "Элтенен"], [3, "Элитный копьеносец Кайдана", 39, 1, "элит.", "Элтенен"], [4, "Без имени", null, 0, "", ""]],
  items: [[10, "Заледеневший камень брони мастера V", "legend", "i", 1, 33], [11, "Кинары", "common", "", 1, null], [12, "Загадочный предмет", "", "", 0, null]],
  rows: [[0, 1, 1, 5, 34.7, 1], [0, 0, 1, 1, 0.65, 0], [1, 0, 1, 1, 1.9, 0], [2, 0, 1, 1, 0.9, 0], [3, 0, 1, 1, 7, 0], [0, 2, 1, 1, 0.01, 0]],
};

describe("DropList search", () => {
  const search = buildSearch(DATA);
  it("finds monsters and items at once, ё as е, a typo included", () => {
    expect(search("туагуру").npcs.map((h) => h.k)).toEqual([0]);
    expect(search("камни брони мастера").items.map((h) => h.k)).toEqual([0]);
    expect(search("копьеносец").npcs.map((h) => h.k).sort()).toEqual([1, 2]);
  });
  it("finds by ID and by zone, and says nothing for nothing", () => {
    expect(search("210").npcs).toEqual([]);
    expect(search("10").items.map((h) => h.k)).toContain(0);
    expect(search("элтенен").npcs.map((h) => h.k).sort()).toEqual([1, 2]);
    expect(search("   ")).toEqual({ npcs: [], items: [] });
  });
  it("gives at most as many hits as asked", () => {
    expect(buildSearch(DATA, 1)("копьеносец").npcs).toHaveLength(1);
  });
  it("names the matched index terms for highlighting", () => {
    expect(search("туаг").npcs[0].terms).toEqual(["туагуру"]);
  });
});

describe("the list", () => {
  it("goes by name, a quote in front ignored, the nameless last", () => {
    const items: DropData["items"] = [[1, "Кинары", "", "", 1, null], [2, "", "", "", 0, null], [3, "«Ёж» на палке", "", "", 1, null], [4, "Ведро", "", "", 1, null]];
    expect(alphabetical(items)).toEqual([3, 2, 0, 1]); // Ведро, «Ёж», Кинары, then the one without a name
  });
});

describe("opened monster or item", () => {
  it("lists a monster's items by chance, the Legacy-only ones unless asked", () => {
    const rows = openRows(DATA, "n", 0, { legacy: true });
    expect(rows.map((x) => x.chance)).toEqual([34.7, 0.65]); // the item that is not in Legacy is left out
    expect(openRows(DATA, "n", 0, { legacy: false }).map((x) => x.chance)).toEqual([34.7, 0.65, 0.01]);
  });
  it("filters by tier, text and level", () => {
    expect(openRows(DATA, "n", 0, { legacy: false, tiers: ["hi"] }).map((x) => x.chance)).toEqual([34.7]);
    expect(openRows(DATA, "i", 0, { legacy: true, text: "кайдана" }).length).toBe(2);
    expect(openRows(DATA, "i", 0, { legacy: false, from: 39 }).map((x) => x.chance)).toEqual([0.9]);
    expect(openRows(DATA, "i", 0, { legacy: true, sort: ["level", 1] }).map((x) => x.o[0])).toEqual([1, 2, 3]);
  });
  it("puts same-name monsters of a zone together with the range of their chances", () => {
    const groups = groupRows(openRows(DATA, "i", 0, { legacy: false }));
    expect(groups.map((g) => [g.members.length, g.chances.length])).toEqual([[1, 1], [2, 2], [1, 1]]);
    expect(groups.find((g) => g.members.length === 2)?.text).toBe("0,9–1,9 %");
  });
  it("keeps monsters the database does not name apart: they are not one monster", () => {
    const nameless: DropData = { npcs: [[7, "", null, 0, "", ""], [8, "", null, 0, "", ""]], items: DATA.items, rows: [[0, 0, 1, 1, 2, 0], [1, 0, 1, 1, 3, 0]] };
    expect(groupRows(openRows(nameless, "i", 0)).map((g) => g.members.length)).toEqual([1, 1]);
  });
});
