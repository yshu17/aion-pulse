import { describe, expect, it } from "vitest";
import { sameCounts, trim } from "./counts";

describe("sameCounts", () => {
  it("is true for two empty records and for equal ones", () => {
    expect(sameCounts({}, {})).toBe(true);
    expect(sameCounts({ 1: 30, 2: 5 }, { 2: 5, 1: 30 })).toBe(true);
  });
  it("is false when a countdown moved, appeared or left", () => {
    expect(sameCounts({ 1: 30 }, { 1: 29 })).toBe(false);
    expect(sameCounts({}, { 1: 30 })).toBe(false);
    expect(sameCounts({ 1: 30, 2: 5 }, { 1: 30 })).toBe(false);
  });
});

describe("trim", () => {
  it("keeps the newest entries", () => {
    const map = new Map([[1, "a"], [2, "b"], [3, "c"], [4, "d"]]);
    trim(map, 2);
    expect([...map.keys()]).toEqual([3, 4]);
  });
  it("leaves a small map alone", () => {
    const map = new Map([[1, "a"]]);
    trim(map, 2);
    expect(map.size).toBe(1);
  });
});
