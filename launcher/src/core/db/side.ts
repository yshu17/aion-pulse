/**
 * Whose a thing is — Элийцы, Асмодиане or both — for the badge beside its name.
 *
 *   sideOfRace(race) -> Side                 the race column as the database writes it
 *   sideLabel(side, full) -> text            «Элы» / «Элийцы», «Асмо» / «Асмодиане», «Все»
 *   zoneSide(mapId, own) -> Side             a zone's side from the map data's own ("" there: both)
 *   loadSides(all, sideOfMap?) -> Sides      read once; sides.of(kind, id) answers at once ("" = nothing says, no badge)
 *       kind "npc": a merchant by NPC id; "trader": a merchant of the map by «mapId|name»
 *
 * Quests, titles (by id or name) and recipes carry their race. An item has none (the client's `race_permitted` says
 * «both» even for the two sides' copies of one armour), so it is taken from what points at the item: the recipe that
 * makes it (and its lucky result), the recipe a scroll teaches, a merchant of a scroll, a quest reward that nothing
 * else gives, and the gear and stigmas the client does limit to one side.
 * A merchant has the side of its faction; a neutral one the sides of the zones it stands in; a Balaur none.
 */

import type { All } from "./npcPoints";

export type Side = "light" | "dark" | "both" | "";
export type SideKind = "item" | "quest" | "title" | "recipe" | "npc" | "trader";
export interface Sides { of(kind: SideKind, id: string | number): Side }

const SCROLL_OFFSET = 2800000; // recipe 155000654 is taught by item 152200654
const FACTION: Record<string, Side> = { "Элийцы": "light", "Асмодиане": "dark" };

export function sideOfRace(race: string | null | undefined): Side {
  const text = String(race ?? "");
  const light = text === "all" || text.includes("pc_light");
  const dark = text === "all" || text.includes("pc_dark");
  return light && dark ? "both" : light ? "light" : dark ? "dark" : "";
}

const LABELS: Record<Exclude<Side, "">, [string, string]> = { light: ["Элы", "Элийцы"], dark: ["Асмо", "Асмодиане"], both: ["Все", "Все"] };
export const sideLabel = (side: Exclude<Side, "">, full: boolean): string => LABELS[side][full ? 1 : 0];

// Inggison and Gelkmaros: the map data shares them (each side can fly over), the game gives each to one side
const OWNED_ZONES: Record<string, Side> = { "210050000": "light", "220070000": "dark" };
export const zoneSide = (mapId: string, own: string): Side => OWNED_ZONES[mapId] ?? (own === "light" || own === "dark" ? own : "both");

const merge = (a: Side | undefined, b: Side): Side => (!a ? b : !b || a === b ? a : "both");

export async function loadSides(all: All, sideOfMap: (mapId: string) => Side = (id) => zoneSide(id, "")): Promise<Sides> {
  const sellers = "(SELECT npc_id FROM vendor_item UNION SELECT npc_id FROM npc_stock)";
  const [quests, titles, recipes, limited, scrolls, merchants] = await Promise.all([
    all("SELECT id, race, rewards FROM quest"),
    all("SELECT id, name, race FROM title"),
    all("SELECT id, name, product, race, combo FROM recipe"),
    all("SELECT id, races AS race FROM gear_item WHERE races IN ('pc_light', 'pc_dark') "
      + "UNION ALL SELECT item_id, races FROM stigma WHERE races IN ('pc_light', 'pc_dark')").catch(() => []),
    all("SELECT id, name FROM item WHERE name >= 'Рецепт: ' AND name < 'Рецепт:!'"),
    all("SELECT n.id, n.name, n.faction, z.map_id FROM npc n LEFT JOIN ("
      + `SELECT npc_id, map_id FROM npc_zone WHERE npc_id IN ${sellers} UNION SELECT npc_id, map_id FROM npc_point WHERE npc_id IN ${sellers}`
      + `) z ON z.npc_id = n.id WHERE n.id IN ${sellers}`),
  ]);
  const map: Record<SideKind, Map<string, Side>> = { item: new Map(), quest: new Map(), title: new Map(), recipe: new Map(), npc: new Map(), trader: new Map() };
  const add = (kind: SideKind, id: unknown, side: Side) => {
    if (side) map[kind].set(String(id), merge(map[kind].get(String(id)), side));
  };
  for (const t of titles) { add("title", t.id, sideOfRace(t.race)); add("title", t.name, sideOfRace(t.race)); }
  const scrollName = new Map(scrolls.map((s) => [String(s.id), String(s.name)]));
  for (const r of recipes) {
    const side = sideOfRace(r.race);
    add("recipe", r.id, side);
    for (const id of [r.product, ...(r.combo ? JSON.parse(r.combo) : [])]) if (id) add("item", id, side);
    const scroll = String(Number(r.id) - SCROLL_OFFSET);
    if (scrollName.get(scroll) === `Рецепт: ${r.name}`) add("item", scroll, side);
  }
  for (const row of limited) add("item", row.id, sideOfRace(row.race));

  const rewarded = new Map<string, Side>();
  for (const q of quests) {
    const side = sideOfRace(q.race);
    add("quest", q.id, side);
    for (const reward of q.rewards ? JSON.parse(q.rewards) : []) {
      if (reward.item && side) rewarded.set(String(reward.item), merge(rewarded.get(String(reward.item)), side));
    }
  }
  const elsewhere = new Set((await all(
    "SELECT i.id FROM item i WHERE i.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?)) "
    + "AND (i.dropped_by IS NOT NULL OR i.id IN (SELECT item_id FROM vendor_item))", [JSON.stringify([...rewarded.keys()])])).map((r) => String(r.id)));
  for (const [id, side] of rewarded) if (!elsewhere.has(id)) add("item", id, side);

  const unknown = scrolls.map((s) => String(s.id)).filter((id) => !map.item.has(id));
  if (unknown.length) {
    const sold = await all(
      "SELECT v.item_id, n.faction FROM vendor_item v JOIN npc n ON n.id = v.npc_id "
      + "WHERE v.item_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))", [JSON.stringify(unknown)]);
    for (const row of sold) add("item", row.item_id, FACTION[row.faction] ?? "");
  }
  for (const m of merchants) {
    if (m.faction === "Балауры") continue;
    const own = FACTION[m.faction] ?? "";
    const there = m.map_id ? sideOfMap(String(m.map_id)) : "";
    add("npc", m.id, own || there);
    if (m.map_id) add("trader", `${m.map_id}|${m.name}`, own || there);
  }
  return { of: (kind, id) => map[kind].get(String(id)) ?? "" };
}

/** A merchant's icon on the map: the point's own side, else the database's, else a one-sided zone's. */
export function traderSide(sides: Sides | null, mapId: string, name: string, own: string, zone: Side): Side {
  if (own === "light" || own === "dark") return own;
  return sides?.of("trader", `${mapId}|${name}`) || (zone === "light" || zone === "dark" ? zone : "");
}
