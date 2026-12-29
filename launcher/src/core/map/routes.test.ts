import { describe, expect, it } from "vitest";
import { isStill, walkRoutes, type WalkRow } from "./routes";

const row = (x: number, y: number, over: Partial<WalkRow> = {}): WalkRow =>
  ({ name: "Браги", kind: "НПС", x, y, ...over });

describe("walkRoutes", () => {
  it("joins places close to each other into one walking NPC", () => {
    const [r, ...rest] = walkRoutes([row(0, 0), row(20, 0), row(40, 0)]);
    expect(rest).toEqual([]);
    expect(r).toMatchObject({ name: "Браги", metres: 40, mark: [20, 0] });
    expect(r.lines).toEqual([[0, 1, 2]]);
  });

  it("draws nothing for one place, or places too far apart", () => {
    expect(walkRoutes([row(0, 0), row(1, 0)])).toEqual([]);
    expect(walkRoutes([row(0, 0), row(200, 0)])).toEqual([]);
  });

  it("cuts a long string of places where it leaves the radius", () => {
    const rows = Array.from({ length: 21 }, (_, i) => row(i * 40, 0));
    const routes = walkRoutes(rows);
    expect(routes.length).toBeGreaterThan(1);
    expect(routes.reduce((n, r) => n + r.points.length, 0)).toBe(21);
  });

  it("leaves out monsters, objects and things that never walk", () => {
    for (const over of [{ kind: "Монстр" }, { kind: "Объект" }, { name: "Ящик с припасами" }, { name: "Сторожевая башня" }, { name: "Трипид" }]) {
      expect(walkRoutes([row(0, 0, over), row(20, 0, over)])).toEqual([]);
    }
    expect(isStill("Дух стражника")).toBe(false);
  });
});
