import { describe, expect, it } from "vitest";
import calc from "../../../../data/stigma/classic24.json";
import { stigmaTextRu } from "./textRu";

describe("stigmaTextRu", () => {
  it("translates a calculator text and keeps every number in its place", () => {
    expect(stigmaTextRu("Uses 6 Scolopen Poison to apply poison to your weapon. For 30s, there is a 20% chance of inflicting additional 489 damage on the target with each attack."))
      .toBe("Покрывает оружие ядом. Требуется яд скорпиона (6 шт.). При каждой атаке в течение 30 сек. с вероятностью 20% наносит цели дополнительно 489 ед. урона.");
  });

  it("puts a number where the Russian order wants it", () => {
    expect(stigmaTextRu("Increases the Maximum HP of you and up to 6 allies within a 30m radius by 1000 for 2m."))
      .toBe("Макс. HP +1000 вам и максимум 6 союзникам в радиусе 30 м. Время действия: 2 мин.");
  });

  it("leaves a text it has no translation for as it is", () => {
    expect(stigmaTextRu("Something new 5")).toBe("Something new 5");
  });

  it("has a translation for every text of the calculator, with the same numbers", () => {
    const texts = Object.values(calc.classes).flatMap((c) => c.stigmas.flatMap((s) => s.levels.map((l) => l.text)));
    for (const en of texts) {
      const ru = stigmaTextRu(en);
      expect(ru).not.toBe(en);
      expect((ru.match(/\d+(?:\.\d+)?/g) ?? []).sort()).toEqual((en.match(/\d+(?:\.\d+)?/g) ?? []).sort());
    }
  });
});
