// «Элы» / «Асмо» / «Все» beside a name: an item, a quest, a title, a recipe, a merchant or a zone (core/db/side.ts). The
// sides are read once per window, at the first badge shown; where the database does not say, there is no badge. The
// settings switch the badges of merchants in cards ("vendor") and of the map and gathering places ("map") off, and write
// the names in full; the choice is kept in this window's storage so that the item's own window reads it too.
import { useEffect, useState, useSyncExternalStore } from "react";

import { loadSides, sideLabel, zoneSide, type Side, type SideKind, type Sides } from "../core/db/side";
import { pulseDb } from "./db/pulseDb";
import { zones } from "./map/mapZones";
import "./sideBadge.css";

export interface SidePrefs { vendors: boolean; map: boolean; full: boolean }
export type SideWhere = "vendor" | "map";

const KEY = "pulse.sidePrefs";
const TITLE: Record<Exclude<Side, "">, string> = { light: "Для элийцев", dark: "Для асмодиан", both: "Для обеих сторон" };

function stored(): SidePrefs {
  const base = { vendors: true, map: true, full: false };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return base;
  }
}

let prefs = stored();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const tell = (next: SidePrefs) => { prefs = next; listeners.forEach((l) => l()); };
window.addEventListener?.("storage", (e) => { if (e.key === KEY) tell(stored()); });

export function setSidePrefs(next: SidePrefs) {
  if (next.vendors === prefs.vendors && next.map === prefs.map && next.full === prefs.full) return;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* no storage: the choice lasts until the window closes */ }
  tell(next);
}

export const useSidePrefs = () => useSyncExternalStore(subscribe, () => prefs);

/** A zone's side by its map id; "" for a map the program does not know. */
export const sideOfZone = (mapId: string): Side => (mapId in zones ? zoneSide(mapId, zones[mapId].side) : "");

let read: Sides | null = null;
let reading: Promise<Sides | null> | null = null;

export function useSides(): Sides | null {
  const [sides, setSides] = useState(read);
  useEffect(() => {
    if (sides) return;
    let alive = true;
    reading ??= pulseDb().then(async (all) => (all ? (read = await loadSides(all, (id) => sideOfZone(id))) : null))
      .catch((error) => { console.warn("sides", error); reading = null; return null; });
    void reading.then((got) => alive && setSides(got));
    return () => { alive = false; };
  }, [sides]);
  return sides;
}

/** The badge of a known side; nothing when the settings switch this place off. */
export function SideTag({ side, where, className = "" }: { side: Side; where?: SideWhere; className?: string }) {
  const { vendors, map, full } = useSidePrefs();
  if (!side || (where === "vendor" && !vendors) || (where === "map" && !map)) return null;
  return <span className={`side-badge side-${side}${className ? ` ${className}` : ""}`} title={TITLE[side]}>{sideLabel(side, full)}</span>;
}

export function SideBadge({ kind, id, where }: { kind: SideKind; id: string | number; where?: SideWhere }) {
  const sides = useSides();
  return <SideTag side={sides?.of(kind, id) ?? ""} where={where} />;
}

export function ZoneBadge({ mapId }: { mapId: string }) {
  return <SideTag side={sideOfZone(mapId)} where="map" />;
}
