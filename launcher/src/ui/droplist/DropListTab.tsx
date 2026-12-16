// DropList (Alpha, docs/concepts/droplist/DROPLIST-ALPHA.md): who drops an item and how often. On the left every item of the
// emulator's list in the Russian order, searched by name or ID (MiniSearch: prefixes, typos, «ё» as «е»), a virtual list
// (@tanstack/react-virtual); on the right the chosen item's monsters with level, chance and zone, a monster's name opens
// its points on the map. All the logic is core/droplist; this screen only draws it.
import { useVirtualizer } from "@tanstack/react-virtual";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { chanceTier, chanceWidth, dropChanceData } from "../../core/db/dropChance";
import { alphabetical, buildSearch, fold, groupRows, openRows, type DropData, type Filter, type Group, type NpcRec } from "../../core/droplist/droplist";
import { loadDropData, npcMapTarget } from "../../core/droplist/load";
import type { All } from "../../core/db/npcPoints";
import { pulseDb } from "../db/pulseDb";
import { Icon } from "../Icon";
import { IconClose, IconPin, IconSearch } from "../icons";
import { useOpenMap, useOpenRef } from "../map/placeLink";
import "./dropList.css";

type Loaded = { all: All; data: DropData & { points: number[] }; search: ReturnType<typeof buildSearch>; order: number[]; pointsById: Map<number, number> };
type Tier = "hi" | "mid" | "lo";
const GRADE: Record<string, string> = { common: "Обычный", rare: "Редкий", legend: "Легендарный", unique: "Уникальный", epic: "Эпический", mythic: "Мифический", junk: "Хлам" };
const TIERS: [Tier, string, string][] = [["hi", "часто", "от 10 %"], ["mid", "редко", "1–10 %"], ["lo", "очень редко", "до 1 %"]];
const ROW_H = 52;
const PAGE = 100;
const HITS = 500; // the search's limit: the list is virtual, a long answer costs nothing
const count = (n: number) => n.toLocaleString("ru-RU");

let loading: Promise<Loaded | null> | null = null;
/** The list, the names from pulse.db and the search index: made once, the tab stays alive after it. */
function load(): Promise<Loaded | null> {
  const now = loading ??= Promise.all([pulseDb(), dropChanceData()]).then(async ([all, chances]) => {
    if (!all) return null;
    const data = await loadDropData(all, chances);
    return { all, data, search: buildSearch(data, HITS), order: alphabetical(data.items), pointsById: new Map(data.npcs.map((n, k) => [n[0], data.points[k]])) };
  });
  // no database yet or a failure: not kept, the tab opened again (the database downloaded) tries anew
  now.then((got) => { if (!got && loading === now) loading = null; }, () => { if (loading === now) loading = null; });
  return now;
}

/** The text with the found words lit (the search's own terms: a typo lights the word it matched). */
function Lit({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const low = fold(text);
  const spots: [number, number][] = [];
  for (const t of new Set(terms)) for (let at = low.indexOf(t); at >= 0 && t; at = low.indexOf(t, at + t.length)) spots.push([at, at + t.length]);
  spots.sort((a, b) => a[0] - b[0]);
  const out: ReactNode[] = [];
  let pos = 0;
  for (const [a, b] of spots) {
    if (a < pos) continue;
    out.push(text.slice(pos, a), <mark key={a}>{text.slice(a, b)}</mark>);
    pos = b;
  }
  out.push(text.slice(pos));
  return <>{out}</>;
}

export function DropListTab() {
  const [got, setGot] = useState<Loaded | null | "error" | undefined>(undefined);
  useEffect(() => { load().then(setGot, (e) => { console.warn("droplist", e); setGot("error"); }); }, []);
  if (got === undefined) return <main className="dl dl-wait"><p>Собираю список добычи…</p></main>;
  if (got === null) return <main className="dl dl-wait"><p>Нет базы игры (data/pulse.db): без неё не назвать ни предметы, ни монстров.</p></main>;
  if (got === "error") return <main className="dl dl-wait"><p>Список добычи не открылся. Перезапустите программу; если повторится — напишите нам.</p></main>;
  return <DropList got={got} />;
}

function DropList({ got }: { got: Loaded }) {
  const { data } = got;
  const [query, setQuery] = useState("");
  const [onlyGame, setOnlyGame] = useState(true);
  const [cursor, setCursor] = useState(0);
  const [typing, setTyping] = useState(false); // the search has the focus: the arrows' row is lit
  const found = useMemo(() => (query.trim() ? got.search(query).items : null), [got, query]);
  const list = useMemo(() => (found ? found.map((h) => h.k) : got.order).filter((k) => !onlyGame || data.items[k][4]), [found, got.order, onlyGame, data.items]);
  const termsOf = useMemo(() => new Map((found ?? []).map((h) => [h.k, h.terms])), [found]);
  const [chosen, setChosen] = useState<number | null>(null);
  const current = chosen ?? list[0] ?? null; // nothing chosen yet: the first of the list, as in the mockup
  const uses = useMemo(() => { const n = new Array(data.items.length).fill(0); for (const r of data.rows) n[r[1]]++; return n; }, [data]);

  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const rows = useVirtualizer({ count: list.length, getScrollElement: () => box.current, estimateSize: () => ROW_H, overscan: 8 });
  useEffect(() => { setCursor(0); rows.scrollToOffset(0); }, [query, onlyGame]); // eslint-disable-line react-hooks/exhaustive-deps

  // «/» or Ctrl+K: to the search, when this tab is the one on the screen
  useEffect(() => {
    const keys = (e: globalThis.KeyboardEvent) => {
      if (!input.current?.offsetParent || !(e.key === "/" || (e.ctrlKey && e.key.toLowerCase() === "k"))) return;
      if (/INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement | null)?.tagName ?? "")) return;
      e.preventDefault(); input.current.focus(); input.current.select();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  const move = (by: number) => { const next = Math.max(0, Math.min(list.length - 1, cursor + by)); setCursor(next); rows.scrollToIndex(next, { align: "auto" }); };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "PageDown") { e.preventDefault(); move(10); }
    else if (e.key === "PageUp") { e.preventDefault(); move(-10); }
    else if (e.key === "Enter" && list.length) setChosen(list[cursor] ?? list[0]);
    else if (e.key === "Escape") setQuery("");
  };

  return (
    <main className="dl">
      <aside className="dl-side">
        <div className="dl-search">
          <IconSearch />
          <input ref={input} className="field" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={keys} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} placeholder="Предмет или ID"
            aria-label="Поиск предмета" aria-controls="dl-items" aria-activedescendant={list.length ? `dl-item-${list[cursor]}` : undefined} spellCheck={false} autoComplete="off" />
          {query ? <button type="button" className="x" aria-label="Очистить поиск" onClick={() => { setQuery(""); input.current?.focus(); }}><IconClose /></button> : <kbd title="Поиск: / или Ctrl+K">/</kbd>}
        </div>
        <div className="dl-count">
          <span>{found ? `Найдено: ${count(list.length)}${found.length === HITS ? "+" : ""}` : `Предметов: ${count(list.length)}`}</span>
          <label><input type="checkbox" checked={onlyGame} onChange={(e) => setOnlyGame(e.target.checked)} />только из базы</label>
        </div>
        <div ref={box} id="dl-items" className="dl-list" role="listbox" aria-label="Предметы">
          {list.length ? (
            <div style={{ height: rows.getTotalSize(), position: "relative" }}>
              {rows.getVirtualItems().map((v) => {
                const k = list[v.index];
                const item = data.items[k];
                return (
                  <button key={k} id={`dl-item-${k}`} type="button" role="option" aria-selected={k === current}
                    className={`dl-pick${v.index === cursor && typing ? " cur" : ""}`} style={{ transform: `translateY(${v.start}px)`, height: ROW_H }}
                    onClick={() => { setChosen(k); setCursor(v.index); }}>
                    {item[3] ? <Icon name={item[3]} size={32} /> : <span className="icon blank" style={{ width: 32, height: 32 }} />}
                    <span className="dl-pick-text">
                      <b className={`dl-g dl-g-${item[2] || "none"}`}><Lit text={item[1] || `Предмет ${item[0]}`} terms={termsOf.get(k) ?? []} /></b>
                      <small>{[GRADE[item[2]], item[5] ? `ур. ${item[5]}` : ""].filter(Boolean).join(" · ") || `ID ${item[0]}`}</small>
                    </span>
                    <em title="Сколько монстров роняют">{count(uses[k])}</em>
                  </button>
                );
              })}
            </div>
          ) : <p className="dl-none">Ничего не нашлось. Попробуйте часть названия или ID.</p>}
        </div>
      </aside>
      {current === null ? <section className="dl-card dl-wait"><p>Выберите предмет слева.</p></section> : <Card key={current} got={got} k={current} />}
    </main>
  );
}

/** One item: who drops it, by chance. */
function Card({ got, k }: { got: Loaded; k: number }) {
  const { data } = got;
  const item = data.items[k];
  const openRef = useOpenRef();
  const openMap = useOpenMap();
  const [text, setText] = useState("");
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [onlyGame, setOnlyGame] = useState(true);
  const [together, setTogether] = useState(true);
  const [sort, setSort] = useState<[string, 1 | -1]>(["chance", -1]);
  const [limit, setLimit] = useState(PAGE);
  const [opened, setOpened] = useState<number[]>([]);

  const base = useMemo(() => openRows(data, "i", k, { legacy: onlyGame }), [data, k, onlyGame]);
  const top = Math.max(0, ...base.map((x) => x.chance));
  const tierCount = (t: Tier) => base.filter((x) => chanceTier(x.chance) === t).length;
  const filter: Filter = { legacy: onlyGame, text, tiers, from: from ? Number(from) : undefined, to: to ? Number(to) : undefined, sort };
  const rows = openRows(data, "i", k, filter);
  const groups: Group[] = together ? groupRows(rows) : rows.map((x) => ({ ...x, members: [x], chances: [x.chance] }));
  const shown = groups.slice(0, limit);
  const more = (fn: () => void) => { fn(); setLimit(PAGE); };

  const toMap = useCallback(async (who: NpcRec[]) => {
    const at = await npcMapTarget(got.all, who.map((n) => String(n[0])));
    if (at && openMap) openMap({ type: "npc", npc: who.length === 1 ? String(who[0][0]) : `drop:${item[0]}`, name: who[0][1], ...at });
  }, [got.all, openMap, item]);
  const pointsOf = (who: NpcRec[]) => who.reduce((sum, n) => sum + (got.pointsById.get(n[0]) ?? 0), 0);
  const npcButton = (who: NpcRec[]) => {
    const points = pointsOf(who);
    const name = who[0][1] || `NPC ${who[0][0]}`;
    return points && openMap
      ? <button type="button" className="dl-npc" title={`Показать на карте (${count(points)} точ.)`} onClick={() => toMap(who)}><IconPin /><span>{name}</span></button>
      : <span className="dl-npc off" title="Мест появления в базе нет">{name}</span>;
  };
  const head = (key: string, label: string, cls = "") => (
    <button type="button" className={cls} aria-pressed={sort[0] === key}
      onClick={() => setSort(([kk, d]) => [key, kk === key ? (d === 1 ? -1 : 1) : key === "chance" ? -1 : 1])}>
      {label}{sort[0] === key ? (sort[1] === 1 ? " ▲" : " ▼") : ""}
    </button>
  );
  const levels = (g: Group) => {
    const all = [...new Set(g.members.map((x) => (x.o as NpcRec)[2]).filter((v): v is number => !!v))].sort((a, b) => a - b);
    return all.length ? (all.length === 1 ? all[0] : `${all[0]}–${all[all.length - 1]}`) : "—";
  };
  const bar = (chance: number) => <span className="dl-bar" aria-hidden="true"><i style={{ width: `${chanceWidth(chance, top)}%` }} /></span>;

  return (
    <section className="dl-card">
      <header className="dl-head">
        {item[3] ? <Icon name={item[3]} size={48} /> : <span className="icon blank" style={{ width: 48, height: 48 }} />}
        <div className="dl-head-text">
          <h2 className={`dl-g dl-g-${item[2] || "none"}`}>{item[1] || `Предмет ${item[0]}`}</h2>
          <p>ID {item[0]}{GRADE[item[2]] ? ` · ${GRADE[item[2]]}` : ""}{item[5] ? ` · ур. ${item[5]}` : ""} · роняют {count(base.length)}</p>
        </div>
        {item[4] > 0 && openRef && <button type="button" className="btn mini" onClick={() => openRef({ kind: "item", id: String(item[0]), name: item[1] })}>Открыть в базе данных</button>}
      </header>
      <p className="dl-alpha">Шансы взяты не из базы данных игры, а из открытого эмулятора, и могут кардинально отличаться от фактических.</p>
      <div className="dl-filters">
        <div className="dl-search small"><IconSearch /><input className="field" value={text} onChange={(e) => more(() => setText(e.target.value))} placeholder="Монстр или локация" aria-label="Найти монстра или локацию" /></div>
        <span className="dl-chips" role="group" aria-label="Как часто">
          {TIERS.map(([t, label, range]) => (
            <button key={t} type="button" className={`chip dl-tier-${t}`} aria-pressed={tiers.includes(t)} title={range}
              onClick={() => more(() => setTiers((old) => (old.includes(t) ? old.filter((x) => x !== t) : [...old, t])))}>{label}<b>{tierCount(t)}</b></button>
          ))}
        </span>
        <label className="dl-lv">Ур.<input className="field" inputMode="numeric" value={from} onChange={(e) => more(() => setFrom(e.target.value.replace(/\D/g, "")))} placeholder="от" aria-label="Уровень монстра от" />–
          <input className="field" inputMode="numeric" value={to} onChange={(e) => more(() => setTo(e.target.value.replace(/\D/g, "")))} placeholder="до" aria-label="Уровень монстра до" /></label>
        <label className="dl-check"><input type="checkbox" checked={onlyGame} onChange={(e) => more(() => setOnlyGame(e.target.checked))} />только из базы</label>
        <label className="dl-check"><input type="checkbox" checked={together} onChange={(e) => more(() => setTogether(e.target.checked))} />одинаковые вместе</label>
      </div>
      <div className="dl-legend">{TIERS.map(([t, label, range]) => <span key={t} className={`dl-tier-${t}`}><b>{label}</b> {range}</span>)}</div>
      <div className="dl-table" role="table" aria-label={`Кто роняет: ${item[1]}`}>
        <div className="dl-row dl-th" role="row">{head("name", "Монстр")}{head("level", "Ур.", "n")}{head("chance", "Шанс", "n")}{head("zone", "Локация")}</div>
        {shown.map((g) => {
          const npc = g.o as NpcRec;
          const best = Math.max(...g.chances);
          const many = g.members.length > 1;
          const open = opened.includes(g.r[0]);
          return (
            <Fragment key={g.r[0]}>
              <div className={`dl-row dl-tier-${chanceTier(best)}`} role="row">
                <span className="dl-name">{npcButton(g.members.map((x) => x.o as NpcRec))}{npc[4] && <em>{npc[4]}</em>}{!g.inGame && <em>нет в базе</em>}
                  {many && <button type="button" className="dl-many" aria-expanded={open} title={`${g.members.length} монстров с этим именем: раскрыть`}
                    onClick={() => setOpened((o) => (open ? o.filter((x) => x !== g.r[0]) : [...o, g.r[0]]))}>×{g.members.length}</button>}</span>
                <span className="n">{levels(g)}</span>
                <span className="n dl-ch">{g.text}{bar(best)}</span>
                <span className="dl-zone" title={npc[5]}>{npc[5] || "—"}</span>
              </div>
              {many && open && g.members.map((x) => {
                const m = x.o as NpcRec;
                return (
                  <div key={m[0]} className={`dl-row sub dl-tier-${chanceTier(x.chance)}`} role="row">
                    <span className="dl-name">{npcButton([m])}<small>ID {m[0]}</small></span>
                    <span className="n">{m[2] ?? "—"}</span>
                    <span className="n dl-ch">{x.text}</span>
                    <span className="dl-zone">{m[5] || "—"}</span>
                  </div>
                );
              })}
            </Fragment>
          );
        })}
        {!shown.length && <p className="dl-none">Под фильтры никто не подошёл. Сбросьте частоту или уровень.</p>}
      </div>
      <div className="dl-foot">
        <span>Строк: {count(groups.length)}{together && groups.length !== rows.length ? ` (монстров: ${count(rows.length)})` : ""}</span>
        {groups.length > limit && <button type="button" className="btn mini dl-more" onClick={() => setLimit((l) => l + PAGE)}>Показать ещё {count(Math.min(PAGE, groups.length - limit))} из {count(groups.length - limit)}</button>}
      </div>
    </section>
  );
}
