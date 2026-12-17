import { describe, expect, it } from "vitest";

import { emptyBuild, type SavedBuild } from "./build";
import { wornFor } from "./worn";

const build = (slots: Record<string, number>): SavedBuild => {
  const b = emptyBuild();
  b.sets[0].slots = Object.fromEntries(Object.entries(slots).map(([k, id]) => [k, { id, enchant: 0, stones: [] }]));
  return b;
};

describe("what the gear calculator wears where an item would go", () => {
  it("says the slot is empty, holds this very item, or holds another one", () => {
    expect(wornFor(build({}), "torso", 5)).toEqual({ state: "empty", slot: "torso" });
    expect(wornFor(build({ torso: 5 }), "torso", 5)).toEqual({ state: "same", slot: "torso" });
    expect(wornFor(build({ torso: 7 }), "torso", 5)).toEqual({ state: "other", slot: "torso", id: 7 });
  });

  it("looks at both rings, and at nothing for an item the doll has no slot for", () => {
    expect(wornFor(build({ ring1: 1 }), "ring", 5)).toEqual({ state: "empty", slot: "ring2" });
    expect(wornFor(build({ ring1: 1, ring2: 5 }), "ring", 5)).toEqual({ state: "same", slot: "ring2" });
    expect(wornFor(build({ ring1: 1, ring2: 2 }), "ring", 5)).toEqual({ state: "other", slot: "ring1", id: 1 });
    expect(wornFor(build({}), null, 5)).toEqual({ state: "no" });
  });
});
