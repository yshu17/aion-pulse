// The «База данных» tab (docs/concepts/database-tab/a2.html, variant A): the sections as pills, a search with filters,
// the list on the left and the card on the right — an item's card is the game's tooltip (ItemCard.tsx) with where it
// comes from beside it; two ticked items are compared side by side, the better and the worse stats marked.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { compareStats } from "../../core/items/compare";
import { bonusLine, cleanSkillText } from "../../core/items/statNames";
import { SkillText } from "../SkillText";
import type { Block } from "../../core/items/card";
import { DropTable } from "./DropTable";
import { entityCard, itemSkill, itemSources, linkParts, questCard, questKind, type ItemSkill, type ItemSources, type QuestCard, type QuestGift, type QuestNpc } from "../../core/db/catalogCard";
import { recipe as readRecipe, recipeExtra, recipeRowsUsing, type Recipe, type RecipeExtra } from "../../core/db/game";
import { filterUsed, mergeSides, usedProfessions, type UsedRow } from "../../core/db/usedIn";
import type { GatherSource } from "../../core/map/gathering";
import { professionChips, PROFESSIONS, levelBounds, SECTION_KEY, SKILL_CLASSES, sectionCounts, sectionGrades, sectionKinds, sectionPage, specialCounts, type PageOptions, type SectionRow } from "../../core/db/sections";
import { expireText, itemMarks, type ItemMarks } from "../../core/db/itemMarks";
import { similarItems } from "../../core/db/similar";
import { gearItem } from "../../core/db/gear";
import { KEY as GEAR_KEY, readBuild } from "../../core/gear/build";
import { wornFor, type Worn } from "../../core/gear/worn";
import { SLOT_NAME } from "../../core/gear/labels";
import { MoneyChip } from "../gear/Money";
import { TOP } from "../../core/tabs";
import { RARITY } from "../../core/bestiary/card";
import { PickMenu } from "../bestiary/PickMenu";
import { CardBody, StatMarks, useSpec } from "../ItemCard";
import { Icon } from "../Icon";
import { SideBadge, SideTag, ZoneBadge, sideOfZone, useSidePrefs } from "../SideBadge";
import { bestMap, droppersByZone, itemDroppers, mapPoints, type Dropper } from "../../core/db/itemDroppers";
import { mapNames } from "../data";
import { plural } from "../../core/text";
import { IconClose, IconCopy, IconReset, IconSearch } from "../icons";
import { copyText } from "../map/GatherPanel";
import { useOpenMap, useOpenRef, type CardRef } from "../map/placeLink";
import { gatherDrops, gatherIcon, gathering, zones } from "../map/mapData";
import { IconPin } from "../icons";
import { pulseDb, pulseDbSchema } from "./pulseDb";
import { markOf, QuestIcon } from "./QuestIcon";
import { REWARD_ICON, REWARD_NAME, rewardKind, type QuestMark } from "../../core/db/questRewards";
import { CountUp } from "../fx";
import "../bestiary/bestiary.css";
import { RowsSkeleton } from "../Skeleton";
import "./dbTab.css";

const PAGE = 100;
const ITEM_SECTIONS = new Set(["items", "weapons", "armour", "jewels", "skill_books", "stigmas"]);
const NO_LEVEL = new Set(["titles", "pets"]);
const ENTITY: Record<string, string> = { titles: "title", pets: "pet", quests: "quest", recipes: "recipe" };
const SECTIONS = TOP.flat().find((t) => t.id === "db")!.menu!.flatMap((g) => g.items);
const GRADES = ["mythic", "epic", "unique", "legend", "rare", "common", "junk"];
const SORTS: [string, string][] = [["Уровень ↓", "level-desc"], ["Уровень ↑", "level-asc"], ["Имя А–Я", "name-asc"], ["Имя Я–А", "name-desc"], ["ID", "id-asc"]];
const PROFESSION: Record<string, string> = Object.fromEntries(PROFESSIONS);
const CLASS_RU: Record<string, string> = { warrior: "Воин", fighter: "Гладиатор", knight: "Страж", scout: "Разведчик", assassin: "Убийца",
  ranger: "Стрелок", mage: "Маг", wizard: "Волшебник", elementalist: "Заклинатель", priest: "Целитель", cleric: "Жрец", chanter: "Чародей" };
// every icon of one kind of place is one size: a list row, the head of a card, a small row of a part or a reward
const ROW_ICON = 36, HEAD_ICON = 48, PART_ICON = 26;
const SLOTS: [string, string][] = [["Любая", ""], ["Верх", "torso"], ["Низ", "pants"], ["Ботинки", "shoes"], ["Плечи", "shoulder"], ["Перчатки", "glove"]];
const SKILL_SECTIONS = new Set(["skill_books", "stigmas"]);
const VENDOR_KIND: Record<string, string> = { trade_info: "за кинары", abyss_trade_info: "за ОБ", extra_currency_trade_info: "за знаки",
  trade_in_trade_info: "обмен", coupon_trade_info: "за купоны", site_trade: "по сайту" };
const gradeRu = (grade: string) => RARITY[grade] ?? grade;
const QUEST_KIND: Record<string, string> = { mission: "Кампания", quest: "Задание", task: "Ремесленное", event: "Событие", faction: "Фракция",
  significant: "Важное", important: "Важное", non_count: "Прочее" };
/** A quest's line under its name: its kind and region («Кампания · Фоэта»). */
const questLine = (category: string) => { const { kind, zone } = questKind(category); return [QUEST_KIND[kind] ?? kind, zone].filter(Boolean).join(" · "); };

/** A cut name («Сияющий меч темного д…») shows its whole self on hover; a name that fits has no hint. */
const fullName = (e: React.MouseEvent<HTMLElement>) => {
  const el = e.currentTarget;
  el.title = el.scrollWidth > el.clientWidth ? el.textContent ?? "" : "";
};

/** A name that opens what it names: an item, a quest or a title in its section, an NPC in «NPC», a zone on the map. */
function RefLink({ kind, id, name, className = "" }: CardRef & { className?: string }) {
  const open = useOpenRef();
  const link = !open || !id ? <span className={className}>{name}</span>
    : <button type="button" className={`dbt-link dbt-link-${kind} ${className}`} title={REF_TITLE[kind]} onClick={() => open({ kind, id, name })}>{name}</button>;
  return kind === "item" || kind === "quest" || kind === "title" || kind === "recipe" ? <span className="side-name">{link}<SideBadge kind={kind} id={id} /></span> : link;
}
const REF_TITLE: Record<CardRef["kind"], string> = { item: "Открыть предмет", quest: "Открыть задание", title: "Открыть титул", recipe: "Открыть рецепт", npc: "Открыть во вкладке NPC", zone: "Открыть на карте", gear: "Надеть в калькуляторе экипировки" };
const GUIDE_KIND: Record<string, CardRef["kind"]> = { npcs: "npc", items: "item", zones: "zone" };
const itemLink = (id: number) => `[item:${id};ver2;;;]`;

export function DbTab({ tab, onSection, target = null }: { tab: string; onSection(id: string): void; target?: (CardRef & { n: number }) | null }) {
  const label = tab.slice(3);
  const section = SECTION_KEY[label] ?? "items";
  const items = ITEM_SECTIONS.has(section);
  const [all, setAll] = useState<Awaited<ReturnType<typeof pulseDb>> | undefined>(undefined);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState("");
  const [grade, setGrade] = useState("");
  const [kind, setKind] = useState("");
  const [lvFrom, setLvFrom] = useState(""); // the typed «Ур. от – до» (task 11); an empty field is no bound
  const [lvTo, setLvTo] = useState("");
  const [level, setLevel] = useState(""); // the applied «from|to», a moment after typing or at Enter
  const [questType, setQuestType] = useState<"" | "gold" | "blue" | "darkblue" | "pink">("");
  const [race, setRace] = useState<"" | "light" | "dark" | "common">("");
  const [slot, setSlot] = useState(""); // armour: the part of the body
  const [cls, setCls] = useState(""); // skill books and stigmas: the class
  const [inDesc, setInDesc] = useState(false); // items: look for the text in the whole card too («крит» finds the items with crit), off by default (task 31)
  const [best, setBest] = useState(false); // skill books and stigmas: only the highest level of a skill
  const [special, setSpecial] = useState<"" | "temp" | "pvp">(""); // items: «Особые» — temporary ones or those with PvP lines
  const [specials, setSpecials] = useState<{ temp: number; pvp: number } | null>(null); // the menu's numbers; null: an older database
  const [marks, setMarks] = useState<Map<number, ItemMarks>>(new Map()); // the rows' PvP / temporary marks and prices
  const [grades, setGrades] = useState<Set<string> | null>(null); // the grades the section has under the other filters
  const [sort, setSort] = useState(() => (NO_LEVEL.has(section) ? "name-asc" : "level-desc"));
  const [rows, setRows] = useState<SectionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [kinds, setKinds] = useState<[string, number][]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(""); // the list's query failed: an old pulse.db (reload the page) or a broken query
  const [schema, setSchema] = useState(""); // the database is older or newer than the program: what to do about it
  const [selected, setSelected] = useState<SectionRow | null>(null);
  const [ticked, setTicked] = useState<SectionRow[]>([]);
  const asked = useRef(0);
  const loadingMore = useRef(false); // the next page is on its way: scrolling does not ask for it twice

  useEffect(() => { // `all` is a function: kept with an updater, or React would call it
    pulseDb().then((db) => { setAll(() => db); if (db) sectionCounts(db).then(setCounts); }).catch(() => setAll(null));
    pulseDbSchema().then((state) => setSchema(state.found === null ? "" : state.text));
  }, []);
  useEffect(() => { const t = setTimeout(() => setQuery(typed), 160); return () => clearTimeout(t); }, [typed]);
  const levelNow = lvFrom.trim() || lvTo.trim() ? `${lvFrom.trim()}|${lvTo.trim()}` : "";
  useEffect(() => { const t = setTimeout(() => setLevel(levelNow), 400); return () => clearTimeout(t); }, [levelNow]);
  const clearLevel = () => { setLvFrom(""); setLvTo(""); setLevel(""); };
  // another section: its own filters
  useEffect(() => {
    setTyped(""); setQuery(""); setGrade(""); setKind(""); clearLevel(); setSlot(""); setCls(""); setSelected(null); setTicked([]);
    setSort(NO_LEVEL.has(section) ? "name-asc" : "level-desc");
  }, [section]);
  // asked from a card (a name in a quest, a part of a recipe): no filters, the one record searched by its id (a title by its name)
  useEffect(() => {
    if (!target) return;
    const text = target.kind === "title" ? target.name : target.id;
    setGrade(""); setKind(""); clearLevel(); setQuestType(""); setRace(""); setSlot(""); setCls(""); setBest(false); setSpecial(""); setTicked([]);
    setTyped(text); setQuery(text);
  }, [target?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo((): PageOptions => {
    const [from = "", to = ""] = level.split("|");
    const [by, dir] = sort.split("-");
    const skills = SKILL_SECTIONS.has(section);
    return { query, inDesc: items && inDesc, grade: items ? grade : "", kind, ...levelBounds(from, to), sort: by as PageOptions["sort"], desc: dir === "desc",
      questType: section === "quests" && questType ? questType : undefined, race: section === "quests" && race ? race : undefined,
      slot: section === "armour" && slot ? slot : undefined, cls: skills && cls ? cls : undefined, best: skills && best,
      special: items && special ? special : undefined };
  }, [query, inDesc, grade, kind, level, sort, items, section, questType, race, slot, cls, best, special]);

  const load = useCallback(async (offset: number) => {
    if (!all) return;
    const n = ++asked.current;
    setLoading(true);
    let page: Awaited<ReturnType<typeof sectionPage>>;
    try {
      page = await sectionPage(all, section, { ...options, offset, limit: PAGE });
    } catch (error) {
      if (n !== asked.current) return;
      console.warn("db list", error);
      setRows([]); setTotal(0); setSelected(null); setLoading(false);
      loadingMore.current = false;
      setFailed("Не удалось прочитать раздел: файл базы не подходит программе. Перезапустите программу (на странице разработки: Ctrl+F5).");
      return;
    }
    if (n !== asked.current) return; // a newer search came meanwhile
    setFailed("");
    setTotal(page.total);
    setRows((old) => (offset ? [...old, ...page.rows] : page.rows));
    loadingMore.current = false;
    if (!offset) setSelected((old) => (old && page.rows.some((r) => r.id === old.id) ? old : page.rows[0] ?? null));
    setLoading(false);
  }, [all, section, options]);

  useEffect(() => { void load(0); }, [load]);
  useEffect(() => { if (all) sectionKinds(all, section, { ...options, kind: "" }).then(setKinds).catch(() => setKinds([])); }, [all, section, options]);
  useEffect(() => { // the «Качество» menu lists only the grades that have rows
    if (!all || !items) { setGrades(null); return; }
    let alive = true;
    sectionGrades(all, section, options).then((list) => alive && setGrades(new Set(list.map(([g]) => g)))).catch(() => alive && setGrades(null));
    return () => { alive = false; };
  }, [all, section, options, items]);

  useEffect(() => { // «Особые»: how many each choice leaves under the other filters
    if (!all || !items) { setSpecials(null); return; }
    let alive = true;
    specialCounts(all, section, options).then((c) => alive && setSpecials(c)).catch(() => alive && setSpecials(null));
    return () => { alive = false; };
  }, [all, section, options, items]);
  useEffect(() => { // the marks and prices of the rows not read yet
    if (!all || !items) return;
    const missing = rows.map((r) => r.id).filter((id) => !marks.has(id));
    if (!missing.length) return;
    let alive = true;
    itemMarks(all, missing).then((got) => alive && setMarks((old) => new Map([...old, ...got]))).catch(() => undefined);
    return () => { alive = false; };
  }, [all, items, rows, marks]);

  const tick = (row: SectionRow) => setTicked((old) => old.some((r) => r.id === row.id)
    ? old.filter((r) => r.id !== row.id) : [...old, row].slice(-2)); // two at most: a third replaces the oldest
  const reset = () => { setGrade(""); setKind(""); clearLevel(); setTyped(""); setQuestType(""); setRace(""); setSlot(""); setCls(""); setBest(false); setInDesc(false); setSpecial(""); };
  const comparing = items && ticked.length === 2;

  return (
    <main className="dbt">
      <nav className="dbt-secs" aria-label="Разделы базы данных">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className={`dbt-sec${s.id === tab ? " on" : ""}`} aria-pressed={s.id === tab} onClick={() => onSection(s.id)}>
            {s.label}<em>{counts[s.id] !== undefined ? counts[s.id].toLocaleString("ru-RU") : ""}</em>
          </button>
        ))}
      </nav>
      {schema && <div className="banner warn dbt-schema" role="status">{schema}</div>}
      <div className="bst-bar dbt-bar">
        <div className="bst-search">
          <IconSearch />
          <input className="field" placeholder="Поиск по названию или ID…" value={typed} aria-label={`Поиск: ${label}`}
            onChange={(e) => setTyped(e.target.value)} />
          {typed && <button className="x" aria-label="Очистить поиск" onClick={() => setTyped("")}><IconClose /></button>}
        </div>
        {items && <PickMenu id="db-grade" label="Качество" text={grade ? gradeRu(grade) : "Качество"} lit={!!grade} value={grade} onPick={setGrade}
          tone={(g) => (g ? `g-${g}` : "")}
          options={[["Любое", ""], ...GRADES.filter((g) => !grades || grades.has(g) || g === grade).map((g): [string, string] => [gradeRu(g), g])]} />}
        {section === "armour" && <PickMenu id="db-slot" label="Часть" text={slot ? SLOTS.find(([, v]) => v === slot)![0] : "Часть"} lit={!!slot} value={slot} onPick={setSlot} options={SLOTS} />}
        {SKILL_SECTIONS.has(section) && <PickMenu id="db-class" label="Класс" text={cls ? SKILL_CLASSES.find(([id]) => id === cls)![1] : "Класс"} lit={!!cls} value={cls} onPick={setCls}
          options={[["Все", ""], ...SKILL_CLASSES.map(([id, name]): [string, string] => [name, id])]} />}
        {items && specials && <>
          <button type="button" className={`bst-flt${special === "temp" ? " lit" : ""}`} aria-pressed={special === "temp"}
            onClick={() => setSpecial(special === "temp" ? "" : "temp")} title="Только временные предметы (со сроком)">
            Временные <small>{specials.temp.toLocaleString("ru-RU")}</small></button>
          <button type="button" className={`bst-flt${special === "pvp" ? " lit" : ""}`} aria-pressed={special === "pvp"}
            onClick={() => setSpecial(special === "pvp" ? "" : "pvp")} title="Только предметы с атакой или защитой в PvP">
            PvP <small>{specials.pvp.toLocaleString("ru-RU")}</small></button>
        </>}
        {SKILL_SECTIONS.has(section) && <button type="button" className={`dbt-chip${best ? " on" : ""}`} aria-pressed={best} onClick={() => setBest((v) => !v)}>Только высший уровень</button>}
        {!NO_LEVEL.has(section) && <span className={`dbt-range${levelNow ? " lit" : ""}`} role="group" aria-label="Уровень от и до">
          <label htmlFor="db-lv-from">Ур.</label>
          {([["db-lv-from", "от", lvFrom, setLvFrom], ["db-lv-to", "до", lvTo, setLvTo]] as const).map(([id, hint, value, set], i) => (
            <Fragment key={id}>{i === 1 && <span aria-hidden="true">–</span>}
              <input id={id} className="field" inputMode="numeric" maxLength={3} placeholder={hint} value={value} aria-label={`Уровень ${hint}`}
                onChange={(e) => set(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") setLevel(levelNow); }} /></Fragment>))}
          {levelNow && <button type="button" className="x" aria-label="Сбросить уровни" title="Сбросить уровни" onClick={clearLevel}><IconClose /></button>}
        </span>}
        {section === "quests" && <PickMenu id="db-qtype" label="Вид" text={{ "": "Вид", gold: "Миссии", blue: "Задания", darkblue: "Важные", pink: "Сезонные" }[questType]} lit={!!questType} value={questType} onPick={(v) => setQuestType(v as typeof questType)}
          options={[["Все", ""], ["Миссии (золотой)", "gold"], ["Задания (голубой)", "blue"], ["Важные (тёмно-синий)", "darkblue"], ["Сезонные (розовый)", "pink"]]} />}
        {section === "quests" && <PickMenu id="db-race" label="Раса" text={{ "": "Раса", light: "Элийцы", dark: "Асмодиане", common: "Общие" }[race]} lit={!!race} value={race} onPick={(v) => setRace(v as typeof race)}
          options={[["Все", ""], ["Элийцы", "light"], ["Асмодиане", "dark"], ["Общие", "common"]]} />}
        {kinds.length > 1 && section !== "quests" && section !== "recipes" && <PickMenu id="db-kind" label={section === "armour" ? "Тип брони" : "Тип"} text={kind ? PROFESSION[kind] ?? kind : section === "armour" ? "Тип брони" : "Тип"} lit={!!kind} value={kind} onPick={setKind}
          options={[["Все", ""], ...kinds.slice(0, 40).map(([k, n]): [string, string] => [`${PROFESSION[k] ?? k} · ${n.toLocaleString("ru-RU")}`, k])]} />}
        {items && <><span className="spacer" />
          <label className="check dbt-check" title="Искать текст не только в названии, но и в описании предмета">
            <input type="checkbox" checked={inDesc} onChange={(e) => setInDesc(e.target.checked)} /><span className="box" /><span>Искать в описании</span>
          </label></>}
        {(grade || kind || levelNow || typed || questType || race || slot || cls || best || inDesc || special) && <button type="button" className="bst-reset" onClick={reset}><IconReset />Сбросить</button>}
      </div>
      {section === "recipes" && <div className="dbt-profs" role="group" aria-label="Профессия">
        <button type="button" className={`dbt-sec${kind ? "" : " on"}`} aria-pressed={!kind} onClick={() => setKind("")}>Все</button>
        {professionChips(kinds).map(([id, name, count]) => (
          <button key={id} type="button" className={`dbt-sec${kind === id ? " on" : ""}`} aria-pressed={kind === id} disabled={!count && kind !== id}
            onClick={() => setKind(kind === id ? "" : id)}>{name}<em>{count.toLocaleString("ru-RU")}</em></button>
        ))}
      </div>}
      <div className="dbt-body">
        <section className="dbt-list" aria-label={`Список: ${label}`}>
          <div className="dbt-list-head">
            <span className="dbt-count" aria-live="polite"><b>{loading && !rows.length ? "…" : total.toLocaleString("ru-RU")}</b> найдено</span>
            <PickMenu id="db-sort" label="Сортировка" text={SORTS.find(([, v]) => v === sort)?.[0] ?? "Сортировка"} value={sort} onPick={setSort}
              options={NO_LEVEL.has(section) ? SORTS.filter(([, v]) => !v.startsWith("level")) : SORTS} right />
          </div>
          <ul className="dbt-rows" onScroll={(e) => { // the next hundred comes by itself near the end of the list
            const el = e.currentTarget;
            if (loadingMore.current || loading || rows.length >= total || el.scrollTop + el.clientHeight < el.scrollHeight - 600) return;
            loadingMore.current = true;
            void load(rows.length);
          }} onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            const at = rows.findIndex((r) => r.id === selected?.id);
            const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
            if (!next) return;
            e.preventDefault();
            setSelected(next);
            (e.currentTarget.querySelector(`[data-row="${next.id}"]`) as HTMLElement | null)?.focus();
          }}>
            {rows.map((row) => {
              const on = ticked.some((r) => r.id === row.id);
              return (
                <li key={row.id} className={`dbt-row${selected?.id === row.id ? " sel" : ""}`}>
                  {items && <input type="checkbox" className="dbt-tick" checked={on} aria-label={`Сравнить: ${row.name}`} onChange={() => tick(row)} />}
                  <button type="button" className="dbt-row-main" data-row={row.id} aria-current={selected?.id === row.id || undefined} onClick={() => setSelected(row)}>
                    {row.icon.startsWith("quest:") ? <QuestIcon mark={markOf(row.icon)} size={ROW_ICON} /> : row.icon ? <Icon name={row.icon} size={ROW_ICON} /> : <span className="icon blank dbt-noicon" />}
                    <span className="dbt-row-text">
                      <b className={`side-name${row.grade ? ` g-${row.grade}` : ""}`}><span onMouseEnter={fullName}>{row.name || `ID ${row.id}`}</span>{section !== "pets" && <SideBadge kind={items ? "item" : ENTITY[section] as "quest"} id={row.id} />}</b>
                      <span className="dbt-row-meta">{[row.level !== null ? `${section === "recipes" ? "Навык" : "Ур."} ${row.level}` : "", section === "quests" ? questLine(row.kind) : PROFESSION[row.kind] ?? row.kind].filter(Boolean).join(" · ") || `ID ${row.id}`}
                        {items && <RowMarks m={marks.get(row.id)} />}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {rows.length > 0 && rows.length < total && <div className="dbt-foot">
            <span>Показано {rows.length.toLocaleString("ru-RU")} из {total.toLocaleString("ru-RU")}</span>
            <button type="button" className="dbt-more-link" disabled={loading} onClick={() => void load(rows.length)}>{loading ? "Загружаю…" : "ещё"}</button>
          </div>}
          {(all === undefined || (loading && !rows.length)) && <RowsSkeleton />}
          {all === null && <div className="bst-empty">База игры не найдена: нет файла data/pulse.db.</div>}
          {all && !loading && !rows.length && <div className="bst-empty">{failed || "Ничего не нашлось: проверь слово или сбрось фильтры."}</div>}
        </section>
        <section className="dbt-detail" aria-label="Карточка">
          {comparing && all ? <Compare a={ticked[0]} b={ticked[1]} onClear={() => setTicked([])} />
            : selected && all ? (items
              ? <ItemDetail all={all} row={selected} section={section} ticked={ticked.some((r) => r.id === selected.id)} onTick={() => tick(selected)}
                marks={marks.get(selected.id)} onPick={setSelected} onCompare={(worn) => setTicked([worn, selected])} />
              : section === "quests" ? <QuestDetail all={all} row={selected} /> : <EntityDetail all={all} entity={ENTITY[section]} row={selected} />)
              : all === undefined ? <div className="bst-empty" aria-busy="true">Открываю базу…</div> : <div className="bst-empty">Выбери запись в списке.</div>}
        </section>
      </div>
    </main>
  );
}

/** The game's tooltip of an item, embedded: its own row fills in when the catalog has no card. */
function Tooltip({ row }: { row: SectionRow }) {
  const answer = useSpec(String(row.id));
  return <CardBody id={String(row.id)} answer={answer} className="in-db" fallback={{ name: row.name, icon: row.icon, grade: row.grade, level: row.level, kind: row.kind }} />;
}

function ItemDetail({ all, row, section, ticked, onTick, marks, onPick, onCompare }: {
  all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; row: SectionRow; section: string; ticked: boolean; onTick(): void;
  marks: ItemMarks | undefined; onPick(row: SectionRow): void; onCompare(worn: SectionRow): void;
}) {
  const open = useOpenRef();
  const [gearSlot, setGearSlot] = useState<string | null | undefined>(undefined); // gear_item.slot; null: not gear
  const [similar, setSimilar] = useState<SectionRow[]>([]);
  const [simMarks, setSimMarks] = useState<Map<number, ItemMarks>>(new Map());
  useEffect(() => {
    let alive = true;
    setGearSlot(undefined); setSimilar([]);
    gearItem(all, row.id).then((g) => alive && setGearSlot(g ? g.slot : null)).catch(() => alive && setGearSlot(null));
    similarItems(all, row.id).then(async (list) => {
      if (!alive) return;
      setSimilar(list);
      const m = await itemMarks(all, list.map((r) => r.id)).catch(() => new Map<number, ItemMarks>());
      if (alive) setSimMarks(m);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [all, row.id]);
  const [where, setWhere] = useState<ItemSources | null>(null);
  const [skill, setSkill] = useState<ItemSkill | null>(null);
  const [copied, setCopied] = useState(false);
  const [allRecipes, setAllRecipes] = useState(false); // the long lists are folded until asked for
  const [allVendors, setAllVendors] = useState(false);
  const [allQuests, setAllQuests] = useState(false);
  useEffect(() => {
    let alive = true;
    setWhere(null); setSkill(null); setCopied(false); setAllRecipes(false); setAllVendors(false); setAllQuests(false);
    itemSources(all, row.id).then((w) => alive && setWhere(w));
    if (section === "skill_books" || section === "stigmas" || section === "items") itemSkill(all, row.id).then((s) => alive && setSkill(s));
    return () => { alive = false; };
  }, [all, row.id, section]);
  const classes = skill ? Object.keys(skill.classes).map((c) => CLASS_RU[c] ?? c) : [];
  const sources = useGatherSources(Number(row.id), row.name);
  // the recipes that make it: the copies of both sides are one, with the first copy's parts
  const making = useMemo(() => (where ? mergeSides(where.recipes).map((m) => [where.recipes.find((r) => r.id === m.ids[0])!, m.side] as const) : []), [where]);
  // the recipes whose critical result it is, one row for both sides' copies
  const critting = useMemo(() => (where ? mergeSides(where.crits).map((m) => [where.crits.find((r) => r.id === m.ids[0])!, m.side] as const) : []), [where]);
  // nothing in the data says where it comes from: one honest line instead of three «no»
  const unknown = where !== null && !where.dropTotal && !where.recipes.length && !where.crits.length && !where.vendors.length && !where.quests.length && !sources.length;
  const absent = !where ? [] : unknown ? ["Источник в данных не указан"]
    : [where.dropNamed ? "" : where.dropTotal ? "Кто роняет, в базе не названо" : "С монстров не падает", where.recipes.length || where.crits.length ? "" : "Не создаётся", where.vendors.length ? "" : "Не продаётся"].filter(Boolean);
  // the long lists (who drops it, the recipes it goes into) get their own column; the rest goes under the tooltip
  const split = where !== null && (where.dropNamed > 0 || where.usedIn > 0);
  // with the drop table on the right, the recipe list goes under the tooltip, where there is room
  const used = where && where.usedIn > 0 ? <UsedPanel key={row.id} all={all} itemId={row.id} count={where.usedIn} /> : null;
  const usedLeft = where !== null && where.dropNamed > 0;
  const wearable = !!gearSlot;
  const info = <>
    <div className="dbt-side-head">
      <div className="dbt-tags">
        {row.grade && <span className={`dbt-tag g-${row.grade}`}>{gradeRu(row.grade)}</span>}
        {row.kind && <span className="dbt-tag plain">{row.kind}</span>}
        {marks?.pvp && <span className="dbt-tag pvp">PvP</span>}
        {marks && marks.expire > 0 && <span className="dbt-tag tmp" title="Временный предмет">{expireText(marks.expire)}</span>}
        <span className="dbt-tag plain">ID {row.id}</span>
      </div>
      {wearable && open && <button type="button" className="btn accent dbt-wear" onClick={() => open({ kind: "gear", id: String(row.id), name: row.name })}>В экипировку</button>}
    </div>
    {skill && (
      <div className="dbt-box">
        <h5>{skill.kind === "book" ? "Учит умению" : "Даёт умение"}</h5>
        <div className="dbt-skill">
          {skill.icon && <Icon name={skill.icon} size={HEAD_ICON} />}
          <b>{skill.name}{skill.level ? ` · ур. ${skill.level}` : ""}</b>
        </div>
        {(skill.damage || skill.description) && <p className="dbt-note"><SkillText text={skill.damage ?? cleanSkillText(skill.description)} /></p>}
        {classes.length > 0 && <p className="dbt-note">Классы: {classes.join(", ")}</p>}
      </div>
    )}
    {!where ? <p className="dbt-note">Загружаю, откуда предмет…</p> : (sources.length > 0 || where.recipes.length > 0 || where.crits.length > 0 || where.quests.length > 0 || where.vendors.length > 0) && (
      <div className="dbt-box dbt-get">
        <h5>Где взять</h5>
        {sources.length > 0 && <div className="dbt-how"><b>Собрать</b><div><GatherSources sources={sources} /></div></div>}
        {where.recipes.length > 0 && <div className="dbt-how"><b>Создать</b><div>
          {(allRecipes ? making : making.slice(0, 2)).map(([r, side]) => (
            <div key={r.id} className="dbt-recipe">
              <div className="dbt-li"><span className="side-name"><RecipeLink id={r.id} name={r.name || r.product?.name || `ID ${r.id}`} /><SideTag side={side} /></span><span>{PROFESSION[r.profession] ?? r.profession}{r.level ? ` · навык ${r.level}` : ""}</span></div>
              <Parts parts={r.parts} />
            </div>
          ))}
          {making.length > 2 && <button type="button" className="dbt-more-link" aria-expanded={allRecipes} onClick={() => setAllRecipes((v) => !v)}>
            {allRecipes ? "Свернуть" : `Все рецепты (${making.length})`}</button>}
        </div></div>}
        {critting.length > 0 && <div className="dbt-how"><b title="Редкий результат при создании по рецепту (крит)">Крит</b><div>
          {critting.map(([r, side]) => (
            <div key={r.id} className="dbt-li"><span className="side-name"><RecipeLink id={r.id} name={r.name || r.product?.name || `ID ${r.id}`} /><SideTag side={side} /></span>
              <span>{PROFESSION[r.profession] ?? r.profession}{r.level ? ` · навык ${r.level}` : ""}</span></div>
          ))}
          <p className="dbt-note">Получается вместо обычного предмета, если создание прошло с критом</p>
        </div></div>}
        {where.quests.length > 0 && <div className="dbt-how"><b>Задание</b><div>
          {(allQuests ? where.quests : where.quests.slice(0, 3)).map((q) => <QuestGiftRow key={q.id} quest={q} />)}
          {where.quests.length > 3 && <button type="button" className="dbt-more-link" aria-expanded={allQuests} onClick={() => setAllQuests((v) => !v)}>
            {allQuests ? "Свернуть" : `Все задания (${where.quests.length})`}</button>}
        </div></div>}
        {where.vendors.length > 0 && <div className="dbt-how"><b>Купить</b><div>
          {(allVendors ? where.vendors : where.vendors.slice(0, 3)).map((v) => <VendorRow key={`${v.id}-${v.kind}`} vendor={v} />)}
          {where.vendors.length > 3 && <button type="button" className="dbt-more-link" aria-expanded={allVendors} onClick={() => setAllVendors((v) => !v)}>
            {allVendors ? "Свернуть" : `Все торговцы (${where.vendors.length})`}</button>}
        </div></div>}
      </div>
    )}
    {absent.length > 0 && <p className="dbt-note dbt-absent">{absent.join(" · ")}</p>}
    {gearSlot && <WornBox all={all} row={row} slot={gearSlot} onCompare={onCompare} onWear={open ? () => open({ kind: "gear", id: String(row.id), name: row.name }) : undefined} />}
    {similar.length > 0 && <div className="dbt-box dbt-similar">
      <h5>Похожие <span>{row.kind}, ±5 уровней</span></h5>
      {similar.map((r) => (
        <button key={r.id} type="button" className="dbt-sim" onClick={() => onPick(r)}>
          {r.icon ? <Icon name={r.icon} size={32} /> : <span className="icon blank" style={{ width: 32, height: 32 }} />}
          <span className="dbt-sim-t"><b className={r.grade ? `g-${r.grade}` : ""}>{r.name}</b><small>Ур. {r.level}{simMarks.get(r.id)?.pvp ? " · PvP" : ""}</small></span>
          <span className="dbt-sim-p">{simMarks.get(r.id)?.money.slice(0, 1).map((x) => <MoneyChip key={x.key} m={x} />) ?? null}</span>
        </button>
      ))}
    </div>}
    <div className="dbt-actions">
      <button type="button" className="btn primary" onClick={() => copyText(itemLink(row.id)).then(setCopied)}><IconCopy />{copied ? "Скопировано" : "Копировать ссылку"}</button>
      <button type="button" className={`btn${ticked ? " on" : ""}`} aria-pressed={ticked} onClick={onTick}>{ticked ? "Убрать из сравнения" : "Добавить к сравнению"}</button>
    </div>
  </>;
  return (
    <div className={`dbt-card dbt-in${split ? " dbt-split" : ""}`} key={row.id}>
      <div className="dbt-main"><Tooltip row={row} />{marks && <PriceBox marks={marks} />}{split && info}{split && usedLeft && used}</div>
      {split ? (
        <div className="dbt-aside">
          {where.dropNamed > 0 && <DropTable all={all} itemId={row.id} itemName={row.name} total={where.dropNamed} />}
          {!usedLeft && used}
        </div>
      ) : <div className="dbt-side">{info}</div>}
    </div>
  );
}

/** A list row's marks: «PvP», how long a temporary item lasts, the price in its first currency. */
function RowMarks({ m }: { m: ItemMarks | undefined }) {
  if (!m) return null;
  const first = m.money[0];
  return <>
    {m.pvp && <i className="dbt-flag pvp">PvP</i>}
    {m.expire > 0 && <i className="dbt-flag tmp">{expireText(m.expire)}</i>}
    {first ? <span className="dbt-row-price"><MoneyChip m={first} /></span> : null}
  </>;
}

/** «Цена» under the tooltip: every currency the merchants take for the item; a currency it does not cost is not shown. */
function PriceBox({ marks }: { marks: ItemMarks }) {
  return (
    <div className="dbt-box dbt-price">
      <h5>Цена</h5>
      {marks.money.length ? <div className="dbt-price-row">{marks.money.map((x) => <MoneyChip key={x.key} m={x} />)}</div>
        : <p className="dbt-note">У торговцев не продаётся</p>}
    </div>
  );
}

/** «Сравнение с надетым»: what the gear calculator's active set wears in the slot this item goes to. */
function WornBox({ all, row, slot, onCompare, onWear }: {
  all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; row: SectionRow; slot: string; onCompare(worn: SectionRow): void; onWear?: () => void;
}) {
  const worn: Worn = useMemo(() => { let text: string | null = null; try { text = localStorage.getItem(GEAR_KEY); } catch { /* closed */ } return wornFor(readBuild(text), slot, row.id); }, [slot, row.id]);
  const [other, setOther] = useState<SectionRow | null>(null);
  const mine = useSpec(String(row.id));
  const theirs = useSpec(other ? String(other.id) : "");
  useEffect(() => {
    let alive = true;
    setOther(null);
    if (worn.state === "other") all("SELECT id, name, kind, level, grade, icon FROM item WHERE id = ?", [worn.id]).then(([r]) => {
      if (alive && r) setOther({ id: Number(r.id), name: String(r.name), kind: String(r.kind ?? ""), level: r.level == null ? null : Number(r.level), grade: String(r.grade ?? ""), icon: String(r.icon ?? "") });
    });
    return () => { alive = false; };
  }, [all, worn]);
  if (worn.state === "no") return null;
  const where = SLOT_NAME[worn.slot];
  if (worn.state === "same") return <div className="dbt-box dbt-worn"><h5>Сравнение с надетым <span>{where}</span></h5><p className="dbt-note">Этот предмет уже надет в калькуляторе экипировки.</p></div>;
  if (worn.state === "empty") return (
    <div className="dbt-box dbt-worn"><h5>Сравнение с надетым <span>{where}</span></h5>
      <div className="dbt-worn-empty"><span>Слот пуст: предмет добавит все свои характеристики.</span>{onWear && <button type="button" className="btn" onClick={onWear}>Надеть</button>}</div>
    </div>);
  const block = (a: ReturnType<typeof useSpec>) => ((a?.spec?.blocks as Block[] | undefined) ?? []);
  const marks = other && mine && theirs ? compareStats(block(mine), block(theirs)) : {};
  const up = Object.entries(marks).filter(([, v]) => v === "up").map(([k]) => k);
  const dn = Object.entries(marks).filter(([, v]) => v === "dn").map(([k]) => k);
  return (
    <div className="dbt-box dbt-worn"><h5>Сравнение с надетым <span>{where}</span></h5>
      <div className="dbt-vs">
        <span className="dbt-vs-it">{other?.icon ? <Icon name={other.icon} size={32} /> : <span className="icon blank" style={{ width: 32, height: 32 }} />}
          <span><small>Сейчас</small><b className={other?.grade ? `g-${other.grade}` : ""}>{other?.name ?? "…"}</b></span></span>
        <span className="dbt-vs-arrow" aria-hidden="true">→</span>
        <span className="dbt-vs-it me">{row.icon ? <Icon name={row.icon} size={32} /> : <span className="icon blank" style={{ width: 32, height: 32 }} />}
          <span><small>Этот</small><b className={row.grade ? `g-${row.grade}` : ""}>{row.name}</b></span></span>
      </div>
      {other && <div className="dbt-score">
        {up.length > 0 && <span className="up" title={up.join(", ")}>лучше: {up.length}</span>}
        {dn.length > 0 && <span className="dn" title={dn.join(", ")}>хуже: {dn.length}</span>}
        {!up.length && !dn.length && <span>общие характеристики равны</span>}
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => onCompare(other)}>Сравнить подробно</button>
      </div>}
    </div>
  );
}

/** Two items side by side; each card's stats are marked against the other's. */
function Compare({ a, b, onClear }: { a: SectionRow; b: SectionRow; onClear(): void }) {
  const left = useSpec(String(a.id));
  const right = useSpec(String(b.id));
  const blocks = (answer: ReturnType<typeof useSpec>) => ((answer?.spec?.blocks as Block[] | undefined) ?? []);
  const marksA = compareStats(blocks(left), blocks(right));
  const marksB = compareStats(blocks(right), blocks(left));
  return (
    <div className="dbt-compare">
      <div className="dbt-cmpbar">
        <b>Сравнение: 2 предмета</b>
        <span>{a.name} и {b.name}</span>
        <span className="spacer" />
        <span className="dbt-legend"><span className="up">▲ лучше</span><span className="dn">▼ хуже</span></span>
        <button type="button" className="btn" onClick={onClear}>Снять</button>
      </div>
      <div className="dbt-pair">
        <StatMarks.Provider value={marksA}><CardBody id={String(a.id)} answer={left} className="in-db" fallback={{ name: a.name, icon: a.icon, grade: a.grade, level: a.level, kind: a.kind }} /></StatMarks.Provider>
        <span className="dbt-vs">VS</span>
        <StatMarks.Provider value={marksB}><CardBody id={String(b.id)} answer={right} className="in-db" fallback={{ name: b.name, icon: b.icon, grade: b.grade, level: b.level, kind: b.kind }} /></StatMarks.Provider>
      </div>
    </div>
  );
}

const RACE: Record<string, string> = { pc_light: "Элийцы", pc_dark: "Асмодиане", "pc_light,pc_dark": "Обе стороны" };
const PET_FUNC: Record<string, string> = { warehouse: "Склад", looting: "Сбор добычи", feeding: "Кормление", doping: "Усиление", wrap: "Упаковка" };

/** A title, a pet, a quest or a recipe as a card in the tooltip's style. */
function EntityDetail({ all, entity, row }: { all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; entity: string; row: SectionRow }) {
  const [card, setCard] = useState<Record<string, any> | null>(null);
  const [made, setMade] = useState<Recipe | null>(null);
  const [extra, setExtra] = useState<RecipeExtra | null>(null);
  useEffect(() => {
    let alive = true;
    setCard(null); setMade(null); setExtra(null);
    if (entity === "recipe") recipeExtra(all, String(row.id)).then((x) => alive && setExtra(x));
    entityCard(all, entity, row.id).then((c) => alive && setCard(c));
    if (entity === "recipe") readRecipe(all, String(row.id)).then((r) => alive && setMade(r));
    return () => { alive = false; };
  }, [all, entity, row.id]);
  const stats = entity === "title" && card?.stats ? JSON.parse(card.stats) : null;
  const funcs: string[] = entity === "pet" && card?.functions ? JSON.parse(card.functions) : [];
  const rewards: Record<string, any>[] = entity === "quest" && card?.rewards ? JSON.parse(card.rewards) : [];
  return (
    <div className="dbt-card dbt-in" key={row.id}>
      <div className="item-card in-db dbt-entity" role="region" aria-label={row.name}>
        <div className="ic-title"><b className="ic-name">{row.name}{entity !== "pet" && <SideBadge kind={entity as "title"} id={row.id} />}</b></div>
        <div className="ic-top">
          {row.icon && <Icon name={row.icon} size={HEAD_ICON} />}
          <div className="ic-head">
            {!card ? <div className="ic-text muted">Загружаю…</div> : <>
              {entity === "title" && <div className="ic-props">{RACE[card.race] ?? "—"}</div>}
              {entity === "pet" && funcs.length > 0 && <div className="ic-props">{funcs.map((f) => PET_FUNC[f] ?? f).join(", ")}</div>}
              {entity === "quest" && <div className="ic-props">Уровень {card.min_level ?? "?"}{card.max_level ? `–${card.max_level}` : "+"}{card.repeatable ? " · повторяемое" : ""}</div>}
              {entity === "recipe" && <div className="ic-props">{PROFESSION[card.profession] ?? card.profession}{card.level ? ` · навык ${card.level}` : ""}</div>}
            </>}
          </div>
        </div>
        {card?.description && <><hr className="ic-hr" /><p className="ic-text normal">{card.description}</p></>}
        {stats?.bonus?.length > 0 && <><hr className="ic-hr" /><dl className="ic-pairs">{(stats.bonus as string[]).map((b) => {
          const [name, value] = bonusLine(b);
          return <Fragment key={b}><dt>{name}</dt><dd>{value}</dd></Fragment>;
        })}</dl></>}
        {rewards.length > 0 && <><hr className="ic-hr" /><div className="ic-text muted">Награды: {rewards.length}</div></>}
        {made && <>
          <hr className="ic-hr" />
          <div className="dbt-made-title">Результат</div>
          {made.product ? <Parts parts={[{ ...made.product, count: made.count }]} /> : <div className="ic-text muted">Не указан</div>}
          {extra && extra.crit.length > 0 && <div className="dbt-crit">
            <div className="dbt-made-title">При критическом крафте вместо результата</div>
            <Parts parts={extra.crit.map((c) => ({ ...c, count: made.count }))} />
          </div>}
          <div className="dbt-made-title">Материалы</div>
          {made.parts.length ? <Parts parts={made.parts} /> : <div className="ic-text muted">Не указаны</div>}
        </>}
        <hr className="ic-hr" /><div className="ic-text muted">ID {row.id}</div>
      </div>
      {extra?.scroll && <ScrollSources key={extra.scroll.id} all={all} scroll={extra.scroll} />}
    </div>
  );
}

/** Where the recipe's scroll comes from: who sells it and who drops it (the item card's drop table). */
function ScrollSources({ all, scroll }: { all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; scroll: NonNullable<RecipeExtra["scroll"]> }) {
  const [where, setWhere] = useState<ItemSources | null>(null);
  useEffect(() => { let alive = true; itemSources(all, Number(scroll.id)).then((w) => alive && setWhere(w)); return () => { alive = false; }; }, [all, scroll.id]);
  return (
    <div className="dbt-side">
      <div className="dbt-box">
        <h5>Свиток рецепта</h5>
        <Parts parts={[{ ...scroll, count: 1 }]} />
        {scroll.level !== null && <p className="dbt-note">Уровень предмета {scroll.level}</p>}
      </div>
      {!where ? <p className="dbt-note">Загружаю, где взять свиток…</p> : <>
        {where.vendors.length > 0 && <div className="dbt-box">
          <h5>Купить рецепт<em>{where.vendors.length}</em></h5>
          {where.vendors.map((v) => <VendorRow key={`${v.id}-${v.kind}`} vendor={v} />)}
        </div>}
        {where.dropNamed > 0 && <ZoneDrops all={all} itemId={Number(scroll.id)} itemName={scroll.name} />}
        {!where.vendors.length && !where.dropNamed && <p className="dbt-note dbt-absent">Где взять свиток, в базе не указано</p>}
      </>}
    </div>
  );
}

/** A merchant of an item: its name and side, where it stands and what it takes. */
function VendorRow({ vendor }: { vendor: ItemSources["vendors"][number] }) {
  const zone = zones[vendor.map_id]?.name ?? mapNames[vendor.map_id];
  return (
    <div className="dbt-li">
      <span className="side-name"><RefLink kind="npc" id={vendor.id} name={vendor.name} className="dbt-b" /><SideBadge kind="npc" id={vendor.id} where="vendor" /></span>
      <span>{[zone, VENDOR_KIND[vendor.kind] ?? vendor.kind].filter(Boolean).join(" · ")}</span>
    </div>
  );
}

/** Who drops a recipe's scroll, zone by zone: a zone opens its NPCs; the pin shows them on the map. */
function ZoneDrops({ all, itemId, itemName }: { all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; itemId: number; itemName: string }) {
  const openMap = useOpenMap();
  const [list, setList] = useState<Dropper[] | null>(null);
  useEffect(() => {
    let alive = true;
    const names = Object.fromEntries(Object.entries(mapNames).map(([id, name]) => [id, zones[id]?.name ?? name]));
    itemDroppers(all, itemId, names).then((got) => alive && setList(got)).catch(() => alive && setList([]));
    return () => { alive = false; };
  }, [all, itemId]);
  const groups = useMemo(() => droppersByZone(list ?? [], (id) => zones[id]?.name ?? mapNames[id]), [list]);
  const show = async (who: Dropper[], name: string) => {
    const best = bestMap(who);
    if (!best || !openMap) return;
    const points = await mapPoints(all, best.npcs, best.map_id);
    openMap({ type: "npc", npc: who.length === 1 ? who[0].id : `drop:${itemId}`, name, map_id: best.map_id, points });
  };
  const pin = (who: Dropper[], name: string) => {
    const best = bestMap(who);
    return (
      <button type="button" className="drops-pin" disabled={!best || !openMap} title={best ? "Показать на карте" : "Мест появления в базе нет"}
        aria-label={`Показать на карте: ${name}`} onClick={(e) => { e.preventDefault(); void show(who, name); }}><IconPin />{best?.points ?? "—"}</button>
    );
  };
  return (
    <div className="dbt-box">
      <h5>Выбить рецепт{list && <em>{list.length}</em>}</h5>
      {!list && <p className="dbt-note">Загружаю, кто роняет…</p>}
      {groups.map(([name, who]) => {
        const mapId = Object.keys(who[0]?.maps ?? {})[0] ?? Object.keys(zones).find((id) => zones[id].name === name) ?? "";
        return (
          <details key={name} className="dbt-zone" open={groups.length === 1}>
            <summary><b className="side-name"><span>{name}</span><ZoneBadge mapId={mapId} /></b><span>{plural(who.length, "монстр", "монстра", "монстров")}</span>{bestMap(who) && pin(who, `${itemName}, ${name}`)}</summary>
            {who.map((d) => (
              <div key={d.id} className="dbt-li"><RefLink kind="npc" id={d.id} name={d.name} /><span>{d.level ? `ур. ${d.level}` : ""}</span>{d.points > 0 && pin([d], d.name)}</div>
            ))}
          </details>
        );
      })}
    </div>
  );
}

/** The gathering nodes that give an item, with the zones of this window's server that have them. */
function useGatherSources(id: number, name: string): GatherSource[] {
  return useMemo(() => gathering.sources(id, name, gatherDrops)
    .map((s) => ({ ...s, places: s.places.filter((p) => p.map_id in zones) }))
    .filter((s) => s.places.length), [id, name]);
}

/** The nodes and their zones as tiles; a tile opens the map there with the nodes lit. The first node is open. */
function GatherSources({ sources }: { sources: GatherSource[] }) {
  const openMap = useOpenMap();
  const { map: showSide } = useSidePrefs();
  const span = ([low, high]: [number, number]) => (low === high ? `${low}` : `${low}–${high}`);
  return <>
    {sources.map((source, index) => {
      const picture = gatherIcon(source.icon);
      return (
        <details key={source.name} className="dbt-src" open={index === 0}>
          <summary title="Уровень навыка и шанс получить этот предмет с узла (по данным клиента)">
            {picture && <img src={picture} alt="" />}
            <span><b>{source.name}</b><small>{source.kind === "aether" ? "Эфирокинез" : "Энергокинез"} {span(source.levels)}{source.chance && `, шанс ${span(source.chance)}%`}</small></span>
          </summary>
          <div className="dbt-tiles">
            {source.places.map((p) => {
              const zone = zones[p.map_id];
              const layer = zone.layers.find(([layerId]) => layerId === p.layer)?.[1];
              const label = layer ? `${zone.name}, ${layer}` : zone.name;
              const side = showSide ? sideOfZone(p.map_id) : "";
              return (
                <button key={`${p.map_id}-${p.layer}`} type="button" className="dbt-tile" disabled={!openMap}
                  title={`Показать на карте: ${label}${side ? ` (${SIDE_NAME[side]})` : ""}, точек: ${p.count}`}
                  onClick={() => openMap?.({ type: "gather", map_id: p.map_id, layer: p.layer, nodes: p.nodes, at: p.at })}>
                  {side && <i className={`dbt-dot side-${side}`} />}<span>{label}</span><em>{p.count}</em>
                </button>
              );
            })}
          </div>
        </details>
      );
    })}
  </>;
}
const SIDE_NAME: Record<string, string> = { light: "Элийцы", dark: "Асмодиане", both: "обе стороны" };

/** A recipe's name that opens it (the side is shown beside it by the caller: a row may stand for both sides' copies). */
function RecipeLink({ id, name }: { id: string; name: string }) {
  const open = useOpenRef();
  return open ? <button type="button" className="dbt-link dbt-link-recipe dbt-b" title="Открыть рецепт" onClick={() => open({ kind: "recipe", id, name })}>{name}</button> : <span>{name}</span>;
}

/** A quest that gives the item: its name opens it in «Задания», its side, level, and whether the item is one of the rewards to choose from. */
function QuestGiftRow({ quest }: { quest: QuestGift }) {
  const open = useOpenRef();
  const side = quest.race === "pc_light" ? "light" : quest.race === "pc_dark" ? "dark" : "both";
  const name = quest.name || `ID ${quest.id}`;
  return (
    <div className="dbt-li">
      <span className="side-name">{open ? <button type="button" className="dbt-link dbt-b" title="Открыть в «База данных → Задания»" onClick={() => open({ kind: "quest", id: quest.id, name })}>{name}</button> : <span>{name}</span>}<SideTag side={side} /></span>
      <span>{[quest.level ? `ур. ${quest.level}` : "", quest.choice ? "на выбор" : "", quest.amount > 1 ? `×${quest.amount}` : ""].filter(Boolean).join(" · ")}</span>
    </div>
  );
}

const USED_PAGE = 150;

/** «Нужен в рецептах»: the recipes an item goes into, one row for both sides' copies, by skill level; a profession and a search narrow it. */
function UsedPanel({ all, itemId, count }: { all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; itemId: number; count: number }) {
  const [rows, setRows] = useState<UsedRow[] | null>(null);
  const [profession, setProfession] = useState("");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(USED_PAGE);
  useEffect(() => {
    let alive = true;
    recipeRowsUsing(all, String(itemId)).then((r) => alive && setRows(mergeSides(r)));
    return () => { alive = false; };
  }, [all, itemId]);
  useEffect(() => setShown(USED_PAGE), [profession, query]);
  const found = rows ? filterUsed(rows, profession, query) : [];
  const professions = rows ? usedProfessions(rows) : [];
  let level: number | null | undefined;
  return (
    <section className="dbt-box dbt-usedpanel" aria-label="Нужен в рецептах">
      <h5>Нужен в рецептах<em>{(rows?.length ?? count).toLocaleString("ru-RU")}</em></h5>
      {!rows ? <p className="dbt-note">Загружаю…</p> : <>
        {professions.length > 1 && <div className="dbt-profs small" role="group" aria-label="Профессия">
          <button type="button" className={`dbt-sec${profession ? "" : " on"}`} aria-pressed={!profession} onClick={() => setProfession("")}>Все<em>{rows.length}</em></button>
          {professions.map(([code, n]) => (
            <button key={code} type="button" className={`dbt-sec${profession === code ? " on" : ""}`} aria-pressed={profession === code}
              onClick={() => setProfession(profession === code ? "" : code)}>{PROFESSION[code] ?? code}<em>{n}</em></button>
          ))}
        </div>}
        {rows.length > 10 && <div className="bst-search small"><IconSearch /><input className="field" placeholder="Найти рецепт" aria-label="Найти рецепт" value={query} onChange={(e) => setQuery(e.target.value)} /></div>}
        <div className={`dbt-usedlist${found.length > 8 ? " long" : ""}`}>
          {found.slice(0, shown).map((r) => {
            const head = r.level !== level ? <div className="dbt-lvl">{r.level ? `Навык ${r.level}` : "Навык не указан"}</div> : null;
            level = r.level;
            return (
              <Fragment key={r.ids[0]}>
                {head}
                <div className="dbt-urow">
                  <span className="side-name">
                    <RecipeLink id={r.ids[0]} name={r.name || `ID ${r.ids[0]}`} />
                    <SideTag side={r.side} />
                  </span>
                  <small>{PROFESSION[r.profession] ?? r.profession}</small>
                </div>
              </Fragment>
            );
          })}
          {!found.length && <p className="dbt-note">Ничего не найдено. Выберите «Все» или измените слово.</p>}
          {found.length > shown && <button type="button" className="dbt-more-link" onClick={() => setShown((n) => n + USED_PAGE)}>Показать ещё ({found.length - shown})</button>}
        </div>
      </>}
    </section>
  );
}

/** What a recipe needs (or makes): picture, name in its grade's colour, how many. */
function Parts({ parts }: { parts: Recipe["parts"] }) {
  return (
    <ul className="dbt-parts">
      {parts.map((part, i) => (
        <li key={`${part.id}-${i}`}>
          {part.icon ? <Icon name={part.icon} size={PART_ICON} /> : <span className="icon blank dbt-part-blank" />}
          <RefLink kind="item" id={String(part.id)} name={part.name || `ID ${part.id}`} className={part.grade ? `g-${part.grade}` : ""} />
          <b>×{part.count}</b>
        </li>
      ))}
    </ul>
  );
}

const STEP_VERB: Record<string, string> = { kill: "Убить", loot: "Добыть", gather: "Собрать", buy: "Купить", drop: "Добыть", craft: "Создать", after: "Сначала выполнить" };
const RACES: Record<string, string> = { pc_light: "Элийцы", pc_dark: "Асмодиане" };
const ru = (n: number) => n.toLocaleString("ru-RU");
/** The side of a quest's race line: Элийцы light, Асмодиане dark, both otherwise (the colour of its pill). */
/** The order of a quest's rewards: experience, kinah, abyss points, then the rest and the items (as on the NPC's quest list). */
const RANK: Record<string, number> = { exp: 0, gold: 1, ap: 2 };
const rewardRank = (r: QuestCard["rewards"][number]) => (r.item ? 4 : RANK[rewardKind(r.type) ?? ""] ?? 3);
const raceSide = (race: string) => (/элий/i.test(race) ? "light" : /асмод/i.test(race) ? "dark" : "both");

/** A quest: its mark, the facts (category, race, level, place), who starts and ends it (on the map), the steps, the rewards. */
function QuestDetail({ all, row }: { all: NonNullable<Awaited<ReturnType<typeof pulseDb>>>; row: SectionRow }) {
  const [card, setCard] = useState<QuestCard | null | undefined>(undefined);
  const openMap = useOpenMap();
  useEffect(() => { let alive = true; setCard(undefined); questCard(all, row.id).then((c) => alive && setCard(c)); return () => { alive = false; }; }, [all, row.id]);
  const npcLine = (label: string, npc: QuestNpc | null, fallbackName = "") => (
    <div className="dbt-npc">
      <span className="dbt-npc-label">{label}</span>
      {npc ? <>
        <RefLink kind="npc" id={npc.id} name={npc.name} className="dbt-b" />
        {npc.zone && <span className="dbt-npc-zone">{npc.zone}</span>}
        {npc.map_id && openMap && <button type="button" className="dbt-npc-pin" title={`Показать на карте: ${npc.name}`} aria-label={`Показать на карте: ${npc.name}`}
          onClick={() => openMap({ type: "npc", npc: npc.id, name: npc.name, map_id: npc.map_id, at: npc.at ?? undefined })}><IconPin /></button>}
      </> : fallbackName ? <b>{fallbackName}</b> : <span className="dbt-npc-zone">в данных не указан</span>}
    </div>
  );
  const guide = card?.guide ?? null;
  const mark: QuestMark = card?.gold ? "gold" : markOf(row.icon);
  const levels = card ? `${guide?.level ?? card.min_level ?? "?"}${card.max_level ? `–${card.max_level}` : ""}` : ""; // aidb's level first: the client's minimum can differ
  const classes = guide ? (guide.classes.length >= 14 ? "Все классы" : guide.classes.join(", ")) : "";
  const before = (card?.steps ?? []).filter((step) => step.do === "after").flatMap((step) => step.quests ?? []); // the quests this one waits for
  return (
    <div className="dbt-card dbt-quest dbt-in" key={row.id}>
      <div className="item-card in-db dbt-entity" role="region" aria-label={row.name}>
        <div className="ic-title dbt-quest-title">
          <QuestIcon mark={mark} size={HEAD_ICON} glow />
          <div className="dbt-quest-names"><b className={`ic-name dbt-${mark}`}>{row.name}<SideBadge kind="quest" id={row.id} /></b>{guide?.name_en && <span>{guide.name_en}</span>}</div>
        </div>
        {card === undefined ? <div className="ic-text muted">Загружаю…</div> : !card ? <div className="ic-text muted">Задания нет в базе.</div> : <>
          <dl className="ic-pairs">
            <dt>Категория</dt><dd>{guide?.category || questLine(`${card.kind}|${card.zone}`)}</dd>
            {(guide?.race || card.races.length > 0) && <><dt>Раса</dt><dd>{(() => { const race = guide?.race || (card.races.length > 1 ? "Обе" : RACES[card.races[0]] ?? card.races[0]); return <span className={`dbt-race dbt-race-${raceSide(race)}`}>{race}</span>; })()}</dd></>}
            <dt>Уровень</dt><dd><b className="dbt-lv">{/^\d+$/.test(levels) ? <CountUp value={Number(levels)} /> : levels}</b>{guide?.rec_level ? <span className="dbt-rec"> · рек. {guide.rec_level}</span> : null}</dd>
            {(guide?.zone || card.zone) && <><dt>Локация</dt><dd>{guide?.zoneId ? <RefLink kind="zone" id={guide.zoneId} name={guide.zone || card.zone} /> : guide?.zone || card.zone}</dd></>}
            {classes && <><dt>Классы</dt><dd>{classes}</dd></>}
            {(guide?.repeat || card.repeatable) && <><dt>Повтор</dt><dd>{guide?.repeat || "можно повторять"}</dd></>}
          </dl>
          {guide && guide.notes.length > 0 && <div className="dbt-warn">{guide.notes.join(" ")}</div>}
          <hr className="ic-hr" />
          {npcLine("Берётся у", card.giver, guide?.giverName)}
          {(card.ender || guide?.enderName) && npcLine("Сдать", card.ender, guide?.enderName)}
          {guide && guide.needs.length > 0 && <>
            <div className="dbt-made-title">Нужны предметы</div>
            <ul className="dbt-parts">{guide.needs.map((n) => (
              <li key={n.id}>{n.icon ? <Icon name={n.icon} size={PART_ICON} /> : <span className="icon blank dbt-part-blank" />}<RefLink kind="item" id={n.id} name={n.name} className={n.grade ? `g-${n.grade}` : ""} /><b>×<CountUp value={n.count} /></b></li>))}</ul>
          </>}
          <hr className="ic-hr" />
          {before.length > 0 && <>
            <div className="dbt-made-title">Сначала выполнить</div>
            <ul className="dbt-before">{before.map((q) => <li key={q.id}><RefLink kind="quest" id={q.id} name={q.name} /></li>)}</ul>
          </>}
          <div className="dbt-made-title">Прохождение</div>
          {guide?.steps.length ? <ol className="dbt-steps">{guide.steps.map((st, i) => (
            <li key={i}>{linkParts(st.text, st.links).map((part, j) => (typeof part === "string" ? part
              : <RefLink key={j} kind={GUIDE_KIND[part.kind] ?? "npc"} id={part.id} name={part.name} />))}</li>))}</ol>
            : card.steps.length ? <ol className="dbt-steps">
              {card.steps.map((step, i) => (
                <li key={i}>
                  <span className="dbt-step-verb">{STEP_VERB[step.do] ?? step.do}</span>
                  {step.do === "after" && <span>{(step.quests ?? []).map((q, j) => <Fragment key={q.id}>{j ? ", " : ""}<RefLink kind="quest" id={q.id} name={q.name} /></Fragment>)}</span>}
                  {step.do === "craft" && <span>{PROFESSION[step.skill ?? ""] ?? "предмет ремеслом"}{step.level ? `, навык ${step.level}` : ""}</span>}
                  {step.item && <span className="dbt-step-item">
                    {step.item.icon && <Icon name={step.item.icon} size={PART_ICON} />}
                    <RefLink kind="item" id={step.item.id} name={step.item.name} className={step.item.grade ? `g-${step.item.grade}` : ""} />
                    {step.count ? <b>×{step.count}</b> : null}
                  </span>}
                  {step.from && (step.from.length > 0 || (step.more ?? 0) > 0) && <span className="dbt-step-from">
                    {step.do === "buy" ? "у " : step.do === "kill" || step.do === "gather" ? "" : "с "}
                    {step.from.map((n, j) => <Fragment key={n.id}>{j ? ", " : ""}<RefLink kind="npc" id={n.id} name={n.name} /></Fragment>)}
                    {step.more ? (step.from.length ? ` и ещё ${step.more}` : `${step.more} видов`) : ""}
                  </span>}
                </li>
              ))}
            </ol> : <div className="ic-text muted">Описания прохождения нет: только выдать и сдать.</div>}
          {(card.rewards.length > 0 || guide?.title || (guide?.choice.length ?? 0) > 0) && <>
            <hr className="ic-hr" />
            <div className="dbt-made-title">Награда</div>
            <ul className="dbt-parts dbt-rewards">
              {[...card.rewards].sort((x, y) => rewardRank(x) - rewardRank(y)).map((r, i) => {
                if (r.item) return <li key={i}><span className="dbt-rw-ic">{r.item.icon ? <Icon name={r.item.icon} size={PART_ICON} /> : <span className="icon blank dbt-part-blank" />}</span>
                  <RefLink kind="item" id={r.item.id} name={r.item.name} className={r.item.grade ? `g-${r.item.grade}` : ""} /><b>{r.choice ? "на выбор · " : ""}×<CountUp value={r.amount} /></b></li>;
                const kind = rewardKind(r.type);
                if (!kind) return <li key={i}><span>{r.type}</span><b>{ru(r.amount)}</b></li>;
                return r.amount > 0 ? <li key={i} className={`dbt-rw-${kind}`}><span className="dbt-rw-ic"><Icon name={REWARD_ICON[kind]} size={PART_ICON} /></span>
                  <span>{REWARD_NAME[kind]}</span><b><CountUp value={r.amount} format={ru} /></b></li> : null;
              })}
              {card.rewards.every((r) => !r.item) && (guide?.choice ?? []).map((c) => (
                <li key={`c${c.id}`}><span className="dbt-rw-ic">{c.icon ? <Icon name={c.icon} size={PART_ICON} /> : <span className="icon blank dbt-part-blank" />}</span>
                  <RefLink kind="item" id={c.id} name={c.name} className={c.grade ? `g-${c.grade}` : ""} /><b>на выбор · ×<CountUp value={c.count} /></b></li>))}
              {guide?.title && <li><span>Титул</span><RefLink kind="title" id={guide.title} name={guide.title} className="dbt-title-reward dbt-b" /></li>}
            </ul>
          </>}
          <hr className="ic-hr" /><div className="ic-text muted">ID {row.id}{guide ? " · описание: aidb.ru" : ""}</div>
        </>}
      </div>
    </div>
  );
}
