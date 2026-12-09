/**
 * The base schedule of the chosen server (docs/concepts/first-run): Aion Empire's grid is data/schedule.json, Aion Legacy's
 * data/schedule_legacy.json. Legacy never gets Empire's grid: without its own file it has no base events, only the
 * user's own. Pure: the caller passes the texts of the files.
 *
 *   scheduleOf(server, empireText, legacyText?) -> the text of the grid to read
 */
import type { Server } from "../settings/server";

/** A grid without events or resets (a server whose schedule is not known yet). */
export const NO_BASE_SCHEDULE = JSON.stringify({ version: 1, events: [], resets: [], arena_daily: [], commands: [] });

export function scheduleOf(server: Server, empireText: string, legacyText: string | undefined): string {
  if (server === "legacy") return legacyText ?? NO_BASE_SCHEDULE;
  return empireText;
}
