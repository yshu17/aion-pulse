/**
 * The data of DropList (core/droplist/droplist.ts) from the game database and the chance list of the emulator.
 *
 *   loadDropData(all, chances) -> DropData & { points }   every monster and item of the list, named from pulse.db (an unknown
 *       one keeps its id, «in game db» 0); points[k]: the monster's points on the map (npc.point_count)
 *   npcMapTarget(all, npcIds) -> { map_id, points } | null   the map where most points of these monsters are, and those points
 *
 * The list gives no amounts: a row is 1–1. Reading only.
 */
import type { ChanceData } from "../db/dropChance";
import { mapPoints } from "../db/itemDroppers";
import type { All } from "../db/npcPoints";
import type { DropData, DropRow, ItemRec, NpcRec } from "./droplist";

const RANK: Record<string, string> = { "Легендарный": "легенд.", "Элитный": "элит.", "Героический": "героич." };

export async function loadDropData(all: All, chances: ChanceData): Promise<DropData & { points: number[] }> {
  const npcIds = Object.keys(chances);
  const itemIds = [...new Set(npcIds.flatMap((n) => chances[n].filter((_, i) => i % 2 === 0)))].sort((a, b) => a - b);
  const [npcRows, itemRows] = await Promise.all([
    all("SELECT id, name, level, rank, zone_names, point_count FROM npc WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(npcIds)]),
    all("SELECT id, name, grade, icon, level FROM item WHERE id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))", [JSON.stringify(itemIds.map(String))]),
  ]);
  const npcOf = new Map(npcRows.map((n) => [String(n.id), n]));
  const itemOf = new Map(itemRows.map((i) => [Number(i.id), i]));
  const npcs: NpcRec[] = [];
  const points: number[] = [];
  for (const id of npcIds) {
    const n = npcOf.get(id);
    npcs.push(n ? [Number(id), String(n.name ?? ""), n.level == null ? null : Number(n.level), 1, RANK[String(n.rank)] ?? "", String(n.zone_names ?? "").split(", ")[0]]
      : [Number(id), "", null, 0, "", ""]);
    points.push(Number(n?.point_count ?? 0));
  }
  const items: ItemRec[] = itemIds.map((id) => {
    const i = itemOf.get(id);
    return i ? [id, String(i.name ?? ""), String(i.grade ?? ""), String(i.icon ?? ""), 1, i.level == null ? null : Number(i.level)] : [id, "", "", "", 0, null];
  });
  const itemAt = new Map(itemIds.map((id, k) => [id, k]));
  const rows: DropRow[] = [];
  npcIds.forEach((id, k) => {
    const flat = chances[id];
    for (let i = 0; i + 1 < flat.length; i += 2) rows.push([k, itemAt.get(flat[i])!, 1, 1, flat[i + 1], 0]);
  });
  return { npcs, items, rows, points };
}

export async function npcMapTarget(all: All, npcIds: string[]): Promise<{ map_id: string; points: [number, number, number][] } | null> {
  const [best] = await all("SELECT map_id, count(*) AS n FROM npc_point WHERE npc_id IN (SELECT value FROM json_each(?)) GROUP BY map_id ORDER BY n DESC, map_id LIMIT 1",
    [JSON.stringify(npcIds)]);
  if (!best) return null;
  const map_id = String(best.map_id);
  return { map_id, points: await mapPoints(all, npcIds, map_id) };
}
