/**
 * «Что нового» after an update (docs/concepts/whats-new): the notes of every release the user skipped.
 *
 *   afterUpdate(last, current)            -> { from, to } when the version grew since the last start, else null
 *                                            (last "" = the first start after the install: nothing to tell)
 *   missedReleases(releasesJson, from, to) -> Release[] newer than `from` and not newer than `to`, the newest first;
 *                                            drafts, pre-releases and tags that are not versions (db-latest) are left out
 *   noteItems(body)                       -> the lines of a release's notes: its list, else its paragraphs; no «SHA256:» line
 *   releasesApi(repo)                     -> the GitHub address of the list of releases
 *
 * Data in, data out: the program's last version is kept by the screen (ui/WhatsNew.tsx).
 */

import { newer } from "./updater";

export interface Release { tag: string; date: string; items: string[]; page: string }

export const releasesApi = (repo: string): string => `https://api.github.com/repos/${repo}/releases?per_page=30`;

export function afterUpdate(last: string, current: string): { from: string; to: string } | null {
  return last && newer(current, last) ? { from: last, to: current } : null;
}

const VERSION = /^v?\d+(\.\d+)+$/i;
const plain = (tag: string) => tag.replace(/^v/i, "");

export function noteItems(body: string): string[] {
  const lines = String(body ?? "").split(/\r?\n/).map((line) => line.trim());
  const listed = lines.filter((line) => /^[-*•]\s+/.test(line)).map((line) => line.replace(/^[-*•]\s+/, ""));
  if (listed.length) return listed;
  return lines.filter((line) => line && !/^SHA256:/i.test(line));
}

export function missedReleases(releasesJson: string, from: string, to: string): Release[] {
  let data: unknown;
  try { data = JSON.parse(releasesJson); } catch { return []; }
  if (!Array.isArray(data)) return [];
  return data
    .filter((r) => r && !r.draft && !r.prerelease && VERSION.test(String(r.tag_name ?? "")))
    .filter((r) => newer(r.tag_name, from) && !newer(r.tag_name, to))
    .sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : newer(b.tag_name, a.tag_name) ? 1 : 0))
    .map((r) => ({
      tag: plain(r.tag_name),
      date: String(r.published_at ?? "").slice(0, 10).split("-").reverse().join("."),
      items: noteItems(r.body),
      page: String(r.html_url ?? ""),
    }));
}
