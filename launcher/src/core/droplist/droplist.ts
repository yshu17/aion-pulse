/**
 * DropList (Alpha): who drops what and how often, over the packed lists of an open Aion Lightning 2.x emulator
 * (docs/concepts/droplist, data/drops/drop_chances.json), names, levels and zones from the game database. Not official data.
 * Portable core of the tab: data in, data out; the screen only draws what these give. The mockup page
 * docs/concepts/droplist/droplist.html does the same in plain script.
 *
 *   DropData   { npcs: [id, name, level|null, in game db, rank, zone][], items: [id, name, grade, icon, in game db, level|null][],
 *                rows: [npc index, item index, min, max, chance %, known to the game db][] }
 *   buildSearch(data, max = 40)(query) -> { npcs: Hit[], items: Hit[] }   Hit { k: index, terms: the index terms that matched }
 *       names, IDs and zones; «ё» as «е», prefixes and typos (MiniSearch); the often-dropped come first; ≤ max each
 *   openRows(data, kind, k, filter)   -> Row[]   the other side of one monster ("n") or item ("i"), sorted
 *       filter: { legacy?, text?, tiers?: ("hi"|"mid"|"lo")[], grades?, from?, to? (a monster's level, for an item), sort?: [key, 1|-1] }
 *       sort key: "chance" (the default, the best first) | "name" | "level" | "zone"
 *   alphabetical(list)                -> indexes of the list in the Russian order of names, a leading quote or bracket ignored, the nameless last
 *   groupRows(rows)                   -> Group[]   one per name and zone, with the range of chances as text
 */
import MiniSearch from "minisearch";

import { chanceText, chanceTier } from "../db/dropChance";

export type NpcRec = [number, string, number | null, number, string, string];
export type ItemRec = [number, string, string, string, number, number | null];
export type DropRow = [number, number, number, number, number, number];
export interface DropData { npcs: NpcRec[]; items: ItemRec[]; rows: DropRow[] }
export type Kind = "n" | "i";
export interface Hit { k: number; terms: string[] }
export interface Row { r: DropRow; o: NpcRec | ItemRec; chance: number; inGame: boolean; text: string }
export interface Group extends Row { members: Row[]; chances: number[] }
export interface Filter {
  legacy?: boolean; text?: string; tiers?: ("hi" | "mid" | "lo")[]; grades?: string[]; from?: number; to?: number; sort?: [string, 1 | -1];
}

export const fold = (text: string): string => text.toLowerCase().split("ё").join("е");
export function buildSearch(data: DropData, max = 40): (query: string) => { npcs: Hit[]; items: Hit[] } {
  const counts = (index: number) => { const n = new Map<number, number>(); for (const r of data.rows) n.set(r[index], (n.get(r[index]) ?? 0) + 1); return n; };
  const make = (list: (NpcRec | ItemRec)[], uses: Map<number, number>, zoneAt: number | null) => {
    const search = new MiniSearch({
      fields: ["name", "id", "zone"], idField: "k", processTerm: (term) => fold(term) || null,
      searchOptions: { prefix: true, fuzzy: (term) => (term.length > 4 ? 0.3 : false), combineWith: "AND", boost: { name: 3, id: 2 },
        boostDocument: (k) => 1 + Math.log10(1 + (uses.get(Number(k)) ?? 0)) * 0.25 },
    });
    search.addAll(list.map((e, k) => ({ k, name: e[1] || "", id: String(e[0]), zone: zoneAt === null ? "" : String(e[zoneAt] ?? "") })));
    return search;
  };
  const npcs = make(data.npcs, counts(0), 5), items = make(data.items, counts(1), null);
  const ask = (search: MiniSearch, query: string): Hit[] => {
    let hits = search.search(query);
    if (!hits.length) hits = search.search(query, { combineWith: "OR", fuzzy: false }).filter((h) => h.terms.length >= Math.min(2, query.split(/\s+/).length));
    return hits.slice(0, max).map((h) => ({ k: Number(h.id), terms: Object.keys(h.match) }));
  };
  return (query) => (query.trim() ? { npcs: ask(npcs, query.trim()), items: ask(items, query.trim()) } : { npcs: [], items: [] });
}

export function openRows(data: DropData, kind: Kind, k: number, f: Filter = {}): Row[] {
  const asNpc = kind === "n";
  const text = fold(f.text?.trim() ?? "");
  const from = f.from ?? 0, to = f.to ?? Infinity;
  const rows: Row[] = [];
  for (const r of data.rows) {
    if (r[asNpc ? 0 : 1] !== k) continue;
    const o = asNpc ? data.items[r[1]] : data.npcs[r[0]];
    const inGame = Boolean(o[asNpc ? 4 : 3]);
    const hay = asNpc ? o[1] : `${o[1]} ${(o as NpcRec)[5]}`;
    const level = asNpc ? null : (o as NpcRec)[2] ?? 0;
    if ((f.legacy && !inGame) || (text && !fold(hay).includes(text)) || (f.tiers?.length && !f.tiers.includes(chanceTier(r[4])))
      || (asNpc && f.grades?.length && !f.grades.includes((o as ItemRec)[2])) || (level !== null && (level < from || level > to))) continue;
    rows.push({ r, o, chance: r[4], inGame, text: chanceText([r[4]]) });
  }
  const [key, dir] = f.sort ?? ["chance", -1];
  const value = (x: Row): string | number => key === "name" ? x.o[1] : key === "level" ? (asNpc ? (x.o as ItemRec)[5] : (x.o as NpcRec)[2]) ?? 0
    : key === "zone" ? (asNpc ? "" : (x.o as NpcRec)[5]) || "~" : x.chance;
  return rows.sort((a, b) => {
    const x = value(a), y = value(b);
    return (typeof x === "string" ? x.localeCompare(String(y), "ru") : x - Number(y)) * dir || a.o[1].localeCompare(b.o[1], "ru");
  });
}

export function alphabetical(list: (NpcRec | ItemRec)[]): number[] {
  const key = list.map((e) => fold(e[1]).replace(/^[^\p{L}\p{N}]+/u, ""));
  return list.map((_, k) => k).sort((a, b) => Number(!key[a]) - Number(!key[b]) || key[a].localeCompare(key[b], "ru") || a - b);
}

/** A monster list with the same name in the same zone counts once, with the range of its chances (a monster has several IDs).
 * A monster the database does not name stays a row of its own: «no name» is not one monster. */
export function groupRows(rows: Row[]): Group[] {
  const map = new Map<string, Group>();
  for (const x of rows) {
    const key = x.o[1] ? `${x.o[1]}|${(x.o as NpcRec)[5]}` : `#${x.o[0]}`;
    const group = map.get(key);
    if (group) { group.members.push(x); group.chances.push(x.chance); } else map.set(key, { ...x, members: [x], chances: [x.chance] });
  }
  return [...map.values()].map((g) => ({ ...g, text: chanceText(g.chances) }));
}
