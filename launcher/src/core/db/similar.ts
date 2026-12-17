/**
 * «Похожие» of an item card in «База данных»: items of the same type and category within five levels of it, one per name.
 *
 *   similarItems(all, id, limit = 5) -> SectionRow[]   the closest level first, then the name; the item itself left out
 */

import type { All } from "./npcPoints";
import type { SectionRow } from "./sections";

export async function similarItems(all: All, id: number, limit = 5): Promise<SectionRow[]> {
  const [me] = await all("SELECT kind, category, level FROM item WHERE id = ?", [id]);
  if (!me || !me.kind || me.level == null) return [];
  const rows = await all(
    // one row per name: the two sides' copies of an item are one for the reader
    "SELECT min(id) AS id, name, kind, level, grade, icon FROM item WHERE kind = ? AND category IS ? AND id <> ? AND level BETWEEN ? AND ? AND name <> '' "
    + "AND name <> (SELECT name FROM item WHERE id = ?) GROUP BY name ORDER BY abs(level - ?), name LIMIT ?",
    [me.kind, me.category, id, Number(me.level) - 5, Number(me.level) + 5, id, Number(me.level), limit]);
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), kind: String(r.kind ?? ""), level: r.level == null ? null : Number(r.level),
    grade: String(r.grade ?? ""), icon: String(r.icon ?? "") }));
}
