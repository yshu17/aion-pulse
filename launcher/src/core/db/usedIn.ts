/**
 * The recipes that need an item, as the card lists them: the same recipe of the Elyos and of the Asmodians is one row
 * (the game has a copy for each side), with a filter by profession and by the words of the name. Pure: recipes in, rows out.
 */
import type { Recipe } from "./game";
import { PROFESSIONS } from "./sections";
import { sideOfRace, type Side } from "./side";

export interface UsedRow { ids: string[]; name: string; profession: string; level: number | null; side: Side }

/** One row per name, profession and level, in the order of the list; the side is both when both sides have it. */
export function mergeSides(recipes: Pick<Recipe, "id" | "name" | "profession" | "level" | "race">[]): UsedRow[] {
  const rows = new Map<string, UsedRow & { light: boolean; dark: boolean }>();
  for (const recipe of recipes) {
    const key = `${recipe.name}|${recipe.profession}|${recipe.level}`;
    const row = rows.get(key) ?? { ids: [], name: recipe.name, profession: recipe.profession, level: recipe.level, side: "" as Side, light: false, dark: false };
    const side = sideOfRace(recipe.race);
    row.ids.push(recipe.id);
    row.light ||= side === "light" || side === "both";
    row.dark ||= side === "dark" || side === "both";
    rows.set(key, row);
  }
  return [...rows.values()].map(({ light, dark, ...row }) => ({ ...row, side: light && dark ? "both" : light ? "light" : dark ? "dark" : "" }));
}

const fold = (text: string) => text.toLowerCase().replace(/ё/g, "е");

/** The rows of a profession ("" every one) whose name has every word of the query. */
export function filterUsed(rows: UsedRow[], profession: string, query: string): UsedRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return rows.filter((row) => (!profession || row.profession === profession) && words.every((w) => fold(row.name).includes(w)));
}

/** How many rows each profession has, in the order of PROFESSIONS (the unknown ones after them). */
export function usedProfessions(rows: UsedRow[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.profession, (counts.get(row.profession) ?? 0) + 1);
  const order = PROFESSIONS.map(([code]) => code);
  const rank = (code: string) => (order.includes(code) ? order.indexOf(code) : order.length);
  return [...counts].sort((a, b) => rank(a[0]) - rank(b[0]));
}
