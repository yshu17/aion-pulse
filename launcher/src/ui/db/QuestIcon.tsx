import type { QuestMark } from "../../core/db/questRewards";
import "./questIcon.css";

const questIcons = import.meta.glob("../../../../data/ui/quest/*.png", { query: "?url", import: "default", eager: true }) as Record<string, string>;

const MARK_FILE: Record<QuestMark, string> = { gold: "mission", blue: "normal", darkblue: "important", pink: "event" };
const MARK_NAME: Record<QuestMark, string> = { gold: "Миссия", blue: "Задание", darkblue: "Важное задание", pink: "Сезонное задание" };
export const markOf = (icon: string): QuestMark => { const m = icon.slice(6); return m in MARK_FILE ? m as QuestMark : "blue"; };

/** The quest's mark by its kind: gold mission, blue quest, dark blue important, pink seasonal (the game's map marks). */
export function QuestIcon({ mark, size, glow = false }: { mark: QuestMark; size: number; glow?: boolean }) {
  const url = questIcons[`../../../../data/ui/quest/${MARK_FILE[mark]}.png`];
  return <span className={`dbt-quest-icon${glow ? ` glow glow-${mark}` : ""}`} style={{ width: size, height: size }} aria-label={MARK_NAME[mark]}>
    {url && <img src={url} alt="" />}
  </span>;
}
