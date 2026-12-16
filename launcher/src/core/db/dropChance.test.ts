import { describe, expect, it } from "vitest";

import { chanceIndex, chanceText, chanceTier, chanceWidth, dropChances } from "./dropChance";

describe("drop chances", () => {
  it("answers by NPC and item, null when the list has none", () => {
    const chance = chanceIndex({ "210162": [182400001, 34.66, 152011035, 0.5] });
    expect(chance("210162", 152011035)).toBe(0.5);
    expect(chance(210162, "182400001")).toBe(34.66);
    expect(chance("210162", 1)).toBeNull();
    expect(chance("9", 152011035)).toBeNull();
  });
  it("is green from 10 %, yellow from 1 %, grey below", () => {
    expect([10, 9.9, 1, 0.99].map(chanceTier)).toEqual(["hi", "mid", "mid", "lo"]);
  });
  it("draws small chances larger: the square root of the share of the top one, at least 3 %", () => {
    expect(chanceWidth(25, 25)).toBe(100);
    expect(chanceWidth(1, 25)).toBe(20);
    expect(chanceWidth(0.0001, 25)).toBe(3);
    expect(chanceWidth(0.01, 0.01)).toBeCloseTo(3.16, 1); // a list of rare things only: not a full bar
    expect(chanceWidth(2.5, 2.5)).toBe(50);
  });
  it("is written with a comma, a range for several", () => {
    expect(chanceText([34.66])).toBe("34,7 %");
    expect(chanceText([0.65])).toBe("0,65 %");
    expect(chanceText([3.7, 0.92, 2])).toBe("0,92–3,7 %");
    expect(chanceText([2, 2.01])).toBe("2 %");
    expect(chanceText([])).toBe("");
  });
  it("has the packed list", async () => {
    expect((await dropChances())("210162", 1)).toBeNull();
    expect(Object.keys((await import("../../../../data/drops/drop_chances.json?raw")).default).length).toBeGreaterThan(1000);
  });
});
