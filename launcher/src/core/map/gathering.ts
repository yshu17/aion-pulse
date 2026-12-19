/**
 * Gathering nodes of a zone (data/maps/gathering.json, from aion-map.vercel.app by tools/import_gathering.py): ore,
 * plants, fish … («Энергокинез», kind "essence") and aether («Эфирокинез», kind "aether"), each with its spots in game
 * coordinates. Pure: JSON in, lists out; broken or missing JSON gives no nodes.
 */

import { plural } from "../text";

export interface GatherNode {
  id: string;
  name: string; // Russian, as the game
  name_en: string;
  kind: "essence" | "aether";
  type: string; // the site's kind: Metal, Herb, Fish, Aether …
  level: number;
  icon: string; // file name without .png in data/maps/gathering
  layer: number | null; // the Abyss layer, null elsewhere
  points: [number, number][]; // game x, y
  /** Set when the client lists these spots without a resource and the resource is guessed from the spot's kind
   * (tools/import_typed_spots.py): the note to show. */
  guess?: string;
}

/** The hint of a node's row: «100 – Титан · Titanium · 404 точки», then the guess note if any. */
export const nodeTitle = (node: GatherNode) =>
  [`${node.level} – ${node.name}`, node.name_en, plural(node.points.length, "точка", "точки", "точек"), node.guess]
    .filter(Boolean).join(" · ");

/** A spot as the game writes a place link in its chat: «[pos:Адамантит;220040000 1225.0 492.9 0.0 0]» (no map id prefix). */
export const posLink = (name: string, mapId: string, [x, y]: [number, number]) =>
  `[pos:${name};${mapId} ${x.toFixed(1)} ${y.toFixed(1)} 0.0 0]`;

/** A resource found by name: where it grows (a zone, an Abyss layer) with the node of that place. */
export interface GatherHit {
  name: string;
  level: number;
  icon: string;
  kind: "essence" | "aether";
  places: { map_id: string; layer: number | null; node: GatherNode }[];
}

/** A zone a resource is gathered in: its nodes there, how many spots they have, one spot to look at. */
export interface ResourcePlace { map_id: string; layer: number | null; nodes: string[]; count: number; at: [number, number] }

/** What each node gives (data/maps/gather_drops.json, from the client): node id → [item id, percent]. */
export type NodeDrops = Record<string, [number, number][]>;

/** A node that gives an item: its skill levels, the chance (null: not known), the zones it stands in. */
export interface GatherSource {
  name: string;
  kind: "essence" | "aether";
  icon: string;
  levels: [number, number];
  chance: [number, number] | null;
  places: ResourcePlace[];
}

const fold = (text: string) => text.toLowerCase().replace(/ё/g, "е");

export class Gathering {
  private constructor(private readonly zones: Record<string, GatherNode[]>) {}

  static parse(text: string | null): Gathering {
    try {
      const data = JSON.parse(text ?? "") as { zones?: Record<string, GatherNode[]> };
      return new Gathering(data.zones ?? {});
    } catch {
      return new Gathering({});
    }
  }

  /** A zone's nodes on a layer (null: a zone without layers), energy and aether apart, each by level. */
  inZone(mapId: string, layer: number | null): { essence: GatherNode[]; aether: GatherNode[] } {
    const nodes = (this.zones[mapId] ?? []).filter((n) => n.layer === null || layer === null || n.layer === layer)
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "ru"));
    return { essence: nodes.filter((n) => n.kind === "essence"), aether: nodes.filter((n) => n.kind === "aether") };
  }

  /** Every zone (and Abyss layer) with the resource of exactly this name (a database item), the most spots first. */
  places(name: string): ResourcePlace[] {
    const wanted = fold(name);
    return this.placesWhere((node) => fold(node.name) === wanted);
  }

  /**
   * The nodes that give an item, by the drop table: one source per node name, the best chance first. An item the table
   * does not know is looked for by its name (a node called as the item), without a chance.
   */
  sources(itemId: number, name: string, drops: NodeDrops): GatherSource[] {
    const chanceOf = (node: GatherNode) => drops[node.id]?.find(([item]) => item === itemId)?.[1];
    const gives = (node: GatherNode) => chanceOf(node) !== undefined;
    const all = Object.values(this.zones).flat().filter((n) => n.points.length);
    const known = all.some(gives);
    const wanted = fold(name);
    const matches = known ? gives : (node: GatherNode) => fold(node.name) === wanted;
    const byName = new Map<string, GatherNode[]>();
    for (const node of all.filter(matches)) byName.set(node.name, [...(byName.get(node.name) ?? []), node]);
    const range = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];
    return [...byName].map(([title, nodes]) => ({
      name: title,
      kind: nodes[0].kind,
      icon: nodes[0].icon,
      levels: range(nodes.map((n) => n.level)),
      chance: known ? range(nodes.map((n) => chanceOf(n)!)) : null,
      places: this.placesWhere((node) => node.name === title && matches(node)),
    })).sort((a, b) => (b.chance?.[1] ?? 0) - (a.chance?.[1] ?? 0) || a.levels[0] - b.levels[0]);
  }

  private placesWhere(matches: (node: GatherNode) => boolean): ResourcePlace[] {
    const found = new Map<string, ResourcePlace>();
    for (const [map_id, nodes] of Object.entries(this.zones)) {
      for (const node of nodes) {
        if (!node.points.length || !matches(node)) continue;
        const key = `${map_id}|${node.layer}`;
        const place = found.get(key) ?? { map_id, layer: node.layer, nodes: [], count: 0, at: node.points[0] };
        place.nodes.push(node.id);
        place.count += node.points.length;
        found.set(key, place);
      }
    }
    return [...found.values()].sort((a, b) => b.count - a.count);
  }

  /**
   * Resources whose name (Russian or the site's English) has every word of the query, in any order; the same name and
   * level of all zones is one hit. Names starting with the first word come first, then by level and name. A query shorter than two letters finds nothing.
   */
  find(query: string, limit: number): GatherHit[] {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length || words.join("").length < 2) return [];
    const hits = new Map<string, GatherHit>();
    for (const [map_id, nodes] of Object.entries(this.zones)) {
      for (const node of nodes) {
        const text = `${fold(node.name)} ${fold(node.name_en)}`;
        if (!words.every((w) => text.includes(w))) continue;
        const key = `${node.level}|${node.name}`;
        const hit = hits.get(key) ?? { name: node.name, level: node.level, icon: node.icon, kind: node.kind, places: [] };
        hit.places.push({ map_id, layer: node.layer, node });
        hits.set(key, hit);
      }
    }
    const starts = (hit: GatherHit) => (fold(hit.name).startsWith(words[0]) ? 0 : 1); // «Рубин» before «Огромный рубин»
    return [...hits.values()].sort((a, b) => starts(a) - starts(b) || a.level - b.level || a.name.localeCompare(b.name, "ru")).slice(0, limit);
  }
}
