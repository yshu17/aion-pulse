/**
 * The quests linked with an NPC or an item, for the «Связан с заданием» tab of their cards. Reading only.
 *
 *   npcQuests(all, npcId) -> NpcQuest[]     the quests that need the NPC in any way, by level
 *     tags   gives (quest.giver), takes (quest.ender, when another NPC gives it), loot (a quest item comes from it),
 *            kill, buy (quest.steps: every NPC of a step), step (only named by a step of the guide)
 *     takes  `giver` names the NPC that gives it («» when not known)
 *   itemQuests(all, itemId) -> NpcQuest[]   need (a step wants the item; `need` = how many, 0 when not known),
 *                                           reward (the quest gives it; `choice`: only as one of the rewards to pick)
 *     zone     the part after «|» of the quest's category («quest | Арэшурат»), «» without one
 *     mark     the map's quest mark of the category (questRewards.questMark)
 *     rewards  experience, kinah, abyss points (above zero, with their pictures), then the items given for sure
 *   filterNpcQuests(list, "all" | tag, query) -> NpcQuest[]   by the tag and a part of the name («ё» as «е»)
 */
import type { All } from "./npcPoints";
import { questMark, REWARD_ICON, REWARD_NAME, rewardKind, type QuestMark, type RewardKind } from "./questRewards";

export interface QuestReward { kind: RewardKind | "item"; amount: number; icon: string; name: string }
export type QuestTag = "gives" | "takes" | "loot" | "kill" | "buy" | "step" | "need" | "reward";
export interface NpcQuest {
  id: string; name: string; level: number; zone: string; repeat: boolean; tags: QuestTag[]; need: number; choice: boolean; giver: string;
  mark: QuestMark; rewards: QuestReward[];
}
export type QuestRole = "all" | QuestTag;

type Step = { do?: string; item?: number | null; count?: number | null; from?: [string, string][]; npcs?: string[] };
type Reward = { type: string; group?: string; item?: string | null; amount?: number };

const QUESTS = "SELECT q.id, q.name, q.min_level, q.category, q.repeatable, q.giver, q.ender, q.rewards, q.steps, "
  + "(SELECT name FROM npc WHERE id = q.giver) AS giver_name FROM quest q WHERE ";

const json = <T>(value: unknown): T[] => (value ? JSON.parse(String(value)) : []) as T[];

/** The quests whose guide links the NPC or the item; an older database has no guide table. */
async function guideQuests(all: All, kind: "npcs" | "items", id: number): Promise<number[]> {
  const rows = await all(
    "SELECT g.quest_id FROM quest_guide g WHERE g.steps LIKE ? AND EXISTS (SELECT 1 FROM json_each(g.steps) s, json_each(s.value, '$.links') l "
      + "WHERE json_extract(l.value, '$.kind') = ? AND json_extract(l.value, '$.id') = ?)",
    [`%${id}%`, kind, id],
  ).catch(() => []);
  return rows.map((r) => Number(r.quest_id));
}

/** The rows as list lines, with the tags `tagsOf` finds; a quest without a tag is left out. */
async function lines(all: All, rows: Record<string, any>[], tagsOf: (row: Record<string, any>) => { tags: QuestTag[]; need?: number; choice?: boolean }): Promise<NpcQuest[]> {
  const lists = rows.map((r) => json<Reward>(r.rewards));
  const sure = (x: Reward) => x.item && !String(x.group ?? "").startsWith("selectable");
  const itemIds = [...new Set(lists.flat().filter(sure).map((x) => Number(x.item)))];
  const items = itemIds.length ? await all("SELECT id, name, icon FROM item WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(itemIds)]) : [];
  const ORDER: Record<string, number> = { exp: 0, gold: 1, ap: 2 };
  const rewardsOf = (list: Reward[]): QuestReward[] => {
    const money = list.flatMap((x) => {
      const kind = rewardKind(x.type);
      return kind && Number(x.amount) > 0 ? [{ kind, amount: Number(x.amount), icon: REWARD_ICON[kind], name: REWARD_NAME[kind] }] : [];
    }).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    const things = list.filter(sure).map((x) => {
      const row = items.find((i) => Number(i.id) === Number(x.item));
      return { kind: "item" as const, amount: Number(x.amount ?? 1), icon: String(row?.icon ?? ""), name: String(row?.name ?? `ID ${x.item}`) };
    });
    return [...money, ...things];
  };
  return rows.flatMap((r, i) => {
    const { tags, need = 0, choice = false } = tagsOf(r);
    if (!tags.length) return [];
    const category = String(r.category ?? "");
    return [{
      id: String(r.id), name: String(r.name), level: Number(r.min_level ?? 0),
      zone: category.includes("|") ? category.slice(category.indexOf("|") + 1).trim() : "",
      repeat: Boolean(r.repeatable), tags, need, choice, giver: tags.includes("takes") ? String(r.giver_name ?? "") : "",
      mark: questMark(category), rewards: rewardsOf(lists[i]),
    }];
  });
}

export async function npcQuests(all: All, npcId: string): Promise<NpcQuest[]> {
  const guided = new Set(await guideQuests(all, "npcs", Number(npcId)));
  const rows = await all(
    QUESTS + "q.giver = ? OR q.ender = ? OR q.id IN (SELECT value FROM json_each(?)) OR q.steps LIKE ? ORDER BY q.min_level, q.id",
    [npcId, npcId, JSON.stringify([...guided]), `%"${npcId}"%`],
  );
  return lines(all, rows, (r) => {
    const tags: QuestTag[] = [];
    if (String(r.giver ?? "") === npcId) tags.push("gives");
    else if (String(r.ender ?? "") === npcId) tags.push("takes");
    // `npcs` holds every NPC of a step; a database built before it has only the named ones of `from`
    const done = json<Step>(r.steps).filter((s) => s.npcs?.includes(npcId) || s.from?.some(([id]) => id === npcId)).map((s) => s.do);
    if (done.some((d) => d === "loot" || d === "drop" || d === "gather")) tags.push("loot");
    if (done.includes("kill")) tags.push("kill");
    if (done.includes("buy")) tags.push("buy");
    if (guided.has(Number(r.id)) && !tags.length) tags.push("step");
    return { tags };
  });
}

export async function itemQuests(all: All, itemId: number): Promise<NpcQuest[]> {
  const rows = await all(QUESTS + "q.steps LIKE ? OR q.rewards LIKE ? ORDER BY q.min_level, q.id", [`%${itemId}%`, `%${itemId}%`]);
  return lines(all, rows, (r) => {
    const tags: QuestTag[] = [];
    const wanted = json<Step>(r.steps).filter((s) => Number(s.item) === itemId);
    if (wanted.length) tags.push("need");
    const given = json<Reward>(r.rewards).filter((x) => Number(x.item) === itemId);
    if (given.length) tags.push("reward");
    return { tags, choice: given.length > 0 && given.every((x) => String(x.group ?? "").startsWith("selectable")), need: Math.max(0, ...wanted.map((s) => Number(s.count ?? 0))) };
  });
}

const fold = (t: string) => t.toLowerCase().split("ё").join("е");

export function filterNpcQuests(list: NpcQuest[], role: QuestRole, query: string): NpcQuest[] {
  const q = fold(query.trim());
  return list.filter((x) => (role === "all" || x.tags.includes(role)) && (!q || fold(x.name).includes(q)));
}
