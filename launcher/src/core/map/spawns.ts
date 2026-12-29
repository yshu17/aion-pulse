/**
 * Where NPCs and monsters stand: data/maps/spawns.json (tools/import_missing_maps.py) — the client's spawn points of
 * every zone the map has a picture for, by NPC id. Pure: the caller passes the file's text.
 *
 * `sp_only` lists the NPCs that have no point but the client's SP ones. The map draws none of them by itself (tens of thousands): a search finds an NPC by name, then only its points in
 * the chosen zone are shown.
 */

import { normalize } from "../chat/matcher";
import { pyHypot } from "../py";
import { plural } from "../text";
import { standing, walkRoutes, type Route, type WalkRow } from "./routes";

export type SpawnPoint = [number, number, number]; // game x, game y, game z

export interface SpawnFound {
  npc: string;
  name: string;
  zones: { map_id: string; count: number }[]; // most points first
  total: number;
}

export interface Walking {
  routes: Route[];
  stands: [number, number][]; // places of the same name outside every walk
  points: SpawnPoint[]; // every place of the name
}

export class Spawns {
  private byNpc = new Map<string, Map<string, SpawnPoint[]>>();
  private search_: { npc: string; text: string }[] = [];
  private spOnly_: Set<string>;
  private deco_: Set<string>;
  private monsters_: Set<string>;
  private walks_ = new Map<string, Walking>();
  private decoByZone = new Map<string, { npc: string; x: number; y: number }[]>();

  constructor(
    public names: Record<string, string>,
    private rawZones: Record<string, [string, number, number, number][]>,
    rawSpOnly: string[] = [],
    rawDeco: string[] = [],
    rawMonsters: string[] = [],
  ) {
    this.monsters_ = new Set(rawMonsters);
    this.deco_ = new Set(rawDeco);
    const zones = rawZones;
    this.spOnly_ = new Set(rawSpOnly);
    for (const [mapId, points] of Object.entries(zones)) {
      for (const [npc, x, y, z] of points) {
        let at = this.byNpc.get(npc);
        if (!at) this.byNpc.set(npc, (at = new Map()));
        let list = at.get(mapId);
        if (!list) at.set(mapId, (list = []));
        list.push([x, y, z]);
      }
    }
    this.search_ = [...this.byNpc.keys()].map((npc) => ({ npc, text: normalize(names[npc] ?? "") }));
  }

  /** The text of spawns.json; missing or broken gives an empty index. */
  static parse(text: string | null): Spawns {
    try {
      const data = text ? JSON.parse(text) : null;
      return new Spawns(data?.names ?? {}, data?.zones ?? {}, data?.sp_only ?? [], data?.deco ?? [], data?.monsters ?? []);
    } catch {
      return new Spawns({}, {});
    }
  }

  get size(): number {
    return this.byNpc.size;
  }

  /**
   * NPCs whose name holds every word of the query, at most `limit`: whole-name matches first, then names that start
   * with the query, then the rest by name. NPCs of one name with several ids stay apart (they are other NPCs).
   */
  find(query: string, limit = 20): SpawnFound[] {
    const q = normalize(query.trim());
    const words = q.split(/\s+/).filter(Boolean);
    if (!words.length || q.length < 2) return [];
    const hits = this.search_.filter((s) => s.text && words.every((w) => s.text.includes(w)));
    const rank = (s: { text: string }) => (s.text === q ? 0 : s.text.startsWith(q) ? 1 : 2);
    hits.sort((a, b) => rank(a) - rank(b) || a.text.localeCompare(b.text, "ru") || a.npc.localeCompare(b.npc));
    return hits.slice(0, limit).map(({ npc }) => {
      const zones = [...this.byNpc.get(npc)!].map(([map_id, points]) => ({ map_id, count: points.length }))
        .sort((a, b) => b.count - a.count || a.map_id.localeCompare(b.map_id));
      return { npc, name: this.names[npc], zones, total: zones.reduce((sum, z) => sum + z.count, 0) };
    });
  }

  /** The walks of the NPCs of this one's name in a zone (core/map/routes.ts); empty for monsters and for NPCs that stand. */
  walks(npc: string, mapId: string): Route[] {
    return this.walking(npc, mapId).routes;
  }

  /** «3 НПС · 2 маршрута», said of a walking NPC in place of its number of points; "" for one that does not walk. */
  walkText(npc: string, mapId: string): string {
    const { routes, stands } = this.walking(npc, mapId);
    if (!routes.length) return "";
    const way = routes.length === 1 ? `маршрут ${routes[0].metres} м` : plural(routes.length, "маршрут", "маршрута", "маршрутов");
    return `${routes.length + stands.length} НПС · ${way}`;
  }

  walking(npc: string, mapId: string): Walking {
    const name = this.names[npc] ?? "";
    const key = `${mapId} ${name}`;
    let have = this.walks_.get(key);
    if (!have) {
      const rows: WalkRow[] = [];
      const points: SpawnPoint[] = [];
      for (const [id, x, y, z] of this.rawZones[mapId] ?? []) {
        if (this.names[id] !== name || this.monsters_.has(id)) continue;
        rows.push({ name, kind: "", x, y });
        points.push([x, y, z]);
      }
      const routes = walkRoutes(rows);
      this.walks_.set(key, (have = { routes, stands: routes.length ? standing(rows) : [], points }));
    }
    return have;
  }

  /** The points of an NPC in a zone. */
  points(npc: string, mapId: string): SpawnPoint[] {
    return this.byNpc.get(npc)?.get(mapId) ?? [];
  }

  /**
   * Is this NPC known only by the client's spawn points (SP) and by no static point of the game's data? Such an NPC may
   * appear on a condition (a quest, an event, a script): an SP point alone does not say so, the conditions are not checked.
   */
  spOnly(npc: string): boolean {
    return this.spOnly_.has(npc);
  }

  /**
   * Is this NPC decorative: a named NPC of the general kind with no function (no merchant, teleport, kisk …) that gives and
   * takes no quest. Tools/import_missing_maps.py decides it from the game's data; the game's data has no flag for «can be
   * talked to», so a few talking NPCs may be in it.
   */
  isDeco(npc: string): boolean {
    return this.deco_.has(npc);
  }

  /** Every point of the decorative NPCs of a zone (the small blue dots of the map), with the NPC of each. */
  decoPoints(mapId: string): { npc: string; x: number; y: number }[] {
    let list = this.decoByZone.get(mapId);
    if (!list) {
      list = [];
      for (const [npc, x, y] of this.rawZones[mapId] ?? []) if (this.deco_.has(npc)) list.push({ npc, x, y });
      this.decoByZone.set(mapId, list);
    }
    return list;
  }

  /** Is there an NPC of this id with a point in this zone? */
  has(npc: string, mapId: string): boolean {
    return this.points(npc, mapId).length > 0;
  }
}

/** The point of a list nearest to a game position. */
export function nearestPoint(points: SpawnPoint[], gx: number, gy: number): SpawnPoint | null {
  let best: SpawnPoint | null = null;
  let metres = Infinity;
  for (const p of points) {
    const d = pyHypot(p[0] - gx, p[1] - gy);
    if (d < metres) { best = p; metres = d; }
  }
  return best;
}

/** A spawn area of the map: a circle in game coordinates around one or several close spawn points. */
export interface SpawnArea { x: number; y: number; r: number }

/**
 * The blue spawn areas of an NPC: points closer than two radii join one area (chains of them too), so overlapping
 * circles become one; an area is centred on its points and reaches a radius past the farthest one.
 */
export function spawnAreas(points: SpawnPoint[], radius: number): SpawnArea[] {
  return spawnGroups(points, radius).map(({ x, y, r }) => ({ x, y, r }));
}

/** A spawn area with the indices of its points (in the order of the list). */
export interface SpawnGroup extends SpawnArea { members: number[] }

/** The spawn areas of `spawnAreas`, each with the indices of its points. Points closer than `reach` (twice the radius
 * unless given) join one area. */
export function spawnGroups(points: SpawnPoint[], radius: number, reach: number = radius * 2): SpawnGroup[] {
  const group = points.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  // only the points of the neighbouring cells (as wide as the reach) can touch: thousands of points are no longer every pair
  const cell = reach > 0 ? reach : 1;
  const cells = new Map<string, number[]>();
  const cellOf = points.map(([x, y]) => [Math.floor(x / cell), Math.floor(y / cell)]);
  cellOf.forEach(([cx, cy], i) => {
    const key = `${cx}:${cy}`;
    const list = cells.get(key);
    if (list) list.push(i); else cells.set(key, [i]);
  });
  for (let i = 0; i < points.length; i++) {
    const [cx, cy] = cellOf[i];
    const near: number[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of cells.get(`${cx + dx}:${cy + dy}`) ?? []) if (j > i) near.push(j);
    near.sort((a, b) => a - b); // the same order of joins as pair by pair: the areas come out in the same order
    for (const j of near) {
      if (root(i) !== root(j) && Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]) < reach) group[root(i)] = root(j);
    }
  }
  const members = new Map<number, number[]>();
  points.forEach((_, i) => {
    const list = members.get(root(i));
    if (list) list.push(i); else members.set(root(i), [i]);
  });
  return [...members.values()].map((ids) => {
    const ps = ids.map((i) => points[i]);
    const x = ps.reduce((sum, p) => sum + p[0], 0) / ps.length;
    const y = ps.reduce((sum, p) => sum + p[1], 0) / ps.length;
    return { x, y, r: Math.max(...ps.map((p) => Math.hypot(p[0] - x, p[1] - y))) + radius, members: ids };
  });
}

/** Up to this many points of one NPC the map draws a cross on each; past it, one cross per area (docs/concepts/first-run, screen 7). */
export const MARKS_ALL_UP_TO = 10;

/** One mark of an NPC on the map: a point (its index) or a closed area (the group's index and how many points it holds). */
export type NpcMark = { kind: "point"; i: number } | { kind: "zone"; g: number; count: number };

/**
 * What the map draws for an NPC's points: every point while there are `MARKS_ALL_UP_TO` or fewer; past that one mark per
 * area of several points (the points of the `open` area instead), a lone point as itself, and the `chosen` point always,
 * last so it is drawn on top.
 */
export function npcMarks(points: SpawnPoint[], groups: SpawnGroup[], open: number, chosen: number): NpcMark[] {
  if (points.length <= MARKS_ALL_UP_TO) return points.map((_, i) => ({ kind: "point", i }));
  const marks: NpcMark[] = [];
  let chosenShown = false;
  groups.forEach((group, g) => {
    if (group.members.length > 1 && g !== open) { marks.push({ kind: "zone", g, count: group.members.length }); return; }
    for (const i of group.members) {
      if (i === chosen) chosenShown = true;
      marks.push({ kind: "point", i });
    }
  });
  if (!chosenShown && points[chosen]) marks.push({ kind: "point", i: chosen });
  return marks;
}

/** The index of the screen dot nearest to (x, y) within `reach` pixels, the last drawn one when two are as near; -1 when none. */
export function dotAt(dots: readonly (readonly [number, number])[], x: number, y: number, reach: number): number {
  let found = -1;
  let best = reach * reach;
  for (let i = 0; i < dots.length; i++) {
    const dx = dots[i][0] - x, dy = dots[i][1] - y, d = dx * dx + dy * dy;
    if (d <= best) { best = d; found = i; }
  }
  return found;
}
