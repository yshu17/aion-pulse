// «Калькуляторы → Крафт»: one screen, three views over the same numbers. «Просто»: what to buy and do, step by step;
// «Крафт»: the chain and the purchases of several things; «Выгода»: what is worth crafting. The counting is
// core/craft/engine.ts, the recipes, prices and merchants core/db/craft.ts; what the player typed stays in localStorage,
// one record a server and a side. Items open a small card, merchants and gathering places open «Карта».
import MiniSearch from "minisearch";
import { useCallback, useDeferredValue, useEffect, useMemo, useState, type MouseEvent } from "react";

import { calc, type Opts } from "../../core/craft/engine";
import { readSaved, writeSaved, type Saved, type Unit } from "../../core/craft/save";
import { craftData, craftSpeeds, type CraftData, type CraftSide, type Speed } from "../../core/db/craft";
import { pulseDb } from "../db/pulseDb";
import { useOpenMap, useOpenRef } from "../map/placeLink";
import { gatherDrops, gathering, zones } from "../map/mapData";
import { currentServer } from "../serverChoice";
import { sideOfZone } from "../SideBadge";
import { Easy } from "./Easy";
import { Gain } from "./Gain";
import { DbCard, Tour } from "./help";
import { CraftContext, Field, Num, Search, Seg, SPEEDS, useCraft, type CraftState, type Spot, type View } from "./kit";
import { Make } from "./Make";
import { MyPrices } from "./MyPrices";
import "./craft.css";

const KEY = "pulse.craft", QUIET = `${KEY}.quiet`, SIDE = `${KEY}.side`, VIEW = `${KEY}.view`;
const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, text: string) => { try { localStorage.setItem(key, text); } catch { /* storage closed: it lives for this run */ } };

const FIRST = "Дрениумовый двуручный меч мастера"; // the thing on the screen of someone who comes for the first time
const RICHEST = 3; // zones a gathered thing is shown in

/** A zone the side can walk into: its own and the shared ones. */
const ours = (side: CraftSide) => (mapId: string) => mapId in zones && sideOfZone(mapId) !== (side === "dark" ? "light" : "dark");

type Loaded = { data: CraftData; speeds: Map<number, Partial<Record<Speed, number>>> };

export function CraftTab() {
  const [side, setSide] = useState<CraftSide>(() => (stored(SIDE) === "light" ? "light" : "dark"));
  const [loaded, setLoaded] = useState<{ side: CraftSide } & Loaded | null>(null), [failed, setFailed] = useState<string | null>(null), [again, setAgain] = useState(0);
  useEffect(() => {
    let alive = true;
    setFailed(null);
    (async () => {
      const all = await pulseDb();
      if (!all) throw new Error("нет базы игры data/pulse.db");
      const data = await craftData(all, side, ours(side));
      if (!alive) return;
      setLoaded({ side, data, speeds: new Map() });
      const speeds = await craftSpeeds(all, data.start); // the screen does not wait for the marks «Бег +22%»
      if (alive) setLoaded({ side, data, speeds });
    })().catch((error) => { if (alive) setFailed(String(error instanceof Error ? error.message : error)); });
    return () => { alive = false; };
  }, [side, again]);
  const [quiet, setQuiet] = useState(() => stored(QUIET) === "1"), [tour, setTour] = useState(!quiet); // here, not below: another side is not a first visit
  const help = useCallback(() => setTour(true), []);
  const choose = useCallback((next: CraftSide) => { store(SIDE, next); setSide(next); }, []);
  if (failed) return <main className="cr"><p className="cr-empty">Рецепты не прочитались: {failed}. <button className="btn" onClick={() => setAgain((n) => n + 1)}>Прочитать ещё раз</button></p></main>;
  if (!loaded || loaded.side !== side) return <main className="cr"><p className="cr-empty" role="status">Читаю рецепты…</p></main>;
  if (!loaded.data.start.length) return <main className="cr"><p className="cr-empty">В базе игры нет рецептов. Обнови базу в настройках.</p></main>;
  return <>
    <Calculator key={side} side={side} setSide={choose} data={loaded.data} speeds={loaded.speeds} help={help} />
    {tour && <Tour quiet={quiet} onClose={(no) => { setQuiet(no); store(QUIET, no ? "1" : ""); setTour(false); }} />}
  </>;
}

function Calculator({ side, setSide, data, speeds, help }: { side: CraftSide; setSide(side: CraftSide): void; help(): void } & Loaded) {
  const openRef = useOpenRef(), openMap = useOpenMap();
  const key = `${KEY}.${currentServer}.${side}`;
  const [saved, setSaved] = useState<Saved>(() => readSaved(stored(key), (id) => data.book.recipes.has(id), data.start.find((x) => data.items.get(x)!.name === FIRST) ?? data.start[0]));
  const [view, setView] = useState<View>(() => { const v = stored(VIEW); return v === "craft" || v === "gain" ? v : "easy"; });
  const [card, setCard] = useState<number | null>(null);
  useEffect(() => { const t = window.setTimeout(() => store(key, writeSaved(saved)), 300); return () => { window.clearTimeout(t); store(key, writeSaved(saved)); }; }, [key, saved]);

  const { o, sale, fee, learned, list, id, unit, rest } = saved;
  const c = useMemo(() => calc(data.book, o), [data, o]);
  const fixed = useMemo(() => {
    const put = (p: Partial<Saved>) => setSaved((was) => ({ ...was, ...p }));
    const go = (v: View) => { store(VIEW, v); setView(v); };
    const known = new Map<number, Spot[]>(), near = ours(side);
    const item = (x: number) => data.items.get(x)!;
    return {
      item, go, pick: (x: number) => put({ id: x }), setFee: (n: number) => put({ fee: n }), setUnit: (u: Unit) => put({ unit: u }), setRest: (on: boolean) => put({ rest: on }),
      clearPrices: () => setSaved((was) => ({ ...was, sale: {}, o: { ...was.o, price: {} } })),
      set: (p: Partial<Opts>) => setSaved((was) => ({ ...was, o: { ...was.o, ...p } })),
      setSale: (x: number, n: number | null) => setSaved((was) => { const next = { ...was.sale }; if (n === null) delete next[x]; else next[x] = n; return { ...was, sale: next }; }),
      learn: (ids: number[], on: boolean) => setSaved((was) => ({ ...was, learned: { ...was.learned, ...Object.fromEntries(ids.map((x) => [x, on])) } })),
      setList: (f: (l: Saved["list"]) => Saved["list"]) => setSaved((was) => ({ ...was, list: f(was.list) })),
      open: (x: number) => { setSaved((was) => ({ ...was, id: x, list: was.list.some((y) => y.id === x) ? was.list : [...was.list, { id: x, qty: 1 }] })); go("craft"); },
      zone: (mapId: string) => zones[mapId]?.name ?? mapId,
      /** Where a thing is gathered: the nodes that mostly give it, its richest zones on this side. */
      spots: (x: number): Spot[] => {
        const found = known.get(x);
        if (found) return found;
        const all = gathering.sources(x, item(x).name, gatherDrops).filter((g) => (g.chance?.[1] ?? 100) >= 50)
          .flatMap((g) => g.places.filter((p) => near(p.map_id)).map((p) => ({ node: g.name, lvl: g.levels[0], count: p.count, map_id: p.map_id, layer: p.layer, nodes: p.nodes, at: p.at }))).sort((a, b) => b.count - a.count);
        const best = all.filter((p, i) => all.findIndex((q) => q.map_id === p.map_id) === i).slice(0, RICHEST);
        known.set(x, best);
        return best;
      },
    };
  }, [data, side]);
  const find = useMemo(() => {
    const index = new MiniSearch<{ id: number; name: string; fast: string }>({ fields: ["name", "fast"], searchOptions: { prefix: true, fuzzy: .2, combineWith: "AND" }, processTerm: (t) => t.toLowerCase().replace(/ё/g, "е") });
    index.addAll(data.start.map((x) => ({ id: x, name: data.items.get(x)!.name, fast: (Object.keys(speeds.get(x) ?? {}) as Speed[]).map((k) => SPEEDS[k][1]).join(" ") })));
    return (text: string) => index.search(text).map((r) => r.id as number);
  }, [data, speeds]);
  const state = useMemo<CraftState>(() => ({ ...fixed, help, data, c, o, side, setSide, fee, sale, learned, speeds, find, view, id, list, unit, rest }), [fixed, help, data, c, o, side, setSide, fee, sale, learned, speeds, find, view, id, list, unit, rest]);

  // any picture or linked name opens the item's card, any merchant or gathering place the map, before the row around it gets the click
  const click = (e: MouseEvent) => {
    const el = (e.target as Element).closest("[data-db], [data-map]");
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const place = el.getAttribute("data-map");
    if (!place) { setCard(Number(el.getAttribute("data-db"))); return; }
    const [kind, key, n] = place.split(":");
    setCard(null);
    if (kind === "npc") { const npc = data.npcs.get(key)!; openMap?.({ type: "npc", npc: npc.id, name: npc.name, map_id: npc.map_id, at: npc.at, points: [[...npc.at, 0]] }); return; }
    const spot = fixed.spots(Number(key))[Number(n)];
    openMap?.({ type: "gather", map_id: spot.map_id, layer: spot.layer, nodes: spot.nodes, at: spot.at });
  };
  return <CraftContext.Provider value={state}>
    <div className="cr-root" onClickCapture={click}>
      <Screen />
      {card !== null && <DbCard id={card} onClose={() => setCard(null)} onDb={() => { setCard(null); openRef?.({ kind: "item", id: String(card), name: fixed.item(card).name }); }} />}
    </div>
  </CraftContext.Provider>;
}

/** The bar over the views: the switch, the view's search and the settings of the calculation. */
function Screen() {
  const s = useCraft(), [text, setText] = useState(""), wanted = useDeferredValue(text), [prices, setPrices] = useState(false);
  return <main className="cr">
    <section className="card cr-bar">
      <Seg group="view" value={s.view} onChange={s.go} options={[["easy", "Просто", "Что купить и что сделать, без расчётов"], ["craft", "Крафт", "Что делаю: цепочка и всё, что купить"], ["gain", "Выгода", "Что выгодно делать на продажу"]]} />
      {s.view === "easy" ? <Search key="easy" onPick={s.pick} placeholder="Что хотите сделать? Название предмета" />
        : s.view === "craft" ? <Search key="craft" onPick={s.open} placeholder="Что скрафтить?" />
        : <div className="cr-search search-field"><input className="field" aria-label="Найти в списке" placeholder="Найти в списке" value={text} onChange={(e) => setText(e.target.value)} />{text && <button className="x" aria-label="Очистить" onClick={() => setText("")}>✕</button>}</div>}
      <span className="spacer" />
      <Seg group="side" value={s.side} onChange={s.setSide} options={[["dark", "Асмо", "Рецепты и торговцы Асмодиан"], ["light", "Элы", "Рецепты и торговцы Элийцев"]]} />
      {s.view !== "easy" && <>
        <Seg group="base" value={s.o.base} onChange={(base) => s.set({ base, way: Object.fromEntries(Object.entries(s.o.way).filter(([, w]) => w === "gather")) })} options={[["cheap", "Как дешевле", "Для каждой части выбирается, что выгоднее: купить или сделать"], ["self", "Делать всё", "Покупается только сырьё"]]} />
        <span title="Как часто вместо обычного предмета выходит сияющий"><Field label="Шанс крита"><Num label="Шанс крита, %" suffix="%" max={100} value={s.o.crit} onChange={(crit) => s.set({ crit })} /></Field></span>
        <span title="Сколько брокер берёт с продажи"><Field label="Комиссия"><Num label="Комиссия, %" suffix="%" max={99} value={s.fee} onChange={s.setFee} /></Field></span></>}
      <button className="btn" title="Все цены, которые ты ввёл" onClick={() => setPrices(true)}>Мои цены</button>
      <button className="cr-help" aria-label="Как пользоваться" title="Как пользоваться" onClick={s.help}>?</button></section>
    {prices && <MyPrices onClose={() => setPrices(false)} />}
    {s.view === "easy" ? <Easy /> : s.view === "craft" ? <Make /> : <Gain text={wanted} />}
  </main>;
}
