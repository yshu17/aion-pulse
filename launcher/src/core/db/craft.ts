/**
 * What the craft calculator (core/craft/engine.ts) reads from pulse.db.
 *
 *   craftData(all, side, onMap) -> CraftData    the recipes of one side («dark» Асмодиане, «light» Элийцы), the things they name, who sells them
 *       book      for calc(): recipes by product, lucky results without a recipe, the merchants' prices
 *       items     every product, part and lucky result: name, grade, icon, level, the filter it falls under
 *       sellers   thing -> up to three merchants of the side (or neutral) with a point on a map `onMap` accepts, the cheapest first
 *       npcs      those merchants: name, zone, where they stand
 *       start     the products, scrolls first, then by level
 *   craftSpeeds(all, ids) -> id -> {run, atk, cast} in percent    the things that make one faster (read apart: it unpacks cards)
 *
 * A price is the one of the game's buy window (gamePrice with the merchant's own rate). The client also has shops of the
 * developers (STR_NPC_TEST_…), which stand nowhere and sell even what only monsters drop: a thing sold by them alone has no
 * price here. Only a recipe scroll keeps that price, for reference, with no seller named.
 */

import { gamePrice } from "../bestiary/stock";
import type { Book, Recipe, Scroll } from "../craft/engine";
import { alike } from "./game";
import { itemSpecs } from "./items";
import type { All } from "./npcPoints";

export type CraftSide = "dark" | "light";
export type Group = "scroll" | "food" | "drink" | "weapon" | "armor" | "jewel";
export type Speed = "run" | "atk" | "cast";
export interface CraftItem { id: number; name: string; grade: string; icon: string; lvl: number | null; group: Group | null }
export interface CraftNpc { id: string; name: string; map_id: string; at: [number, number] }
export interface CraftData { book: Book; items: Map<number, CraftItem>; sellers: Map<number, string[]>; npcs: Map<string, CraftNpc>; start: number[] }

const RACE: Record<CraftSide, string> = { dark: "Асмодианин", light: "Элиос" };
const NEUTRAL = "Гуманоид";
const CAPITALS = new Set(["110010000", "120010000"]);
const SCROLL_OFFSET = 2800000; // recipe 155000654 is taught by item 152200654 (core/db/game.ts)
const KINAH = new Set(["trade_info", "site_trade"]);

const JEWEL = new Set(["belt", "earring", "necklace", "ring"]);
const WEAPON = new Set(["bow", "dagger", "greatsword", "mace", "orb", "polearm", "spellbook", "staff", "sword"]);
const DRINK = /(^|\s)(сок|коктейль|напиток|нектар)(\s|$)/i; // «\b» knows no Cyrillic
function groupOf(id: number, name: string, kind: string | null, gear: string | null): Group | null {
  if (gear) return JEWEL.has(gear) ? "jewel" : WEAPON.has(gear) ? "weapon" : gear === "wing" ? null : "armor";
  if (name.startsWith("Свиток")) return "scroll";
  if (kind !== "Материалы" && DRINK.test(name)) return "drink";
  return kind === "Еда" || Math.floor(id / 1e6) === 160 ? "food" : null; // the Asmodian dishes have no kind in the client, their numbers say it
}

const has = async (all: All, table: string) => (await all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [table])).length > 0;

interface Offer { npc: string; price: number | null; ap: number; kind: string; near: boolean }

export async function craftData(all: All, side: CraftSide, onMap: (mapId: string) => boolean): Promise<CraftData> {
  const [priced, rated, powered] = await Promise.all(["item_price", "npc_price_rate", "recipe_dp"].map((t) => has(all, t)));
  const [rows, partRows, itemRows, offerRows, points] = await Promise.all([
    all(`SELECT r.id, r.name, r.product, r.count, r.profession, r.level, r.combo, ${powered ? "d.dp" : "0 AS dp"} FROM recipe r ${powered ? "LEFT JOIN recipe_dp d ON d.recipe_id = r.id" : ""} `
      + "WHERE r.race IN (?, 'all') ORDER BY r.id", [`pc_${side}`]),
    all("SELECT p.recipe_id, p.item_id, p.count FROM recipe_part p JOIN recipe r ON r.id = p.recipe_id WHERE r.race IN (?, 'all') ORDER BY p.recipe_id, p.ord", [`pc_${side}`]),
    all("SELECT i.id, i.name, i.grade, i.icon, i.level, i.kind, g.grp FROM item i LEFT JOIN gear_item g ON g.id = i.id WHERE i.id IN (SELECT product FROM recipe UNION SELECT item_id FROM recipe_part "
      + "UNION SELECT j.value FROM recipe r, json_each(r.combo) j WHERE r.combo IS NOT NULL) OR i.name LIKE 'Рецепт: %'"),
    // the goods the calculator asks about: the parts and products, and the scrolls that teach
    all(`SELECT v.item_id, v.npc_id, v.kind, n.race, ${priced ? "p.price, p.abyss_point" : "NULL AS price, 0 AS abyss_point"}, ${rated ? "t.rate" : "NULL AS rate"} FROM vendor_item v JOIN npc n ON n.id = v.npc_id `
      + (priced ? "LEFT JOIN item_price p ON p.item_id = v.item_id " : "") + (rated ? "LEFT JOIN npc_price_rate t ON t.npc_id = v.npc_id AND t.item_id = v.item_id " : "")
      + "WHERE v.item_id IN (SELECT product FROM recipe UNION SELECT item_id FROM recipe_part UNION SELECT id FROM item WHERE name LIKE 'Рецепт: %')"),
    all("SELECT n.id, n.name, p.map_id, p.x, p.y FROM npc n JOIN npc_point p ON p.npc_id = n.id WHERE n.race IN (?, ?) AND n.id IN (SELECT npc_id FROM vendor_item) ORDER BY n.id, p.rowid", [RACE[side], NEUTRAL]),
  ]);

  const items = new Map<number, CraftItem>(), scrollsByName = new Map<string, number[]>();
  for (const r of itemRows) {
    const id = Number(r.id), name = String(r.name ?? "");
    if (name.startsWith("Рецепт: ")) scrollsByName.set(name, [...(scrollsByName.get(name) ?? []), id]);
    items.set(id, { id, name: name || `Предмет ${id}`, grade: r.grade ?? "common", icon: r.icon ?? "", lvl: r.level ?? null, group: groupOf(id, name, r.kind ?? null, r.grp ?? null) });
  }

  const npcs = new Map<string, CraftNpc>();
  for (const r of points) {
    const id = String(r.id);
    if (!npcs.has(id) && onMap(String(r.map_id))) npcs.set(id, { id, name: String(r.name).replace(/ \((Элиос|Асмодея)\)$/, ""), map_id: String(r.map_id), at: [Number(r.x), Number(r.y)] });
  }

  const offers = new Map<number, Offer[]>();
  for (const r of offerRows) {
    const id = Number(r.item_id), base = Number(r.price ?? 0), npc = String(r.npc_id);
    const offer = { npc, kind: String(r.kind), ap: Number(r.abyss_point ?? 0), near: npcs.has(npc), price: KINAH.has(r.kind) && base > 0 ? gamePrice(base, Number(r.rate ?? 1000)) : null };
    const list = offers.get(id);
    if (list) list.push(offer); else offers.set(id, [offer]);
  }
  const order = (a: Offer, b: Offer) => (a.price ?? Infinity) - (b.price ?? Infinity) || Number(CAPITALS.has(npcs.get(b.npc)?.map_id ?? "")) - Number(CAPITALS.has(npcs.get(a.npc)?.map_id ?? "")) || a.npc.localeCompare(b.npc);
  const top = (list: Offer[]) => [...new Set(list.sort(order).map((x) => x.npc))].slice(0, 3);

  const shop = new Map<number, number>(), sellers = new Map<number, string[]>();
  for (const [id, list] of offers) {
    const near = list.filter((x) => x.near && x.price !== null);
    if (!near.length) continue;
    sellers.set(id, top(near));
    shop.set(id, Math.min(...near.map((x) => x.price!)));
  }

  /** The scroll that teaches a recipe: of the same-named ones the one a merchant of this side sells on the map, else the one with the recipe's number;
   *  with none of that name the numbered one, unless it is another recipe's by name. */
  const recipeNames = new Set(rows.map((r) => `Рецепт: ${r.name}`));
  const scrollOf = (id: number, name: string): Scroll | null => {
    const own = id - SCROLL_OFFSET, numbered = items.get(own)?.name ?? "";
    const named = scrollsByName.get(`Рецепт: ${name}`) ?? (numbered.startsWith("Рецепт: ") && !recipeNames.has(numbered) && alike(name, numbered) ? [own] : null);
    if (!named) return null;
    const near = (x: number) => (offers.get(x) ?? []).filter((o) => o.near);
    const item = [...named].sort((a, b) => Number(near(b).length > 0) - Number(near(a).length > 0) || Number(b === own) - Number(a === own) || a - b)[0];
    const list = offers.get(item) ?? [], here = near(item);
    if (sellers.has(item)) return { id: item, price: shop.get(item)!, ap: 0, sellers: sellers.get(item)! };
    const abyss = here.filter((o) => o.ap > 0 && o.kind !== "trade_in_trade_info");
    if (abyss.length) return { id: item, price: null, ap: abyss[0].ap, sellers: top(abyss) };
    if (here.length) return { id: item, price: null, ap: 0, sellers: top(here) }; // for other things, not for money
    const prices = list.flatMap((o) => o.price ?? []);
    return { id: item, price: prices.length ? Math.min(...prices) : null, ap: prices.length ? 0 : list[0]?.ap ?? 0, sellers: [] };
  };

  const parts = new Map<number, [number, number][]>();
  for (const r of partRows) {
    const id = Number(r.recipe_id), part: [number, number] = [Number(r.item_id), Number(r.count)], list = parts.get(id);
    if (!items.has(part[0])) items.set(part[0], { id: part[0], name: `Предмет ${part[0]}`, grade: "common", icon: "", lvl: null, group: null });
    if (list) list.push(part); else parts.set(id, [part]);
  }
  const recipes = new Map<number, Recipe[]>(), each = new Map<number, Set<string>>(), lucky = new Map<number, number>();
  const made = rows.map((r) => ({ id: Number(r.id), name: String(r.name ?? ""), product: Number(r.product), n: Number(r.count) || 1, prof: String(r.profession ?? ""), lvl: Number(r.level ?? 0),
    combo: (r.combo ? JSON.parse(r.combo) as unknown[] : []).map(Number).filter((x) => items.has(x)), dp: Number(r.dp ?? 0), parts: parts.get(Number(r.id)) ?? [] }))
    .filter((r) => items.has(r.product) && r.parts.length).sort((a, b) => a.n - b.n || a.lvl - b.lvl || a.id - b.id);
  for (const { name, product, ...r } of made) {
    const key = r.parts.map(([p, n]) => `${p}:${(n / r.n).toFixed(4)}`).sort().join(); // «ten at once» for ten times the parts is the same recipe
    const known = each.get(product) ?? new Set<string>();
    if (known.has(key)) continue;
    each.set(product, known.add(key));
    recipes.set(product, [...(recipes.get(product) ?? []), { ...r, scroll: scrollOf(r.id, name) }]);
  }
  for (const [product, list] of recipes) for (const r of list) for (const x of r.combo) if (!recipes.has(x) && !lucky.has(x)) lucky.set(x, product);

  const level = (id: number) => items.get(id)!.lvl ?? 0;
  const start = [...recipes.keys()].sort((a, b) => Number(items.get(b)!.group === "scroll") - Number(items.get(a)!.group === "scroll") || level(b) - level(a) || a - b);
  return { book: { recipes, lucky, shop: (id) => shop.get(id) ?? null }, items, sellers, npcs, start };
}

const GEAR_SPEED: Record<string, Speed> = { speed: "run", attackdelay: "atk", boostcastingtime: "cast" };
const CARD_SPEED: Record<string, Speed> = { "Скорость": "run", "Скорость атаки": "atk", "Скор. магии": "cast" };

export async function craftSpeeds(all: All, ids: number[]): Promise<Map<number, Partial<Record<Speed, number>>>> {
  const found = new Map<number, Partial<Record<Speed, number>>>();
  const put = (id: number, speed: Speed | undefined, percent: number) => { if (speed && percent > 0) found.set(id, { ...found.get(id), [speed]: percent }); };
  const list = JSON.stringify(ids);
  for (const r of await all("SELECT id, bonus FROM gear_item WHERE id IN (SELECT value FROM json_each(?)) AND (bonus LIKE '%\"speed\"%' OR bonus LIKE '%\"attackdelay\"%' OR bonus LIKE '%\"boostcastingtime\"%')", [list])) {
    for (const [stat, value, percent] of JSON.parse(r.bonus) as [string, number, boolean][]) if (percent) put(Number(r.id), GEAR_SPEED[stat], value);
  }
  const read = itemSpecs(all);
  const cards = await all("SELECT id FROM item WHERE id IN (SELECT value FROM json_each(?)) AND spec IS NOT NULL AND (kind IN ('Еда', 'Магич. предметы') OR name LIKE 'Свиток%') AND id NOT IN (SELECT id FROM gear_item)", [list]);
  await Promise.all(cards.map(async (r) => {
    for (const block of (await read(String(r.id)))?.blocks ?? []) {
      if (block.kind !== "grid") continue;
      for (const [name, value] of block.pairs) { const m = /^\+(\d+)%$/.exec(String(value)); if (m) put(Number(r.id), CARD_SPEED[name], Number(m[1])); }
    }
  }));
  return found;
}
