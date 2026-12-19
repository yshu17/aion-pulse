/**
 * What a gear set costs at the merchants: every currency the worn items are bought for, summed. Objects in, objects out.
 *
 *     setCost(items) -> { money, notBought }
 *
 * `items` holds one entry per worn piece (two rings: two entries), as gearPrices (core/db/gear.ts) reads them: the
 * client's price table and the kinds of merchant lists that sell the piece. Abyss goods cost Abyss points and medals,
 * special-currency goods cost coins, plain goods cost kinah at the game's buy window price (core/bestiary/stock.ts).
 * `money` lists only the currencies with a count above 0, in the order Abyss points, kinah, medals, coins; each names
 * the pieces that need it. `notBought` names the pieces no merchant sells or the client has no price for.
 *
 *     costSummary(worn, cost) -> { counter, tip, money } | null
 *
 * What the «Стоимость набора» block shows: null when no piece is sold for any currency (no block at all), otherwise
 * "bought of worn" and a tooltip naming the pieces nobody sells ("" when all are sold).
 */

import { gamePrice } from "../bestiary/stock";

export interface ItemCost {
  id: number;
  name: string;
  kinds: string[];       // vendor_item kinds that sell it: abyss_trade_info, extra_currency_trade_info, trade_info, …
  price: number;         // kinah, one piece, before the game's percents
  ap: number;
  abyssItem: number | null; abyssName: string; abyssIcon: string; abyssCount: number;
  extraItem: number | null; extraName: string; extraIcon: string; extraCount: number;
}

/** key: "ap", "kinah" or "item:<id>" (a medal or a coin); icon: a data/icons name, "" for Abyss points and kinah. */
export interface Money { key: string; name: string; icon: string; count: number; items: string[] }

export function setCost(items: ItemCost[]): { money: Money[]; notBought: string[] } {
  const ap: Money = { key: "ap", name: "Очки Бездны", icon: "", count: 0, items: [] };
  const kinah: Money = { key: "kinah", name: "Кинары", icon: "", count: 0, items: [] };
  const medals = new Map<string, Money>(), coins = new Map<string, Money>();
  const notBought: string[] = [];
  const add = (m: Money, n: number, name: string) => { m.count += n; if (!m.items.includes(name)) m.items.push(name); };
  const other = (to: Map<string, Money>, id: number, name: string, icon: string) => {
    const key = `item:${id}`;
    if (!to.has(key)) to.set(key, { key, name, icon, count: 0, items: [] });
    return to.get(key)!;
  };
  for (const it of items) {
    let paid = false;
    if (it.kinds.includes("abyss_trade_info") && (it.ap > 0 || it.abyssCount > 0)) {
      if (it.ap > 0) add(ap, it.ap, it.name);
      if (it.abyssItem !== null && it.abyssCount > 0) add(other(medals, it.abyssItem, it.abyssName, it.abyssIcon), it.abyssCount, it.name);
      paid = true;
    } else if (it.kinds.includes("extra_currency_trade_info") && it.extraItem !== null && it.extraCount > 0) {
      add(other(coins, it.extraItem, it.extraName, it.extraIcon), it.extraCount, it.name);
      paid = true;
    } else if (it.kinds.some((k) => k === "trade_info" || k === "site_trade") && it.price > 0) {
      add(kinah, gamePrice(it.price), it.name);
      paid = true;
    }
    if (!paid && !notBought.includes(it.name)) notBought.push(it.name);
  }
  return { money: [ap, kinah, ...medals.values(), ...coins.values()].filter((m) => m.count > 0), notBought };
}

export function costSummary(worn: number, cost: { money: Money[]; notBought: string[] }): { counter: string; tip: string; money: Money[] } | null {
  if (worn <= 0 || cost.money.length === 0) return null;
  const tip = cost.notBought.length ? `Не покупаются у торговцев:\n${cost.notBought.join("\n")}` : "";
  return { counter: `${worn - cost.notBought.length} из ${worn}`, tip, money: cost.money };
}
