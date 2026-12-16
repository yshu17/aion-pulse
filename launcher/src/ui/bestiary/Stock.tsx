// «Товары» of an NPC: a merchant's goods as compact cards — the item's level, the level it may be used from, who may use it, its
// price in the currency of the trade (docs/concepts/item-price-level). Two columns, three and four as the card widens; a search,
// «Мне подходит» for the chosen class and level, a sort; the pointer rests on a card for the item's full card (the database's),
// a click opens it a little for the facts and two actions: «В экипировку» and «Показать в БД».
import kinah from "../../assets/kinah.png";
import abyss from "../../assets/abyss-points.png";
import { PRICES, TAX } from "../../core/bestiary/stock";
import { useEffect, useState } from "react";
import { m } from "motion/react";

import { RARITY } from "../../core/bestiary/card";
import { arrange, CLASS_ABBR, CLASS_GROUP, CLASS_NAMES, goodView, tooEarly, verdict, canUse, type GoodView, type Me, type SortKey } from "../../core/bestiary/stock";
import { rarityClass } from "../../core/bestiary/view";
import type { Detail } from "../../core/bestiary/card";
import { iconUrl } from "../data";
import { row } from "../fx";
import { IconSearch } from "../icons";
import { useHoverTip } from "../gear/HoverTip";
import { useOpenRef } from "../map/placeLink";

const SHOWN = 400; // a merchant sells at most a few hundred; the search narrows them
const fmt = (n: number) => n.toLocaleString("ru-RU");
const SORTS: [SortKey, string][] = [["ord", "Как в игре"], ["lvl", "Уровень"], ["price", "Цена"], ["name", "Название"]];
const LEVELS = Array.from({ length: 55 }, (_, i) => i + 1);

function Pic({ game }: { game?: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (game) iconUrl(game).then((got) => { if (alive) setUrl(got); });
    return () => { alive = false; };
  }, [game]);
  return url ? <img className="stk-pic" src={url} alt="" draggable={false} decoding="async" loading="lazy" /> : <span className="stk-pic blank" aria-hidden="true" />;
}

function Price({ v }: { v: GoodView }) {
  if (v.kind === "x") return <span className="stk-price x" title="В клиенте нет цены обмена: что отдать, пишет сервер">обмен</span>;
  if (!v.amount) return <span className="stk-price x">—</span>;
  if (v.kind === "a") return <span className="stk-price a" title={`Очки Бездны${v.currency ? ` и ${v.currency}` : ""}`}>{fmt(v.amount)} <img className="stk-coin" src={abyss} alt="ОБ" draggable={false} /></span>;
  if (v.kind === "e") return <span className="stk-price e" title={v.currency}>{fmt(v.amount)} ●</span>;
  return <span className="stk-price k" title={`Как в игре при ценах ${PRICES}% и налоге ${TAX}%. Скупка торговцем: ${fmt(v.buyback)}`}>{fmt(v.amount)} <img className="stk-coin" src={kinah} alt="кинар" draggable={false} />{v.pack > 1 && <small> / {fmt(v.pack)} шт.</small>}</span>;
}

const Chip = ({ k, me, full }: { k: number; me: Me; full?: boolean }) => (
  <i className={`g${CLASS_GROUP[k]}${k === me.cls ? " me" : ""}`} title={full ? undefined : CLASS_NAMES[k]}>{full ? CLASS_NAMES[k] : CLASS_ABBR[k]}</i>
);

export function Stock({ detail }: { detail: Detail }) {
  const open = useOpenRef();
  const tip = useHoverTip(null);
  const [q, setQ] = useState("");
  const [fit, setFit] = useState(false);
  const [me, setMe] = useState<Me>({ cls: -1, level: 50 });
  const [sort, setSort] = useState<SortKey>("ord");
  const [dir, setDir] = useState<1 | -1>(1);
  const [chosen, setChosen] = useState<number | null>(null); // the index of the opened good in detail.stock
  const total = ((detail.stock as Detail[]) ?? []).length;
  const list = arrange(detail, { q, fit, me, sort, dir });
  useEffect(() => {
    if (chosen === null) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setChosen(null); };
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest(".stk-item.open")) setChosen(null); };
    window.addEventListener("keydown", esc);
    window.addEventListener("pointerdown", away);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("pointerdown", away); };
  }, [chosen]);

  const pickSort = (key: SortKey) => {
    setDir(key === sort && key !== "ord" ? (dir === 1 ? -1 : 1) : 1);
    setSort(key);
  };

  return (
    <div className="bst-panel stk" role="tabpanel">
      <div className="stk-tools">
        <div className="bst-search small"><IconSearch />
          <input className="field" placeholder="Поиск по товарам в ассортименте…" aria-label="Поиск по товарам" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button type="button" className="stk-chip" aria-pressed={fit} onClick={() => setFit(!fit)} title="Только то, что подходит выбранному классу и уровню">Мне подходит</button>
        <select className="stk-sel" aria-label="Мой класс" value={me.cls} onChange={(e) => setMe({ ...me, cls: +e.target.value })}>
          <option value={-1}>Все классы</option>
          {CLASS_NAMES.map((name, k) => <option key={name} value={k}>{name}</option>)}
        </select>
        <select className="stk-sel" aria-label="Мой уровень" value={me.level} onChange={(e) => setMe({ ...me, level: +e.target.value })}>
          {LEVELS.map((n) => <option key={n} value={n}>ур. {n}</option>)}
        </select>
        <div className="stk-sorts" role="group" aria-label="Сортировка">
          {SORTS.map(([key, label]) => (
            <button key={key} type="button" className="stk-chip" aria-pressed={sort === key} onClick={() => pickSort(key)}>
              {label}{key !== "ord" && <span className={`stk-dir${sort === key && dir < 0 ? " desc" : ""}`}>↑</span>}
            </button>
          ))}
        </div>
      </div>
      <ul className="stk-grid">
        {list.slice(0, SHOWN).map(([i, item], at) => {
          const v = goodView(item);
          const ok = canUse(v, me), early = tooEarly(v, me), isOpen = chosen === i;
          const say = verdict(v, me);
          const bind = isOpen ? {} : tip.bind({ name: String(item.name), kind: String(item.group ?? ""), icon: item.catalog_icon ?? null, lines: [],
            item: { id: String(item.item_id), icon: item.catalog_icon ?? "", grade: String(item.rarity ?? ""), level: v.level } });
          const facts: [string, React.ReactNode][] = [["Тип", [RARITY[item.rarity as string] ?? "", v.book ? "Книга умения" : ""].filter(Boolean).join(" · ") || "—"]];
          if (v.level === v.from) facts.push(["Уровень", <span className="stk-lv">ур. {v.level}</span>]);
          else facts.push(["Уровень предмета", <span className="stk-lv">ур. {v.level}</span>], ["Использовать с", <span className={`stk-from ${early ? "bad" : "ok"}`}>{v.from} уровня</span>]);
          facts.push(["Классы", v.all ? <span className="stk-all">все классы</span> : <span className="stk-who wrap">{CLASS_NAMES.map((_, k) => v.mask[k] && <Chip key={k} k={k} me={me} full />)}</span>]);
          if (v.pack > 1) facts.push(["В пачке", `${fmt(v.pack)} шт.`]);
          if (v.buyback) facts.push(["Скупка", `${fmt(v.buyback)} кинар`]);
          if (v.kind === "a" && v.currency) facts.push(["Кроме очков", `${v.count}× ${v.currency}`]);
          facts.push(["Для вас", <span className={`stk-tone ${say.tone}`}>{say.text}</span>]);
          return (
            <m.li key={i} className={`stk-item ${rarityClass(item.rarity)}${ok ? "" : " dim"}${isOpen ? " open" : ""}`} {...row(at, 8)}>
              <div className="stk-hit" role="button" tabIndex={0} aria-expanded={isOpen} {...bind}
                onClick={() => setChosen(isOpen ? null : i)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setChosen(isOpen ? null : i); } }}>
                <Pic game={item.catalog_icon} />
                <span className="stk-name">{item.name}</span>
                <Price v={v} />
                <span className="stk-fold"><span className="stk-meta">
                  <span className="stk-lv">ур. {v.level}</span>
                  {v.level !== v.from && <span className={`stk-from ${early ? "bad" : ok ? "ok" : ""}`}>с {v.from} ур.</span>}
                  {!v.all && <span className="stk-who">{CLASS_NAMES.map((_, k) => v.mask[k] && <Chip key={k} k={k} me={me} />)}</span>}
                  {v.kind === "e" && v.currency && <span className="stk-cur" title="Валюта обмена">{v.currency}</span>}
                  {v.kind === "a" && v.currency && <span className="stk-cur" title="Медали к очкам Бездны">+ {v.count}× {v.currency}</span>}
                </span></span>
              </div>
              <div className="stk-more"><div>
                <dl>{facts.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}</dl>
                <div className="stk-acts">
                  <button type="button" className="btn primary" disabled={!open || !v.wear} tabIndex={isOpen ? 0 : -1}
                    title={v.wear ? "Надеть в калькуляторе экипировки" : "Этот предмет нельзя надеть"}
                    onClick={() => open?.({ kind: "gear", id: String(item.item_id), name: String(item.name) })}>В экипировку</button>
                  <button type="button" className="btn" disabled={!open || !item.in_db} tabIndex={isOpen ? 0 : -1}
                    onClick={() => open?.({ kind: "item", id: String(item.item_id), name: String(item.name) })}>Показать в БД</button>
                </div>
              </div></div>
            </m.li>
          );
        })}
      </ul>
      {!list.length && <p className="bst-note">{total ? "Ничего не найдено. Сними «Мне подходит» или поменяй запрос." : "Для этого NPC список товаров в клиенте не найден."}</p>}
      {total > 0 && <p className="bst-note">Показано {Math.min(list.length, SHOWN)}{list.length < total && ` из ${total}`}. Цена и уровни по клиенту; на сервере возможны отличия.</p>}
      {tip.box}
    </div>
  );
}
