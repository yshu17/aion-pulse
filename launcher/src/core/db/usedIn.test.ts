import { describe, expect, it } from "vitest";

import type { Recipe } from "./game";
import { filterUsed, mergeSides, usedProfessions } from "./usedIn";

const recipe = (id: string, name: string, profession: string, level: number, race: string): Recipe =>
  ({ id, name, profession, level, race, product: null, count: 1, combo: [], parts: [] });

const list = [
  recipe("1", "Меч древнего духа", "weaponsmith", 305, "pc_light"),
  recipe("2", "Орихалковый кинжал", "weaponsmith", 310, "pc_light"),
  recipe("3", "Орихалковый кинжал", "weaponsmith", 310, "pc_dark"),
  recipe("4", "Снежные набедренники", "armorsmith", 315, "pc_dark"),
  recipe("5", "Прочные сапоги", "tailoring", 310, ""),
];

describe("recipes that need an item", () => {
  it("makes one row of the same recipe of both sides, in the order of the list", () => {
    const rows = mergeSides(list);
    expect(rows.map((r) => [r.name, r.side, r.ids])).toEqual([
      ["Меч древнего духа", "light", ["1"]],
      ["Орихалковый кинжал", "both", ["2", "3"]],
      ["Снежные набедренники", "dark", ["4"]],
      ["Прочные сапоги", "", ["5"]],
    ]);
  });

  it("keeps recipes of another level or profession apart", () => {
    const rows = mergeSides([recipe("1", "Кинжал", "weaponsmith", 310, "pc_light"), recipe("2", "Кинжал", "weaponsmith", 320, "pc_dark")]);
    expect(rows).toHaveLength(2);
  });

  it("filters by profession and by the words of a name, «ё» as «е»", () => {
    const rows = mergeSides(list);
    expect(filterUsed(rows, "weaponsmith", "").map((r) => r.name)).toEqual(["Меч древнего духа", "Орихалковый кинжал"]);
    expect(filterUsed(rows, "", "кинжал ОРИХ").map((r) => r.name)).toEqual(["Орихалковый кинжал"]);
    expect(filterUsed(rows, "", "снёжные").map((r) => r.name)).toEqual(["Снежные набедренники"]);
    expect(filterUsed(rows, "cooking", "")).toEqual([]);
  });

  it("counts the rows of each profession, in the professions' order", () => {
    expect(usedProfessions(mergeSides(list))).toEqual([["weaponsmith", 2], ["armorsmith", 1], ["tailoring", 1]]);
  });
});
