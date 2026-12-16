/**
 * How often an NPC drops an item: data/drops/drop_chances.json (tools/build_emulator_data.py, an open Aion Lightning 2.x
 * emulator, not official). The list is packed apart and read when a card first asks for it.
 *
 *   chanceIndex(data)          -> (npcId, itemId) => percent | null    data: {npc id: [item, percent, ...]}
 *   dropChanceData()           -> Promise of the packed list itself
 *   dropChances()              -> Promise of that function over the packed list
 *   chanceTier(percent)        -> "hi" (from 10 %) | "mid" (from 1 %) | "lo"
 *   chanceWidth(percent, top)  -> the bar, 3..100: the square root of the share, so the small ones are seen;
 *                                the full bar is at least 10 %, so a list of rare things does not look frequent
 *   chanceText(percents)       -> «34,7 %», «0,92–3,7 %», "" for none
 */
export type ChanceData = Record<string, number[]>;
export type ChanceOf = (npcId: string | number, itemId: string | number) => number | null;

export function chanceIndex(data: ChanceData): ChanceOf {
  const read = new Map<string, Map<number, number>>();
  return (npcId, itemId) => {
    const npc = String(npcId);
    let own = read.get(npc);
    if (!own) {
      const flat = data[npc] ?? [];
      own = new Map();
      for (let i = 0; i + 1 < flat.length; i += 2) own.set(flat[i], flat[i + 1]);
      read.set(npc, own);
    }
    return own.get(Number(itemId)) ?? null;
  };
}

let raw: Promise<ChanceData> | null = null;
/** The packed list as it is ({npc id: [item, percent, ...]}), read once. */
export const dropChanceData = (): Promise<ChanceData> =>
  (raw ??= import("../../../../data/drops/drop_chances.json?raw").then((m) => JSON.parse(m.default) as ChanceData));
let packed: Promise<ChanceOf> | null = null;
export const dropChances = (): Promise<ChanceOf> => (packed ??= dropChanceData().then(chanceIndex));

export const chanceTier = (percent: number): "hi" | "mid" | "lo" => (percent >= 10 ? "hi" : percent >= 1 ? "mid" : "lo");

export const chanceWidth = (percent: number, top: number): number => Math.max(3, Math.min(100, Math.sqrt(percent / Math.max(top, 10)) * 100));

const number = (v: number) => v.toLocaleString("ru-RU", { maximumFractionDigits: v < 1 ? 2 : 1 });
export function chanceText(percents: number[]): string {
  if (!percents.length) return "";
  const low = number(Math.min(...percents));
  const high = number(Math.max(...percents));
  return low === high ? `${high} %` : `${low}–${high} %`;
}
