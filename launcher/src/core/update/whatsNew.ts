/**
 * «Что нового» (docs/concepts/whats-new, docs/concepts/devblog): the notes of releases, split into the dev blog's parts.
 *
 *   afterUpdate(last, current)            -> { from, to } when the version grew since the last start, else null
 *                                            (last "" = the first start after the install: nothing to tell)
 *   missedReleases(releasesJson, from, to) -> Release[] newer than `from` and not newer than `to`, the newest first
 *   latestReleases(releasesJson, n)       -> the `n` newest Release[] (the dev blog in the settings: n = 3)
 *                                            both leave out drafts, pre-releases and tags that are not versions (db-latest)
 *   noteSections(body)                    -> { say, items, fix, small } of a release's notes (below)
 *   noteItems(body)                       -> the lines of a release's notes: its list, else its paragraphs; no «SHA256:» line
 *   releasesApi(repo)                     -> the GitHub address of the list of releases
 *
 * A release's notes, as written on GitHub:
 *
 *   Слова от автора — the lines before the first list item or heading that are not a list item
 *   - a line of «Новое»                    (list items before any heading are «Новое» too)
 *   ### Исправлено
 *   - a line of «Исправлено»
 *   ### Мелкие правки
 *   - a line of «Мелкие правки»
 *   SHA256: …                              (left out)
 *
 * Notes without headings keep working: their list is «Новое», their paragraphs too when there is no list.
 * Data in, data out: the program's last version and the saved notes are kept by the screen (ui/WhatsNew.tsx).
 */

import { newer } from "./updater";

export interface Release {
  tag: string; date: string; page: string;
  say: string; // the author's words, "" when none
  items: string[]; // «Новое»
  fix: string[]; // «Исправлено»
  small: string[]; // «Мелкие правки»
}
export type Sections = Pick<Release, "say" | "items" | "fix" | "small">;

export const releasesApi = (repo: string): string => `https://api.github.com/repos/${repo}/releases?per_page=30`;

export function afterUpdate(last: string, current: string): { from: string; to: string } | null {
  return last && newer(current, last) ? { from: last, to: current } : null;
}

const VERSION = /^v?\d+(\.\d+)+$/i;
const plain = (tag: string) => tag.replace(/^v/i, "");
const BULLET = /^[-*•]\s+/;
const HEADING = /^#{1,6}\s*(.+?)\s*#*$/;
const PART: [RegExp, keyof Omit<Sections, "say">][] = [[/^нов/i, "items"], [/^(исправ|починен)/i, "fix"], [/^(мелк|мелоч|прочее)/i, "small"]];

export function noteItems(body: string): string[] {
  const lines = String(body ?? "").split(/\r?\n/).map((line) => line.trim());
  const listed = lines.filter((line) => BULLET.test(line)).map((line) => line.replace(BULLET, ""));
  if (listed.length) return listed;
  return lines.filter((line) => line && !/^SHA256:/i.test(line));
}

export function noteSections(body: string): Sections {
  const out: Sections = { say: "", items: [], fix: [], small: [] };
  const say: string[] = [];
  let part: keyof Omit<Sections, "say"> = "items";
  let started = false; // a list item or a heading came: plain lines are no longer the author's words
  for (const raw of String(body ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^SHA256:/i.test(line)) continue;
    const head = HEADING.exec(line);
    if (head) {
      started = true;
      part = PART.find(([rx]) => rx.test(head[1]))?.[1] ?? "items";
      continue;
    }
    if (BULLET.test(line)) { started = true; out[part].push(line.replace(BULLET, "")); continue; }
    if (!started) say.push(line);
    else out[part].push(line);
  }
  if (!out.items.length && !out.fix.length && !out.small.length) return { ...out, items: say }; // notes of paragraphs only
  return { ...out, say: say.join(" ") };
}

function releases(releasesJson: string): Release[] {
  let data: unknown;
  try { data = JSON.parse(releasesJson); } catch { return []; }
  if (!Array.isArray(data)) return [];
  return data
    .filter((r) => r && !r.draft && !r.prerelease && VERSION.test(String(r.tag_name ?? "")))
    .sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : newer(b.tag_name, a.tag_name) ? 1 : 0))
    .map((r) => ({
      tag: plain(r.tag_name),
      date: String(r.published_at ?? "").slice(0, 10).split("-").reverse().join("."),
      page: String(r.html_url ?? ""),
      ...noteSections(r.body),
    }));
}

export function missedReleases(releasesJson: string, from: string, to: string): Release[] {
  return releases(releasesJson).filter((r) => newer(r.tag, from) && !newer(r.tag, to));
}

export function latestReleases(releasesJson: string, n: number): Release[] {
  return releases(releasesJson).slice(0, Math.max(0, n));
}
