import { describe, expect, it } from "vitest";

import { applyTemplate, readTemplate } from "./template";

const base = [
  { day: "mon", start: "02:00", end: "04:00", name: "Бездна", kind: "Бездна" },
  { day: "sat", start: "15:00", end: "16:00", name: "Potato", kind: "Арена" },
];

describe("schedule template", () => {
  it("hides the removed events and adds its own as server events", () => {
    const out = applyTemplate(base, {
      added: [{ day: "fri", start: "17:00", end: "21:00", name: "Рифты", group: "Рифты", color: "Жёлтый" }],
      removed: ["sat|15:00|Potato"],
    });
    expect(out.map((e) => e.name)).toEqual(["Бездна", "Рифты"]);
    expect(out[1].kind).toBe("Рифты");
  });

  it("an added event with a base event's key replaces it", () => {
    const out = applyTemplate(base, { added: [{ day: "mon", start: "02:00", end: "05:00", name: "Бездна" }], removed: [] });
    expect(out).toHaveLength(2);
    expect(out.find((e) => e.name === "Бездна")?.end).toBe("05:00");
  });

  it("reads the template from meta, null when missing or broken", async () => {
    const text = JSON.stringify({ added: [], removed: ["sat|15:00|Potato"] });
    expect(await readTemplate(async () => [{ value: text }])).toEqual({ added: [], removed: ["sat|15:00|Potato"] });
    expect(await readTemplate(async () => [])).toBeNull();
    expect(await readTemplate(async () => [{ value: "{" }])).toBeNull();
    expect(await readTemplate(async () => [{ value: '{"added": 1}' }])).toBeNull();
    expect(await readTemplate(async () => { throw new Error("no meta"); })).toBeNull();
  });
});
