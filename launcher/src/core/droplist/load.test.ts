import { describe, expect, it } from "vitest";

import type { All } from "../db/npcPoints";
import { loadDropData, npcMapTarget } from "./load";

// a database that answers the three questions the loader asks
const fakeDb = (): All => async (sql, params = []) => {
  const ids = JSON.parse(String(params[params.length - 1] ?? "[]")) as string[];
  if (sql.includes("FROM npc_point")) {
    const points = [["1", "M1", 1, 2], ["1", "M1", 3, 4], ["1", "M2", 5, 6], ["2", "M2", 7, 8]];
    if (sql.includes("GROUP BY")) {
      const n = new Map<string, number>();
      for (const p of points) if (ids.includes(p[0] as string)) n.set(p[1] as string, (n.get(p[1] as string) ?? 0) + 1);
      return [...n].sort((a, b) => b[1] - a[1]).map(([map_id, count]) => ({ map_id, n: count }));
    }
    return points.filter((p) => ids.includes(p[0] as string) && p[1] === params[0]).map((p) => ({ x: p[2], y: p[3], z: 0 }));
  }
  if (sql.includes("FROM npc")) return [
    { id: "1", name: "Надзиратель Туагуру", level: 10, rank: "Обычный", zone_names: "Фэота, Ишалген", point_count: 2 },
    { id: "2", name: "Элитный копьеносец", level: 38, rank: "Элитный", zone_names: "", point_count: 0 },
  ].filter((n) => ids.includes(n.id));
  if (sql.includes("FROM item")) return [
    { id: 10, name: "Камень брони мастера V", grade: "legend", icon: "stone_v", level: 33 },
  ].filter((i) => ids.includes(String(i.id)));
  return [];
};

describe("DropList data from the database and the chance list", () => {
  it("names the monsters and items the list knows, keeps the unknown ones under their ids", async () => {
    const data = await loadDropData(fakeDb(), { "1": [10, 2.5, 11, 0.5], "2": [10, 7], "9": [10, 1] });
    expect(data.npcs).toEqual([
      [1, "Надзиратель Туагуру", 10, 1, "", "Фэота"],
      [2, "Элитный копьеносец", 38, 1, "элит.", ""],
      [9, "", null, 0, "", ""],
    ]);
    expect(data.items).toEqual([[10, "Камень брони мастера V", "legend", "stone_v", 1, 33], [11, "", "", "", 0, null]]);
    expect(data.rows).toEqual([[0, 0, 1, 1, 2.5, 0], [0, 1, 1, 1, 0.5, 0], [1, 0, 1, 1, 7, 0], [2, 0, 1, 1, 1, 0]]);
    expect(data.points).toEqual([2, 0, 0]);
  });
  it("takes a monster to the map where most of its points are", async () => {
    expect(await npcMapTarget(fakeDb(), ["1"])).toEqual({ map_id: "M1", points: [[1, 2, 0], [3, 4, 0]] });
    expect(await npcMapTarget(fakeDb(), ["1", "2"])).toEqual({ map_id: "M1", points: [[1, 2, 0], [3, 4, 0]] });
    expect(await npcMapTarget(fakeDb(), ["5"])).toBeNull();
  });
});
