import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { calcStats, display, passiveSkills, type Equipped, type GearItem, type Stone } from "./engine";
import { canFuse, fusionAdds, fusionGain } from "./fusion";

const DATA = join(__dirname, "..", "..", "..", "..", "data", "gear", "eu20");
const classStats = JSON.parse(readFileSync(join(DATA, "class_stats.json"), "utf8")).classes;
const passives = JSON.parse(readFileSync(join(DATA, "passive_skills.json"), "utf8"));

const weapon = (grp: string, level: number, basic: Record<string, number>, bonus: GearItem["bonus"] = []): GearItem =>
  ({ id: level * 1000 + basic.mindamage, name: grp, icon: "", grade: "unique", level, slot: "main", grp, classes: ["fighter"], basic, bonus,
    stones: 6, stonesBonus: 0, enchant: true, setId: null });

describe("weapon fusion: the lower weapon under a two-hander", () => {
  it("adds a tenth of the lower weapon's mean attack, rounded down, as the game showed in five fusions", () => {
    // the user's screenshots, 10.12.2026: Копьё/Лук грабителя, Копьё акана-ординарца, Орб грабителя
    expect(fusionGain(weapon("polearm", 23, { mindamage: 98, maxdamage: 182 })).damage).toBe(14);
    expect(fusionGain(weapon("bow", 23, { mindamage: 91, maxdamage: 125 })).damage).toBe(10);
    expect(fusionGain(weapon("polearm", 50, { mindamage: 235, maxdamage: 437 })).damage).toBe(33);
    expect(fusionGain(weapon("orb", 23, { mindamage: 99, maxdamage: 121, magicalskillboost: 340 }))).toEqual({ damage: 11, magicalskillboost: 34 });
  });

  it("takes only a two-hander of the same kind and of the main weapon's level or lower", () => {
    const main = weapon("polearm", 28, { mindamage: 114, maxdamage: 212 });
    expect(canFuse(main, weapon("polearm", 23, { mindamage: 98, maxdamage: 182 }))).toBe(true);
    expect(canFuse(main, weapon("polearm", 28, { mindamage: 98, maxdamage: 182 }))).toBe(true);
    expect(canFuse(main, weapon("polearm", 30, { mindamage: 98, maxdamage: 182 }))).toBe(false); // higher than the main one
    expect(canFuse(main, weapon("bow", 23, { mindamage: 91, maxdamage: 125 }))).toBe(false);     // another kind
    const sword = weapon("sword", 28, { mindamage: 100, maxdamage: 150 });
    expect(canFuse(sword, weapon("sword", 23, { mindamage: 90, maxdamage: 140 }))).toBe(false);  // one-handed
    expect(canFuse(main, { ...main })).toBe(false);                                              // not with itself
  });

  it("shows the attack it adds as «(+N)» beside the card's attack", () => {
    expect(fusionAdds(weapon("polearm", 50, { mindamage: 235, maxdamage: 437 }))).toEqual([{ group: "fusion", labels: ["Атака"], any: true, value: 33 }]);
    expect(fusionAdds(weapon("orb", 23, { mindamage: 99, maxdamage: 121, magicalskillboost: 340 })).map((a) => a.value)).toEqual([11, 34]);
  });

  it("counts the attack, every bonus and every stone of the lower weapon, not its enchant or its own accuracy", () => {
    const main = weapon("polearm", 55, { mindamage: 277, maxdamage: 515, attackdelay: 2800, hitaccuracy: 926, critical: 50 });
    const lower = weapon("polearm", 50, { mindamage: 235, maxdamage: 437, attackdelay: 2800, hitaccuracy: 754, critical: 50 },
      [["phyattack", 30, false], ["critical", 52, false], ["pvpattackratio", 100, false]]);
    const stone: Stone = { id: 1, name: "", icon: "", grade: "common", level: 50, stat: "hitaccuracy", value: 20 };
    const run = (slot: Equipped) => calcStats({ cls: "fighter", level: 55, base: classStats.fighter[54], slots: { main: slot }, sets: [],
      skills: passiveSkills("fighter", 55, passives) });
    const alone = run({ item: main, enchant: 0, stones: [] });
    const fused = run({ item: main, enchant: 0, stones: [], fused: { item: lower, stones: [stone, null] } });
    const fusedEnchanted = run({ item: main, enchant: 0, stones: [], fused: { item: lower, stones: [stone, null], enchant: 15 } as never });
    const gain = (name: string) => display(name, fused.get(name)) - display(name, alone.get(name));
    // +33 to the weapon's mean attack, times power 115 %
    expect(fused.get("r_damage")!.basic - alone.get("r_damage")!.basic).toBeCloseTo(33 * 1.15, 5);
    // the bonus +30, and the polearm mastery's 15 % of the weapon's attack takes the +33 too
    expect(fused.get("r_damage")!.bonus - alone.get("r_damage")!.bonus).toBeCloseTo(30 + 33 * 0.15, 5);
    expect(gain("r_critical")).toBe(52);
    expect(gain("r_hitaccuracy")).toBe(20); // the stone; the lower weapon's own 754 does not count
    expect(gain("pvpattackratiophysical")).toBe(10);
    expect(display("r_damage", fusedEnchanted.get("r_damage"))).toBe(display("r_damage", fused.get("r_damage")));
  });
});
