// The map pictures (44 MB): read from data/maps next to the program, not built into it; the plain browser (the dev page)
// takes them from the dev server. Light on purpose: the maps button and the settings use it at the start.
import { useSyncExternalStore } from "react";

import { platform } from "../platform";

// the dev page only: the pictures come from the dev server (this list is dropped from the program's build)
const devPictures = import.meta.env.DEV
  ? import.meta.glob(["../../../../data/maps/client/*.jpg", "../../../../data/maps/world/*.{png,jpg}", "../../../../data/maps/world/site/*.png"], { query: "?url", import: "default" }) as Record<string, () => Promise<string>>
  : {};

const pictures = new Map<string, Promise<string | null>>();
let mapsDir: Promise<string | null> | null = null;

/** The folder of the map files on this computer (asked once), or null. */
export function mapsFolder(): Promise<string | null> {
  if (platform === null) return Promise.resolve(null);
  mapsDir ??= platform.mapsDir().catch(() => null);
  return mapsDir;
}

// The map pack comes after the start on a new install or when a map changes (ui/MapsButton.tsx): once it is in place,
// the screens that showed no picture read again. `useMapsEpoch` changes then; their effects list it.
let epoch = 0;
const watchers = new Set<() => void>();
export function mapsArrived(): void {
  mapsDir = null;
  // the old pictures' memory goes back once the screens have read the new ones (they read again on the epoch below)
  const old = [...pictures.values()];
  setTimeout(() => old.forEach((url) => url.then((got) => { if (got?.startsWith("blob:")) URL.revokeObjectURL(got); })), 5000);
  pictures.clear();
  epoch++;
  watchers.forEach((watch) => watch());
}
export function useMapsEpoch(): number {
  return useSyncExternalStore((watch) => { watchers.add(watch); return () => { watchers.delete(watch); }; }, () => epoch);
}

async function readPicture(file: string): Promise<string | null> {
  if (platform === null) {
    const load = devPictures[`../../../../data/maps/${file}`];
    return load ? await load() : null;
  }
  const dir = await mapsFolder();
  if (!dir) return null;
  const path = `${dir}\\${file.replace(/\//g, "\\")}`;
  const size = await platform.fileSize(path);
  const bytes = await platform.readRange(path, 0, size);
  return URL.createObjectURL(new Blob([bytes.slice()], { type: file.endsWith(".png") ? "image/png" : "image/jpeg" }));
}

/** The URL of a map picture (read once): a zone's («client/df1.jpg») or the world map's («world/region_dark.jpg»); null when it is not there. */
export function pictureUrl(file: string): Promise<string | null> {
  let url = pictures.get(file);
  if (!url) {
    url = readPicture(file).catch(() => null);
    pictures.set(file, url);
    url.then((got) => { if (got === null) pictures.delete(file); }); // missing now: try again next time
  }
  return url;
}
