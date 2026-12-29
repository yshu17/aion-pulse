import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { dotAt, nearestPoint, npcMarks, spawnAreas, spawnGroups, Spawns } from "./spawns";
import { parseZones } from "./zones";

const ROOT = join(__dirname, "..", "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, "data", path), "utf-8");

describe("NPC and monster points (spawns.json)", () => {
  const spawns = Spawns.parse(read("maps/spawns.json"));
  const zones = parseZones(read("maps/maps.json"), read("maps/labels.tsv"), {}, () => true);

  it("covers zones that have a map, with names for every NPC", () => {
    expect(spawns.size).toBeGreaterThan(5000);
    const found = spawns.find("статуя телепорта");
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) {
      expect(f.name.toLowerCase()).toContain("статуя телепорта");
      for (const z of f.zones) expect(zones[z.map_id], z.map_id).toBeDefined();
    }
  });

  it("ranks the exact name first, keeps NPCs of one name apart and ignores short queries", () => {
    const [first] = spawns.find("Кибелиск");
    expect(first.name).toBe("Кибелиск");
    expect(spawns.find("к")).toEqual([]);
    const total = spawns.find("кибелиск", 200).reduce((n, f) => n + f.total, 0);
    expect(total).toBeGreaterThan(first.total);
  });

  it("gives an NPC's points in a zone and the nearest of them", () => {
    const [f] = spawns.find("Кибелиск");
    const zone = f.zones[0].map_id;
    const points = spawns.points(f.npc, zone);
    expect(points.length).toBe(f.zones[0].count);
    expect(nearestPoint(points, points[0][0], points[0][1])).toEqual(points[0]);
    expect(spawns.points(f.npc, "no-such-zone")).toEqual([]);
  });

  it("puts the dungeons of the client into the map, inside their pictures", () => {
    const tamares = zones["300310000"];
    expect(tamares.layers.length).toBe(3);
    const [f] = spawns.find("Тамарэс").filter((s) => s.zones.some((z) => z.map_id === "300310000"));
    if (f) {
      for (const [x, y] of spawns.points(f.npc, "300310000")) {
        const ix = tamares.kx[0] * y + tamares.kx[1], iy = tamares.ky[0] * x + tamares.ky[1];
        expect(ix).toBeGreaterThanOrEqual(0);
        expect(iy).toBeLessThanOrEqual(tamares.size);
      }
    }
  });

  it("gives an empty index for a missing or broken file", () => {
    expect(Spawns.parse(null).size).toBe(0);
    expect(Spawns.parse("{").size).toBe(0);
  });

  it("knows the NPCs the client names only by spawn points (SP): they may appear on a condition", () => {
    const small = Spawns.parse(JSON.stringify({ names: { "1": "Обычный", "2": "Только SP" }, sp_only: ["2"],
      zones: { "220070000": [["1", 1, 1, 0], ["2", 5, 5, 0]] } }));
    expect(small.spOnly("2")).toBe(true);
    expect(small.spOnly("1")).toBe(false);
    expect(Spawns.parse(null).spOnly("2")).toBe(false); // an older file without the list
    expect(spawns.spOnly("nobody")).toBe(false);
    const found = spawns.find("королева ньютиона", 3);
    expect(found.length).toBeGreaterThan(0);
  });

  it("lists the decorative NPCs of a zone (the small blue dots), each point with its NPC", () => {
    const small = Spawns.parse(JSON.stringify({ names: { "1": "Житель", "2": "Страж" }, deco: ["1"],
      zones: { "220070000": [["1", 10, 20, 0], ["2", 30, 40, 0], ["1", 50, 60, 0]], "220040000": [["1", 1, 1, 0]] } }));
    expect(small.isDeco("1")).toBe(true);
    expect(small.isDeco("2")).toBe(false);
    expect(small.decoPoints("220070000")).toEqual([{ npc: "1", x: 10, y: 20 }, { npc: "1", x: 50, y: 60 }]);
    expect(small.decoPoints("999")).toEqual([]);
    expect(Spawns.parse(null).decoPoints("220070000")).toEqual([]); // an older file without the list
  });

  it("joins spawn points that are close into one area, far ones get their own", () => {
    const areas = spawnAreas([[0, 0, 0], [100, 0, 0], [50, 80, 0], [2000, 2000, 0]], 110);
    expect(areas).toHaveLength(2);
    const [near, far] = areas;
    expect(near.x).toBeCloseTo(50);
    expect(near.y).toBeCloseTo(80 / 3);
    for (const [x, y] of [[0, 0], [100, 0], [50, 80]]) expect(Math.hypot(x - near.x, y - near.y) + 110).toBeLessThanOrEqual(near.r + 1e-9);
    expect(far).toEqual({ x: 2000, y: 2000, r: 110 });
    expect(spawnAreas([], 110)).toEqual([]);
  });
});

describe("spawn areas of thousands of points («Кто роняет» can put 6 800 on one map)", () => {
  // the first version, every pair against every pair: the fast one must give exactly the same areas in the same order
  const plain = (points: [number, number, number][], radius: number) => {
    const group = points.map((_, i) => i);
    const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        if (Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]) < radius * 2) group[root(i)] = root(j);
      }
    }
    const members = new Map<number, [number, number, number][]>();
    points.forEach((p, i) => members.set(root(i), [...(members.get(root(i)) ?? []), p]));
    return [...members.values()].map((ps) => {
      const x = ps.reduce((sum, p) => sum + p[0], 0) / ps.length;
      const y = ps.reduce((sum, p) => sum + p[1], 0) / ps.length;
      return { x, y, r: Math.max(...ps.map((p) => Math.hypot(p[0] - x, p[1] - y))) + radius };
    });
  };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const scatter = (n: number, side: number): [number, number, number][] => Array.from({ length: n }, () => [random() * side, random() * side, 0]);

  it("gives the same areas as the pair-by-pair version, in the same order", () => {
    for (const [n, side] of [[1, 100], [2, 150], [60, 600], [400, 3000], [900, 2500]] as const) {
      const points = scatter(n, side);
      expect(spawnAreas(points, 110)).toEqual(plain(points, 110));
    }
  });

  it("handles points on one spot, negative coordinates and cell borders", () => {
    const points: [number, number, number][] = [[-220, 0, 0], [0, 0, 0], [0, 0, 0], [-0.5, 219.99, 0], [219.99, -1, 0], [440, 440, 0], [-440.01, -440, 0]];
    expect(spawnAreas(points, 110)).toEqual(plain(points, 110));
  });

  it("takes well under a second for 7 000 spread points", () => {
    const points = scatter(7000, 12000);
    const start = performance.now();
    spawnAreas(points, 110);
    expect(performance.now() - start).toBeLessThan(600);
  });
});

describe("the dot under the pointer (the many points are drawn on one canvas)", () => {
  const dots: [number, number][] = [[10, 10], [14, 10], [200, 200]];
  it("is the nearest dot within reach, the one drawn last when two are as near", () => {
    expect(dotAt(dots, 11, 10, 9)).toBe(0);
    expect(dotAt(dots, 13, 10, 9)).toBe(1);
    expect(dotAt(dots, 12, 10, 9)).toBe(1); // equally near: the one on top
    expect(dotAt(dots, 205, 204, 9)).toBe(2);
  });
  it("is none farther than the reach or with no dots", () => {
    expect(dotAt(dots, 100, 100, 9)).toBe(-1);
    expect(dotAt([], 10, 10, 9)).toBe(-1);
  });
});

describe("an NPC's marks: more than 10 points become zones (fewer crosses, less lag)", () => {
  const camp = (cx: number, n: number): [number, number, number][] => Array.from({ length: n }, (_, i) => [cx + i * 10, 0, 0]);
  const points = [...camp(0, 6), ...camp(5000, 4), ...camp(9000, 2), [20000, 20000, 0] as [number, number, number]]; // 13 points

  it("keeps the members of each area", () => {
    const groups = spawnGroups(points, 110);
    expect(groups.map((g) => g.members)).toEqual([[0, 1, 2, 3, 4, 5], [6, 7, 8, 9], [10, 11], [12]]);
    expect(groups.map(({ x, y, r }) => ({ x, y, r }))).toEqual(spawnAreas(points, 110));
  });

  it("shows every point while there are 10 or fewer", () => {
    const few = points.slice(0, 10);
    expect(npcMarks(few, spawnGroups(few, 110), -1, 0)).toEqual(few.map((_, i) => ({ kind: "point", i })));
  });

  it("shows one cross per area past 10 points, the chosen point and an open area's points", () => {
    const groups = spawnGroups(points, 110);
    expect(npcMarks(points, groups, -1, 7)).toEqual([
      { kind: "zone", g: 0, count: 6 },
      { kind: "zone", g: 1, count: 4 },
      { kind: "zone", g: 2, count: 2 },
      { kind: "point", i: 12 }, // a lone point needs no zone
      { kind: "point", i: 7 }, // the chosen one stays visible on top
    ]);
    const open = npcMarks(points, groups, 0, 7);
    expect(open.filter((m) => m.kind === "point").map((m) => (m as { i: number }).i)).toEqual([0, 1, 2, 3, 4, 5, 12, 7]);
    expect(open.some((m) => m.kind === "zone" && m.g === 0)).toBe(false);
    expect(npcMarks(points, groups, 1, 7).filter((m) => m.kind === "point").length).toBe(5); // 4 of the area (the chosen among them) + the lone one
  });
});

describe("the zones of the map join points closer than a reach of their own (user 09.12: 110)", () => {
  it("keeps points 150 apart in two zones with a reach of 110, one zone with the default twice the radius", () => {
    expect(spawnGroups([[0, 0], [150, 0]], 110)).toHaveLength(1);
    expect(spawnGroups([[0, 0], [150, 0]], 110, 110)).toHaveLength(2);
    expect(spawnGroups([[0, 0], [100, 0]], 110, 110)).toHaveLength(1);
  });
});

describe("an NPC that walks", () => {
  const small = Spawns.parse(JSON.stringify({
    names: { "1": "Уракон", "2": "Уракон", "3": "Волк" }, monsters: ["3"],
    zones: { z: [["1", 0, 0, 0], ["1", 20, 0, 0], ["2", 900, 0, 0], ["3", 0, 0, 0], ["3", 20, 0, 0]] },
  }));

  it("is counted as NPCs and routes, by its name", () => {
    expect(small.walks("1", "z").map((r) => r.metres)).toEqual([20]);
    expect(small.walkText("1", "z")).toBe("2 НПС · маршрут 20 м");
  });

  it("says nothing of a monster", () => {
    expect(small.walks("3", "z")).toEqual([]);
    expect(small.walkText("3", "z")).toBe("");
  });
});
