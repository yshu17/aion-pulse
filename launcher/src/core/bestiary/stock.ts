/**
 * What a merchant's goods show beside each item: its level, the level it may be used from, who may use it, its price in the
 * currency of the trade (the mockup docs/concepts/item-price-level). Objects in, objects out.
 *
 *     goodView(item) -> GoodView          kind, price, level, the first character level, the classes that may use it
 *     verdict(view, me) -> {tone, text}   «Подходит» / «Рано» / «… не может использовать» for the chosen class and level
 *     arrange(goods, options) -> goods    the search, «Мне подходит» and the sort (as in the game / level / price / name)
 */

import { casefold } from "../py";
import { CLASSES } from "../gear/labels";
import { filterStock, type Detail } from "./card";

/**
 * The price the game's buy window shows, for one pack. The client's price is for one piece; the merchant's own rate is in
 * thousandths (1000: none), then the server's prices (101 %), a fixed 110 % and the tax (9 %), each step rounded down.
 * Found from prices read in the game on 16.12.2026; «prices» and «tax» move with the fortresses («Влиятельность»).
 */
export const PRICES = 101, TAX = 9;
export function gamePrice(price: number, rate = 1000, pack = 1): number {
  let each = Math.floor(price * rate / 1000);
  for (const percent of [PRICES, 110, 100 + TAX]) each = Math.floor(each * percent / 100);
  return each * pack;
}

export type Kind = "k" | "a" | "e" | "x"; // kinah · Abyss points · coins · exchange (the client lists no cost)

export interface GoodView {
  kind: Kind; amount: number; currency: string; count: number; level: number; from: number;
  pack: number; mask: boolean[]; all: boolean; book: boolean; wear: boolean; buyback: number; known: boolean;
}
export interface Me { cls: number; level: number } // cls -1: every class

/** The family colour of a class (Гладиатор, Страж · Убийца, Стрелок · Волшебник, Заклинатель · Чародей, Целитель), in CLASSES' order. */
export const CLASS_GROUP = [0, 0, 1, 1, 2, 2, 3, 3];
export const CLASS_ABBR = ["Гл", "Стж", "Уб", "Срл", "Вш", "Зкл", "Чрд", "Цл"];
export const CLASS_NAMES = CLASSES.map(([, name]) => name);

/** The currency: by the bestiary's trade mode (its group is the merchant's tab name), else by the group of the client's lists. */
export function kindOf(group: unknown): Kind {
  switch (group) {
    case "Очки Бездны": case "За очки Бездны": return "a";
    case "Особая валюта": case "За особую валюту": return "e";
    case "Обмен": return "x";
    default: return "k";
  }
}

export function goodView(item: Detail): GoodView {
  const sale = item.sale as Detail | null | undefined;
  const kind = kindOf(item.trade_mode || item.group);
  const level = Number(sale?.itemLevel || item.level) || 0;
  const levels: number[] = sale?.classes ?? [];
  const mask = CLASS_NAMES.map((_, k) => !sale || levels[k] > 0);
  const used = levels.filter((n) => n > 0);
  const pack = kind === "k" ? Math.max(1, sale?.unit ?? 0) : 1; // the client's price is for one piece; some goods are sold only in packs
  const price = (sale?.price ?? 0) * pack;
  const amount = kind === "a" ? sale?.ap ?? 0 : kind === "e" ? sale?.extraCount ?? 0 : kind === "x" ? 0 : gamePrice(sale?.price ?? 0, sale?.rate ?? 1000, pack);
  const currency = kind === "a" ? sale?.abyssName ?? "" : kind === "e" ? sale?.extraName ?? "" : "";
  return { kind, amount, currency, count: kind === "a" ? sale?.abyssCount ?? 0 : 0, level, from: used.length ? Math.min(...used) : level, pack,
    mask, all: mask.every(Boolean), book: !!sale?.book, wear: !!sale?.wear, buyback: kind === "k" ? Math.floor(price / 2) : 0, known: !!sale };
}

export const canUse = (v: GoodView, me: Me) => me.cls < 0 || v.mask[me.cls];
export const tooEarly = (v: GoodView, me: Me) => canUse(v, me) && v.from > me.level;

export function verdict(v: GoodView, me: Me): { tone: "ok" | "bad"; text: string } {
  if (!canUse(v, me)) return { tone: "bad", text: `${CLASS_NAMES[me.cls]} не может использовать` };
  if (tooEarly(v, me)) return { tone: "bad", text: `Рано: нужен ${v.from} уровень` };
  return { tone: "ok", text: `Подходит: ${me.cls < 0 ? "любой класс" : CLASS_NAMES[me.cls]}, ${me.level} ур.` };
}

export type SortKey = "ord" | "lvl" | "price" | "name";
export interface Options { q: string; fit: boolean; me: Me; sort: SortKey; dir: 1 | -1 }

/** The goods (each item once) that pass the search and «Мне подходит», in the chosen order (a tie keeps the merchant's own order). */
export function arrange(detail: Detail, o: Options): [number, Detail][] {
  const sold = new Set<string>(); // an item listed in two tabs of the merchant is one card (the first tab's)
  const list = filterStock(detail, o.q).filter(([i, item]) => { const key = String(item.item_id ?? `row${i}`); return !sold.has(key) && !!sold.add(key); })
    .map(([i, item]) => ({ i, item, v: goodView(item) }))
    .filter(({ v }) => !o.fit || (canUse(v, o.me) && v.from <= o.me.level));
  const cmp: Record<SortKey, (a: (typeof list)[number], b: (typeof list)[number]) => number> = {
    ord: () => 0,
    lvl: (a, b) => o.dir * (a.v.level - b.v.level || a.v.from - b.v.from),
    price: (a, b) => o.dir * (a.v.amount - b.v.amount),
    name: (a, b) => o.dir * casefold(String(a.item.name)).localeCompare(casefold(String(b.item.name)), "ru"),
  };
  return list.sort((a, b) => cmp[o.sort](a, b) || a.i - b.i).map(({ i, item }) => [i, item]);
}
