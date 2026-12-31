// «Мои цены»: every price the player typed, for buying and for selling, to look through, change and remove.
import { useMemo, useState } from "react";

import { Modal } from "./help";
import { Name, PartPrice, Pic, SalePrice, useCraft } from "./kit";

type Kind = "buy" | "sale";
export function MyPrices({ onClose }: { onClose(): void }) {
  const s = useCraft(), { data, o, sale } = s;
  // taken once: a row whose field is emptied for a moment does not vanish from under the cursor
  const [rows, setRows] = useState(() => ([["sale", sale], ["buy", o.price]] as [Kind, Record<number, number>][])
    .flatMap(([kind, prices]) => Object.keys(prices).map(Number).filter((id) => data.items.has(id)).map((id) => ({ kind, id })))
    .sort((a, b) => s.item(a.id).name.localeCompare(s.item(b.id).name, "ru")));
  const [text, setText] = useState(""), [sure, setSure] = useState(false);
  const plain = (t: string) => t.toLowerCase().replace(/ё/g, "е");
  const shown = useMemo(() => rows.filter((x) => plain(s.item(x.id).name).includes(plain(text.trim()))), [rows, text, s]);
  const drop = (kind: Kind, id: number) => {
    if (kind === "sale") s.setSale(id, null); else { const price = { ...o.price }; delete price[id]; s.set({ price }); }
    setRows((was) => was.filter((x) => x.kind !== kind || x.id !== id));
  };
  return <Modal label="Мои цены" wide onClose={onClose}>
    <button className="x cr-close" aria-label="Закрыть" title="Закрыть" onClick={onClose}>✕</button>
    <h2>Мои цены</h2>
    <p className="cr-hint">Всё, что ты ввёл сам. Хранится на этом компьютере и подставляется во все рецепты. Если цену удалить, вернётся цена торговца.</p>
    {rows.length > 0 && <input className="field" aria-label="Найти в моих ценах" placeholder="Найти предмет" value={text} onChange={(e) => setText(e.target.value)} />}
    {shown.length > 0 ? <div className="cr-mylist"><div className="cr-myrow cr-headrow"><span>Предмет</span><span>Для чего</span><span className="r">Цена за 1</span><span /></div>
      {shown.map(({ kind, id }) => <div key={`${kind}${id}`} className="cr-myrow"><span className="cr-cell-name"><Pic id={id} /><Name id={id} link /></span><span className="muted">{kind === "sale" ? "продажа" : "покупка"}</span>
        {kind === "sale" ? <SalePrice id={id} label={`Цена продажи: ${s.item(id).name}`} /> : <PartPrice id={id} />}
        <button className="x" aria-label={`Удалить цену: ${s.item(id).name}`} title="Удалить цену" onClick={() => drop(kind, id)}>✕</button></div>)}</div>
      : <p className="cr-empty">{rows.length ? "Ничего не нашлось." : "Пока пусто. Впиши любую цену в калькуляторе, и она появится здесь."}</p>}
    <footer>{rows.length > 0 && <button className={`btn${sure ? " danger" : ""}`} onBlur={() => setSure(false)} onClick={() => { if (!sure) { setSure(true); return; } s.clearPrices(); setRows([]); setSure(false); }}>{sure ? "Точно удалить все?" : "Удалить все"}</button>}
      <span className="spacer" /><button className="btn primary" onClick={onClose}>Готово</button></footer>
  </Modal>;
}
