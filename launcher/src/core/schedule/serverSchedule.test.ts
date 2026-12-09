import { describe, expect, it } from "vitest";

import { NO_BASE_SCHEDULE, scheduleOf } from "./serverSchedule";

describe("the base schedule of a server (docs/concepts/first-run: it comes with the server's data)", () => {
  const empire = JSON.stringify({ version: 1, events: [{ day: "mon", start: "02:00", end: "04:00", name: "Дерадикон" }], resets: [] });
  const legacy = JSON.stringify({ version: 1, events: [{ day: "tue", start: "20:00", end: "21:00", name: "Осада" }], resets: [] });

  it("gives Empire its grid and Legacy its own one", () => {
    expect(scheduleOf("empire", empire, legacy)).toBe(empire);
    expect(scheduleOf("legacy", empire, legacy)).toBe(legacy);
  });

  it("never shows Empire's grid on Legacy: without a Legacy grid there is no base, only the user's own events", () => {
    expect(scheduleOf("legacy", empire, undefined)).toBe(NO_BASE_SCHEDULE);
    const none = JSON.parse(NO_BASE_SCHEDULE);
    expect(none.events).toEqual([]);
    expect(none.resets).toEqual([]);
    expect(none.image).toBeUndefined(); // no picture to compare with the knowledge base
  });
});
