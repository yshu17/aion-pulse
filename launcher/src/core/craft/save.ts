/**
 * What the craft calculator keeps between launches, as JSON text (the screen puts it in localStorage, one record a server and a side).
 *
 *   readSaved(text, known, first) -> Saved    missing or broken parts are the defaults; a thing `known` denies is dropped;
 *                                             with nothing left the list is the one thing `first`
 *   writeSaved(saved) -> text
 */

import { START_OPTS, type Opts, type Way } from "./engine";

/** A thing in «Что делаю»: `qty` pieces wanted; `off`: «Не считать»; `crits`: the crafts that came out lucky. */
export interface Target { id: number; qty: number; off?: boolean; crits?: number }
/** What a quantity is typed in: crafts or pieces. */
export type Unit = "craft" | "item";
/** `rest`: the usual pieces are sold too, not the lucky ones only. */
export interface Saved { o: Opts; fee: number; sale: Record<number, number>; learned: Record<number, boolean>; list: Target[]; id: number; unit: Unit; rest: boolean }

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const number = (x: unknown, or: number, min: number, max: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : or);
function map<T>(x: unknown, ok: (v: unknown) => v is T): Record<number, T> {
  return isRecord(x) ? Object.fromEntries(Object.entries(x).filter(([k, v]) => /^\d+$/.test(k) && ok(v))) as Record<number, T> : {};
}
const isPrice = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isWay = (v: unknown): v is Way => v === "craft" || v === "buy" || v === "gather";
const isFlag = (v: unknown): v is boolean => typeof v === "boolean";

export function readSaved(text: string | null, known: (id: number) => boolean, first: number): Saved {
  let raw: unknown = null;
  try { raw = JSON.parse(text ?? "null"); } catch { /* broken text: the defaults */ }
  const r = isRecord(raw) ? raw : {}, o = isRecord(r.o) ? r.o : {};
  const list = (Array.isArray(r.list) ? r.list : []).filter((x): x is Target => isRecord(x) && typeof x.id === "number" && known(x.id))
    .map((x) => ({ id: x.id, qty: number(x.qty, 1, 1, 9999), ...(x.off === true ? { off: true } : {}), ...(typeof x.crits === "number" && x.crits > 0 ? { crits: number(x.crits, 0, 0, 9999) } : {}) }));
  const kept = list.length ? list : [{ id: first, qty: 1 }];
  return {
    o: { base: o.base === "self" ? "self" : START_OPTS.base, way: map(o.way, isWay), have: map(o.have, isPrice), price: map(o.price, isPrice), crit: number(o.crit, START_OPTS.crit, 0, 100), pick: map(o.pick, isPrice) },
    fee: number(r.fee, 2, 0, 99), sale: map(r.sale, isPrice), learned: map(r.learned, isFlag), list: kept,
    unit: r.unit === "item" ? "item" : "craft", rest: r.rest !== false,
    id: typeof r.id === "number" && known(r.id) ? r.id : kept[0].id,
  };
}

export const writeSaved = (saved: Saved): string => JSON.stringify(saved);
