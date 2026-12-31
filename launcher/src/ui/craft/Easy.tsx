// «Просто»: what to buy, what to do, is it worth selling. No choices to make: always the cheapest road.
import { useEffect, useMemo, useState } from "react";

import { calc, clean, craftsFor, kinah } from "../../core/craft/engine";
import { Field, From, Money, Name, PartPrice, Pic, PROF, Qty, SalePrice, useCraft } from "./kit";
import { learnOf, saleOf, Scrolls } from "./parts";

const EXAMPLES = ["Свиток ускорения III", "Свиток отваги III", "Сок кокоме", "Дрениумовый двуручный меч мастера"];

function useKept(key: string, first: boolean) {
  const [on, set] = useState(() => { try { const x = localStorage.getItem(key); return x === null ? first : x === "1"; } catch { return first; } });
  return [on, (next: boolean) => { set(next); try { localStorage.setItem(key, next ? "1" : ""); } catch { /* storage closed */ } }] as const;
}
const Switch = ({ on, set, children }: { on: boolean; set(v: boolean): void; children: string }) =>
  <label className="cr-switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} /><span>{children}</span></label>;

export function Easy() {
  const s = useCraft(), { id, o: chosen, data } = s;
  const [haveRecipes, setHaveRecipes] = useKept("pulse.craft.easy.recipes", false), [gatherSelf, setGatherSelf] = useKept("pulse.craft.easy.gather", false), [selling, setSelling] = useKept("pulse.craft.easy.sell", true);
  const [qty, setQty] = useState(1), [got, setGot] = useState(() => new Set<string>());
  useEffect(() => { setQty(1); setGot(new Set()); }, [id]);
  const quick = useMemo(() => EXAMPLES.map((name) => data.start.find((x) => data.items.get(x)!.name === name)).filter((x) => x !== undefined), [data]);
  const c = useMemo(() => calc(data.book, { ...chosen, base: "cheap", way: {}, pick: {} }), [data, chosen]); // the cheapest road, whatever was chosen elsewhere
  const r = c.recipeOf(id)!, many = Math.max(1, qty), out = craftsFor(r, many) * r.n;
  const sum = useMemo(() => c.plan([{ id, qty: many }]), [id, many, c]);
  const buys = sum.buys.filter((b) => b.buy > 0), scrolls = learnOf(s, c, sum);
  const gatherable = buys.some((b) => s.spots(b.id).length), self = (x: number) => gatherSelf && s.spots(x).length > 0;
  const recipeCost = haveRecipes ? 0 : scrolls.cost;
  const spent = buys.reduce((t, b) => t + (self(b.id) ? 0 : b.buy * (b.price ?? 0)), 0) + recipeCost;
  const unknown = buys.filter((b) => b.price === null && !self(b.id)).length;
  const price = saleOf(s)(id), net = price === null ? null : clean(out * price, spent, s.fee)!; // without crits: what is sure
  const tick = (k: string) => setGot((was) => { const next = new Set(was); if (!next.delete(k)) next.add(k); return next; });
  return <div className="cr-easy">
    {quick.length > 0 && <div className="cr-quick"><span>Например:</span>{quick.map((x) => <button key={x} className={`chip${x === id ? " on" : ""}`} onClick={() => s.pick(x)}>{s.item(x).name}</button>)}</div>}
    <section className="card">
      <header className="cr-hero"><Pic id={id} size={52} /><div><h2><Name id={id} link /></h2><p>Выйдет {kinah(out)} шт.</p></div><Field label="Сколько нужно"><Qty value={qty} onChange={setQty} /></Field></header>
      <div className="cr-switches">
        {scrolls.list.length > 0 && <Switch on={haveRecipes} set={setHaveRecipes}>Рецепты уже есть</Switch>}
        {gatherable && <Switch on={gatherSelf} set={setGatherSelf}>Соберу сам, что можно</Switch>}
        <Switch on={selling} set={setSelling}>Буду продавать</Switch>
      </div>
    </section>
    <section className="card cr-step"><h3><i>1</i>Купите <small>отмечайте купленное</small></h3>
      <div className="cr-buyrow cr-headrow" aria-hidden="true"><span>Предмет</span><span>За шт.</span><span>Нужно</span><span>Всего</span></div>
      <ul>{buys.map((b) => { const k = `b${b.id}`; return <li key={b.id} className={`cr-buyrow${got.has(k) ? " done" : ""}`}>
        <label><input type="checkbox" checked={got.has(k)} onChange={() => tick(k)} /><Pic id={b.id} /><span className="cr-two"><Name id={b.id} link /><small><From id={b.id} /></small></span></label>
        <PartPrice id={b.id} />
        <b>×{kinah(b.buy)}</b>
        <span className="r">{self(b.id) ? <span className="good">соберу</span> : b.price === null ? <span className="muted">—</span> : <Money n={b.buy * b.price} />}</span></li>; })}</ul>
      {!haveRecipes && scrolls.list.length > 0 && <Scrolls list={scrolls.list} />}
      <p className="cr-total">{recipeCost > 0 && <small>из них рецепты {kinah(recipeCost)}</small>}Всего потратите <Money n={spent} big /></p>
      {unknown > 0 && <small className="warn">Без цены материалов: {unknown}. Впишите её в пустое поле, иначе сумма неполная.</small>}
    </section>
    <section className="card cr-step"><h3><i>2</i>Сделайте по порядку</h3>
      <ol>{sum.steps.map((x, i) => { const k = `s${x.id}`; return <li key={x.id} className={got.has(k) ? "done" : ""}><label><input type="checkbox" checked={got.has(k)} onChange={() => tick(k)} /><em>{i + 1}.</em><Pic id={x.id} />
        <span className="cr-two"><Name id={x.id} link /><small>{x.via ? `крафтите «${s.item(x.via).name}», пока не выпадет этот предмет` : `${PROF[x.prof] ?? x.prof}${x.prof !== "convert" ? ` ${x.lvl}` : ""}`}{x.dp > 0 && `, нужно ${kinah(x.dp)} DP`}</small></span><b>{kinah(x.crafts)} раз</b></label></li>; })}</ol>
    </section>
    {selling && <section className="card cr-step"><h3><i>3</i>Стоит ли продавать?</h3>
      <div className="cr-verdict"><Field label="Готовый продают за (1 шт.)"><SalePrice id={id} label="Цена продажи за штуку" /></Field>
        {net === null ? <p className="muted">Впишите цену с брокера, и я скажу, выгодно ли.</p>
          : net >= 0 ? <p className="good"><b>Выгодно.</b> Заработаете <Money n={net} /></p> : <p className="bad"><b>Не выгодно.</b> Потеряете <Money n={-net} />. Проще купить готовый.</p>}</div>
      {net !== null && unknown > 0 && <small className="warn">Это без материалов, у которых нет цены.</small>}
    </section>}
    <button className="btn" onClick={() => s.open(id)}>Подробный расчёт</button>
  </div>;
}
