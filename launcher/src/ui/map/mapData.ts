// The map's data for the screen: zones (data/maps/maps.json + labels.tsv), points (poi.json), their icons (the game's
// own map and radar sprites, as Pulse draws them) and the zone pictures. The pictures (44 MB) are read from data/maps
// next to the program, not built into it; the plain browser (the dev page) takes them from the dev server.
import { useSyncExternalStore } from "react";

import gatheringJson from "../../../../data/maps/gathering.json?raw";
import gatheringLegacyJson from "../../../../data/maps/gathering_legacy.json?raw";
import gatherDropsJson from "../../../../data/maps/gather_drops.json?raw";
import labelsText from "../../../../data/maps/labels.tsv?raw";
import mapsJson from "../../../../data/maps/maps.json?raw";
import poiJson from "../../../../data/maps/poi.json?raw";
import transitionsJson from "../../../../data/maps/transitions.json?raw";
import { Gathering, type NodeDrops } from "../../core/map/gathering";
import { PoiStore } from "../../core/map/poi";
import { spawnIndex } from "../../core/db/npcPoints";
import { Spawns } from "../../core/map/spawns";
import { pulseDb } from "../db/pulseDb";
import { parseZones, toImage, Zone } from "../../core/map/zones";
import { mapNames } from "../data";
import { platform } from "../platform";
import { zoneShown } from "../../core/settings/server";
import { currentServer } from "../serverChoice";

// the zones of this window's server (Legacy has no Sarpan or Tiamaranta)
export const zones: Record<string, Zone> = Object.fromEntries(Object.entries(parseZones(mapsJson, labelsText, mapNames, () => true))
  .filter(([id]) => zoneShown(currentServer, id)));
/** Game coordinates to the pixels of each zone's picture. */
export const transforms: Record<string, (gx: number, gy: number) => [number, number]> =
  Object.fromEntries(Object.entries(zones).map(([id, zone]) => [id, (gx: number, gy: number) => toImage(zone, gx, gy)]));
export const poi: PoiStore = PoiStore.load(poiJson).projected(transforms);

const icons = import.meta.glob("../../../../data/maps/icons/*.png", { query: "?url", import: "default", eager: true }) as Record<string, string>;

/** URL of a map icon file (poi.json types name it, e.g. «teleport.png»), or null. */
export function iconUrl(file: string | undefined): string | null {
  return file ? icons[`../../../../data/maps/icons/${file}`] ?? null : null;
}

/** Ways between zones (data/maps/transitions.json): a point of a zone and the zone it leads to, where it arrives. */
export interface Way { from: string; name: string; to: string; at?: [number, number]; entrance?: boolean }
const ways = (JSON.parse(transitionsJson) as { ways: Way[] }).ways.filter((w) => w.from in zones && w.to in zones);
/** The entrances that lead into a zone (a dungeon): for the way back out. */
export const waysInto = (mapId: string) => ways.filter((w) => w.to === mapId && w.entrance);
export const wayFrom = (mapId: string, name: string) => ways.find((w) => w.from === mapId && w.name === name) ?? null;

/** Gathering nodes (data/maps/gathering.json, from aion-map.vercel.app; on Legacy gathering_legacy.json, from the Legacy
 * client's levels) and their icons (data/maps/gathering/*.png). */
export const gathering: Gathering = Gathering.parse(currentServer === "legacy" ? gatheringLegacyJson : gatheringJson);
/** What each node gives, by the server's client. */
const clientDrops = JSON.parse(gatherDropsJson) as { empire: NodeDrops; legacy: NodeDrops };
export const gatherDrops: NodeDrops = currentServer === "legacy" ? clientDrops.legacy : clientDrops.empire;
const gatherIcons = import.meta.glob("../../../../data/maps/gathering/*.png", { query: "?url", import: "default", eager: true }) as Record<string, string>;
export const gatherIcon = (icon: string) => gatherIcons[`../../../../data/maps/gathering/${icon}.png`] ?? null;

// the spatial rifts wear the Silentera tunnel's icon (smaller, see FIXED_SIZE in core/map/view.ts), as in the filter menu
const ICON_OF: Record<string, string> = { direct_portal: "tunnel.png" };
export const typeIcon = (type: string) => iconUrl(ICON_OF[type] ?? (poi.types[type]?.icon as string | undefined) ?? undefined);
export const PLACE_ICON = iconUrl("place.png"); // the blue cross of a place from the chat, as the game's map

// the NPC and monster points (1.8 MB): read when a search first needs them, from data/maps as the pictures
const devSpawns = import.meta.env.DEV
  ? import.meta.glob("../../../../data/maps/spawns.json", { query: "?url", import: "default" }) as Record<string, () => Promise<string>>
  : {};
let spawns: Promise<Spawns> | null = null;

export function loadSpawns(): Promise<Spawns> {
  spawns ??= (async () => {
    // the one game database first (data/pulse.db): the bestiary reads the same points; spawns.json is the old way
    const db = await pulseDb();
    if (db) return Spawns.parse(JSON.stringify(await spawnIndex(db)));
    if (platform === null) {
      const load = devSpawns["../../../../data/maps/spawns.json"];
      return Spawns.parse(load ? await (await fetch(await load())).text() : null);
    }
    mapsDir ??= platform.mapsDir().catch(() => null);
    const dir = await mapsDir;
    return Spawns.parse(dir ? await platform.readText(`${dir}\\spawns.json`) : null);
  })().catch(() => Spawns.parse(null));
  return spawns;
}

// the dev page only: the pictures come from the dev server (this list is dropped from the program's build)
const devPictures = import.meta.env.DEV
  ? import.meta.glob(["../../../../data/maps/client/*.jpg", "../../../../data/maps/world/*.{png,jpg}", "../../../../data/maps/world/site/*.png"], { query: "?url", import: "default" }) as Record<string, () => Promise<string>>
  : {};

const pictures = new Map<string, Promise<string | null>>();
let mapsDir: Promise<string | null> | null = null;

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
  mapsDir ??= platform.mapsDir().catch(() => null);
  const dir = await mapsDir;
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
