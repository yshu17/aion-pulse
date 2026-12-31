// The first-run tour of the craft calculator and the small card a click on an item opens (with the way into «База данных»).
import { useEffect, useRef, useState, type ReactNode } from "react";

import { kinah } from "../../core/craft/engine";
import { itemSpec } from "../specs";
import { Money, Name, NpcLink, Pic, useCraft } from "./kit";
import { about, ScrollCost } from "./parts";
import clip1 from "./tour/1.webp";
import clip2 from "./tour/2.webp";
import clip3 from "./tour/3.webp";
import clip4 from "./tour/4.webp";
import clip5 from "./tour/5.webp";
import still1 from "./tour/1-still.webp";
import still2 from "./tour/2-still.webp";
import still3 from "./tour/3-still.webp";
import still4 from "./tour/4-still.webp";
import still5 from "./tour/5-still.webp";

export function Modal({ label, onClose, wide, children }: { wide?: boolean; label: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={`cr cr-modal card${wide ? " wide" : ""}`} aria-label={label} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}><div>{children}</div></dialog>;
}

const STEPS: { title: string; clip: string; still: string; lines: string[] }[] = [
  { title: "Выберите, что делать", clip: clip1, still: still1, lines: ["Не хотите считать: вкладка «Просто» всё скажет по шагам.", "Наберите название в поиске сверху. Предмет появится вкладкой.", "Можно держать несколько предметов: список покупок будет общий.", "«Не считать» убирает предмет из сумм и покупок."] },
  { title: "Цепочка крафта", clip: clip2, still: still2, lines: ["В каждой строке выберите «Делать» или «Купить». То, что растёт на карте, можно «Собрать»: тогда оно бесплатно.", "Цену торговца можно изменить прямо в поле. Очистите поле, и она вернётся.", "Клик по значку предмета открывает его карточку, по имени торговца или «сбор» — карту."] },
  { title: "Справа итог", clip: clip3, still: still3, lines: ["Таблица идёт по порядку: продажа, комиссия, материалы, внизу итог.", "Зелёный столбец: ни одного крита. Жёлтый: с критами, которые вы вписали в «Из них с критом».", "В «Есть» впишите, что уже лежит в кубе. Все введённые цены лежат в «Мои цены» сверху."] },
  { title: "Настройки сверху", clip: clip5, still: still5, lines: ["«Как дешевле»: калькулятор сам решает, купить деталь или сделать. «Делать всё»: всё делаете сами.", "Шанс крита: как часто вместо обычного предмета выходит сияющий. Обычно он дороже.", "Комиссия: сколько брокер берёт с продажи. 2% значит: продали за 100, получили 98.", "DP: божественная сила, она нужна для обработки материалов."] },
  { title: "Вкладка «Выгода»", clip: clip4, still: still4, lines: ["Здесь все рецепты. Впишите цены продажи того, что интересно.", "«Без крита»: сколько останется точно. «С критом»: сколько в среднем при вашем шансе крита.", "«Открыть в крафте» переносит предмет на вкладку «Крафт»."] },
];
export function Tour({ quiet, onClose }: { quiet: boolean; onClose(quiet: boolean): void }) {
  const [step, setStep] = useState(0), [no, setNo] = useState(quiet);
  const { title, clip, still, lines } = STEPS[step], last = step === STEPS.length - 1;
  return <Modal label="Как пользоваться калькулятором" wide onClose={() => onClose(no)}>
    <button className="x cr-close" aria-label="Закрыть" title="Закрыть" onClick={() => onClose(no)}>✕</button>
    <p className="cr-dots" aria-label={`Шаг ${step + 1} из ${STEPS.length}`}>{STEPS.map((_, i) => <i key={i} className={i <= step ? "on" : ""} />)}</p>
    <h2>{title}</h2>
    <picture key={step}><source media="(prefers-reduced-motion: reduce)" srcSet={still} /><img className="cr-clip" src={clip} width={720} height={405} alt={`Пример: ${title.toLowerCase()}`} /></picture>
    <ul>{lines.map((x) => <li key={x}>{x}</li>)}</ul>
    <footer><label className="cr-skip"><input type="checkbox" checked={no} onChange={(e) => setNo(e.target.checked)} />Не показывать снова</label><span className="spacer" />
      {step > 0 ? <button className="btn" onClick={() => setStep(step - 1)}>Назад</button> : <button className="btn" onClick={() => onClose(no)}>Пропустить</button>}
      <button className="btn primary" autoFocus onClick={() => (last ? onClose(no) : setStep(step + 1))}>{last ? "Понятно" : "Дальше"}</button></footer>
  </Modal>;
}

/** The numbers of the item's card in the database («Физ. атака», «Скорость +22%» …), at most sixteen. */
function useStats(id: number): [string, string][] {
  const [stats, setStats] = useState<{ id: number; pairs: [string, string][] } | null>(null);
  useEffect(() => {
    let alive = true;
    itemSpec(String(id)).then(({ spec }) => {
      if (alive) setStats({ id, pairs: ((spec?.blocks ?? []) as { kind: string; pairs?: [string, string][] }[]).filter((b) => b.kind === "grid").flatMap((b) => b.pairs ?? []).slice(0, 16) });
    });
    return () => { alive = false; };
  }, [id]);
  return stats?.id === id ? stats.pairs : [];
}

export function DbCard({ id, onClose, onDb }: { id: number; onClose(): void; onDb(): void }) {
  const s = useCraft(), { data, item, spots, zone, learned, learn } = s, { name, lvl } = item(id);
  const stats = useStats(id), shop = data.book.shop(id), recipe = data.book.recipes.has(id) ? s.c.recipeOf(id)! : null;
  const used = [...data.book.recipes].filter(([, all]) => all.some((r) => r.parts.some(([p]) => p === id))).map(([x]) => x);
  return <Modal label={name} onClose={onClose}>
    <header><Pic id={id} size={48} /><div><h2><Name id={id} /></h2><small>{lvl ? `уровень ${lvl}` : "без уровня"}</small></div><button className="x" aria-label="Закрыть" onClick={onClose}>✕</button></header>
    <div className="cr-dbbody">
      {stats.length > 0 && <dl>{stats.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {shop !== null ? <><p>У торговца: <Money n={shop} /></p><p className="cr-links">{data.sellers.get(id)!.map((n) => <NpcLink key={n} id={n} />)}</p></> : <p>Торговцы не продают: покупают у игроков{spots(id).length ? ", собирают" : ""}{recipe ? ", делают" : " или выбивают с монстров"}.</p>}
      {spots(id).length > 0 && <><h3>Собрать самому</h3><ul>{spots(id).map((p, i) => <li key={`${p.map_id}|${p.layer}`}><button type="button" className="cr-link" data-map={`spot:${id}:${i}`}>{p.node} · {zone(p.map_id)}</button><small>навык сбора от {p.lvl}</small></li>)}</ul></>}
      {recipe && <><h3>Делается из <small>{about(recipe)}</small></h3><ul>{recipe.parts.map(([p, n]) => <li key={p}><Pic id={p} size={22} /><Name id={p} link /><b>×{kinah(n)}</b></li>)}</ul></>}
      {recipe && <><h3>Рецепт</h3>{!recipe.scroll ? <p>Свитка рецепта в базе нет.</p> : <div className="cr-recipe">
        <p className="cr-links">{recipe.scroll.sellers.length ? <>Купить: {recipe.scroll.sellers.map((n) => <NpcLink key={n} id={n} />)}</> : "Точка продавца рецепта неизвестна."}<ScrollCost scroll={recipe.scroll} /></p>
        <label className="cr-skip"><input type="checkbox" checked={!!learned[recipe.id]} onChange={(e) => learn([recipe.id], e.target.checked)} />Уже куплен</label></div>}</>}
      {used.length > 0 && <><h3>Нужен для <small>{used.length}</small></h3><ul>{used.slice(0, 8).map((x) => <li key={x}><Pic id={x} size={22} /><Name id={x} link /></li>)}</ul>{used.length > 8 && <small>и ещё {used.length - 8}</small>}</>}
    </div>
    <footer><button className="btn" onClick={onDb}>Открыть в БД</button><span className="spacer" />{recipe && <button className="btn primary" onClick={() => { onClose(); s.open(id); }}>Открыть в крафте</button>}</footer>
  </Modal>;
}
