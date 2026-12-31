import { describe, expect, it } from "vitest";

import { readSaved, writeSaved } from "./save";

const known = (id: number) => id < 100;

describe("what the craft calculator keeps between launches", () => {
  it("comes back as it was written", () => {
    const saved = { ...readSaved(null, known, 7), sale: { 5: 1000 }, learned: { 9: true }, list: [{ id: 5, qty: 3, off: true, crits: 2 }], id: 5, fee: 4, unit: "item" as const, rest: false };
    expect(readSaved(writeSaved(saved), known, 7)).toEqual(saved);
  });
  it("keeps the way of each part and drops an unknown one", () => {
    expect(readSaved('{"o":{"way":{"1":"gather","2":"buy","3":"steal"}}}', known, 7).o.way).toEqual({ 1: "gather", 2: "buy" });
  });
  it("starts with the first thing when nothing or nonsense is stored", () => {
    for (const text of [null, "", "{", "[]", "null", '{"o":5,"list":"x","fee":"y"}']) {
      expect(readSaved(text, known, 7)).toMatchObject({ id: 7, fee: 2, list: [{ id: 7, qty: 1 }], sale: {}, learned: {}, unit: "craft", rest: true, o: { base: "cheap", crit: 10 } });
    }
  });
  it("drops things that have no recipe any more", () => {
    const text = JSON.stringify({ id: 500, list: [{ id: 500, qty: 1 }, { id: 5, qty: 0 }] });
    expect(readSaved(text, known, 7)).toMatchObject({ id: 5, list: [{ id: 5, qty: 1 }] });
  });
});
