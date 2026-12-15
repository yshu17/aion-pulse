// The «NPC / Бестиарий» tab: the bestiary's NPCs and monsters (data/bestiary/npcs.sqlite) — a search with the class
// chips and the level, the found list on the left, the chosen NPC's card on the right as Pulse shows it: the HP artwork,
// the numbers (HP, DP, abyss rank, XP, points…), and the tabs «Добыча», «Локации» and «Товары». The data is read by
// pulse.db, the one game database (core/db/bestiary.ts, read by the program's Rust; bestiaryDb.ts): the tab is drawn at once
// with placeholders, the search box works from the first moment, the answers come in when ready; what is shown of them by
// core/bestiary/card.ts and view.ts.
import { memo, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { dropsNote, filterDrops, filterStock, overviewText, placeCounts, RARITY, SORTS, stockNote, type Detail } from "../../core/bestiary/card";
import { FACTIONS, statText } from "../../core/bestiary/labels";
import type { Row } from "../../core/bestiary/store";
import { filterNpcQuests, type NpcQuest, type QuestRole } from "../../core/db/npcQuests";
import { GROUP_CHIPS, hpFrame, iconPath, LEVELS, levelRange, mainPlace, placeAt, rankTier, RANK_CHIPS, rarityClass, ROLE_CHIPS, roleLabel, rowSubtitle, statGroups } from "../../core/bestiary/view";
import { toImage, type Zone } from "../../core/map/zones";
import { iconUrl, mapNames } from "../data";
import { CountUp, reveal, row, SPRING } from "../fx";
import { m } from "motion/react";
import { IconClose, IconFlag, IconGroup, IconNavigate, IconPin, IconRank, IconReset, IconRole, IconSearch, IconSort, IconStairs } from "../icons";
import { pictureUrl, PLACE_ICON, zones } from "../map/mapData";
import { useOpenMap, useOpenRef } from "../map/placeLink";
import { bestiaryIcon, openBestiary, type BestiaryClient } from "./bestiaryDb";
import { PickMenu } from "./PickMenu";
import "./bestiary.css";
import { RowsSkeleton } from "../Skeleton";
import { SideBadge } from "../SideBadge";
import { Icon } from "../Icon";
import { QuestIcon } from "../db/QuestIcon";
import { shortAmount } from "../../core/db/questRewards";

const PAGE = 150; // rows per search; «Показать ещё» adds the next ones
const TYPE_MS = 140; // the list searches this long after the last change: fast typing runs one search
const GOODS_SHOWN = 120; // the card draws at most this many goods or drops (a merchant may sell hundreds): the search narrows them

/**
 * A picture of data/bestiary/icons, or an empty tile while it loads or when it is missing. `game` is an item's game icon
 * (data/icons, full-size, the same as the chat and the item list): it is shown first, the bestiary's own picture (a small
 * icon on the site's grey frame) only when the game has none.
 */
function Pic({ path, game, className }: { path: string | null | undefined; game?: string | null; className: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    (async () => (game ? await iconUrl(game) : null) ?? bestiaryIcon(iconPath(path)))().then((got) => { if (alive) setUrl(got); });
    return () => { alive = false; };
  }, [path, game]);
  return url ? <img className={className} src={url} alt="" draggable={false} decoding="async" loading="lazy" /> : <span className={`${className} blank`} aria-hidden="true" />;
}

/** An NPC another tab asks to show (a name in a quest's card): searched by its name and picked by its id. */
export interface NpcTarget { id: string; name: string; n: number; view?: "stock" } // view «stock»: the card opens on «Товары»

export function BestiaryTab({ target = null }: { target?: NpcTarget | null }) {
  const [client, setClient] = useState<BestiaryClient | null | undefined>(undefined); // undefined: still opening
  useEffect(() => { openBestiary().then(setClient); }, []);
  return <Bestiary client={client} target={target} />;
}

function Bestiary({ client, target }: { client: BestiaryClient | null | undefined; target: NpcTarget | null }) {
  const [query, setQuery] = useState("");
  const [rank, setRank] = useState("");
  const [level, setLevel] = useState(LEVELS[0]);
  const [faction, setFaction] = useState(""); // the side: Элийцы, Асмодиане, Балауры, Другие; "" all
  const [group, setGroup] = useState(""); // monsters or NPCs
  const [role, setRole] = useState(""); // the service of an NPC: merchant, teleport …
  const [order, setOrder] = useState("level_desc");
  const [location, setLocation] = useState(""); // a zone's map id: only the NPCs that stand in it
  const [places, setPlaces] = useState<[string, string][]>([]); // the zones that have NPCs, by name
  useEffect(() => {
    client?.locations().then((ids) => setPlaces(ids.filter((id) => id in zones).map((id): [string, string] => [zones[id].name, id])
      .sort((a, b) => a[0].localeCompare(b[0], "ru")))).catch(() => {});
  }, [client]);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(true); // the first answer has not come yet
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const asked = useRef(0); // the newest search: an older answer arriving late is dropped
  useEffect(() => { // asked from another tab: the filters go, the name is searched, the NPC is picked
    if (!target) return;
    setRank(""); setLevel(LEVELS[0]); setFaction(""); setGroup(""); setRole(""); setLocation("");
    setQuery(target.name);
    setSelected(target.id);
  }, [target?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => ({ text: query, rank, race: faction, category: group, role, map_id: location, order, limit: PAGE, ...levelRange(level) }), [query, rank, faction, group, role, location, order, level]);
  useEffect(() => {
    if (!client) return;
    const seq = ++asked.current;
    const timer = setTimeout(() => {
      client.search(options).then((answer) => {
        if (!answer || seq !== asked.current) return;
        const [found, count] = answer;
        startTransition(() => { // the list redraws when the page is free: the search box stays quick
          setRows(found);
          setTotal(count);
          setSearching(false);
          setSelected((now) => (now && found.some((r) => String(r.id) === now) ? now : found.length ? String(found[0].id) : null));
        });
      }).catch(() => setSearching(false));
    }, TYPE_MS);
    return () => clearTimeout(timer);
  }, [client, options]);
  const more = () => {
    client?.search({ ...options, offset: rows.length }).then((answer) => {
      if (answer) startTransition(() => setRows((list) => [...list, ...answer[0]]));
    });
  };
  const [failed, setFailed] = useState(false); // the card did not open: said, with a retry, instead of an endless placeholder
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(false);
    if (!client || !selected) { setDetail(null); return; }
    let alive = true;
    // the card before stays until the new one comes; a failure (or no such NPC) takes it away and says so
    const fail = () => { if (alive) { setDetail(null); setFailed(true); } };
    client.detail(selected).then((got) => { if (!alive) return; if (got) startTransition(() => setDetail(got)); else fail(); })
      .catch((error) => { console.warn("NPC card", error); fail(); });
    return () => { alive = false; };
  }, [client, selected, attempt]);
  const loading = client === undefined || (client !== null && searching);
  const rankLabel = rank ? RANK_CHIPS.find(([, value]) => value === rank)?.[0] ?? "" : "";
  const levelOn = level !== LEVELS[0];
  const groupLabel = group ? GROUP_CHIPS.find(([, value]) => value === group)?.[0] ?? "" : "";
  const roleName = role ? ROLE_CHIPS.find(([, value]) => value === role)?.[0] ?? "" : "";
  const placeName = location ? places.find(([, id]) => id === location)?.[0] ?? "" : "";
  const filters = (location !== "" ? 1 : 0) + (rank !== "" ? 1 : 0) + (faction !== "" ? 1 : 0) + (group !== "" ? 1 : 0) + (role !== "" ? 1 : 0) + (levelOn ? 1 : 0);
  const sortLabel = Object.entries(SORTS).find(([, value]) => value === order)?.[0] ?? "Сортировка";

  return (
    <main className="bst">
      <div className="bst-bar">
        <div className="bst-search">
          <IconSearch />
          <input className="field" placeholder="Поиск по имени NPC, луту, локации…" value={query} aria-label="Поиск NPC"
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }} />
          {query && <button className="x" aria-label="Очистить поиск" onClick={() => setQuery("")}><IconClose /></button>}
        </div>
        <PickMenu id="rank" label="Класс" icon={<IconRank />} text={rankLabel ? `Класс: ${rankLabel}` : "Класс"} lit={rank !== ""}
          options={RANK_CHIPS.map(([label, value]) => [label, value])} value={rank} onPick={setRank} />
        <PickMenu id="faction" label="Раса" icon={<IconFlag />} text={faction ? `Раса: ${faction}` : "Раса"} lit={faction !== ""}
          options={[["Все", ""], ...FACTIONS.map((name): [string, string] => [name, name])]} value={faction} onPick={setFaction} />
        <PickMenu id="group" label="Группа" icon={<IconGroup />} text={groupLabel ? `Группа: ${groupLabel}` : "Группа"} lit={group !== ""}
          options={GROUP_CHIPS} value={group} onPick={setGroup} />
        <PickMenu id="role" label="Роль" icon={<IconRole />} text={roleName ? `Роль: ${roleName}` : "Роль"} lit={role !== ""}
          options={ROLE_CHIPS} value={role} onPick={setRole} />
        <PickMenu id="location" label="Локация" icon={<IconPin />} text={placeName || "Локация"} lit={location !== ""}
          options={[["Все", ""], ...places]} value={location} onPick={setLocation} />
        <PickMenu id="level" label="Уровень" icon={<IconStairs />} text={levelOn ? `Ур. ${level}` : "Уровень"} lit={levelOn}
          options={LEVELS.map((choice) => [choice, choice])} value={level} onPick={setLevel} />
        {filters > 0 && (
          <button type="button" className="bst-reset" onClick={() => { setRank(""); setFaction(""); setGroup(""); setRole(""); setLocation(""); setLevel(LEVELS[0]); }}><IconReset />Сбросить</button>
        )}
      </div>
      <div className="bst-body">
        <section className="bst-list" aria-label="Найденные NPC">
          <div className="bst-list-head">
            <span className="bst-count" aria-live="polite"><b>{loading ? "…" : total.toLocaleString("ru-RU")}</b> NPC</span>
            <PickMenu id="sort" label="Сортировка" icon={<IconSort />} text={sortLabel} right options={Object.entries(SORTS)} value={order} onPick={setOrder} />
          </div>
          {loading ? <RowsSkeleton /> : <Rows rows={rows} selected={selected} onSelect={setSelected} />}
          {!loading && rows.length < total && <button className="btn bst-more" onClick={more}>Показать ещё ({total - rows.length})</button>}
          {client === null && <div className="bst-empty">База бестиария не найдена: нет папки data/bestiary.</div>}
          {!loading && client && !rows.length && <div className="bst-empty">Никого не нашлось: проверь слово или сними фильтры.</div>}
        </section>
        <section className="bst-detail" aria-label="Карточка NPC">
          {detail && client ? <Card key={String(detail.id)} client={client} detail={detail} ask={target && target.id === String(detail.id) ? target : null} />
            : failed ? <div className="bst-empty">Не удалось открыть карточку. <button className="link accent" onClick={() => setAttempt((n) => n + 1)}>Повторить</button></div>
            : loading || (selected && client) ? <CardSkeleton /> : <div className="bst-empty">Выбери NPC в списке.</div>}
        </section>
      </div>
    </main>
  );
}

/** The list rows; memoized, so typing in the search box does not draw them again. */
const Rows = memo(function Rows({ rows, selected, onSelect }: { rows: Row[]; selected: string | null; onSelect(id: string): void }) {
  return (
    <ul className="bst-rows">
      {rows.map((item, index) => {
        const id = String(item.id);
        return (
          <m.li key={id} {...row(index)}>
            <button className={`bst-row r${rankTier(item.rank)}${id === selected ? " on" : ""}`} aria-current={id === selected} onClick={() => onSelect(id)}>
              {id === selected && <m.span layoutId="bst-row-pill" className="bst-row-pill" transition={SPRING} aria-hidden />}
              <Pic path={item.icon_asset} className="bst-row-pic" />
              <span className="bst-row-text"><b>{item.name}</b><span>{rowSubtitle(item)}</span></span>
            </button>
          </m.li>
        );
      })}
    </ul>
  );
});

/** The card while its data comes: the hero, the four tiles and the facts as grey blocks. */
function CardSkeleton() {
  return (
    <div className="bst-card" aria-busy="true" aria-label="Загружаю карточку">
      <div className="bst-hero"><div className="bst-hero-main"><span className="bst-skel line short" /><span className="bst-skel line title" /><span className="bst-skel bar" /></div><span className="bst-skel map" /></div>
      <div className="bst-tiles">{Array.from({ length: 4 }, (_, i) => <span key={i} className="bst-skel tile" />)}</div>
      <span className="bst-skel line" /><span className="bst-skel line" /><span className="bst-skel line short" />
    </div>
  );
}

type TabName = "drops" | "world" | "places" | "stock" | "quests";

/** The colour of a number in the stats line: HP red, experience dark blue, DP dark orange. */
const STAT_TONE: Record<string, string> = { "Макс. ХП": "hp", "Опыт": "xp", "DP": "dp" };

// the card's points are pulse.db's npc_point (core/db/bestiary.ts detail): the table the map reads too
const Card = memo(function Card({ client, detail, ask = null }: { client: BestiaryClient; detail: Detail; ask?: NpcTarget | null }) {
  const openMap = useOpenMap();
  const sells = Array.isArray(detail.stock) && detail.stock.length > 0;
  // Legacy: the shared «Мировой дроп» list of the knowledge base, a tab of its own; opened first when the NPC has no drops of its own
  const worldCount = (detail.world_drops ?? []).length;
  const first: TabName = sells ? "stock" : !(detail.drops ?? []).length && worldCount ? "world" : "drops";
  const [tab, setTab] = useState<TabName>(first);
  useEffect(() => { if (ask?.view === "stock" && sells) setTab("stock"); }, [ask?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // «Задания»: the tab is there only for an NPC that gives or takes quests (as «Товары» only for a seller)
  const [questList, setQuestList] = useState<{ npc: string; list: NpcQuest[] }>({ npc: "", list: [] });
  useEffect(() => {
    let alive = true;
    const npc = String(detail.id);
    client.quests(npc).then((list) => { if (alive) setQuestList({ npc, list }); }).catch(() => {});
    return () => { alive = false; };
  }, [client, detail.id]);
  const quests = questList.npc === String(detail.id) ? questList.list : [];
  useEffect(() => { if (tab === "quests" && questList.npc === String(detail.id) && !questList.list.length) setTab(first); }, [questList, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // The pill under the chosen tab slides along the bar by its own position and width. (A shared-layout pill, Glide, follows the
  // tab on the screen: when the shorter list of the other tab scrolls the card, the bar moves and the pill jumped up and down.)
  const bar = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>("button.on");
    if (on) setPill({ x: on.offsetLeft, w: on.offsetWidth });
  }, [tab, sells, quests.length]);
  const [chosen, setZone] = useState<string | null>(null); // the zone the user picked in «Локации»; else the one with the most points
  const zone = chosen ?? mainPlace(detail)?.map_id ?? null; // the zone the map and the button show
  const place = zone ? placeAt(detail, zone) : null;
  const picture = place ? zones[place.map_id] : undefined;
  // the overview without the title: the title is already under the name
  const desc = overviewText(detail).split("\n").filter((line) => line !== detail.title).join("\n").trim();
  const side = detail.faction === "Другие" ? detail.race : detail.faction;
  const role = roleLabel(detail.role);
  const showOnMap = async () => {
    if (!place || !openMap) return;
    const id = String(detail.id);
    // the card's points go with the request: the map draws them when spawns.json has none under this id
    const points = (detail.points ?? []).filter((p: Detail) => String(p.map_id) === place.map_id).map((p: Detail) => [Number(p.gx), Number(p.gy), Number(p.gz ?? 0)] as [number, number, number]);
    openMap({ type: "npc", npc: id, name: detail.name, map_id: place.map_id, at: [place.gx, place.gy], points });
  };

  const { key, rest } = statGroups(detail);
  const dropsCount = (detail.drops ?? []).length;
  const placesCount = new Set((detail.points ?? []).map((p: Detail) => String(p.map_id))).size;

  return (
    <div className={`bst-card r${rankTier(detail.rank)}`}>
      <m.section className="bst-hero" {...reveal(0)}>
        <div className="bst-hero-main">
          <div className="bst-pills">
            {detail.kind && <span className="bst-pill kind">{detail.kind}</span>}
            {side && <span className="bst-pill side">{side}</span>}
            {detail.rank && <span className="bst-pill rank">{detail.rank}</span>}
            {role && role !== detail.kind && <span className="bst-pill kind">{role}</span>}
          </div>
          <h2>{detail.name}</h2>
          {detail.title && <p className="bst-title">{detail.title}</p>}
          <HpBar detail={detail} />
        </div>
        <div className="bst-where">
          {picture && place ? <MiniMap zone={picture} gx={place.gx} gy={place.gy} /> : <div className="bst-map none">Места на карте нет</div>}
          <button className="bst-where-go" disabled={!place || !openMap} onClick={showOnMap}><IconPin />Показать на карте</button>
        </div>
      </m.section>

      {desc && <m.p className="bst-desc" {...reveal(1)}>{desc}</m.p>}
      {key.length > 0 && (
        <m.div className="bst-stats" {...reveal(2)}>
          {key.map(([name, value]) => (
            <div key={name} className={`bst-stat ${STAT_TONE[name] ?? ""}`}>
              <span>{name}</span>
              <b>{/^[\d\s]+$/.test(value) ? <CountUp value={Number(value.replace(/\s/g, ""))} format={(n) => statText(String(n))} /> : value}</b>
            </div>
          ))}
        </m.div>
      )}
      {rest.length > 0 && (
        <m.dl className="bst-facts" {...reveal(3)}>
          {rest.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        </m.dl>
      )}
      {!key.length && <p className="bst-note">Числовой профиль (ХП, опыт, ДП) для этого NPC не загружен.</p>}

      <m.div className="bst-tabs" role="tablist" ref={bar} {...reveal(4)}>
        {pill && <m.span className="bst-glide" aria-hidden initial={false} animate={{ x: pill.x, width: pill.w }} transition={SPRING} />}
        {([["drops", "Добыча", dropsCount], ...(worldCount ? [["world", "Мировой дроп", worldCount]] : []), ["places", "Локации", placesCount], ...(sells ? [["stock", "Товары", detail.stock.length]] : []), ...(quests.length ? [["quests", "Задания", quests.length]] : [])] as [TabName, string, number][]).map(([name, label, count]) => (
          <button key={name} role="tab" aria-selected={tab === name} className={tab === name ? "on" : ""} onClick={() => setTab(name)}>
            <span>{label}</span><i>{count}</i>
          </button>
        ))}
      </m.div>
      {tab === "places" ? <Places client={client} detail={detail} zone={zone} onZone={setZone} />
        : tab === "quests" ? <Quests key={String(detail.id)} quests={quests} /> : <Goods key={tab} detail={detail} kind={tab} />}

      <m.div className="bst-foot" {...reveal(6)}>
        <span className="bst-note">{detail.kb_status === "loaded" ? "Данные базы знаний и файлы клиента" : "Данные клиента; профиля из базы знаний нет"}</span>
      </m.div>
    </div>
  );
});

/** The HP artwork as Pulse draws it: the rank's bar of the sprite, the emblem in a circle, the level at its left. */
function HpBar({ detail }: { detail: Detail }) {
  const bar = hpFrame(detail);
  const [sprite, setSprite] = useState<string | null>(null);
  useEffect(() => { let alive = true; bestiaryIcon("npc/hp-bars.png").then((got) => { if (alive) setSprite(got); }); return () => { alive = false; }; }, []);
  const level = detail.level || "?";
  if (!bar) return <p className="bst-hp-none">Уровень {detail.level || "—"} · Ранг не указан</p>;
  const [x0, y0, x1, y1] = bar.frame;
  return (
    <div className="bst-hp-row">
      <div className="bst-hp" role="img" aria-label={`Уровень ${level}`} style={{ width: x1 - x0, height: y1 - y0,
        backgroundImage: sprite ? `url(${sprite})` : undefined, backgroundPosition: `${-x0}px ${-y0}px` }}>
        <span className="bst-hp-icon" style={{ left: bar.iconLeft, top: bar.iconTop }}><Pic path={detail.icon_asset || "ui/monster.png"} className="bst-hp-pic" /></span>
        <span className="bst-hp-level" style={{ left: bar.levelLeft, top: bar.levelTop }}>{level}</span>
      </div>
    </div>
  );
}

/** The NPC's drops («Добыча», «Мировой дроп») or goods («Товары») with the search box and a note under; an item with a record opens in «База данных». */
function Goods({ detail, kind }: { detail: Detail; kind: "drops" | "world" | "stock" }) {
  const open = useOpenRef();
  const [q, setQ] = useState(() => "");
  const sells = kind === "stock";
  const source = kind === "world" ? { ...detail, drops: detail.world_drops ?? [] } : detail;
  const list = sells ? filterStock(detail, q) : filterDrops(source, q);
  const total = ((sells ? detail.stock : source.drops) ?? []).length;
  const note = sells ? stockNote(list.length, total)
    : kind === "world" ? `Показано ${list.length} из ${total}. Общий список сайта: те же предметы падают и с других монстров.` : dropsNote(list.length, detail);
  return (
    <div className="bst-panel" role="tabpanel">
      <div className="bst-search small">
        <IconSearch />
        <input className="field" placeholder={sells ? "Поиск по товарам в ассортименте…" : "Поиск по добыче…"} value={q}
          aria-label={sells ? "Поиск по товарам" : "Поиск по добыче"} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="bst-goods">
        {list.slice(0, GOODS_SHOWN).map(([i, item], at) => (
          <m.li key={i} className={`bst-good ${rarityClass(item.rarity)}${open && item.in_db ? " link" : ""}`} {...row(at, 8)}>
            {open && item.in_db
              ? <button type="button" className="bst-good-go" title="Открыть в базе данных" onClick={() => open({ kind: "item", id: String(item.item_id), name: item.name })}>
                  <GoodBody item={item} sells={sells} />
                </button>
              : <GoodBody item={item} sells={sells} />}
          </m.li>
        ))}
      </ul>
      <p className="bst-note">{note}</p>
    </div>
  );
}

/** «Задания»: what the NPC gives and takes back, by level; a quest opens in «База данных → Задания». */
function Quests({ quests }: { quests: NpcQuest[] }) {
  const open = useOpenRef();
  const [q, setQ] = useState("");
  const [role, setRole] = useState<QuestRole>("all");
  const gives = quests.filter((x) => x.gives).length;
  const takes = quests.filter((x) => x.takes).length;
  const shown = filterNpcQuests(quests, role, q);
  const roles: [QuestRole, string, number][] = [["all", "Все", quests.length], ["gives", "Выдаёт", gives], ["takes", "Принимает", takes]];
  return (
    <div className="bst-panel" role="tabpanel">
      <div className="bst-quest-tools">
        <div className="bst-search small">
          <IconSearch />
          <input className="field" placeholder="Поиск по заданиям…" aria-label="Поиск по заданиям" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {gives > 0 && takes > 0 && <div className="bst-quest-roles" role="group" aria-label="Роль NPC">
          {roles.map(([id, label, count]) => <button key={id} type="button" aria-pressed={role === id} onClick={() => setRole(id)}>{label} {count}</button>)}
        </div>}
      </div>
      <ul className="bst-quests">
        {shown.map((x) => (
          <li key={x.id} className={`mark-${x.mark}`}>
            <QuestIcon mark={x.mark} size={24} />
            <span className="main">
              {open ? <button type="button" className="name" title="Открыть в «База данных → Задания»" onClick={() => open({ kind: "quest", id: x.id, name: x.name })}>{x.name}</button>
                : <span className="name">{x.name}</span>}
              <span className="sub">
                <span>ур. <b className="lv">{x.level ? <CountUp value={x.level} /> : "—"}</b></span>
                {x.zone && <span>{x.zone}</span>}
                {x.repeat && <em className="rep">повтор.</em>}
                {x.takes && <><em className="take">принимает</em>{x.giver && `выдаёт: ${x.giver}`}</>}
              </span>
            </span>
            {x.rewards.length > 0 && <span className="bst-rws" aria-label="Награда">
              {x.rewards.slice(0, 4).map((r, i) => (
                <span key={i} className={`bst-rw bst-rw-${r.kind}`} title={`${r.name}: ${r.amount.toLocaleString("ru-RU")}`}>
                  {r.icon ? <Icon name={r.icon} size={32} /> : <span className="icon blank" style={{ width: 32, height: 32 }} />}
                  <i><CountUp value={r.amount} format={shortAmount} /></i>
                </span>))}
            </span>}
          </li>
        ))}
      </ul>
      {!shown.length && <p className="bst-note">Ничего не нашлось. Попробуй часть названия.</p>}
    </div>
  );
}

/** A good or a drop: its picture, name and a line under. */
function GoodBody({ item, sells }: { item: Detail; sells: boolean }) {
  return (
    <>
      <Pic path={item.icon_asset ?? item.icon} game={item.catalog_icon} className="bst-good-pic" />
      <span className="bst-good-text">
        <b className="side-name"><span>{item.name}</span><SideBadge kind="item" id={item.item_id as string} /></b>
        <span>{[item.group, sells ? item.trade_mode : RARITY[item.rarity as string]].filter(Boolean).join(" · ")}</span>
      </span>
    </>
  );
}

/** The zones the NPC stands in with their points, and the approximate areas under each; a zone chosen here is shown on the map. */
function Places({ client, detail, zone, onZone }: { client: BestiaryClient; detail: Detail; zone: string | null; onZone(id: string): void }) {
  const ids = [...new Set<string>((detail.points ?? []).map((p: Detail) => String(p.map_id)))];
  const names = Object.fromEntries(ids.map((id) => [id, zones[id]?.name ?? mapNames[id] ?? id]));
  const counts = placeCounts(detail, names);
  const [areas, setAreas] = useState<Row[]>([]);
  useEffect(() => {
    let alive = true;
    client.areas(String(detail.id)).then((got) => { if (alive) setAreas(got); }).catch(() => {});
    return () => { alive = false; };
  }, [client, detail.id]);
  if (!counts.length) {
    return <div className="bst-panel" role="tabpanel"><p className="bst-note">Точки появления в файлах клиента не найдены.</p></div>;
  }
  return (
    <div className="bst-panel" role="tabpanel">
      <ul className="bst-places">
        {counts.map(([id, count]) => (
          <li key={id}>
            <button className={`bst-place${id === zone ? " on" : ""}`} aria-current={id === zone} onClick={() => onZone(id)}>
              <IconPin /><span>{names[id]}</span><b>{count}</b>
            </button>
            {areas.filter((a) => String(a.map_id) === id).map((a) => {
              const named = (a.names as string[]).filter((n) => !n.includes("�"));
              return <div key={a.area_id} className="bst-area"><span>≈ {named.length ? named.slice(0, 2).join(", ") : "Область появления"}</span><b>{a.point_count}</b></div>;
            })}
          </li>
        ))}
      </ul>
      <p className="bst-note">Области приблизительны; точки взяты из файлов клиента.</p>
    </div>
  );
}

/** The NPC's zone around its point, the place marked in the middle, as the «Место из чата» card of the map. */
/** How much of the zone's picture the mini map shows: its pixels at this scale, so more of the place around is seen. */
const MAP_SCALE = 0.45;

function MiniMap({ zone, gx, gy }: { zone: Zone; gx: number; gy: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let alive = true; pictureUrl(zone.file).then((got) => { if (alive) setUrl(got); }); return () => { alive = false; }; }, [zone.file]);
  const [x, y] = toImage(zone, gx, gy);
  return (
    <div className="bst-map" aria-label={`На карте: ${zone.name}`}>
      {url && <img className="pic" src={url} alt="" draggable={false} style={{ width: zone.size * MAP_SCALE, height: zone.size * MAP_SCALE, left: `calc(50% - ${x * MAP_SCALE}px)`, top: `calc(50% - ${y * MAP_SCALE}px)` }} />}
      {PLACE_ICON ? <img className="mark" src={PLACE_ICON} alt="" /> : <span className="mark dot"><IconNavigate /></span>}
      <span className="bst-map-name">{zone.name}</span>
    </div>
  );
}
