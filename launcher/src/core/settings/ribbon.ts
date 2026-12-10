/**
 * The settings ribbon (every part of the settings on one scrolling page, an icon rail beside it): data in, answer out.
 *
 *   matches(query, texts) -> true when the query is in one of the texts (case and «ё» ignored); an empty query matches all
 *   currentPart(tops, scrollTop, viewHeight, scrollHeight) -> the index of the part the rail lights, -1 without parts
 *     tops: each part's top within the ribbon, in order; the part whose top has passed the view's top (with a little
 *     slack) is current, and the last part once the ribbon is scrolled to its end (a short last part never reaches the top)
 */

const fold = (text: string) => text.toLowerCase().replace(/ё/g, "е");

export function matches(query: string, texts: string[]): boolean {
  const q = fold(query.trim());
  return q === "" || texts.some((text) => fold(text).includes(q));
}

const SLACK = 40; // px: a part counts as reached a little before its title touches the top

export function currentPart(tops: number[], scrollTop: number, viewHeight: number, scrollHeight: number): number {
  if (tops.length === 0) return -1;
  if (scrollHeight > viewHeight + 4 && scrollTop + viewHeight >= scrollHeight - 4) return tops.length - 1;
  let current = 0;
  tops.forEach((top, i) => { if (top <= scrollTop + SLACK) current = i; });
  return current;
}
