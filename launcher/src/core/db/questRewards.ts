/**
 * A quest's rewards as the game shows them (docs/concepts/quest-card/quest-card.html): experience, kinah and abyss points
 * with the game's own pictures, the amount short in the corner of a small picture. Pure, no reading.
 *
 *   rewardKind(type)  -> "exp" | "gold" | "ap" | null    the money kind of a reward row (null: an item)
 *   REWARD_ICON[kind] -> the picture in data/icons      (from the Legacy client's items.pak)
 *   shortAmount(n)    -> "200", "4.3k", "40k", "1.3m"
 *   questMark(category) -> "gold" | "blue" | "darkblue" | "pink"   the map's quest mark of the category
 */
export type RewardKind = "exp" | "gold" | "ap";
export type QuestMark = "gold" | "blue" | "darkblue" | "pink";

export const REWARD_ICON: Record<RewardKind, string> = { exp: "icon_quest_xp_reward", gold: "icon_item_qina01", ap: "icon_quest_ap01" };
export const REWARD_NAME: Record<RewardKind, string> = { exp: "Опыт", gold: "Кинары", ap: "Очки Бездны" };

export function rewardKind(type: string): RewardKind | null {
  if (type === "exp") return "exp";
  if (type === "gold") return "gold";
  return type === "abyss" || type === "abyss_point" ? "ap" : null;
}

const oneDecimal = (v: number) => v.toFixed(1).replace(/\.0$/, "");

export function shortAmount(n: number): string {
  if (n >= 1e6) return `${oneDecimal(n / 1e6)}m`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  if (n >= 1e3) return `${oneDecimal(n / 1e3)}k`;
  return String(n);
}

export function questMark(category: string | null | undefined): QuestMark {
  const kind = String(category ?? "").split("|")[0].trim();
  if (kind === "mission") return "gold";
  if (kind === "significant" || kind === "important") return "darkblue";
  return kind === "event" ? "pink" : "blue";
}
