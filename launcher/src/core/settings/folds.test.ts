import { describe, expect, it } from "vitest";

import { foldedOf, toggled } from "./folds";

describe("settings folds", () => {
  it("reads the folded sections and treats anything else as none", () => {
    expect(foldedOf('["chat","game"]')).toEqual(["chat", "game"]);
    expect(foldedOf(null)).toEqual([]);
    expect(foldedOf("{}")).toEqual([]);
    expect(foldedOf("not json")).toEqual([]);
    expect(foldedOf('["chat",5]')).toEqual(["chat"]);
  });

  it("folds an open section and opens a folded one", () => {
    expect(toggled([], "chat")).toEqual(["chat"]);
    expect(toggled(["chat", "game"], "chat")).toEqual(["game"]);
  });
});
