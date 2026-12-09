import { describe, expect, it } from "vitest";

import { questMark, REWARD_ICON, rewardKind, shortAmount } from "./questRewards";

describe("quest rewards", () => {
  it("writes an amount short, as the game's reward window: 200, 4.3k, 40k, 1.3m", () => {
    expect([200, 4300, 22230, 33500, 39850, 1330100, 2000000].map(shortAmount)).toEqual(["200", "4.3k", "22k", "34k", "40k", "1.3m", "2m"]);
  });

  it("knows experience, kinah and abyss points and gives each its picture from the game", () => {
    expect(["exp", "gold", "abyss", "abyss_point", "item"].map(rewardKind)).toEqual(["exp", "gold", "ap", "ap", null]);
    expect(REWARD_ICON).toEqual({ exp: "icon_quest_xp_reward", gold: "icon_item_qina01", ap: "icon_quest_ap01" });
  });

  it("marks a quest by its category as the map does: mission gold, important dark blue, event pink, the rest blue", () => {
    expect(["mission | Фоэта", "significant | Х", "important", "event | Х", "quest | Х", "task", ""].map(questMark))
      .toEqual(["gold", "darkblue", "darkblue", "pink", "blue", "blue", "blue"]);
  });
});
