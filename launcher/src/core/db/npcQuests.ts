/**
 * The quests of an NPC for its card on the «NPC» tab (docs/TASKS_TG_2026-11-18.md, task 33). Reading only.
 *
 *   npcQuests(all, npcId) -> NpcQuest[]     the quests it gives (quest.giver) or takes back (quest.ender), by level
 *     takes  it takes the quest back and another NPC gives it; `giver` names that one («» when not known)
 *     zone   the part after «|» of the quest's category («quest | Арэшурат»), «» without one
 *     mark     the map's quest mark of the category (questRewards.questMark)
 *     rewards  experience, kinah, abyss points (above zero, with their pictures), then the items given for sure
 *   filterNpcQuests(list, "all" | "gives" | "takes", query) -> NpcQuest[]   by the role and a part of the name («ё» as «е»)
 */
import type { All } from "./npcPoints";
import { questMark, REWARD_ICON, REWARD_NAME, rewardKind, type QuestMark, type RewardKind } from "./questRewards";

export interface QuestReward { kind: RewardKind | "item"; amount: number; icon: string; name: string }
export interface NpcQuest {
  id: string; name: string; level: number; zone: string; repeat: boolean; gives: boolean; takes: boolean; giver: string;
  mark: QuestMark; rewards: QuestReward[];
}
export type QuestRole = "all" | "gives" | "takes";

export async function npcQuests(all: All, npcId: string): Promise<NpcQuest[]> {
  const rows = await all(
    "SELECT q.id, q.name, q.min_level, q.category, q.repeatable, q.giver, q.ender, q.rewards, "
      + "(SELECT name FROM npc WHERE id = q.giver) AS giver_name FROM quest q WHERE q.giver = ? OR q.ender = ? ORDER BY q.min_level, q.id",
    [npcId, npcId],
  );
  const lists = rows.map((r) => (r.rewards ? JSON.parse(String(r.rewards)) : []) as { type: string; group?: string; item?: string | null; amount?: number }[]);
  const itemIds = [...new Set(lists.flat().filter((x) => x.item && !String(x.group ?? "").startsWith("selectable")).map((x) => Number(x.item)))];
  const items = itemIds.length ? await all("SELECT id, name, icon FROM item WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(itemIds)]) : [];
  const ORDER: Record<string, number> = { exp: 0, gold: 1, ap: 2 };
  const rewardsOf = (list: (typeof lists)[number]): QuestReward[] => {
    const money = list.flatMap((x) => {
      const kind = rewardKind(x.type);
      return kind && Number(x.amount) > 0 ? [{ kind, amount: Number(x.amount), icon: REWARD_ICON[kind], name: REWARD_NAME[kind] }] : [];
    }).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    const things = list.filter((x) => x.item && !String(x.group ?? "").startsWith("selectable")).map((x) => {
      const row = items.find((i) => Number(i.id) === Number(x.item));
      return { kind: "item" as const, amount: Number(x.amount ?? 1), icon: String(row?.icon ?? ""), name: String(row?.name ?? `ID ${x.item}`) };
    });
    return [...money, ...things];
  };
  return rows.map((r, i) => {
    const gives = String(r.giver ?? "") === npcId;
    const takes = !gives && String(r.ender ?? "") === npcId;
    const category = String(r.category ?? "");
    return {
      id: String(r.id), name: String(r.name), level: Number(r.min_level ?? 0),
      zone: category.includes("|") ? category.slice(category.indexOf("|") + 1).trim() : "",
      repeat: Boolean(r.repeatable), gives, takes, giver: takes ? String(r.giver_name ?? "") : "",
      mark: questMark(category), rewards: rewardsOf(lists[i]),
    };
  });
}

const fold = (t: string) => t.toLowerCase().split("ё").join("е");

export function filterNpcQuests(list: NpcQuest[], role: QuestRole, query: string): NpcQuest[] {
  const q = fold(query.trim());
  return list.filter((x) => (role === "all" || (role === "gives" ? x.gives : x.takes)) && (!q || fold(x.name).includes(q)));
}
