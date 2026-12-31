// «Выгода»: every recipe of the side with its cost, income and profit; the chosen one in detail on the right.
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";

import { clean, craftsFor, kinah } from "../../core/craft/engine";
import type { Group, Speed } from "../../core/db/craft";
import { useOpenRef } from "../map/placeLink";
import { Setup, Totals } from "./Count";
import { Fast, Money, Name, Pic, PROF, SalePrice, useCraft } from "./kit";
import { about, incomeOf, saleOf, Share, Ways } from "./parts";

const ROW_H = 50;
const SHARES = ["#ff8c1a", "#5fa8ff", "#5fd38d", "#c77dff", "#646a7a"];
/** Where the money goes as one bar; a pointer or the keyboard on a piece names it. */
function Stack({ parts }: { parts: { id: number; cost: number; share: number; color: string }[] }) {
  const { item } = useCraft();
  const [at, setAt] = useState<number | null>(null);
  const hit = at === null ? undefined : parts[at];
  // the middle of the piece in percent: the note moves by the same share of itself, so it never leaves the bar's width
  const middle = hit ? (parts.slice(0, at!).reduce((t, p) => t + p.share, 0) + hit.share / 2) * 100 : 0;
  return <div className="cr-stackbox" onMouseLeave={() => setAt(null)}>
    <div className="cr-stack">{parts.map((p, i) => <button key={p.id} className={at === null || at === i ? "" : "dim"} style={{ flexGrow: Math.max(p.share, .01), background: p.color }} aria-label={`${item(p.id).name}: ${kinah(p.cost)}, ${Math.round(p.share * 100)}%`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} />)}</div>
    {hit && <div className="cr-tip" role="tooltip" style={{ left: `${middle}%`, transform: `translateX(-${middle}%)` }}><b>{item(hit.id).name}</b><span>{kinah(hit.cost)} кинар, {hit.share > 0 && hit.share < .01 ? "меньше 1" : Math.round(hit.share * 100)}%</span></div>}
  </div>;
}

type Kind = "all" | "priced" | Group | Speed;
const KINDS: [Kind, string][] = [["all", "Всё"], ["priced", "С ценой"], ["scroll", "Свитки"], ["food", "Еда"], ["drink", "Напитки"], ["weapon", "Оружие"], ["armor", "Броня"], ["jewel", "Украшения"], ["run", "Бег"], ["atk", "Скор. атаки"], ["cast", "Скор. магии"]];
type By = "net" | "crit" | "share" | "cost";

export function Gain({ text }: { text: string }) {
  const s = useCraft(), { c, id, data, item, speeds, find } = s;
  const openRef = useOpenRef();
  const [prof, setProf] = useState("all"), [kind, setKind] = useState<Kind>("all"), [grade, setGrade] = useState("all"), [by, setBy] = useState<By>("net"), [qty, setQty] = useState(1), [crits, setCrits] = useState(0);
  useEffect(() => { setCrits(0); }, [id]);
  const profs = useMemo(() => [...new Set(data.start.map((x) => data.book.recipes.get(x)![0].prof))], [data]);
  const all = useMemo(() => new Map(data.start.map((x) => {
    // «Без крита» is sure; «С критом» is the average of the chance, and only with both prices known
    const cost = c.craftUnit(x), lucky = c.recipeOf(x)!.combo[0], price = saleOf(s), net = clean(price(x), cost, s.fee);
    const crit = net === null || lucky === undefined || price(lucky) === null ? null : clean(incomeOf(s, c, x, 1), cost, s.fee);
    return [x, { id: x, cost, net, crit, share: net !== null && cost > 0 ? net / cost : null, unknown: c.unknown(x) }];
  })), [data, c, s.sale, s.fee]); // eslint-disable-line react-hooks/exhaustive-deps -- incomeOf reads o.crit (in c) and sale
  const hits = useMemo(() => (text.trim() ? new Set(find(text)) : null), [text, find]);
  // the order is taken when the sort or a filter changes, not on every typed price: a row does not jump from under the cursor
  const order = useMemo(() => {
    const fits = (x: number) => (kind === "all" || (kind === "priced" ? all.get(x)!.net !== null : kind === "run" || kind === "atk" || kind === "cast" ? speeds.get(x)?.[kind] !== undefined : item(x).group === kind));
    const value = (x: number) => all.get(x)![by] ?? -Infinity;
    return data.start.filter((x) => (!hits || hits.has(x)) && (prof === "all" || data.book.recipes.get(x)![0].prof === prof) && (grade === "all" || item(x).grade === grade) && fits(x))
      // a profit counted without some of the materials is not a profit: such rows go after the complete ones
      .sort((a, b) => { const p = value(a), q = value(b), whole = by === "cost" ? 0 : Number(all.get(a)!.unknown > 0) - Number(all.get(b)!.unknown > 0); return Number(p === -Infinity) - Number(q === -Infinity) || whole || (p === q ? 0 : q - p); });
  }, [by, prof, kind, grade, hits, data, speeds, s.o.base, s.o.crit, s.fee]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = useMemo(() => Math.max(.01, Math.min(3, order.reduce((t, x) => Math.max(t, Math.abs(all.get(x)!.share ?? 0)), 0))), [order, all]);
  const scroll = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({ count: order.length, getScrollElement: () => scroll.current, estimateSize: () => ROW_H, overscan: 8 });
  useEffect(() => { rows.scrollToIndex(0); }, [by, prof, kind, grade, hits]); // eslint-disable-line react-hooks/exhaustive-deps -- a new list starts at its top

  const r = c.recipeOf(id)!, many = Math.max(1, qty), sum = useMemo(() => c.plan([{ id, qty: many }]), [id, many, c]);
  const parts = r.parts.map(([p, n]) => ({ id: p, n, cost: c.unit(p) * n })).sort((a, b) => b.cost - a.cost), whole = parts.reduce((t, p) => t + p.cost, 0) || 1;
  const head = (key: By, label: string, title?: string) => <button title={title} className={`r${by === key ? " on" : ""}`} onClick={() => setBy(key)}>{label}{by === key && " ↓"}</button>;
  return <div className="cr-c">
    <section className="card cr-main">
      <div className="cr-filters"><div className="cr-chips" role="group" aria-label="Что показать">{KINDS.map(([k, label]) => <button key={k} className={`chip${kind === k ? " on" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>)}</div>
        <span className="spacer" /><select className="field" aria-label="Качество" value={grade} onChange={(e) => setGrade(e.target.value)}><option value="all">Любое качество</option><option value="unique">Золотые</option><option value="legend">Синие</option><option value="rare">Зелёные</option><option value="common">Белые</option></select>
        <select className="field" aria-label="Профессия" value={prof} onChange={(e) => setProf(e.target.value)}><option value="all">Все профессии</option>{profs.map((p) => <option key={p} value={p}>{PROF[p] ?? p}</option>)}</select></div>
      <div className="cr-crow cr-head"><span>Рецепт <small>{kinah(order.length)}</small></span><span className="r">Продажа за 1</span>{head("cost", "Вложить")}{head("net", "Без крита", "Сколько останется с одной штуки, если крита не будет")}{head("crit", "С критом", `Сколько останется с одной штуки в среднем при шансе крита ${s.o.crit}%. Нужна цена сияющего`)}{head("share", "Выгода", "Без крита, от вложенного")}</div>
      <div className="cr-scroll" ref={scroll}>
        <div style={{ height: rows.getTotalSize(), position: "relative" }}>{rows.getVirtualItems().map((v) => { const x = all.get(order[v.index])!; return <div key={x.id} className={`cr-crow row${x.id === id ? " on" : ""}`} style={{ height: ROW_H, transform: `translateY(${v.start}px)` }}>
          <button className="cr-cell-name cr-pick" aria-pressed={x.id === id} onClick={() => s.pick(x.id)}><Pic id={x.id} /><span className="cr-two"><Name id={x.id} /><small><Fast id={x.id} />{about(c.recipeOf(x.id)!)}</small></span></button>
          <SalePrice id={x.id} label={`Цена продажи: ${item(x.id).name}`} />
          <span className="r cr-cost"><Money n={x.cost} />{x.unknown > 0 && <small className="warn" title="Столько материалов без цены, сумма неполная">нет цены: {x.unknown}</small>}</span>
          {x.net === null ? <span className="r muted">—</span> : <span className={`r cr-cost ${x.net < 0 ? "bad" : x.unknown ? "rough" : "good"}`} title={x.unknown ? "Без материалов, у которых нет цены" : undefined}><Money n={x.net} /></span>}
          {x.crit === null ? <span className="r muted">—</span> : <span className={`r cr-cost ${x.crit < 0 ? "bad" : x.unknown ? "rough" : "lucky"}`} title={x.unknown ? "Без материалов, у которых нет цены" : undefined}><Money n={x.crit} /></span>}
          {x.share === null ? <span className="r muted">—</span> : <Share share={x.share} of={top} short />}</div>; })}</div>
        {!order.length && <p className="cr-empty">{kind === "priced" ? "Цен продажи пока нет. Выбери «Всё» и впиши цену в столбце «Продажа за 1»." : "Ничего не нашлось. Убери фильтр или измени поиск."}</p>}</div>
    </section>
    <aside className="card cr-side">
      <header className="cr-hero small"><Pic id={id} size={44} /><div><h2><Name id={id} link /></h2><p>За один крафт {r.n} шт.</p></div></header>
      <div className="cr-acts"><button className="btn primary" onClick={() => s.open(id)}>Открыть в крафте</button><button className="btn" onClick={() => openRef?.({ kind: "item", id: String(id), name: item(id).name })}>Перейти в БД</button><Ways id={id} /></div>
      <Setup key={id} r={r} id={id} qty={qty} crits={crits} onQty={setQty} onCrits={setCrits} />
      <Totals made={[{ r, id, crafts: craftsFor(r, many), crits }]} spent={sum.total} unknown={sum.unknown} />{sum.dp > 0 && <p className="cr-dp">Божественная сила <b className="dp">{kinah(sum.dp)} DP</b></p>}
      <h3>Куда уходят деньги <small>на один крафт</small></h3>
      <Stack parts={parts.map((p, i) => ({ id: p.id, cost: p.cost, share: p.cost / whole, color: SHARES[Math.min(i, 4)] }))} />
      <ul className="cr-parts">{parts.map((p, i) => <li key={p.id}><i style={{ background: SHARES[Math.min(i, 4)] }} /><Pic id={p.id} /><span className="cr-two"><Name id={p.id} link /><small>{p.n} шт., {{ craft: "сделать", buy: "купить", gather: "собрать" }[c.wayOf(p.id)]}</small></span>
        <span className="r">{c.wayOf(p.id) === "buy" && c.priceOf(p.id) === null ? <small>нет цены</small> : <><Money n={p.cost} /><small>{Math.round(p.cost / whole * 100)}%</small></>}</span></li>)}</ul>
    </aside>
  </div>;
}
