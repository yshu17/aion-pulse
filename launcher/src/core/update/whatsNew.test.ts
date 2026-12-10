import { describe, expect, it } from "vitest";

import { afterUpdate, latestReleases, missedReleases, noteItems, noteSections, releasesApi } from "./whatsNew";

const release = (tag: string, date: string, body: string, extra: Record<string, unknown> = {}) =>
  ({ tag_name: tag, published_at: `${date}T12:00:00Z`, body, html_url: `https://github.com/x/y/releases/tag/${tag}`, draft: false, prerelease: false, ...extra });

describe("afterUpdate", () => {
  it("answers the versions between the last start and this one, only when the version grew", () => {
    expect(afterUpdate("2.5.5", "2.5.8")).toEqual({ from: "2.5.5", to: "2.5.8" });
    expect(afterUpdate("2.5.8", "2.5.8")).toBeNull();
    expect(afterUpdate("2.6.0", "2.5.8")).toBeNull(); // an older copy started again: nothing new
    expect(afterUpdate("", "2.5.8")).toBeNull(); // the first start after the install
  });
});

describe("noteItems", () => {
  it("takes the list of a release's notes and leaves the checksum out", () => {
    const body = "Хотфикс.\r\n\r\n- Камни в Legacy.\r\n- Уровень до 50.\r\n\r\nSHA256: abc";
    expect(noteItems(body)).toEqual(["Камни в Legacy.", "Уровень до 50."]);
  });
  it("takes the paragraphs when the notes have no list", () => {
    expect(noteItems("Новое меню.\n\nБыстрее карта.\n\nSHA256: abc")).toEqual(["Новое меню.", "Быстрее карта."]);
  });
});

describe("missedReleases", () => {
  it("gives every release after the last start up to this one, the newest first", () => {
    const json = JSON.stringify([
      release("v2.5.9", "2026-12-12", "- Будущее."),
      release("v2.5.8", "2026-12-10", "- Настройки."),
      release("v2.5.7", "2026-12-09", "- Карточки."),
      release("v2.5.6", "2026-12-08", "- Камни."),
      release("v2.5.5", "2026-12-07", "- Старое."),
      release("v2.5.7-rc", "2026-12-09", "- Проба.", { prerelease: true }),
      release("db-latest", "2026-12-10", "База."),
    ]);
    const got = missedReleases(json, "2.5.5", "2.5.8");
    expect(got.map((r) => r.tag)).toEqual(["2.5.8", "2.5.7", "2.5.6"]);
    expect(got[0]).toEqual({ tag: "2.5.8", date: "10.12.2026", say: "", items: ["Настройки."], fix: [], small: [], page: "https://github.com/x/y/releases/tag/v2.5.8" });
  });
  it("gives nothing for an answer it cannot read", () => {
    expect(missedReleases("{\"message\":\"rate limit\"}", "2.5.5", "2.5.8")).toEqual([]);
  });
});

describe("noteSections", () => {
  it("splits the dev blog's notes: the author's words, «Новое», «Исправлено», «Мелкие правки», no checksum", () => {
    const body = "Настройки стали плотнее.\r\n\r\n- Компактные настройки.\r\n\r\n### Исправлено\r\n- Окно не обрезается.\r\n\r\n### Мелкие правки\r\n- Иконки в шапке.\r\n- Подсказки.\r\n\r\nSHA256: abc";
    expect(noteSections(body)).toEqual({ say: "Настройки стали плотнее.", items: ["Компактные настройки."], fix: ["Окно не обрезается."], small: ["Иконки в шапке.", "Подсказки."] });
  });
  it("reads old notes without headings as «Новое»", () => {
    expect(noteSections("Хотфикс.\n\n- Камни.\n- Уровень.")).toEqual({ say: "Хотфикс.", items: ["Камни.", "Уровень."], fix: [], small: [] });
    expect(noteSections("Новое меню.\n\nБыстрее карта.")).toEqual({ say: "", items: ["Новое меню.", "Быстрее карта."], fix: [], small: [] });
  });
  it("takes «### Новое» and an unknown heading as «Новое»", () => {
    expect(noteSections("### Новое\n- А.\n## Другое\n- Б.").items).toEqual(["А.", "Б."]);
  });
});

describe("latestReleases", () => {
  it("gives the newest versions only, the newest first", () => {
    const json = JSON.stringify([
      release("v2.5.8", "2026-12-10", "- В."), release("v2.5.10", "2026-12-10", "- Д."), release("v2.5.9", "2026-12-10", "- Г."),
      release("v2.5.7", "2026-12-09", "- Б."), release("db-latest", "2026-12-10", "База."),
    ]);
    expect(latestReleases(json, 3).map((r) => r.tag)).toEqual(["2.5.10", "2.5.9", "2.5.8"]);
    expect(latestReleases("oops", 3)).toEqual([]);
  });
});

describe("releasesApi", () => {
  it("asks GitHub for the list of releases", () => {
    expect(releasesApi("yshu17/aion-pulse")).toBe("https://api.github.com/repos/yshu17/aion-pulse/releases?per_page=30");
  });
});
