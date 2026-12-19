import { describe, expect, it } from "vitest";

import { costSummary, setCost, type ItemCost } from "./cost";

const item = (over: Partial<ItemCost>): ItemCost => ({
  id: 1, name: "Вещь", kinds: [], price: 0, ap: 0, abyssItem: null, abyssName: "", abyssIcon: "", abyssCount: 0,
  extraItem: null, extraName: "", extraIcon: "", extraCount: 0, ...over,
});

describe("the cost of a gear set", () => {
  it("adds Abyss points and medals of Abyss goods, kinah of plain goods, coins of special-currency goods", () => {
    const out = setCost([
      item({ id: 1, name: "Молот", kinds: ["abyss_trade_info"], ap: 900, abyssItem: 186000030, abyssName: "Золотая медаль", abyssIcon: "icon_item_badge02", abyssCount: 5 }),
      item({ id: 2, name: "Сапоги", kinds: ["abyss_trade_info"], ap: 100, abyssItem: 186000030, abyssName: "Золотая медаль", abyssIcon: "icon_item_badge02", abyssCount: 2 }),
      item({ id: 3, name: "Шлем", kinds: ["trade_info"], price: 1000 }),
      item({ id: 4, name: "Серьги", kinds: ["extra_currency_trade_info"], extraItem: 186000004, extraName: "Золотая монета", extraIcon: "icon_item_coin04", extraCount: 40 }),
    ]);
    expect(out.money.map((m) => [m.key, m.count, m.items])).toEqual([
      ["ap", 1000, ["Молот", "Сапоги"]],
      ["kinah", 1210, ["Шлем"]], // the game's buy window: 101 %, 110 %, tax 9 %
      ["item:186000030", 7, ["Молот", "Сапоги"]],
      ["item:186000004", 40, ["Серьги"]],
    ]);
    expect(out.notBought).toEqual([]);
  });

  it("leaves out a currency nobody pays and lists the items no merchant sells", () => {
    const out = setCost([item({ id: 5, name: "Кираса" }), item({ id: 6, name: "Пояс", kinds: ["trade_info"], price: 0 })]);
    expect(out.money).toEqual([]);
    expect(out.notBought).toEqual(["Кираса", "Пояс"]);
  });

  it("counts an item worn twice (two rings) twice", () => {
    const ring = item({ id: 7, name: "Кольцо", kinds: ["trade_info"], price: 1000 });
    expect(setCost([ring, ring]).money[0]).toMatchObject({ key: "kinah", count: 2420, items: ["Кольцо"] });
  });
});

describe("costSummary", () => {
  it("is null when nothing of the set is sold for any currency", () => {
    expect(costSummary(2, { money: [], notBought: ["Копье Тахабаты", "Щит"] })).toBeNull();
  });
  it("counts the bought pieces and names the rest for the tooltip", () => {
    const money = [{ key: "kinah", name: "Кинары", icon: "", count: 100, items: ["Меч"] }];
    expect(costSummary(3, { money, notBought: ["Копье Тахабаты"] }))
      .toEqual({ counter: "2 из 3", tip: "Не покупаются у торговцев:\nКопье Тахабаты", money });
    expect(costSummary(1, { money, notBought: [] })?.tip).toBe("");
  });
});
