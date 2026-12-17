/**
 * The gear calculator's data in pulse.db (schema 8, core/pulse_db/gear.py): what fits a slot, the manastones, the item sets.
 *
 *   gearChoices(all, "main", { cls: "fighter", levelMax: 55 }) -> GearItem[]   the items of a doll slot, filtered and sorted
 *   gearChoices(all, "main", { pvp: true }) -> GearItem[]                    only PvP gear (item_price.pvp; an older database: no filter)
 *   gearChoices(all, "main", { temp: true }) -> GearItem[]                   only temporary gear (item_price.expire > 0)
 *   gearHasPvp(all) -> boolean                                               whether the database knows PvP gear (the «PvP» button)
 *   gearItem(all, id) -> GearItem | null
 *   gearStones(all, maxLevel) -> Stone[]
 *   gearSets(all, ids) -> GearSet[]
 *   gearPrices(all, ids) -> Map<id, ItemCost>   the merchants' prices of worn items (core/gear/cost.ts)
 */

import type { ItemCost } from "../gear/cost";
import type { GearItem, GearSet, SlotKey, Stone } from "../gear/engine";
import type { All } from "./npcPoints";
import { cleanSkillText } from "../items/statNames";
import { hasMarks } from "./sections";

/** A doll slot -> the item slots that fit it. */
export const SLOT_FITS: Record<SlotKey, string[]> = {
  main: ["main", "main_or_sub"], sub: ["sub", "main_or_sub"], head: ["head"], torso: ["torso"], pants: ["pants"], shoulder: ["shoulder"],
  glove: ["glove"], shoes: ["shoes"], earring1: ["earring"], earring2: ["earring"], ring1: ["ring"], ring2: ["ring"], necklace: ["necklace"],
  belt: ["belt"], wing: ["wing"],
};

/** The doll slot an item goes to: the first free one it fits (a ring has two), else the first it fits; null: it fits none. */
export function slotFor(item: GearItem, used: Partial<Record<SlotKey, unknown>>): SlotKey | null {
  const fits = (Object.keys(SLOT_FITS) as SlotKey[]).filter((slot) => SLOT_FITS[slot].includes(item.slot));
  return fits.find((slot) => !used[slot]) ?? fits[0] ?? null;
}

export interface ChoiceOptions {
  cls?: string;          // only what this class may wear
  levelMin?: number;
  levelMax?: number;
  grade?: string;
  grp?: string;          // one group: «polearm», «pl_torso» …
  query?: string;        // a part of the name or the id
  pvp?: boolean;         // only PvP gear: item_price.pvp = 1 (ignored by a database packed before that column)
  temp?: boolean;        // only temporary gear: item_price.expire > 0 (the same)
  limit?: number;
}

const row = (r: Record<string, any>): GearItem => ({
  id: Number(r.id), name: String(r.name), icon: String(r.icon ?? ""), grade: String(r.grade ?? ""), level: Number(r.level ?? 0), slot: String(r.slot),
  grp: String(r.grp), classes: JSON.parse(r.classes ?? "[]"), basic: JSON.parse(r.basic ?? "{}"), bonus: JSON.parse(r.bonus ?? "[]"),
  stones: r.stones === null || r.stones === undefined ? null : Number(r.stones), stonesBonus: r.stones_bonus === null || r.stones_bonus === undefined ? null : Number(r.stones_bonus),
  enchant: Boolean(r.enchant), setId: r.set_id === null || r.set_id === undefined ? null : Number(r.set_id),
});

const fold = (text: string) => text.toLowerCase().split("ё").join("е").trim();

// NPCs' weapons and armour («Булава NPC MA_C002») and the developers' test items («test скорость атаки 100%»): the client
// has them, no player wears them
const PLAYER = "name NOT GLOB '*NPC*' AND name_key NOT LIKE 'test%'";

/** The items of a doll slot: the newest first (level, then grade), at most `limit`. */
export async function gearChoices(all: All, slot: SlotKey, o: ChoiceOptions = {}): Promise<GearItem[]> {
  const where = ["slot IN (SELECT value FROM json_each(?))", PLAYER];
  const args: unknown[] = [JSON.stringify(SLOT_FITS[slot])];
  if (slot === "sub") where.push("(grp = 'shield' OR slot = 'main_or_sub')");
  if (o.cls) { where.push("classes LIKE ?"); args.push(`%"${o.cls}"%`); }
  if (o.levelMin !== undefined) { where.push("level >= ?"); args.push(o.levelMin); }
  if (o.levelMax !== undefined) { where.push("level <= ?"); args.push(o.levelMax); }
  if (o.grade) { where.push("grade = ?"); args.push(o.grade); }
  if (o.grp) { where.push("grp = ?"); args.push(o.grp); }
  const query = fold(o.query ?? "");
  if (query) { where.push("(name_key LIKE ? OR CAST(id AS TEXT) = ?)"); args.push(`%${query}%`, query); }
  if ((o.pvp || o.temp) && (await hasMarks(all))) {
    if (o.pvp) where.push("id IN (SELECT item_id FROM item_price WHERE pvp = 1)");
    if (o.temp) where.push("id IN (SELECT item_id FROM item_price WHERE expire > 0)");
  }
  const rows = await all(
    `SELECT * FROM gear_item WHERE ${where.join(" AND ")} ORDER BY level DESC, `
    + "CASE grade WHEN 'mythic' THEN 0 WHEN 'epic' THEN 1 WHEN 'unique' THEN 2 WHEN 'legend' THEN 3 WHEN 'rare' THEN 4 WHEN 'common' THEN 5 ELSE 6 END, name LIMIT ?",
    [...args, o.limit ?? 200],
  );
  return rows.map(row);
}

/** Whether the database marks PvP gear (item_price.pvp): the picker shows its «PvP» button only then. */
export const gearHasPvp = (all: All): Promise<boolean> => hasMarks(all);

/** The groups a slot's items come in, for the «Тип» filter. */
export async function gearGroups(all: All, slot: SlotKey, cls?: string): Promise<string[]> {
  const rows = await all(
    `SELECT DISTINCT grp FROM gear_item WHERE ${PLAYER} AND slot IN (SELECT value FROM json_each(?))${slot === "sub" ? " AND (grp = 'shield' OR slot = 'main_or_sub')" : ""}`
    + `${cls ? " AND classes LIKE ?" : ""} ORDER BY grp`,
    cls ? [JSON.stringify(SLOT_FITS[slot]), `%"${cls}"%`] : [JSON.stringify(SLOT_FITS[slot])],
  );
  return rows.map((r) => String(r.grp));
}

export async function gearItem(all: All, id: number): Promise<GearItem | null> {
  const [r] = await all("SELECT * FROM gear_item WHERE id = ?", [id]);
  return r ? row(r) : null;
}

export async function gearStones(all: All, maxLevel = 99): Promise<Stone[]> {
  const rows = await all("SELECT * FROM gear_stone WHERE level <= ? ORDER BY stat, value DESC", [maxLevel]);
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), icon: String(r.icon ?? ""), grade: String(r.grade ?? ""), level: Number(r.level ?? 0),
    stat: String(r.stat), value: Number(r.value) }));
}

export async function gearSets(all: All, ids: number[]): Promise<GearSet[]> {
  if (!ids.length) return [];
  const rows = await all("SELECT * FROM gear_set WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify([...new Set(ids)])]);
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), items: JSON.parse(r.items), bonuses: JSON.parse(r.bonuses) }));
}

/** The titles that give a bonus, by name: for the calculator's «Титул». */
export async function gearTitles(all: All): Promise<{ id: number; name: string; race: string; bonus: string[]; icon: string }[]> {
  const rows = await all("SELECT id, name, race, stats, icon FROM title WHERE name <> '' ORDER BY name_key").catch(() => []);
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), race: String(r.race ?? ""), icon: String(r.icon ?? ""), bonus: (JSON.parse(r.stats ?? "{}").bonus ?? []) as string[] }))
    .filter((t) => t.bonus.length > 0);
}

/** The game's text of a skill or a scroll by its name (a class skill, a buff): resolved text with this server's numbers, else the description. */
export async function skillText(all: All, name: string): Promise<string | null> {
  const [row] = await all(
    `SELECT s.description, d.text AS damage FROM skill s LEFT JOIN skill_damage d ON d.skill_id = s.id WHERE s.name = ? ORDER BY s.stigma, s.id LIMIT 1`, [name]);
  if (!row) return null;
  // as the «База данных» card: the counted text as it is, else the game's description with its [%…] holes cleaned
  const text = row.damage ? String(row.damage) : row.description ? cleanSkillText(String(row.description)) : "";
  return text || null;
}

/**
 * The merchants' prices of the given items (core/gear/cost.ts sums them): table item_price and the kinds of vendor_item
 * lists that sell each one. An item with no price row has zeros and no kinds; a database without item_price gives zeros.
 */
export async function gearPrices(all: All, ids: number[]): Promise<Map<number, ItemCost>> {
  const out = new Map<number, ItemCost>();
  if (!ids.length) return out;
  const hasPrices = (await all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'item_price'")).length > 0;
  const rows = await all(
    hasPrices
      ? "SELECT i.id, i.name, p.price, p.abyss_point, p.abyss_item, p.abyss_count, p.extra_item, p.extra_count, a.name AS abyss_name, a.icon AS abyss_icon, "
        + "e.name AS extra_name, e.icon AS extra_icon, (SELECT group_concat(DISTINCT v.kind) FROM vendor_item v WHERE v.item_id = i.id) AS kinds "
        + "FROM item i LEFT JOIN item_price p ON p.item_id = i.id LEFT JOIN item a ON a.id = p.abyss_item LEFT JOIN item e ON e.id = p.extra_item "
        + "WHERE i.id IN (SELECT value FROM json_each(?))"
      : "SELECT i.id, i.name, (SELECT group_concat(DISTINCT v.kind) FROM vendor_item v WHERE v.item_id = i.id) AS kinds FROM item i WHERE i.id IN (SELECT value FROM json_each(?))",
    [JSON.stringify([...new Set(ids)])]);
  for (const r of rows) {
    out.set(Number(r.id), {
      id: Number(r.id), name: String(r.name ?? ""), kinds: r.kinds ? String(r.kinds).split(",") : [],
      price: Number(r.price ?? 0), ap: Number(r.abyss_point ?? 0),
      abyssItem: r.abyss_item == null ? null : Number(r.abyss_item), abyssName: String(r.abyss_name ?? ""), abyssIcon: String(r.abyss_icon ?? ""), abyssCount: Number(r.abyss_count ?? 0),
      extraItem: r.extra_item == null ? null : Number(r.extra_item), extraName: String(r.extra_name ?? ""), extraIcon: String(r.extra_icon ?? ""), extraCount: Number(r.extra_count ?? 0),
    });
  }
  return out;
}
