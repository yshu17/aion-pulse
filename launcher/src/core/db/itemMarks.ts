/**
 * The marks a list row of «База данных» shows beside an item: «PvP», how long a temporary item lasts, its price.
 *
 *   itemMarks(all, ids) -> Map<id, { pvp, expire, money }>   pvp / expire from item_price (0 / false in an older database),
 *                                                           money: the merchants' price, core/gear/cost.ts (only paid currencies)
 *   expireText(minutes) -> "7 дн." | "1 ч" | "30 мин" | ""
 */

import { setCost, type Money } from "../gear/cost";
import { gearPrices } from "./gear";
import type { All } from "./npcPoints";
import { hasMarks } from "./sections";

export interface ItemMarks { pvp: boolean; expire: number; money: Money[] }

export async function itemMarks(all: All, ids: number[]): Promise<Map<number, ItemMarks>> {
  const out = new Map<number, ItemMarks>();
  if (!ids.length) return out;
  const [prices, flags] = await Promise.all([
    gearPrices(all, ids),
    hasMarks(all).then((yes) => (yes ? all("SELECT item_id, pvp, expire FROM item_price WHERE item_id IN (SELECT value FROM json_each(?))", [JSON.stringify(ids)]) : [])),
  ]);
  const flagOf = new Map(flags.map((r) => [Number(r.item_id), r]));
  for (const id of ids) {
    const f = flagOf.get(id);
    const price = prices.get(id);
    out.set(id, { pvp: Number(f?.pvp ?? 0) === 1, expire: Number(f?.expire ?? 0), money: price ? setCost([price]).money : [] });
  }
  return out;
}

export function expireText(minutes: number): string {
  if (minutes <= 0) return "";
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} дн.`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)} ч`;
  return `${minutes} мин`;
}
