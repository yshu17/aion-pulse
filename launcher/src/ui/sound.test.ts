import { afterEach, describe, expect, it, vi } from "vitest";

import { makeSound } from "./sound";

afterEach(() => vi.unstubAllGlobals());

describe("alert sound", () => {
  it("is silent in a plain browser: tests and QA must not make a noise on the PC", async () => {
    const opened = vi.fn();
    vi.stubGlobal("AudioContext", class { constructor() { opened(); throw new Error("no device"); } });
    vi.stubGlobal("Audio", class { constructor() { opened(); } });
    await makeSound(null, "", 100)();
    expect(opened).not.toHaveBeenCalled();
  });
});
