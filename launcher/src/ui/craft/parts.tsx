// What two or three views of the craft calculator share: the sale prices, the profit bar, the recipes to buy, the choice of a recipe.
import { earned, kinah, type Calc, type Plan, type Recipe, type Scroll } from "../../core/craft/engine";
import { Money, Name, NpcLink, Pic, PROF, Seg, useCraft, type CraftState } from "./kit";

/** What one thing is sold for: the player's price, else the merchant's; null when nobody knows. */
export const saleOf = (s: CraftState) => (id: number): number | null => s.sale[id] ?? s.data.book.shop(id);
export const incomeOf = (s: CraftState, c: Calc, id: number, out: number): number | null => earned(c.recipeOf(id)!, id, out, s.o.crit, saleOf(s));

export const about = (r: Recipe) => `${PROF[r.prof] ?? r.prof}${r.prof === "convert" ? "" : ` ${r.lvl}`}`;

/** A green or red bar; `of` is the share that fills it. */
export const Share = ({ share, of, short }: { share: number; of: number; short?: boolean }) =>
  <span className="cr-share"><i className={share < 0 ? "bad" : ""} style={{ width: `${Math.max(3, Math.min(1, Math.abs(share) / of) * 100)}%` }} /><em>{share > 0 && "+"}{kinah(share * 100)}%{!short && " на вложенное"}</em></span>;

/** Two recipes of one thing: the cheaper one is taken until the player chooses. */
export function Ways({ id }: { id: number }) {
  const s = useCraft(), all = s.data.book.recipes.get(id);
  if (!all || all.length < 2) return null;
  const alone = (value: (r: Recipe) => number) => new Set(all.map(value)).size === all.length;
  const label = (r: Recipe, i: number) => (alone((x) => x.n) ? `по ${r.n}` : alone((x) => x.lvl) ? `рец. ${r.lvl}` : `рец. ${i + 1}`);
  return <Seg small group={`pick-${id}`} value={String(s.c.recipeOf(id)!.id)} onChange={(x) => s.set({ pick: { ...s.o.pick, [id]: Number(x) } })}
    options={all.map((r, i) => [String(r.id), label(r, i), `${r.parts.map(([p, n]) => `${s.item(p).name} ×${n}`).join("\n")}\nВыходит ${r.n} шт.`])} />;
}

export interface Learn { recipe: number; product: number; scroll: Scroll }
/** The recipes the plan's steps need that have a scroll in the database, each once; what is still to be paid for them. */
export function learnOf(s: CraftState, c: Calc, sum: Plan) {
  const all = new Map<number, Learn>();
  for (const x of sum.steps) {
    const product = x.via ?? x.id, r = c.recipeOf(product);
    if (r?.scroll) all.set(r.id, { recipe: r.id, product, scroll: r.scroll });
  }
  const list = [...all.values()].sort((a, b) => (b.scroll.price ?? 0) - (a.scroll.price ?? 0));
  return { list, cost: list.reduce((t, x) => t + (s.learned[x.recipe] ? 0 : x.scroll.price ?? 0), 0) };
}

/** What a recipe's scroll costs: kinah, Abyss points, or other things. */
export const ScrollCost = ({ scroll }: { scroll: Scroll }) => (scroll.price !== null ? <Money n={scroll.price} />
  : scroll.ap > 0 ? <small>{kinah(scroll.ap)} AP</small> : scroll.sellers.length ? <small>обмен</small> : <span className="muted">—</span>);

export function Scrolls({ list }: { list: Learn[] }) {
  const s = useCraft(), all = list.every((x) => s.learned[x.recipe]);
  return <><h3 className="cr-buyhead"><span>Рецепты <small>галочка: уже есть</small></span><button className="cr-all" onClick={() => s.learn(list.map((x) => x.recipe), !all)}>{all ? "снять все" : "все есть"}</button></h3>
    <ul className="cr-scrolls">{list.map((x) => <li key={x.recipe} className={s.learned[x.recipe] ? "done" : ""}><label>
      <input type="checkbox" checked={!!s.learned[x.recipe]} onChange={(e) => s.learn([x.recipe], e.target.checked)} /><Pic id={x.product} size={22} />
      <span className="cr-two"><Name id={x.product} /><small>{x.scroll.sellers.length ? <NpcLink id={x.scroll.sellers[0]} /> : "точка продавца неизвестна"}</small></span>
      <span className="r"><ScrollCost scroll={x.scroll} /></span></label></li>)}</ul></>;
}
