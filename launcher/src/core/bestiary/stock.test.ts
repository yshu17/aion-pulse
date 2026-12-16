import { describe, expect, it } from "vitest";

import { arrange, canUse, goodView, kindOf, verdict } from "./stock";

const sale = (over: Record<string, unknown> = {}) => ({ price: 400, unit: 0, ap: 0, abyssName: "", abyssCount: 0, extraName: "", extraCount: 0, quality: 0,
  classes: [9, 9, 0, 0, 0, 0, 0, 0], book: true, itemLevel: 9, wear: false, ...over });
const good = (name: string, group: string, s: unknown, level = 1) => ({ name, group, level, sale: s });

describe("goodView", () => {
  it("reads the price by the trade, the first level and the classes of a good", () => {
    const v = goodView(good("Книга", "Товары", sale({ classes: [9, 12, 0, 0, 0, 0, 0, 0] })));
    expect(v).toMatchObject({ kind: "k", amount: 483, level: 9, from: 9, book: true, buyback: 200, all: false });
    expect(v.mask).toEqual([true, true, false, false, false, false, false, false]);
    expect(goodView(good("Меч", "За очки Бездны", sale({ ap: 120, abyssName: "Медаль", abyssCount: 3 })))).toMatchObject({ kind: "a", amount: 120, currency: "Медаль", count: 3, buyback: 0 });
    expect(goodView(good("Знак", "За особую валюту", sale({ extraName: "Монета", extraCount: 5 })))).toMatchObject({ kind: "e", amount: 5, currency: "Монета" });
    expect(goodView(good("Свиток", "Обмен", sale()))).toMatchObject({ kind: "x", amount: 0 });
  });

  it("prices for kinah the pack the merchant sells: arrows are 1 apiece, 100 in a pack", () => {
    expect(goodView(good("Стрелы", "Бакалея", sale({ price: 1, unit: 100, book: false })))).toMatchObject({ amount: 100, pack: 100, buyback: 50 });
    expect(goodView(good("Камень печати I", "Бакалея", sale({ price: 5, unit: 50 }))).amount).toBe(250);
    expect(goodView(good("Книга", "Товары", sale()))).toMatchObject({ amount: 483, pack: 1 });
    expect(goodView(good("Знак", "За особую валюту", sale({ unit: 10, extraName: "Монета", extraCount: 5 })))).toMatchObject({ amount: 5, pack: 1 });
  });

  // prices read in the game window (16.12.2026, prices 101 %, tax 9 %): a plain merchant, and Эдита whose rate is 60000
  it.each([[7000, 1000, 8476], [30000, 1000, 36329], [90000, 1000, 108989], [60000, 1000, 72659],
    [9, 60000, 652], [15, 60000, 1088], [32, 60000, 2323], [60, 60000, 4358], [125, 60000, 9081], [286, 60000, 20779],
    [160, 60000, 11624], [300, 60000, 21797], [625, 60000, 45411], [3125, 60000, 227060]])("shows the game's price: base %i at rate %i is %i", (price, rate, shown) => {
    expect(goodView(good("Товар", "Покупка", sale({ price, rate }))).amount).toBe(shown);
  });

  it.each([["Очки Бездны", "a"], ["Особая валюта", "e"], ["Обмен", "x"], ["Покупка", "k"]])("takes the currency from the trade mode, whatever the merchant calls the tab: %s", (mode, kind) => {
    expect(goodView({ ...good("Меч", "Оружие", sale({ ap: 120 })), trade_mode: mode }).kind).toBe(kind);
  });

  it("treats a good the client has no record of as usable by anyone, from its own level", () => {
    const v = goodView(good("Нет", "Товары", null, 7));
    expect(v).toMatchObject({ known: false, all: true, from: 7, level: 7, amount: 0 });
  });

  it("takes the item level for the first level when no class has one", () => {
    expect(goodView(good("Х", "Товары", sale({ classes: [0, 0, 0, 0, 0, 0, 0, 0], itemLevel: 3 }))).from).toBe(3);
  });
});

describe("verdict", () => {
  const v = goodView(good("Книга", "Товары", sale()));
  it("says who may use it and from when", () => {
    expect(verdict(v, { cls: -1, level: 50 })).toEqual({ tone: "ok", text: "Подходит: любой класс, 50 ур." });
    expect(verdict(v, { cls: 0, level: 5 })).toEqual({ tone: "bad", text: "Рано: нужен 9 уровень" });
    expect(verdict(v, { cls: 4, level: 50 })).toEqual({ tone: "bad", text: "Волшебник не может использовать" });
    expect(canUse(v, { cls: 1, level: 1 })).toBe(true);
  });
});

describe("arrange", () => {
  const detail = { stock: [
    good("Б", "Товары", sale({ price: 300, itemLevel: 20, classes: [20, 0, 0, 0, 0, 0, 0, 0] })),
    good("А", "Товары", sale({ price: 100, itemLevel: 5, classes: [5, 5, 5, 5, 5, 5, 5, 5] })),
    good("В", "Товары", sale({ price: 200, itemLevel: 5, classes: [0, 0, 0, 0, 0, 0, 7, 7] })),
  ] };
  const names = (o: Partial<Parameters<typeof arrange>[1]>) => arrange(detail, { q: "", fit: false, me: { cls: -1, level: 50 }, sort: "ord", dir: 1, ...o }).map(([, g]) => g.name);

  it("keeps the merchant's order, or sorts by level, price and name, either way", () => {
    expect(names({})).toEqual(["Б", "А", "В"]);
    expect(names({ sort: "lvl" })).toEqual(["А", "В", "Б"]);
    expect(names({ sort: "lvl", dir: -1 })).toEqual(["Б", "В", "А"]);
    expect(names({ sort: "price" })).toEqual(["А", "В", "Б"]);
    expect(names({ sort: "name", dir: -1 })).toEqual(["В", "Б", "А"]);
  });

  it("«Мне подходит» keeps what the class may use at this level", () => {
    expect(names({ fit: true, me: { cls: 0, level: 10 } })).toEqual(["А"]);
    expect(names({ fit: true, me: { cls: 6, level: 10 } })).toEqual(["А", "В"]);
    expect(names({ q: "б" })).toEqual(["Б"]);
  });
});

it("shows an item sold in two tabs once", () => {
  const dup = { stock: [{ ...good("А", "Гладиатор", sale()), item_id: "1" }, { ...good("А", "Страж", sale()), item_id: "1" }, { ...good("Б", "Страж", sale()), item_id: "2" }] };
  expect(arrange(dup, { q: "", fit: false, me: { cls: -1, level: 50 }, sort: "ord", dir: 1 }).map(([i]) => i)).toEqual([0, 2]);
});

it("maps the trade lists to the currency kinds", () => {
  expect(["Товары", "За очки Бездны", "За особую валюту", "Обмен", "За купоны", undefined].map(kindOf)).toEqual(["k", "a", "e", "x", "k", "k"]);
});
