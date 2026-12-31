// «Крафт»: what I make, the chain of the chosen thing, and on the right everything to buy for all of them.
import { m } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { craftsFor, kinah, type Node, type Way } from "../../core/craft/engine";
import type { Target } from "../../core/craft/save";
import { Setup, Totals } from "./Count";
import { Fast, From, Money, Name, Num, PartPrice, Pic, PROF, Seg, useCraft } from "./kit";
import { about, learnOf, Scrolls, Ways } from "./parts";

const STEP = 12; // px a level: chains go nine levels deep, and the name still has to fit
const toggled = (was: Set<string>, k: string) => { const next = new Set(was); if (!next.delete(k)) next.add(k); return next; };

function Row({ n, depth, shut, flip }: { n: Node; depth: number; shut: Set<string>; flip(k: string): void }) {
  const s = useCraft(), open = n.kids.length > 0 && !shut.has(n.key), { name } = s.item(n.id);
  const ways: [Way, string, string?][] = [...(n.choice ? [["craft", "Делать"] as [Way, string]] : []), ["buy", "Купить"], ...(s.spots(n.id).length ? [["gather", "Собрать", "Соберу сам: в сумму не входит"] as [Way, string, string]] : [])];
  return <>
    <m.div layout="position" transition={{ duration: .18 }} className={`cr-row ${n.way}`} role="treeitem" aria-level={depth + 1} aria-expanded={n.kids.length ? open : undefined}>
      <span className="cr-cell-name" style={{ paddingLeft: depth * STEP }}>
        {Array.from({ length: depth }, (_, i) => <i key={i} className="cr-guide" style={{ left: i * STEP + 11 }} />)}
        {n.kids.length ? <button className={`cr-fold${open ? " open" : ""}`} aria-label={`${open ? "Свернуть" : "Развернуть"}: ${name}`} onClick={() => flip(n.key)}>›</button> : <span className="cr-fold" />}
        <Pic id={n.id} /><span className="cr-two"><Name id={n.id} link />
          <small>{n.via ? `крит при крафте «${s.item(n.via).name}», в среднем ${kinah(n.crafts)} попыток` : n.way === "craft" ? about(s.c.recipeOf(n.id)!) : <From id={n.id} gather={n.way === "gather"} />}</small></span>
      </span>
      <b className="cr-need">{kinah(n.need)}</b>
      <span className="cr-how">{ways.length > 1 && <Seg small group={`way-${n.key}`} value={n.way} onChange={(w: Way) => s.set({ way: { ...s.o.way, [n.id]: w } })} options={ways} />}{n.way === "craft" && !n.via && <Ways id={n.id} />}</span>
      {n.way === "gather" ? <span className="r good">соберу</span> : n.way === "buy" ? <PartPrice id={n.id} /> : <span className="r cr-made" title="Во что обходится одна штука">{kinah(n.cost / n.need)}</span>}
      {n.way === "buy" && s.c.priceOf(n.id) === null ? <span className="r muted">—</span> : <Money n={n.cost} />}
    </m.div>
    {open && n.kids.map((k) => <Row key={k.key} n={k} depth={depth + 1} shut={shut} flip={flip} />)}
  </>;
}

export function Make() {
  const s = useCraft(), { list, setList, id, c, data, item } = s;
  const [shut, setShut] = useState(() => new Set<string>()), [done, setDone] = useState(() => new Set<string>()), [copied, setCopied] = useState(false);
  const items = useMemo(() => list.map((x) => ({ ...x, qty: Math.max(1, x.qty) })), [list]);
  const targets = useMemo(() => items.filter((x) => !x.off), [items]); // «Не считать» leaves a thing out of the sums and the purchases
  const sum = useMemo(() => c.plan(targets), [targets, c]);
  const scrolls = learnOf(s, c, sum), here = items.find((x) => x.id === id) ?? items[0];
  const root = useMemo(() => (here ? c.tree(here.id, here.qty) : null), [here?.id, here?.qty, c]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShut(new Set()); }, [here?.id]);
  useEffect(() => { if (!copied) return; const t = window.setTimeout(() => setCopied(false), 1500); return () => window.clearTimeout(t); }, [copied]);
  const folds = useMemo(() => { const all: string[] = []; const walk = (n: Node) => { if (!n.kids.length) return; if (n !== root) all.push(n.key); n.kids.forEach(walk); }; if (root) walk(root); return all; }, [root]);
  const made = targets.map((x) => { const r = c.recipeOf(x.id)!; return { r, id: x.id, crafts: craftsFor(r, x.qty), crits: x.crits ?? 0 }; });
  const change = (p: Partial<Target>) => setList((l) => l.map((y) => (y.id === here?.id ? { ...y, ...p } : y)));
  const shop = data.book.shop; // sorted by the merchants' prices only: a row does not jump while its price is typed
  const gathers = sum.buys.filter((b) => b.gather && b.need > 0);
  const buys = sum.buys.filter((b) => !b.gather && b.need > 0).sort((a, b) => Number(shop(a.id) !== null) - Number(shop(b.id) !== null) || b.need * (shop(b.id) ?? 0) - a.need * (shop(a.id) ?? 0));
  const copy = () => { navigator.clipboard?.writeText(buys.filter((b) => b.buy && !done.has(`b${b.id}`)).map((b) => `${item(b.id).name} x${b.buy}`).join("\n")).then(() => setCopied(true), () => {}); };
  const drop = (x: number) => { setList((l) => l.filter((y) => y.id !== x)); if (x === here?.id) { const other = list.find((y) => y.id !== x); if (other) s.pick(other.id); } };
  const recipe = here && c.recipeOf(here.id)!;
  return <div className="cr-a">
    <section className="card cr-main">
      <ul className="cr-mine" aria-label="Что делаю">{list.map((x) => <li key={x.id} className={`${x.id === here?.id ? "on" : ""}${x.off ? " off" : ""}`}>
        <button className="cr-cell-name" aria-pressed={x.id === here?.id} onClick={() => s.pick(x.id)}><Pic id={x.id} size={22} /><Name id={x.id} /><small>{x.off ? "не считается" : `×${Math.max(1, x.qty)}`}</small></button>
        <button className="x" aria-label={`Убрать: ${item(x.id).name}`} onClick={() => drop(x.id)}>✕</button></li>)}</ul>
      {!here || !root || !recipe ? <p className="cr-empty">Найди предмет в поиске сверху: здесь появится его цепочка, справа всё, что купить.</p> : <>
        <header className="cr-hero"><Pic id={here.id} size={52} /><div><h2><Name id={here.id} link /></h2><p><Fast id={here.id} />{about(recipe)}{recipe.n > 1 && `, за один крафт ${recipe.n} шт.`}{recipe.combo[0] !== undefined && <>. Крит даёт <Name id={recipe.combo[0]} link /></>}</p></div>
          <Ways id={here.id} />
          <label className="cr-skip" title="Не добавлять этот предмет в суммы и в список покупок"><input type="checkbox" checked={!!here.off} onChange={(e) => change({ off: e.target.checked })} />Не считать</label></header>
        <Setup key={here.id} r={recipe} id={here.id} qty={list.find((x) => x.id === here.id)!.qty} crits={here.crits ?? 0} onQty={(qty) => change({ qty })} onCrits={(crits) => change({ crits })} />
        <div className="cr-row cr-head"><span>Из чего {folds.length > 0 && <button className="cr-all" onClick={() => setShut(shut.size ? new Set() : new Set(folds))}>{shut.size ? "развернуть всё" : "свернуть всё"}</button>}</span><span className="cr-need">Нужно</span><span>Как получить</span><span className="r">Цена за 1</span><span className="r">Стоимость</span></div>
        <div className="cr-scroll" role="tree">{root.kids.map((k) => <Row key={k.key} n={k} depth={0} shut={shut} flip={(x) => setShut((was) => toggled(was, x))} />)}</div></>}
    </section>
    <aside className="card cr-side">
      <Totals made={made} spent={sum.total} scrolls={scrolls.cost} unknown={sum.unknown} />
      {sum.dp > 0 && <p className="cr-dp">Божественная сила <b className="dp">{kinah(sum.dp)} DP</b></p>}
      {scrolls.list.length > 0 && <Scrolls list={scrolls.list} />}
      <h3 className="cr-buyhead"><span>Купить <small>{buys.filter((b) => b.buy).length}{targets.length > 1 && ", на все предметы"}</small></span><button className="cr-all" disabled={!buys.length} onClick={copy}>{copied ? "скопировано" : "скопировать"}</button></h3>
      <div className="cr-buyrow cr-head"><span /><span>Материал</span><span className="r">Есть</span><span className="r">Цена за 1</span></div>
      <ul className="cr-buys">{buys.map((b) => { const k = `b${b.id}`, off = done.has(k) || !b.buy, { name } = item(b.id); return <li key={b.id} className={`cr-buyrow${off ? " done" : ""}`}>
        <input type="checkbox" aria-label={`Куплено: ${name}`} checked={off} disabled={!b.buy} onChange={() => setDone((was) => toggled(was, k))} />
        <span className="cr-cell-name"><Pic id={b.id} /><Name id={b.id} link /></span>
        <small className="cr-buysub">{kinah(b.buy)} шт.{b.price !== null && b.buy > 0 && ` · ${kinah(b.buy * b.price)}`}</small>
        <Num label={`Уже есть: ${name}`} max={99999} value={s.o.have[b.id] ?? 0} onChange={(n) => s.set({ have: { ...s.o.have, [b.id]: n } })} />
        <PartPrice id={b.id} /></li>; })}</ul>
      {gathers.length > 0 && <><h3 className="cr-buyhead"><span>Собрать <small>{gathers.length}</small></span></h3>
        <ul className="cr-scrolls">{gathers.map((b) => { const k = `g${b.id}`; return <li key={b.id} className={done.has(k) ? "done" : ""}><label>
          <input type="checkbox" aria-label={`Собрано: ${item(b.id).name}`} checked={done.has(k)} onChange={() => setDone((was) => toggled(was, k))} /><Pic id={b.id} size={22} />
          <span className="cr-two"><Name id={b.id} link /><small><From id={b.id} gather /></small></span><b className="r">×{kinah(b.need)}</b></label></li>; })}</ul></>}
      {sum.steps.length > 0 && <details className="cr-steps"><summary>Порядок крафта <small>{sum.steps.length}</small></summary><ol>{sum.steps.map((x) => <li key={x.id} className={done.has(`s${x.id}`) ? "done" : ""}><label><input type="checkbox" checked={done.has(`s${x.id}`)} onChange={() => setDone((was) => toggled(was, `s${x.id}`))} /><Pic id={x.id} />
        <span className="cr-two"><Name id={x.id} link /><small>{x.via ? `ждать крит с «${item(x.via).name}»` : PROF[x.prof] ?? x.prof}{x.prof !== "convert" && ` ${x.lvl}`}{x.dp > 0 && `, ${kinah(x.dp)} DP`}</small></span><b>×{kinah(x.crafts)}</b></label></li>)}</ol></details>}
    </aside>
  </div>;
}
