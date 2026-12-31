import { describe, expect, it } from "vitest";

import { DRIFT_TOP, Snow } from "./snow";

/** The same «random» numbers every run. */
const dice = () => { let x = 7; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
const total = (s: Snow) => s.drift.reduce((a, b) => a + b, 0);
const run = (s: Snow, seconds: number, hz = 60) => { for (let i = 0; i < seconds * hz; i++) s.step(1 / hz); };
const heaped = () => { const s = new Snow(dice()); s.resize(1200, 700); s.drift.fill(14); return s; };

describe("the snow", () => {
  it("falls, gathers at the bottom and never grows over its top", () => {
    const s = new Snow(dice());
    s.resize(1200, 700);
    s.amount = 70;
    expect(total(s)).toBe(0);
    run(s, 60);
    const minute = total(s);
    expect(minute).toBeGreaterThan(0);
    run(s, 540);
    expect(total(s)).toBeGreaterThan(minute * 3);
    expect(Math.max(...s.drift)).toBeLessThanOrEqual(DRIFT_TOP);
    expect(s.flakes.length).toBeLessThanOrEqual(70);
  });
  it("is blown away by the pointer near it, and only there", () => {
    const s = heaped();
    for (let i = 0; i < 20; i++) s.sweep(300 + i * 5, 690, 300, 0);
    expect(s.drift[Math.round(350 / s.column)]).toBeLessThan(2);
    expect(s.drift[Math.round(900 / s.column)]).toBe(14);
    expect(s.puffs.length).toBeGreaterThan(10);
  });
  it("does not notice the pointer high above", () => {
    const s = heaped(), was = total(s);
    s.sweep(300, 300, 900, 0);
    expect(total(s)).toBe(was);
  });
  it("is thrown off by a sharp move of the window and lies still in a slow one, at any rate of the screen", () => {
    const drag = (hz: number, speed: number) => {
      const s = heaped(), was = total(s);
      for (let i = 0; i < hz * .6; i++) { s.moved((i < hz * .3 ? 1 : -1) * speed / hz, 0); s.step(1 / hz); }
      return total(s) / was;
    };
    for (const hz of [60, 240]) { expect(drag(hz, 1000)).toBeLessThan(.3); expect(drag(hz, 60)).toBeGreaterThan(.98); }
  });
  it("does not take the time the window stood still for a jerk", () => {
    const s = heaped(), was = total(s);
    s.moved(20, 0);
    s.step(.05, .4); // the frames came rarely: 20 px in 0.4 s is slow
    expect(total(s)).toBeGreaterThan(was * .98);
  });
  it("is lively while something flies and calm again soon", () => {
    const s = heaped();
    run(s, 1);
    expect(s.lively).toBe(false);
    s.sweep(300, 690, 600, 0);
    expect(s.lively).toBe(true);
    run(s, 4);
    expect(s.lively).toBe(false);
  });
  it("keeps the drift when the window changes its size", () => {
    const s = heaped();
    s.resize(1600, 900);
    expect([s.drift[10], s.drift[s.drift.length - 1]]).toEqual([14, 0]);
  });
});
