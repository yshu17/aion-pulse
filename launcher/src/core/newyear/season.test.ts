import { describe, expect, it } from "vitest";

import { inSeason } from "./season";

describe("the New Year season", () => {
  it("lasts from 15 December to 14 January, both included", () => {
    const at = (text: string) => inSeason(new Date(`${text}T12:00:00`));
    expect(["2026-12-14", "2026-12-15", "2026-12-31", "2027-01-01", "2027-01-14", "2027-01-15", "2027-07-01"].map(at)).toEqual([false, true, true, true, true, false, false]);
  });
});
