/**
 * The game server whose data the program shows (docs/concepts/server-switch, variant C): Aion Empire (data/pulse.db) or
 * Aion Legacy (data/pulse_legacy.db, built from the Legacy client and the pages of legacy.aiondb.ru). Pure: no files, no storage.
 *
 *   SERVERS                 the choices, in the order of the settings
 *   serverOf(value)         a stored value -> a known server (the removed hybrid is Legacy, anything else Empire)
 *   zoneShown(server, id)   whether the map lists a zone on that server (Legacy stops at level 50)
 *   gearLevels(server, level) the calculator's level cap, the character's level within it, the gear list's lowest level
 *   chatOn(server, legacyChat) whether the «Чат» tab (the chat search) works: off on Legacy unless its switch is on
 */

export type Server = "empire" | "legacy";

export interface ServerInfo {
  id: Server;
  /** The name in the settings. */
  name: string;
  /** The label next to the logo. */
  badge: string;
  /** One line under the name in the settings. */
  hint: string;
}

export const SERVERS: ServerInfo[] = [
  { id: "empire", name: "Aion Empire", badge: "Empire", hint: "полная база: дроп, точки NPC, гайды квестов" },
  { id: "legacy", name: "Aion Legacy", badge: "Legacy", hint: "клиент Legacy и база legacy.aiondb.ru: дроп, задания, до 50 уровня" },
];

export function serverOf(value: unknown): Server {
  if (value === "hybrid") return "legacy"; // the hybrid server was removed on 08.12; Legacy was its base
  return SERVERS.some((s) => s.id === value) ? (value as Server) : "empire";
}

/** The «Чат» tab and its chat search: always on Empire; on Legacy only with «Чат на Legacy» on (config `chat_legacy`). */
export function chatOn(server: Server, legacyChat: boolean): boolean {
  return server !== "legacy" || legacyChat;
}

export function serverInfo(server: Server): ServerInfo {
  return SERVERS.find((s) => s.id === server) ?? SERVERS[0];
}

// Legacy stops at level 50: the zones and dungeons above it (client_extract/legacy_tools/trim_50.py)
const ABOVE_50 = ["210050000", "220070000", "300150000", "300160000", "300170000", "300190000", "300210000", "300220000",
  "300240000", "300250000", "300260000", "300270000", "300280000", "300310000", "300460000", "300470000", "300480000",
  "600010000", "600020000", "600030000"];

const HIDDEN: Record<Server, Set<string>> = { empire: new Set(), legacy: new Set(ABOVE_50) };

export function zoneShown(server: Server, mapId: string): boolean {
  return !HIDDEN[server].has(mapId);
}

/**
 * The gear calculator's levels: Legacy stops at 50 and its list shows every level from 1 (its base is small);
 * Empire's cap is 55 and its list starts ten levels below the character.
 */
export function gearLevels(server: Server, level: number): { cap: number; level: number; from: number } {
  const cap = server === "legacy" ? 50 : 55;
  const own = Math.min(Math.max(Math.round(level) || 1, 1), cap);
  return { cap, level: own, from: server === "legacy" ? 1 : Math.max(1, own - 10) };
}
