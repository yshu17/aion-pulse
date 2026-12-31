/**
 * Quests, crafting recipes and the client's vendor lists from pulse.db (docs/ADR-002-pulse-db.md, stage 4), for the
 * chat's quest links and the tabs that show them (Крафт, the NPC card). Reading only; ids go out as strings.
 *
 *   questNames(all) -> id -> name           every quest, for chat links
 *   questsOf(all, npcId) -> Quest[]         the quests an NPC gives (role «giver») and takes back («ender»)
 *   recipe(all, id) -> Recipe | null        a recipe with its product and parts named
 *   recipesFor(all, itemId) / recipesUsing(all, itemId) -> Recipe[]   the recipes that make an item / that need it
 *   vendorItems(all, npcId) -> VendorItem[] what an NPC trades by the client's lists
 */

import type { All } from "./npcPoints";

type Row = Record<string, any>;

export interface ItemRef { id: string; name: string; grade: string; icon: string }
export interface Quest {
  id: string; name: string; role: "giver" | "ender"; min_level: number | null; max_level: number | null; races: string[];
  category: string; repeatable: boolean; rewards: Row[];
}
export interface Recipe {
  id: string; name: string; product: ItemRef | null; count: number; profession: string; level: number | null; race: string;
  combo: string[]; parts: (ItemRef & { count: number })[];
}
export interface VendorItem extends ItemRef { kind: string }

const ref = (id: unknown, row: Row | undefined): ItemRef =>
  ({ id: String(id), name: row?.name ?? "", grade: row?.grade ?? "", icon: row?.icon ?? "" });

/** The item rows of these ids, by id (one query). */
async function itemsById(all: All, ids: number[]): Promise<Map<number, Row>> {
  if (!ids.length) return new Map();
  const rows = await all("SELECT id, name, grade, icon FROM item WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify([...new Set(ids)])]);
  return new Map(rows.map((row) => [Number(row.id), row]));
}

export async function questNames(all: All): Promise<Record<string, string>> {
  const names: Record<string, string> = {};
  for (const row of await all("SELECT id, name FROM quest WHERE name <> ''")) names[String(row.id)] = row.name;
  return names;
}

export async function questsOf(all: All, npcId: string): Promise<Quest[]> {
  const rows = await all(
    "SELECT *, CASE WHEN giver = ? THEN 'giver' ELSE 'ender' END AS role FROM quest WHERE giver = ? OR ender = ? ORDER BY role DESC, id",
    [npcId, npcId, npcId],
  );
  return rows.map((q) => ({
    id: String(q.id), name: q.name, role: q.role, min_level: q.min_level, max_level: q.max_level,
    races: q.race ? String(q.race).split(",") : [], category: q.category ?? "", repeatable: Boolean(q.repeatable),
    rewards: q.rewards ? JSON.parse(q.rewards) : [],
  }));
}

/** The recipes of these rows with their products and parts named. */
async function recipes(all: All, rows: Row[]): Promise<Recipe[]> {
  if (!rows.length) return [];
  const parts = await all(
    "SELECT recipe_id, item_id, count FROM recipe_part WHERE recipe_id IN (SELECT value FROM json_each(?)) ORDER BY recipe_id, ord",
    [JSON.stringify(rows.map((r) => r.id))],
  );
  const items = await itemsById(all, [...rows.map((r) => r.product).filter((id) => id !== null), ...parts.map((p) => p.item_id)]);
  return rows.map((r) => ({
    id: String(r.id), name: r.name, product: r.product === null ? null : ref(r.product, items.get(Number(r.product))), count: r.count ?? 1,
    profession: r.profession ?? "", level: r.level, race: r.race ?? "", combo: r.combo ? JSON.parse(r.combo).map(String) : [],
    parts: parts.filter((p) => p.recipe_id === r.id).map((p) => ({ ...ref(p.item_id, items.get(Number(p.item_id))), count: p.count })),
  }));
}

export async function recipe(all: All, id: string): Promise<Recipe | null> {
  if (!/^\d+$/.test(id)) return null;
  const [found] = await recipes(all, await all("SELECT * FROM recipe WHERE id = ?", [Number(id)]));
  return found ?? null;
}

export interface RecipeExtra { crit: ItemRef[]; scroll: (ItemRef & { level: number | null }) | null }

const SCROLL_OFFSET = 2800000; // recipe 155000654 is taught by item 152200654
/** Do two names share a word («Осадное орудие элийцев», «Рецепт: Осадное орудие»)? The numbers of a few scrolls belong to another recipe. */
export const alike = (a: string, b: string): boolean => {
  const words = (s: string) => s.replace(/^Рецепт: /, "").toLowerCase().match(/[а-яёa-z]{4,}/g) ?? [], own = new Set(words(a).map((w) => w.slice(0, 5)));
  return words(b).some((w) => own.has(w.slice(0, 5)));
};
const SIDE_FACTION: Record<string, string> = { pc_light: "Элийцы", pc_dark: "Асмодиане" };

/** What a lucky craft makes instead, named, and the scroll that teaches the recipe: by its number, else by its name (of two, the one the recipe's side sells). */
export async function recipeExtra(all: All, id: string): Promise<RecipeExtra> {
  const [row] = /^\d+$/.test(id) ? await all("SELECT name, race, combo FROM recipe WHERE id = ?", [Number(id)]) : [];
  if (!row) return { crit: [], scroll: null };
  const combo: number[] = row.combo ? JSON.parse(row.combo).map(Number) : [];
  const items = await itemsById(all, combo);
  const name = `Рецепт: ${row.name}`;
  const named = await all("SELECT id, name, grade, icon, level FROM item WHERE name = ? ORDER BY id", [name]);
  if (!named.length) named.push(...(await all("SELECT id, name, grade, icon, level FROM item WHERE id = ? AND name LIKE 'Рецепт: %' "
    + "AND NOT EXISTS (SELECT 1 FROM recipe r WHERE 'Рецепт: ' || r.name = item.name)", [Number(id) - SCROLL_OFFSET])).filter((i) => alike(String(row.name), String(i.name))));
  let found = named.find((i) => Number(i.id) === Number(id) - SCROLL_OFFSET) ?? (named.length === 1 ? named[0] : undefined);
  if (!found && named.length && SIDE_FACTION[row.race]) {
    const [sold] = await all("SELECT v.item_id FROM vendor_item v JOIN npc n ON n.id = v.npc_id WHERE n.faction = ? AND v.item_id IN (SELECT value FROM json_each(?)) LIMIT 1",
      [SIDE_FACTION[row.race], JSON.stringify(named.map((i) => i.id))]);
    found = named.find((i) => Number(i.id) === Number(sold?.item_id));
  }
  return { crit: combo.map((c) => ref(c, items.get(c))), scroll: found ? { ...ref(found.id, found), level: found.level ?? null } : null };
}

export async function recipesFor(all: All, itemId: string): Promise<Recipe[]> {
  return recipes(all, await all("SELECT * FROM recipe WHERE product = ? ORDER BY level, id", [Number(itemId)]));
}

/** The recipes whose critical result (the «combo» product of a master craft) is the item. */
export async function recipesCritting(all: All, itemId: string): Promise<Recipe[]> {
  return recipes(all, await all("SELECT * FROM recipe WHERE combo LIKE ? AND id IN (SELECT r.id FROM recipe r, json_each(r.combo) j WHERE r.combo LIKE ? AND j.value = ?) ORDER BY level, id",
    [`%${Number(itemId)}%`, `%${Number(itemId)}%`, Number(itemId)]));
}

export async function recipesUsing(all: All, itemId: string): Promise<Recipe[]> {
  return recipes(all, await all(
    "SELECT * FROM recipe WHERE id IN (SELECT recipe_id FROM recipe_part WHERE item_id = ?) ORDER BY level, id", [Number(itemId)]));
}

/** The recipes an item goes into, without their parts (the item's card lists hundreds of them), by skill level; an unnamed one takes its product's name. */
export async function recipeRowsUsing(all: All, itemId: string): Promise<Pick<Recipe, "id" | "name" | "profession" | "level" | "race">[]> {
  const rows = await all("SELECT r.id, coalesce(nullif(r.name, ''), i.name, '') AS name, r.profession, r.level, r.race FROM recipe r LEFT JOIN item i ON i.id = r.product "
    + "WHERE r.id IN (SELECT recipe_id FROM recipe_part WHERE item_id = ?) ORDER BY r.level, r.id", [Number(itemId)]);
  return rows.map((r) => ({ id: String(r.id), name: r.name ?? "", profession: r.profession ?? "", level: r.level ?? null, race: r.race ?? "" }));
}

export async function vendorItems(all: All, npcId: string): Promise<VendorItem[]> {
  const rows = await all("SELECT item_id, kind FROM vendor_item WHERE npc_id = ? ORDER BY item_id", [npcId]);
  const items = await itemsById(all, rows.map((r) => Number(r.item_id)));
  return rows.map((r) => ({ ...ref(r.item_id, items.get(Number(r.item_id))), kind: r.kind }));
}
