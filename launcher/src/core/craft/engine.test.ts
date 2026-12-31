import { describe, expect, it } from "vitest";

import { calc, clean, craftsFor, critsToZero, earned, outcome, readKinah, START_OPTS, type Book, type Opts, type Recipe } from "./engine";

const recipe = (id: number, parts: [number, number][], more: Partial<Recipe> = {}): Recipe =>
  ({ id, n: 1, prof: "weaponsmith", lvl: 100, combo: [], dp: 0, parts, scroll: null, ...more });

// 1 a sword of 2 ingots (10) and 1 ether (20); 2 its lucky copy; an ingot of 3 ores (30); 4 a scroll, ten at once
const book = (more: Record<number, Recipe[]> = {}, shop: Record<number, number> = {}): Book => {
  const prices: Record<number, number> = { 10: 100, 20: 50, 30: 20, ...shop };
  return {
    recipes: new Map(Object.entries({ 1: [recipe(1, [[10, 2], [20, 1]], { combo: [2] })], 10: [recipe(10, [[30, 3]], { prof: "convert", dp: 200 })],
      4: [recipe(4, [[20, 5]], { n: 10 })], ...more }).map(([id, r]) => [Number(id), r])),
    lucky: new Map([[2, 1]]),
    shop: (id) => prices[id] ?? null,
  };
};
const opts = (more: Partial<Opts> = {}): Opts => ({ ...START_OPTS, ...more });

describe("the way a part is taken", () => {
  it("makes a part when that is cheaper than the merchant, buys it otherwise", () => {
    expect(calc(book(), opts()).wayOf(10)).toBe("craft"); // 3 × 20 < 100
    expect(calc(book({}, { 10: 50 }), opts()).wayOf(10)).toBe("buy");
  });
  it("follows the player's choice and the player's price", () => {
    expect(calc(book(), opts({ way: { 10: "buy" } })).unit(10)).toBe(100);
    expect(calc(book(), opts({ price: { 10: 5 } })).wayOf(10)).toBe("buy");
  });
  it("«Делать всё» makes everything but the morphs, which stay a matter of price", () => {
    const b = book({ 20: [recipe(20, [[30, 9]])] }, { 10: 50 });
    const c = calc(b, opts({ base: "self" }));
    expect([c.wayOf(20), c.wayOf(10)]).toEqual(["craft", "buy"]);
  });
  it("makes what nobody sells", () => expect(calc(book(), opts()).wayOf(4)).toBe("craft"));
  it("takes the cheaper of two recipes until the player picks one", () => {
    const b = book({ 4: [recipe(4, [[20, 5]]), recipe(5, [[30, 2]])] });
    expect(calc(b, opts()).recipeOf(4)?.id).toBe(5);
    expect(calc(b, opts({ pick: { 4: 4 } })).recipeOf(4)?.id).toBe(4);
  });
  it("ends on a circle of recipes", () => {
    const b = book({ 30: [recipe(30, [[10, 1]])] });
    const c = calc(b, opts());
    expect(Number.isFinite(c.unit(10))).toBe(true);
    expect(c.tree(1, 1).kids.length).toBe(2);
    expect(c.plan([{ id: 1, qty: 1 }]).total).toBeGreaterThan(0);
  });
});

describe("a part the player gathers", () => {
  it("costs nothing, whether it is sold, made or has no price at all", () => {
    const c = calc(book({}, {}), opts({ way: { 10: "gather", 20: "gather", 77: "gather" } }));
    expect([10, 20, 77].map((id) => [c.wayOf(id), c.unit(id)])).toEqual([["gather", 0], ["gather", 0], ["gather", 0]]);
    expect(c.craftUnit(1)).toBe(0);
  });
  it("ends its branch of the tree", () => expect(calc(book(), opts({ way: { 10: "gather" } })).tree(1, 2).kids[0]).toMatchObject({ id: 10, need: 4, way: "gather", cost: 0, kids: [] }));
  it("stays in the plan as a thing to bring, outside the sum and the unknown prices", () => {
    const b = book({ 4: [recipe(4, [[20, 5], [77, 2]])] });
    expect(calc(b, opts()).plan([{ id: 4, qty: 1 }])).toMatchObject({ total: 250, unknown: 1 });
    const c = calc(b, opts({ way: { 77: "gather" } })), p = c.plan([{ id: 4, qty: 1 }]);
    expect(p).toMatchObject({ total: 250, unknown: 0 });
    expect(p.buys.map((x) => [x.id, x.buy, x.gather])).toEqual(expect.arrayContaining([[77, 2, true], [20, 5, false]]));
    expect(c.unknown(4)).toBe(0);
  });
  it("makes the thing above it cheaper than the merchant", () => {
    const b = book({}, { 10: 50 });
    expect([calc(b, opts()).wayOf(10), calc(b, opts({ way: { 30: "gather" } })).wayOf(10)]).toEqual(["buy", "craft"]);
  });
});

describe("the plan", () => {
  it("counts purchases, crafts in order and divine power", () => {
    const p = calc(book(), opts()).plan([{ id: 1, qty: 2 }]);
    expect(p.buys.map((b) => [b.id, b.buy])).toEqual(expect.arrayContaining([[30, 12], [20, 2]]));
    expect(p.steps.map((s) => [s.id, s.crafts])).toEqual([[10, 4], [1, 2]]);
    expect([p.total, p.dp, p.unknown]).toEqual([12 * 20 + 2 * 50, 800, 0]);
  });
  it("rounds crafts up and takes the stock off", () => {
    const p = calc(book(), opts({ have: { 20: 3 } })).plan([{ id: 4, qty: 11 }]);
    expect(p.steps[0]).toMatchObject({ crafts: 2, out: 20 });
    expect(p.buys[0]).toMatchObject({ need: 10, have: 3, buy: 7 });
  });
  it("counts a shared part of two things once", () => {
    const p = calc(book(), opts()).plan([{ id: 1, qty: 1 }, { id: 4, qty: 10 }]);
    expect(p.buys.find((b) => b.id === 20)?.buy).toBe(6);
  });
  it("names a part without a price", () => {
    const p = calc(book({ 4: [recipe(4, [[77, 1]])] }), opts()).plan([{ id: 4, qty: 1 }]);
    expect([p.total, p.unknown]).toEqual([0, 1]);
  });
  it("tries for a lucky thing as often as the chance says", () => {
    const p = calc(book(), opts({ crit: 10 })).plan([{ id: 2, qty: 1 }]);
    expect(p.steps.at(-1)).toMatchObject({ id: 2, via: 1, crafts: 10 });
  });
  it("counts the lucky results of the usual craft when several usual ones make a shining one", () => {
    const b = book({ 2: [recipe(9, [[1, 4]])] });
    // half of the crafts give the shining one at once: 1 / (0.5 + 0.5 / 4) = 1.6 usual crafts for each
    expect(calc(b, opts({ crit: 50 })).craftUnit(2)).toBeCloseTo(calc(b, opts({ crit: 50 })).unit(1) * 1.6);
    expect(calc(b, opts({ crit: 0 })).craftUnit(2)).toBeCloseTo(calc(b, opts({ crit: 0 })).unit(1) * 4);
  });
});

describe("the money", () => {
  it("mixes the lucky price in by the chance", () => {
    const sale = (id: number) => ({ 1: 100, 2: 300 } as Record<number, number>)[id] ?? null;
    expect(earned(recipe(1, [], { combo: [2] }), 1, 10, 10, sale)).toBe(1200);
    expect(earned(recipe(4, []), 4, 10, 10, sale)).toBeNull(); // nobody knows the price
  });
  it("takes the broker's fee off the income only", () => expect([clean(1000, 300, 2), clean(null, 300, 2)]).toEqual([680, null]));
  it("reads prices as players write them", () => {
    expect(["2kk", "350к", "1 200 000", "1,5кк", "", "abc"].map(readKinah)).toEqual([2_000_000, 350_000, 1_200_000, 1_500_000, null, null]);
  });
});

describe("what comes out of the crafts", () => {
  // the gloves of the user's screenshot: 649 580 a craft, 700 000 the usual one, 3 500 000 the shining one, the broker takes 2%
  const gloves = recipe(1, [], { combo: [2] }), spent = 5 * 649_580;
  const sale = (id: number) => ({ 1: 700_000, 2: 3_500_000 } as Record<number, number>)[id] ?? null;
  const made = (crits: number, r = gloves, crafts = 5) => [{ r, id: 1, crafts, crits }];

  it("counts the crits that happened, none as well", () => {
    expect(outcome(made(0), spent, 2, sale, true)).toEqual({ usualN: 5, luckyN: 0, usual: 3_500_000, lucky: 0, fee: 70_000, net: 182_100 });
    expect(outcome(made(1), spent, 2, sale, true)).toEqual({ usualN: 4, luckyN: 1, usual: 2_800_000, lucky: 3_500_000, fee: 126_000, net: 2_926_100 });
  });
  it("leaves the usual ones out of the income when they are not sold", () => {
    expect(outcome(made(1), spent, 2, sale, false)).toMatchObject({ usualN: 4, usual: 0, lucky: 3_500_000, net: 182_100 });
  });
  it("sells every piece of a craft that gives several", () => {
    const r = recipe(4, [], { n: 10 });
    expect(outcome([{ r, id: 1, crafts: 3, crits: 0 }], 0, 0, sale, true)).toMatchObject({ usualN: 30, usual: 21_000_000 });
  });
  it("never counts more crits than crafts, nor crits of a thing that has none", () => {
    expect(outcome(made(9), 0, 0, sale, true)).toMatchObject({ usualN: 0, luckyN: 5 });
    expect(outcome(made(3, recipe(1, [])), 0, 0, sale, true)).toMatchObject({ usualN: 5, luckyN: 0 });
  });
  it("sells a shining one without a price as the usual one", () => {
    expect(outcome(made(1), 0, 0, (id) => (id === 1 ? 100 : null), true)).toMatchObject({ usual: 400, lucky: 100 });
  });
  it("gives the average of the chance for a part of a crit, as `earned` does", () => {
    const { net } = outcome(made(.5), spent, 2, sale, true);
    expect(net).toBeCloseTo(clean(earned(gloves, 1, 5, 10, sale), spent, 2)!);
  });
  it("says how many crits pay the materials back", () => {
    expect(critsToZero(made(0)[0], spent, 2, sale, true)).toBe(0);
    expect(critsToZero(made(0)[0], spent, 2, sale, false)).toBe(1);
    expect(critsToZero(made(0)[0], 100_000_000, 2, sale, true)).toBeNull(); // not even with every craft lucky
  });
  it("turns pieces into whole crafts", () => expect([25, 30, 1, 0].map((n) => craftsFor(recipe(4, [], { n: 10 }), n))).toEqual([3, 3, 1, 1]));
});
