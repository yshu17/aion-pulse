/**
 * Which sections of the settings are folded: a list of their ids, kept as JSON. Pure: no files, no storage.
 *
 *   foldedOf(stored)     a stored text -> the ids (anything else: none, so every section is open)
 *   toggled(folded, id)  the list after a click on a section's title
 */
export function foldedOf(stored: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(stored ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function toggled(folded: string[], id: string): string[] {
  return folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id];
}
