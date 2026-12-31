// How much is made and what comes of it: the fields over the numbers, and the table «С критом / Без крита».
// «Крафт» and «Выгода» show the same two blocks; the counting is core/craft/engine.ts `outcome`.
import { craftsFor, critsToZero, kinah, outcome, type Made, type Outcome, type Recipe } from "../../core/craft/engine";
import { plural } from "../../core/text";
import { Qty, SalePrice, Seg, useCraft } from "./kit";
import { saleOf } from "./parts";

const MAX = 9999; // pieces, as save.ts keeps them
const crafts = (n: number) => plural(n, "крафт", "крафта", "крафтов");

/** The quantity in crafts or pieces, the crits that happened, the sale prices. A thing without a crit has no crit fields. */
export function Setup({ r, id, qty, crits, onQty, onCrits }: { r: Recipe; id: number; qty: number; crits: number; onQty(n: number): void; onCrits(n: number): void }) {
  const s = useCraft(), lucky = r.combo[0], n = craftsFor(r, qty), pieces = s.unit === "item";
  const note = r.n === 1 ? null : pieces ? `${crafts(n)}, ${kinah(n * r.n)} шт.` : `${kinah(n * r.n)} шт.`;
  return <div className="cr-setupbox"><div className={`cr-setup${lucky === undefined ? "" : " lucky"}`}>
    <div className="cr-cell unit"><span>Считать</span><Seg group="unit" value={s.unit} onChange={s.setUnit} options={[["craft", "Крафты", "Сколько раз крафтить"], ["item", "Штуки", "Сколько штук нужно: округлится вверх до целого крафта"]]} /></div>
    <div className="cr-cell"><span title={note ? `За один крафт ${r.n} шт.` : undefined}>{pieces ? "Штук" : "Крафтов"}{note && <small>{note}</small>}</span>
      {pieces ? <Qty label="Сколько штук" max={MAX} value={qty} onChange={onQty} />
        : <Qty label="Сколько крафтов" max={Math.floor(MAX / r.n)} value={qty && n} onChange={(x) => onQty(x * r.n)} />}</div>
    {lucky !== undefined && <div className="cr-cell"><span title="Сколько крафтов уже дали сияющий предмет">Из них с критом</span><Qty label="Сколько крафтов с критом" min={0} max={n} value={Math.min(crits, n)} onChange={onCrits} /></div>}
    <label className="cr-cell"><span>{lucky === undefined ? "Продам за 1" : "Обычный, за 1"}</span><SalePrice id={id} label="Цена продажи за штуку" /></label>
    {lucky !== undefined && <label className="cr-cell"><span title={s.item(lucky).name}>Сияющий, за 1</span><SalePrice id={lucky} label={`Цена продажи: ${s.item(lucky).name}`} empty="как обычный" /></label>}
  </div></div>;
}

const less = (n: number) => (Math.round(n) ? `−${kinah(n)}` : "0");
const signed = (n: number) => (Math.round(n) < 0 ? less(-n) : kinah(Math.abs(n)));

/** The way from the sales to what is left, line by line; with a crit in two columns: the crits that happened and none at all. */
export function Totals({ made, spent, scrolls = 0, unknown }: { made: Made[]; spent: number; scrolls?: number; unknown: number }) {
  const s = useCraft(), sale = saleOf(s), total = spent + scrolls;
  const crit = made.some((x) => x.r.combo[0] !== undefined), rest = !crit || s.rest, one = made.length === 1 ? made[0] : null;
  const count = (crits: (x: Made) => number) => outcome(made.map((x) => ({ ...x, crits: crits(x) })), total, s.fee, sale, rest);
  const plain = count(() => 0), cols = crit ? [count((x) => x.crits), plain] : [plain];
  const row = (label: string, value: (x: Outcome) => string, look?: string) => <tr className={look}><th scope="row">{label}</th>{cols.map((x, i) => <td key={i}>{value(x)}</td>)}</tr>;
  const need = one && crit && plain.net < 0 ? critsToZero(one, total, s.fee, sale, rest) : 0;
  const unsold = rest ? made.filter((x) => sale(x.id) === null).length : 0;
  return <div className="cr-totals">
    <table className={`cr-sum${crit ? " two" : ""}`}>
      <thead><tr><th scope="col">Чистыми{made.length > 1 && <small> за {plural(made.length, "предмет", "предмета", "предметов")}</small>}</th>{crit && <><th scope="col" className="lucky">С критом</th><th scope="col" className="plain">Без крита</th></>}</tr></thead>
      <tbody>
        {row(crit ? "Обычные, шт." : "Выйдет, шт.", (x) => kinah(x.usualN))}
        {crit && row("Сияющие, шт.", (x) => kinah(x.luckyN))}
        {row(crit ? "Продажа обычных" : "Продажа", (x) => (rest ? kinah(x.usual) : "—"))}
        {crit && row("Продажа сияющих", (x) => kinah(x.lucky))}
        {row(`Комиссия ${s.fee}%`, (x) => less(x.fee))}
        {row("Материалы", () => less(spent))}
        {scrolls > 0 && row("Рецепты", () => less(scrolls))}
      </tbody>
      <tfoot>
        <tr className="total"><th scope="row">Итого</th>{cols.map((x, i) => <td key={i} className={x.net < 0 ? "bad" : crit && !i ? "lucky" : "plain"}>{signed(x.net)}</td>)}</tr>
        {one && one.crafts > 1 && row("за 1 крафт", (x) => signed(x.net / one.crafts), "small")}
        {total > 0 && row("на вложенное", (x) => `${x.net > 0 ? "+" : ""}${signed(x.net / total * 100)}%`, "small")}
      </tfoot>
    </table>
    {crit && <label className="cr-check"><input type="checkbox" checked={s.rest} onChange={(e) => s.setRest(e.target.checked)} />Обычные тоже продаю</label>}
    {crit && <p className="cr-hint">В среднем при шансе крита {s.o.crit}%: {signed(count((x) => x.crafts * s.o.crit / 100).net)}.{need === null ? " Даже если кританёт каждый, в ноль не выйти." : need > 0 && ` Чтобы выйти в ноль, нужно критов: ${kinah(need)}.`}</p>}
    {unsold > 0 && <p className="cr-hint warn">Нет цены продажи{made.length > 1 && ` у ${unsold} из ${made.length}`}: посчитано как 0.</p>}
    {unknown > 0 && <p className="cr-hint warn">Материалов без цены: {unknown}. Итог посчитан без них.</p>}
  </div>;
}
