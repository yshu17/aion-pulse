/**
 * What the gear calculator's active set wears where an item would go: the «Сравнение с надетым» of «База данных».
 *
 *   wornFor(build, itemSlot, itemId) -> { state: "no" }                    the doll has no slot for it (a potion, a book)
 *                                     | { state: "empty", slot }            a slot it fits is free
 *                                     | { state: "same", slot }             this very item is worn
 *                                     | { state: "other", slot, id }        another item is worn there (the first fitting slot)
 *
 * `itemSlot` is gear_item.slot («torso», «ring», «main_or_sub»), null when the item is not gear.
 */

import { SLOT_FITS } from "../db/gear";
import type { SavedBuild } from "./build";
import type { SlotKey } from "./engine";

export type Worn = { state: "no" } | { state: "empty" | "same"; slot: SlotKey } | { state: "other"; slot: SlotKey; id: number };

export function wornFor(build: SavedBuild, itemSlot: string | null, itemId: number): Worn {
  if (!itemSlot) return { state: "no" };
  const fits = (Object.keys(SLOT_FITS) as SlotKey[]).filter((slot) => SLOT_FITS[slot].includes(itemSlot));
  if (!fits.length) return { state: "no" };
  const slots = build.sets[build.active]?.slots ?? {};
  const same = fits.find((slot) => slots[slot]?.id === itemId);
  if (same) return { state: "same", slot: same };
  const free = fits.find((slot) => !slots[slot]);
  if (free) return { state: "empty", slot: free };
  return { state: "other", slot: fits[0], id: slots[fits[0]]!.id };
}
