import { describe, expect, it } from "vitest";

import { currentPart, matches } from "./ribbon";

describe("matches", () => {
  it("finds the query in any of the texts, whatever the case and «ё»", () => {
    expect(matches("legacy", ["Сервер", "Aion Legacy"])).toBe(true);
    expect(matches("ЗВУК", ["Звук находки"])).toBe(true);
    expect(matches("ещё", ["Показать еще"])).toBe(true);
    expect(matches("громк", ["Чат", "История при запуске"])).toBe(false);
  });

  it("lets everything through for an empty query", () => {
    expect(matches("  ", ["что угодно"])).toBe(true);
  });
});

describe("currentPart", () => {
  const tops = [0, 300, 700, 1000];
  it("is the last part whose top has passed the top of the view", () => {
    expect(currentPart(tops, 0, 500, 1300)).toBe(0);
    expect(currentPart(tops, 280, 500, 1300)).toBe(1);
    expect(currentPart(tops, 690, 500, 1300)).toBe(2);
  });

  it("is the last part once the ribbon is scrolled to its end", () => {
    expect(currentPart(tops, 800, 500, 1300)).toBe(3);
  });

  it("does not jump to the last part when nothing scrolls", () => {
    expect(currentPart([0, 120], 0, 500, 400)).toBe(0);
  });

  it("is -1 without parts", () => {
    expect(currentPart([], 0, 500, 500)).toBe(-1);
  });
});
