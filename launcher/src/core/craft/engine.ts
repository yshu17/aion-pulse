/**
 * The craft calculator («Калькуляторы → Крафт»): what to make, what to buy, what it costs. Pure: a Book in, numbers out.
 *
 *   Book                        the recipes of one side, the lucky results without a recipe of their own, the merchants' prices
 *                               (core/db/craft.ts reads it from pulse.db)
 *   Opts                        what the player set: the way of each part, the stock, own prices, the crit chance, the picked recipe
 *   calc(book, opts) -> Calc    remembers what it counted: make a new one when the book or the options change
 *       wayOf / recipeOf / priceOf / unit / craftUnit    one thing: craft, buy or gather, by which recipe, for how much
 *       tree(id, need) -> Node                           the chain under one thing
 *       plan(targets) -> Plan                            all the things together: purchases, crafts in order, kinah, divine power
 *       unknown(id) -> n                                 how many different parts of its chain have no price
 *   earned(recipe, …) / clean(income, spent, fee)        the income with the lucky share, what is left after the broker
 *   craftsFor(recipe, qty) -> n                        the whole crafts that give at least `qty` pieces
 *   outcome(made, spent, fee, sale, rest) -> Outcome   what came out of the crafts with the crits that happened, and what is left
 *   critsToZero(one, spent, fee, sale, rest) -> n      how many crits pay the materials back
 *   kinah(n) / readKinah(text)                           «1 200 000» out; «2kk», «350к», «1 200 000» in
 *
 * An unknown price counts as 0 and is counted in `unknown`: the screen says so.
 */

/** The scroll that teaches a recipe: its price (kinah or Abyss points; neither: an exchange or not sold) and who sells it on the map. */
export interface Scroll { id: number; price: number | null; ap: number; sellers: string[] }
export interface Recipe { id: number; n: number; prof: string; lvl: number; combo: number[]; dp: number; parts: [number, number][]; scroll: Scroll | null }
export interface Book { recipes: Map<number, Recipe[]>; lucky: Map<number, number>; shop(id: number): number | null }

/** `gather`: the player collects it on the map, for nothing; only ever the player's own choice (the screen knows what can be gathered). */
export type Way = "craft" | "buy" | "gather";
export interface Opts { base: "cheap" | "self"; way: Record<number, Way>; have: Record<number, number>; price: Record<number, number>; crit: number; pick: Record<number, number> }
export const START_OPTS: Opts = { base: "cheap", way: {}, have: {}, price: {}, crit: 10, pick: {} };

/** `via`: the usual thing whose lucky craft gives this one; `choice`: it can be both made and bought. */
export interface Node { id: number; key: string; need: number; way: Way; crafts: number; via: number | null; cost: number; kids: Node[]; choice: boolean }
export interface Buy { id: number; need: number; have: number; buy: number; price: number | null; gather: boolean }
export interface Step { id: number; via: number | null; crafts: number; out: number; dp: number; prof: string; lvl: number }
export interface Plan { buys: Buy[]; steps: Step[]; total: number; dp: number; unknown: number }

export type Calc = ReturnType<typeof calc>;

export function calc(book: Book, o: Opts) {
  const { recipes, lucky } = book;
  const canCraft = (id: number) => recipes.has(id) || lucky.has(id);
  const priceOf = (id: number): number | null => o.price[id] ?? book.shop(id);

  const chosen = new Map<number, Recipe>();
  /** The recipe in use: the player's choice, else the cheaper one. */
  function recipeOf(id: number): Recipe | undefined {
    const all = recipes.get(id);
    if (!all || all.length === 1) return all?.[0];
    const own = all.find((r) => r.id === o.pick[id]);
    if (own) return own;
    const known = chosen.get(id);
    if (known) return known;
    chosen.set(id, all[0]); // a circle of recipes ends here
    const best = all.reduce((a, b) => (partsCost(b) / b.n < partsCost(a) / a.n ? b : a));
    chosen.set(id, best);
    return best;
  }

  /** «k usual ones make the shining one», and the usual craft may give the shining one at once: usual crafts per one. */
  function fusion(id: number): { base: number; per: number } | null {
    const r = recipeOf(id);
    if (!r || r.parts.length !== 1 || r.n !== 1) return null;
    const [base, k] = r.parts[0];
    if (!recipeOf(base)?.combo.includes(id) || wayOf(base) !== "craft") return null;
    const p = o.crit / 100;
    return { base, per: 1 / (p + (1 - p) / k) };
  }

  const units = new Map<number, number>();
  /** The price of one by the chosen way. */
  function unit(id: number): number {
    const known = units.get(id);
    if (known !== undefined) return known;
    units.set(id, priceOf(id) ?? 0); // a circle of recipes ends here
    const way = wayOf(id), value = way === "gather" ? 0 : way === "craft" ? craftUnit(id) : priceOf(id) ?? 0;
    units.set(id, value);
    return value;
  }
  function partsCost(r: Recipe): number { return r.parts.reduce((sum, [p, n]) => sum + unit(p) * n, 0); }
  function craftUnit(id: number): number {
    const r = recipeOf(id);
    if (!r) return o.crit > 0 && lucky.has(id) ? partsCost(recipeOf(lucky.get(id)!)!) / (o.crit / 100) : Infinity;
    const f = fusion(id);
    return f ? unit(f.base) * f.per : partsCost(r) / r.n;
  }

  const deciding = new Set<number>();
  const ways = new Map<number, Way>();
  function wayOf(id: number): Way {
    if (o.way[id] === "gather") return "gather";
    if (!canCraft(id)) return "buy";
    if (o.way[id]) return o.way[id];
    const price = priceOf(id);
    if (price === null) return "craft";
    if (o.base === "self" && recipes.get(id)?.[0].prof !== "convert") return "craft";
    const known = ways.get(id);
    if (known) return known;
    if (deciding.has(id)) return "buy";
    deciding.add(id);
    const way: Way = craftUnit(id) < price ? "craft" : "buy";
    deciding.delete(id);
    if (!deciding.size) ways.set(id, way); // inside a circle the answer may be a half-way one
    return way;
  }

  /** `need` of a thing made in full: the number of crafts and the parts they take. */
  function make(id: number, need: number): { crafts: number; via: number | null; parts: [number, number][] } {
    const r = recipeOf(id);
    if (!r) {
      const via = lucky.get(id)!, crafts = Math.ceil(need / Math.max(o.crit / 100, .01));
      return { crafts, via, parts: recipeOf(via)!.parts.map(([p, n]) => [p, n * crafts]) };
    }
    const f = fusion(id);
    if (f) {
      const usual = Math.ceil(need * f.per - 1e-9);
      return { crafts: Math.max(0, need - Math.floor(usual * o.crit / 100)), via: null, parts: [[f.base, usual]] };
    }
    const crafts = Math.ceil(need / r.n);
    return { crafts, via: null, parts: r.parts.map(([p, n]) => [p, n * crafts]) };
  }

  function tree(id: number, need: number, key = "r", path: number[] = []): Node {
    const root = path.length === 0;
    const way = root ? "craft" : path.includes(id) ? "buy" : wayOf(id);
    const made = way === "craft" ? make(id, need) : null;
    return {
      id, key, need, way, crafts: made?.crafts ?? 0, via: made?.via ?? null, choice: !root && canCraft(id),
      cost: need * (root ? craftUnit(id) : unit(id)),
      kids: made ? made.parts.map(([p, n], i) => tree(p, n, `${key}.${i}`, [...path, id])) : [],
    };
  }

  /** All the targets together: a part of two things is counted once, the stock is taken off, crafts are rounded up. */
  function plan(targets: { id: number; qty: number }[]): Plan {
    const order: number[] = [], seen = new Set<number>(), done = new Set<number>();
    const first = new Set(targets.map((t) => t.id));
    const way = (id: number): Way => (first.has(id) && canCraft(id) ? "craft" : wayOf(id));
    const walk = (id: number) => {
      if (seen.has(id)) return;
      seen.add(id);
      if (way(id) === "craft") for (const [p] of make(id, 1).parts) walk(p);
      order.unshift(id);
    };
    targets.forEach((t) => walk(t.id));
    const demand = new Map<number, number>();
    const want = (id: number, n: number) => demand.set(id, (demand.get(id) ?? 0) + n);
    targets.forEach((t) => want(t.id, t.qty));
    const buys: Buy[] = [], steps: Step[] = [];
    const purchase = (id: number, need: number, gather = false) => {
      const have = Math.min(o.have[id] ?? 0, need);
      buys.push({ id, need, have, buy: need - have, price: priceOf(id), gather });
    };
    for (const id of order) {
      const need = demand.get(id) ?? 0;
      done.add(id);
      if (!need) continue;
      if (way(id) !== "craft") { purchase(id, need, way(id) === "gather"); continue; }
      const rest = need - (first.has(id) ? 0 : Math.min(o.have[id] ?? 0, need));
      if (!rest) continue;
      const made = make(id, rest), r = recipeOf(made.via ?? id)!;
      for (const [p, n] of made.parts) if (done.has(p)) purchase(p, n); else want(p, n); // a part above itself (a circle) is bought
      if (made.crafts > 0) steps.unshift({ id, via: made.via, crafts: made.crafts, out: made.via ? rest : made.crafts * r.n, dp: r.dp * made.crafts, prof: r.prof, lvl: r.lvl });
    }
    return {
      buys, steps, dp: steps.reduce((s, x) => s + x.dp, 0),
      total: buys.reduce((s, b) => s + (b.gather ? 0 : b.buy * (b.price ?? 0)), 0), unknown: buys.filter((b) => b.buy > 0 && !b.gather && b.price === null).length,
    };
  }

  /** The parts without a price in the chain of one thing, each once: the light half of `plan`, for lists of thousands. */
  function unknown(id: number): number {
    const seen = new Set<number>([id]);
    let n = 0;
    const walk = (x: number) => {
      for (const [p] of recipeOf(x)?.parts ?? recipeOf(lucky.get(x) ?? -1)?.parts ?? []) {
        if (seen.has(p)) continue;
        seen.add(p);
        const way = wayOf(p);
        if (way === "craft") walk(p); else if (way === "buy" && priceOf(p) === null) n++;
      }
    };
    walk(id);
    return n;
  }

  return { canCraft, priceOf, recipeOf, unit, craftUnit, wayOf, tree, plan, unknown };
}

/**
 * The income for `out` things: `crit` percent of them come out lucky and go at their own price (unknown: at the usual one).
 * null: neither price is known.
 */
export function earned(r: Recipe, id: number, out: number, crit: number, sale: (id: number) => number | null): number | null {
  const lucky = r.combo[0], p = lucky === undefined ? 0 : crit / 100;
  const usual = sale(id), better = lucky === undefined ? null : sale(lucky);
  if (usual === null && better === null) return null;
  return out * ((usual ?? 0) * (1 - p) + (better ?? usual ?? 0) * p);
}
/** What is left: the income without the broker's percent, minus what was spent. */
export const clean = (income: number | null, spent: number, fee: number): number | null => (income === null ? null : income * (1 - fee / 100) - spent);

/** The whole crafts that give at least `qty` pieces: one at the least. */
export const craftsFor = (r: Recipe, qty: number): number => Math.max(1, Math.ceil(qty / r.n));

/** A thing that was made: `crafts` times, `crits` of them lucky (a part of a crit gives the average of a chance). */
export interface Made { r: Recipe; id: number; crafts: number; crits: number }
/** The pieces of both kinds, what they are sold for, the broker's part, what is left. */
export interface Outcome { usualN: number; luckyN: number; usual: number; lucky: number; fee: number; net: number }
/** `rest`: the usual pieces are sold too. A lucky thing without a price goes at the usual one, an unknown price counts as 0. */
export function outcome(made: Made[], spent: number, fee: number, sale: (id: number) => number | null, rest: boolean): Outcome {
  const sum = { usualN: 0, luckyN: 0, usual: 0, lucky: 0 };
  for (const { r, id, crafts, crits } of made) {
    const best = r.combo[0], hits = best === undefined ? 0 : Math.min(crafts, crits), usual = sale(id) ?? 0;
    const luckyN = hits * r.n, usualN = (crafts - hits) * r.n;
    sum.usualN += usualN;
    sum.luckyN += luckyN;
    if (rest) sum.usual += usualN * usual;
    if (best !== undefined) sum.lucky += luckyN * (sale(best) ?? usual);
  }
  const income = sum.usual + sum.lucky, part = income * fee / 100;
  return { ...sum, fee: part, net: income - part - spent };
}
/** The crits at which nothing is lost: 0 when none are needed, null when even all the crafts lucky do not pay. */
export function critsToZero(one: Made, spent: number, fee: number, sale: (id: number) => number | null, rest: boolean): number | null {
  const net = (crits: number) => outcome([{ ...one, crits }], spent, fee, sale, rest).net, none = net(0), gain = net(1) - none;
  if (none >= 0) return 0;
  const need = gain > 0 ? Math.ceil(-none / gain - 1e-9) : Infinity;
  return need <= one.crafts ? need : null;
}

export const kinah = (n: number): string => (Number.isFinite(n) ? Math.round(n).toLocaleString("ru-RU") : "—");
/** A price as players write it in the chat; empty or wrong: null. */
export function readKinah(text: string): number | null {
  const m = /^([\d.,]+)([кk]*)$/i.exec(text.replace(/\s/g, ""));
  if (!m) return null;
  const n = Number(m[1].replace(",", ".")) * 1000 ** m[2].length;
  return Number.isFinite(n) ? Math.round(n) : null;
}
