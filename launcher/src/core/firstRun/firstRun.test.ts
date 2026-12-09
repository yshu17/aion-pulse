import { describe, expect, it } from "vitest";

import { downloadLabel, needsDb, percentOf } from "./firstRun";

describe("a program without a game database (docs/concepts/first-run)", () => {
  it("knows which screens need the server's database: the map works without one", () => {
    for (const tab of ["Чат", "NPC", "Расписание", "calc:Экипировка", "calc:Стигмы", "db:Предметы", "db:Рецепты"]) expect(needsDb(tab)).toBe(true);
    expect(needsDb("Карта")).toBe(false);
  });

  it("names the download with its size, or without one when the release did not say", () => {
    expect(downloadLabel("legacy", 13_631_488)).toBe("Загрузить Aion Legacy (13 МБ)");
    expect(downloadLabel("empire", 0)).toBe("Загрузить Aion Empire");
  });

  it("counts the progress in whole percents, never past 100", () => {
    expect(percentOf(0, 0)).toBe(0);
    expect(percentOf(5, 10)).toBe(50);
    expect(percentOf(11, 10)).toBe(100);
  });
});
