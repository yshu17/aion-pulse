/**
 * The program comes without a game database (docs/concepts/first-run): the first start asks which server and downloads its
 * database; until then the map (pictures, gathering, crafting places) works, the other screens wait. Pure.
 *
 *   needsDb(tab) -> does this screen read the server's database
 *   downloadLabel(server, bytes) -> the text of the download button
 *   percentOf(done, total) -> whole percents, 0…100
 */
import { serverInfo, type Server } from "../settings/server";

const WITHOUT_DB = new Set(["Карта"]);

export const needsDb = (tab: string): boolean => !WITHOUT_DB.has(tab);

export function downloadLabel(server: Server, bytes: number): string {
  const name = serverInfo(server).name;
  return bytes > 0 ? `Загрузить ${name} (${Math.max(1, Math.round(bytes / 1048576))} МБ)` : `Загрузить ${name}`;
}

export const percentOf = (done: number, total: number): number => (total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0);
