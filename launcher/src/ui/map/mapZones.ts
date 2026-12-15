// The zones of the map (data/maps/maps.json + labels.tsv, about 85 KB): light enough for the chat at the start, which only
// asks whether a place of a message is on a known zone. The rest of the map's data (mapData.ts) comes with the map's tabs.
import labelsText from "../../../../data/maps/labels.tsv?raw";
import mapsJson from "../../../../data/maps/maps.json?raw";
import { parseZones, toImage, Zone } from "../../core/map/zones";
import { zoneShown } from "../../core/settings/server";
import { mapNames } from "../data";
import { currentServer } from "../serverChoice";

// the zones of this window's server (Legacy has no Sarpan or Tiamaranta)
export const zones: Record<string, Zone> = Object.fromEntries(Object.entries(parseZones(mapsJson, labelsText, mapNames, () => true))
  .filter(([id]) => zoneShown(currentServer, id)));
/** Game coordinates to the pixels of each zone's picture. */
export const transforms: Record<string, (gx: number, gy: number) => [number, number]> =
  Object.fromEntries(Object.entries(zones).map(([id, zone]) => [id, (gx: number, gy: number) => toImage(zone, gx, gy)]));
