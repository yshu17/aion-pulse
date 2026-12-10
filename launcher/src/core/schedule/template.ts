/**
 * The default schedule that comes with a server's game database: the author's own schedule for that server, kept in the
 * database's meta row «schedule_template» (tools/schedule_template.py) in the shape of schedule_custom.json:
 *
 *     {"added": [{"day": "fri", "start": "17:00", "end": "21:00", "name": "Рифты", "group": "Рифты", "color": "Жёлтый"}],
 *      "removed": ["sat|15:00|Potato"]}
 *
 * It changes the server's grid before the user's own changes: its removed events are gone, its added ones are server events
 * (kind = their group), so the user can hide them or put own copies over them as with any server event.
 *
 *   readTemplate(all) -> template | null     null when the database has none or it is unreadable
 *   applyTemplate(base, template) -> events  the grid with the template applied
 */

import type { All } from "../db/npcPoints";
import type { ScheduleEvent } from "./reminders";
import { eventKey, type CustomData } from "./scheduleCustom";

export async function readTemplate(all: All): Promise<CustomData | null> {
  try {
    const [row] = await all("SELECT value FROM meta WHERE key = 'schedule_template'");
    if (!row) return null;
    const value = typeof row.value === "string" ? row.value : new TextDecoder().decode(Uint8Array.from(row.value as number[]));
    const data = JSON.parse(value) as Partial<CustomData>;
    if (!Array.isArray(data.added) || !Array.isArray(data.removed)) return null;
    return { added: data.added, removed: data.removed.filter((key): key is string => typeof key === "string") };
  } catch {
    return null;
  }
}

export function applyTemplate(base: ScheduleEvent[], template: CustomData): ScheduleEvent[] {
  const added = template.added.filter((e) => e && typeof e.day === "string" && typeof e.start === "string" && typeof e.name === "string");
  const gone = new Set([...template.removed, ...added.map(eventKey)]);
  return [...base.filter((e) => !gone.has(eventKey(e))), ...added.map((e) => ({ ...e, kind: e.kind ?? e.group ?? "" }))];
}
