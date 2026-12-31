// Small shared pieces of the craft calculator: pictures, names, money, number fields, switches, the item search, links.
// A click on anything with data-db (an item) or data-map (a merchant, a gathering place) is handled once, in CraftTab.tsx.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { kinah, readKinah, type Calc, type Opts } from "../../core/craft/engine";
import type { Target, Unit } from "../../core/craft/save";
import type { CraftData, CraftItem, CraftSide, Speed } from "../../core/db/craft";
import kinahPic from "../../assets/kinah.png";
import { Glide } from "../fx";
import { Icon } from "../Icon";

export type View = "easy" | "craft" | "gain";
/** A zone where a thing is gathered: the node, its skill level, what the map needs to show it. */
export interface Spot { node: string; lvl: number; map_id: string; layer: number | null; nodes: string[]; at: [number, number] }

export interface CraftState {
  data: CraftData; c: Calc; o: Opts; set(p: Partial<Opts>): void;
  side: CraftSide; setSide(side: CraftSide): void;
  fee: number; setFee(n: number): void;
  sale: Record<number, number>; setSale(id: number, n: number | null): void;
  learned: Record<number, boolean>; learn(ids: number[], on: boolean): void;
  speeds: Map<number, Partial<Record<Speed, number>>>;
  item(id: number): CraftItem; spots(id: number): Spot[]; zone(mapId: string): string; find(text: string): number[];
  view: View; go(v: View): void; help(): void;
  unit: Unit; setUnit(u: Unit): void; rest: boolean; setRest(on: boolean): void; clearPrices(): void;
  id: number; pick(id: number): void; open(id: number): void;
  list: Target[]; setList(f: (l: Target[]) => Target[]): void;
}
export const CraftContext = createContext<CraftState | null>(null);
export const useCraft = (): CraftState => useContext(CraftContext)!;

// the same short names as «База данных → Рецепты» (core/db/sections.ts)
export const PROF: Record<string, string> = { weaponsmith: "Оружейка", armorsmith: "Кузнец", tailoring: "Портняжка", handiwork: "Ювелирка", alchemy: "Алхимия", cooking: "Кулинария", convert: "Обработка" };
export const SPEEDS: Record<Speed, [string, string]> = { run: ["Бег", "Скорость бега"], atk: ["Атака", "Скорость атаки"], cast: ["Магия", "Скорость магии"] };

export function Pic({ id, size = 28 }: { id: number; size?: number }) {
  const { item } = useCraft();
  return <span className="cr-pic" data-db={id} title="Открыть карточку предмета"><Icon name={item(id).icon} size={size} /></span>;
}
/** `link`: the name opens the card too (where a click on it has no other job). */
export function Name({ id, link }: { id: number; link?: boolean }) {
  const { name, grade } = useCraft().item(id);
  return <span className={`cr-name${link ? " link" : ""}`} data-db={link ? id : undefined} style={{ color: `var(--grade-${grade}, var(--text))` }} title={name}>{name}</span>;
}
export const Money = ({ n, big }: { n: number; big?: boolean }) =>
  <span className={`cr-money${big ? " big" : ""}`}><b>{kinah(n)}</b><img src={kinahPic} alt="кинар" width={big ? 20 : 15} height={big ? 20 : 15} /></span>;

/** «Бег +22%»: what a thing makes faster. */
export function Fast({ id }: { id: number }) {
  const speeds = useCraft().speeds.get(id);
  return speeds ? <>{(Object.entries(speeds) as [Speed, number][]).map(([s, n]) => <span key={s} className="cr-fast" title={SPEEDS[s][1]}>{SPEEDS[s][0]} +{n}%</span>)}</> : null;
}

/**
 * A price as players write it: «2kk», «350к». The merchant's price stands in the field and can be changed right there; an
 * unknown price is an empty field. Emptying a changed field brings the merchant's price back.
 */
export function Price({ value, shop, label, onChange, empty = "цена?" }: { empty?: string; value: number | null; shop: number | null; label: string; onChange(n: number | null): void }) {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && text.trim() !== "" && readKinah(text) === null, own = value !== null && value !== shop, now = value ?? shop;
  return <input className={`inp cr-price${bad ? " bad" : ""}${own ? " own" : ""}`} inputMode="decimal" placeholder={empty} aria-label={label} aria-invalid={bad}
    title={bad ? "Напиши число: 1500, 350к или 2кк" : own ? `${label}. Твоя цена${shop === null ? "" : `, у торговца ${kinah(shop)}`}` : shop === null ? `${label}. Цена неизвестна` : `${label}. Цена торговца`}
    value={text ?? (now === null ? "" : kinah(now))} onFocus={(e) => e.target.select()}
    onChange={(e) => { setText(e.target.value); if (!e.target.value.trim()) onChange(null); else { const n = readKinah(e.target.value); if (n !== null) onChange(n); } }} onBlur={() => setText(null)} />;
}
/** The price a part is bought at. */
export function PartPrice({ id }: { id: number }) {
  const { o, set, data, item } = useCraft();
  return <Price label={`Цена за 1: ${item(id).name}`} value={o.price[id] ?? null} shop={data.book.shop(id)}
    onChange={(n) => { const price = { ...o.price }; if (n === null) delete price[id]; else price[id] = n; set({ price }); }} />;
}
/** The price a thing is sold at. */
export function SalePrice({ id, label, empty }: { id: number; label: string; empty?: string }) {
  const { sale, setSale, data } = useCraft();
  return <Price label={label} empty={empty} value={sale[id] ?? null} shop={data.book.shop(id)} onChange={(n) => setSale(id, n)} />;
}

const digits = (text: string) => Number(text.replace(/\D/g, "")) || 0;
export function Num({ value, label, max = 9999, suffix, onChange }: { value: number; label: string; max?: number; suffix?: string; onChange(n: number): void }) {
  return <span className="cr-num"><input className="inp" inputMode="numeric" aria-label={label} value={value || ""} placeholder="0" onFocus={(e) => e.target.select()}
    onChange={(e) => onChange(Math.min(max, digits(e.target.value)))} />{suffix && <i>{suffix}</i>}</span>;
}
export function Qty({ value, onChange, min = 1, max = 9999, label = "Сколько сделать" }: { value: number; onChange(n: number): void; min?: number; max?: number; label?: string }) {
  return <span className="cr-qty"><button aria-label={`${label}: меньше`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
    <input aria-label={label} inputMode="numeric" value={value || (min ? "" : 0)} onFocus={(e) => e.target.select()} onBlur={() => { if (value < min) onChange(min); }} onChange={(e) => onChange(Math.min(max, digits(e.target.value)))} />
    <button aria-label={`${label}: больше`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button></span>;
}
export function Seg<T extends string>({ group, value, options, onChange, small }: { group: string; value: T; options: [T, string, string?][]; onChange(v: T): void; small?: boolean }) {
  return <span className={`segmented cr-seg${small ? " small" : ""}`} role="group">{options.map(([id, label, tip]) =>
    <button key={id} title={tip} aria-pressed={value === id} className={value === id ? "on" : ""} onClick={() => onChange(id)}>{value === id && <Glide group={`craft-${group}`} />}<span>{label}</span></button>)}</span>;
}
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="cr-field"><span>{label}</span>{children}</label>;

/** Finds a recipe: arrows and Enter, or the mouse. */
export function Search({ onPick, placeholder }: { onPick(id: number): void; placeholder: string }) {
  const { data, find } = useCraft();
  const [text, setText] = useState(""), [open, setOpen] = useState(false), [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const found = useMemo(() => (text.trim() ? find(text) : data.start).slice(0, 40), [text, find, data]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as globalThis.Node)) setOpen(false); };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => { box.current?.querySelector(".cr-found .at")?.scrollIntoView({ block: "nearest" }); }, [at]);
  const pick = (id: number) => { onPick(id); setText(""); setOpen(false); };
  return <div className="cr-search" ref={box}>
    <input className="field" role="combobox" aria-expanded={open} aria-controls="craft-found" aria-label={placeholder} placeholder={placeholder} value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true); }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setAt((i) => Math.min(found.length - 1, i + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
        else if (e.key === "Enter" && open && found[at]) pick(found[at]);
        else if (e.key === "Escape") setOpen(false);
      }} />
    {open && <ul className="cr-found" id="craft-found" role="listbox">{found.map((id, i) => { const r = data.book.recipes.get(id)![0];
      return <li key={id} role="option" aria-selected={i === at} className={i === at ? "at" : ""} onPointerMove={() => setAt(i)} onClick={() => pick(id)}><Pic id={id} /><Name id={id} /><Fast id={id} /><small>{PROF[r.prof] ?? r.prof} {r.prof !== "convert" && r.lvl}</small></li>; })}
      {!found.length && <li className="none">Такого рецепта нет. Проверь название или введи только часть слова.</li>}</ul>}
  </div>;
}

/** A merchant as a link to where they stand; a click opens «Карта». */
export function NpcLink({ id }: { id: string }) {
  const { data, zone } = useCraft(), npc = data.npcs.get(id)!;
  return <button type="button" className="cr-link" data-map={`npc:${id}`} title="Показать на карте">{npc.name} · {zone(npc.map_id)}</button>;
}
/** Where a material is taken: the cheapest merchant on the map and the richest gathering place, each a link; `gather`: the place only. */
export function From({ id, gather }: { id: number; gather?: boolean }) {
  const { data, spots, zone } = useCraft();
  const sold = gather ? undefined : data.sellers.get(id)?.[0], spot = spots(id)[0];
  if (!sold && !spot) return <>у игроков или с монстров</>;
  return <>{sold && <NpcLink id={sold} />}{sold && spot && " или "}{spot && <button type="button" className="cr-link" data-map={`spot:${id}:0`} title={`Где собирать: ${spot.node}`}>сбор · {zone(spot.map_id)}</button>}</>;
}
