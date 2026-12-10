import { describe, expect, it } from "vitest";

import { chatOn, gearLevels, SERVERS, serverInfo, serverOf, zoneShown } from "./server";

describe("server", () => {
  it("takes a known value and treats anything else as Empire", () => {
    expect(serverOf("legacy")).toBe("legacy");
    expect(serverOf("hybrid")).toBe("legacy"); // the removed hybrid: Legacy is its base
    expect(serverOf("legacy50")).toBe("empire"); // the removed Legacy 1.0 choice
    expect(serverOf("classic")).toBe("empire");
    expect(serverOf(undefined)).toBe("empire");
  });

  it("offers Empire and Legacy only, each labelled next to the logo", () => {
    expect(SERVERS.map((s) => s.id)).toEqual(["empire", "legacy"]);
    expect(serverInfo("empire").badge).toBe("Empire");
    expect(serverInfo("legacy").badge).toBe("Legacy");
  });

  it("hides the zones a server does not have", () => {
    expect(zoneShown("empire", "600020000")).toBe(true); // Sarpan
    expect(zoneShown("legacy", "600020000")).toBe(false);
    expect(zoneShown("legacy", "210050000")).toBe(false); // Inggison: above level 50
    expect(zoneShown("legacy", "210060000")).toBe(true); // Theobomos
  });
});

describe("the chat tab on Legacy (user 09.12: off there, a switch turns it on)", () => {
  it("is on for Empire always and on Legacy only when the switch says so", () => {
    expect(chatOn("empire", false)).toBe(true);
    expect(chatOn("empire", true)).toBe(true);
    expect(chatOn("legacy", false)).toBe(false);
    expect(chatOn("legacy", true)).toBe(true);
  });
});

describe("gearLevels", () => {
  it("caps the character at 50 on Legacy and lists its gear from level 1", () => {
    expect(gearLevels("legacy", 55)).toEqual({ cap: 50, level: 50, from: 1 });
    expect(gearLevels("legacy", 30)).toEqual({ cap: 50, level: 30, from: 1 });
  });
  it("keeps Empire's cap of 55 and its list from ten levels below", () => {
    expect(gearLevels("empire", 55)).toEqual({ cap: 55, level: 55, from: 45 });
    expect(gearLevels("empire", 5)).toEqual({ cap: 55, level: 5, from: 1 });
  });
});
