import { describe, expect, it } from "vitest";

import { afterUpdate, missedReleases, noteItems, releasesApi } from "./whatsNew";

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
    expect(got[0]).toEqual({ tag: "2.5.8", date: "10.12.2026", items: ["Настройки."], page: "https://github.com/x/y/releases/tag/v2.5.8" });
  });
  it("gives nothing for an answer it cannot read", () => {
    expect(missedReleases("{\"message\":\"rate limit\"}", "2.5.5", "2.5.8")).toEqual([]);
  });
});

describe("releasesApi", () => {
  it("asks GitHub for the list of releases", () => {
    expect(releasesApi("yshu17/aion-pulse")).toBe("https://api.github.com/repos/yshu17/aion-pulse/releases?per_page=30");
  });
});
