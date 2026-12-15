// The map's data for the screen: zones (mapZones.ts), points (poi.json), their icons (the game's own map and radar sprites,
// as Pulse draws them), gathering nodes and the zone pictures (mapPictures.ts). Imported only by the map's tabs (lazy):
// the chat at the start takes the light mapZones.ts and mapPictures.ts directly.
import gatheringJson from "../../../../data/maps/gathering.json?raw";
import gatheringLegacyJson from "../../../../data/maps/gathering_legacy.json?raw";
import gatherDropsJson from "../../../../data/maps/gather_drops.json?raw";
import poiJson from "../../../../data/maps/poi.json?raw";
import transitionsJson from "../../../../data/maps/transitions.json?raw";
import { Gathering, type NodeDrops } from "../../core/map/gathering";
import { PoiStore } from "../../core/map/poi";
import { spawnIndex } from "../../core/db/npcPoints";
import { Spawns } from "../../core/map/spawns";
import { pulseDb } from "../db/pulseDb";
import { platform } from "../platform";
import { currentServer } from "../serverChoice";
import { mapsFolder } from "./mapPictures";
import { transforms, zones } from "./mapZones";

export { transforms, zones } from "./mapZones";
export { mapsArrived, pictureUrl, useMapsEpoch } from "./mapPictures";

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
    const dir = await mapsFolder();
    return Spawns.parse(dir ? await platform.readText(`${dir}\\spawns.json`) : null);
  })().catch(() => Spawns.parse(null));
  return spawns;
}
