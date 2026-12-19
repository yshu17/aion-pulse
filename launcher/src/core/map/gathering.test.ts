import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { cleanText, placesIn } from "../chat/parser";
import { Gathering, nodeTitle, posLink, type NodeDrops } from "./gathering";

const ROOT = join(__dirname, "..", "..", "..", "..");
const data = Gathering.parse(readFileSync(join(ROOT, "data", "maps", "gathering.json"), "utf-8"));

describe("gathering nodes", () => {
  it("has the Brusthonin south-east spots the client lists without a resource, marked as guessed", () => {
    const { essence } = data.inZone("220050000", null); // Брустхонин
    const titanium = essence.find((n) => n.name === "Титан")!;
    expect(titanium.points.length).toBeGreaterThan(100);
    expect(titanium.guess).toMatch(/угадан/);
    const topaz = essence.find((n) => n.name === "Топаз")!, zircon = essence.find((n) => n.name === "Цирконий")!;
    expect(topaz.points).toEqual(zircon.points); // one kind of spot, two resources: both get every spot
    expect(topaz.guess).toMatch(/Цирконий/);
    expect(essence.find((n) => n.name === "Карп")!.guess).toBeUndefined();
  });

  it("titles a node with its level, names, spots and the guess note", () => {
    const node = { id: "1", name: "Титан", name_en: "Titanium", kind: "essence" as const, type: "Metal", level: 100,
      icon: "", layer: null, points: [[1, 2], [3, 4]] as [number, number][] };
    expect(nodeTitle(node)).toBe("100 – Титан · Titanium · 2 точки");
    expect(nodeTitle({ ...node, name_en: "", guess: "Материал угадан" })).toBe("100 – Титан · 2 точки · Материал угадан");
  });

  it("splits a zone's nodes into energy (essence) and aether gathering, by level", () => {
    const { essence, aether } = data.inZone("220040000", null); // Белуслан
    expect(essence.length).toBeGreaterThan(20);
    expect(aether.length).toBe(9);
    expect(aether.every((n) => n.kind === "aether")).toBe(true);
    const levels = essence.map((n) => n.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    const adamantium = essence.find((n) => n.name === "Адамантит")!;
    expect(adamantium.level).toBe(200);
    expect(adamantium.points.length).toBe(183); // each spot once: the site has 278, some twice or 0.1 m apart
  });

  it("keeps the Abyss layers apart", () => {
    const lower = data.inZone("400010000", 1);
    const upper = data.inZone("400010000", 3);
    expect(lower.essence.length + lower.aether.length).toBe(12);
    expect(upper.essence.length + upper.aether.length).toBe(7);
    expect(data.inZone("400010000", 2).essence.length).toBe(0);
  });

  it("has the client's zones and dungeons the site lacks (Inggison, Gelkmaros, Araka)", () => {
    for (const id of ["210050000", "220070000", "600020000"]) expect(data.inZone(id, null).essence.length).toBeGreaterThan(15);
    const araka = data.inZone("300250000", null).essence;
    expect(araka.map((n) => n.name)).toContain("Сломанный древесный ствол / Причудливый ключ");
  });

  it("writes a spot as the game's own place link, which the chat reads back", () => {
    expect(posLink("Адамантит", "220040000", [1225, 492.9])).toBe("[pos:Адамантит;220040000 1225.0 492.9 0.0 0]");
    const node = data.inZone("220040000", null).essence.find((n) => n.name === "Адамантит")!;
    const link = posLink(node.name, "220040000", node.points[0]);
    expect(placesIn(cleanText(link))[0]).toEqual(["Адамантит", ["220040000", node.points[0][0], node.points[0][1]]]);
  });

  it("finds a resource by name in every zone it grows in, grouped, the closest level first", () => {
    const hits = data.find("орихалк", 8);
    expect(hits.length).toBeGreaterThan(0);
    const hit = hits[0];
    expect(hit.name).toBe("Орихалк");
    expect(hit.level).toBe(300);
    expect(hit.places.map((p) => p.map_id)).toContain("220050000"); // Брустхонин
    expect(hit.places.every((p) => p.node.name === "Орихалк" && p.node.points.length > 0)).toBe(true);
    // the words may come in any order and «ё» is «е»; the English name of the site finds too
    expect(data.find("эфира сгусток", 8).some((h) => h.name === "Сгусток эфира")).toBe(true);
    expect(data.find("mithril", 8).some((h) => h.name === "Мифрил")).toBe(true);
    expect(data.find("о", 8)).toEqual([]); // one letter is not a search
    expect(data.find("нетакогоресурса", 8)).toEqual([]);
    expect(data.find("с", 3)).toEqual([]);
    expect(data.find("сгусток", 2).length).toBe(2); // the limit
  });

  it("puts a name that starts with the query before one that only contains it", () => {
    const names = data.find("рубин", 8).map((h) => h.name);
    expect(names.indexOf("Рубин")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("Рубин")).toBeLessThan(names.indexOf("Огромный рубин"));
  });

  it("keeps the Abyss layers of a found resource apart", () => {
    const hit = data.find("титан", 8).find((h) => h.places.some((p) => p.map_id === "400010000"))!;
    expect(hit.places.filter((p) => p.map_id === "400010000").every((p) => p.node.layer !== null)).toBe(true);
  });

  it("gives nothing for a zone without data or broken JSON", () => {
    expect(data.inZone("300000000", null).essence).toEqual([]);
    expect(Gathering.parse("{").inZone("220040000", null).aether).toEqual([]);
  });
});

describe("where a resource is gathered", () => {
  it("gives every zone of a resource by its exact name, the richest first", () => {
    const places = data.places("адамантит");
    expect(places.length).toBeGreaterThan(0);
    expect(places.some((p) => p.map_id === "220040000")).toBe(true);
    const counts = places.map((p) => p.count);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(places.find((p) => p.map_id === "220040000")).toMatchObject({ count: 183, layer: null });
    expect(data.places("Крепкий кожаный шнур")).toEqual([]);
  });

  it("is one place per zone and layer, with every node of the resource there", () => {
    const places = data.places("Магический эфир");
    expect(new Set(places.map((p) => `${p.map_id}|${p.layer}`)).size).toBe(places.length);
    expect(places.some((p) => p.nodes.length > 1)).toBe(true);
  });
});

describe("which node gives an item", () => {
  const maps = (file: string) => readFileSync(join(ROOT, "data", "maps", file), "utf-8");
  const legacy = Gathering.parse(maps("gathering_legacy.json"));
  const drops = (JSON.parse(maps("gather_drops.json")) as { legacy: NodeDrops }).legacy;

  it("finds an item that no node is named after, with the node, its skill, the chance and the zones", () => {
    const [source, ...others] = legacy.sources(152000908, "Заледеневший очищенный эфир", drops);
    expect(others).toEqual([]);
    expect(source).toMatchObject({ name: "Пылающий эфир", kind: "aether" });
    expect(source.levels[0]).toBe(300);
    expect(source.chance![0]).toBeGreaterThan(0);
    expect(source.chance![1]).toBeLessThan(100);
    expect(source.places.length).toBeGreaterThan(0);
    expect(source.places.every((p) => p.nodes.every((id) => drops[id].some(([item]) => item === 152000908)))).toBe(true);
  });

  it("puts the node with the best chance first", () => {
    const data = Gathering.parse(JSON.stringify({ zones: { "1": [
      { id: "a", name: "Железо", kind: "essence", level: 10, layer: null, icon: "", points: [[1, 1], [2, 2]] },
      { id: "b", name: "Рубин", kind: "essence", level: 20, layer: null, icon: "", points: [[3, 3]] },
    ] } }));
    const found = data.sources(7, "Рубин", { a: [[5, 99], [7, 1]], b: [[7, 80]] });
    expect(found.map((s) => [s.name, s.chance])).toEqual([["Рубин", [80, 80]], ["Железо", [1, 1]]]);
  });

  it("falls back to the node of the same name when the drop table does not know the item", () => {
    const [source] = data.sources(0, "Адамантит", {});
    expect(source).toMatchObject({ name: "Адамантит", chance: null });
    expect(source.places).toEqual(data.places("Адамантит"));
    expect(data.sources(0, "Крепкий кожаный шнур", {})).toEqual([]);
  });
});
