/**
 * Weapon fusion («Совмещение двуручного оружия»): a lower weapon goes under a two-hander and is used up. Pure.
 * The rules come from six fusions the user made in the game (10.12.2026):
 *
 *   canFuse(main, lower)  -> both two-handers of one kind (spear with spear …), the lower one not above the main one's level
 *   fusionGain(lower)     -> { damage: ⌊(min + max) / 20⌋, magicalskillboost?: ⌊magic power / 10⌋ }: a tenth of its mean attack
 *                            and of its magic power, from its own numbers (its enchant does not count)
 *   fusionAdds(lower)     -> the same numbers to show as «(+N)» beside the main weapon's card lines (ItemCard's StoneUi)
 *
 * Every bonus line and every manastone of the lower weapon counts in full (calcStats, Equipped.fused); its own accuracy,
 * parry, crit, speed and its enchant do not. The divine stone stays the main weapon's only.
 */

import { isTwoHanded, type GearItem } from "./engine";
import type { BonusAdd } from "./stones";

export function canFuse(main: Pick<GearItem, "id" | "grp" | "level">, lower: Pick<GearItem, "id" | "grp" | "level">): boolean {
  return isTwoHanded(main) && lower.grp === main.grp && lower.level <= main.level && lower.id !== main.id;
}

export function fusionGain(lower: Pick<GearItem, "basic">): { damage: number; magicalskillboost?: number } {
  const damage = Math.floor(((lower.basic.mindamage ?? 0) + (lower.basic.maxdamage ?? 0)) / 20);
  const boost = lower.basic.magicalskillboost;
  return boost === undefined ? { damage } : { damage, magicalskillboost: Math.floor(boost / 10) };
}

export function fusionAdds(lower: Pick<GearItem, "basic">): BonusAdd[] {
  const gain = fusionGain(lower);
  const out: BonusAdd[] = [{ group: "fusion", labels: ["Атака"], any: true, value: gain.damage }];
  if (gain.magicalskillboost) out.push({ group: "fusion", labels: ["Сила магии"], any: true, value: gain.magicalskillboost });
  return out;
}
