// The tooltip of the gear calculator (task 1 of docs/TASKS_TG_2026-11-18.md): it stands by the pointer and follows it
// (core/gear/tips.ts tipPlace keeps it inside the window; in the program it is drawn in a window of its own, ui/tipLink.ts,
// kept inside the monitor: a tall card is seen whole over the program's edges), and says what «База данных» says. An item (a slot of the doll,
// a row of the list, a scroll) shows the same card as the database (CardBody); a skill or a buff shows the game's text of
// it (pulse.db by name, cleaned as the database cleans it), else the stats the calculator counts.
// `bind(info)` gives the props of the element, `box` is the box to render once.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent } from "react";

import type { All } from "../../core/db/npcPoints";
import { skillText } from "../../core/db/gear";
import { itemByName } from "../../core/db/poiLinks";
import { getCurrentWindow, currentMonitor } from "@tauri-apps/api/window";

import { tipPlace, type ScreenArea } from "../../core/gear/tips";
import { hideTip, showTip, tipOutside } from "../tipLink";
import { CardBody, StoneUi, useSpec, type StoneCard } from "../ItemCard";
import { Icon } from "../Icon";
import { SkillText } from "../SkillText";
import "./gear.css"; // the box is styled here, not by the calculator: «NPC» shows it too, before the calculator was ever opened

export interface TipInfo {
  name: string; kind: string; icon: string | null; lines: string[];
  item?: { id: string; icon: string; grade: string; level?: number | null; kind?: string }; // an item: its database card
  byName?: boolean; // a scroll: its item is looked up by the name (its card when the database has it)
  stones?: StoneCard; // a slot of the doll: its stones in the card's squares and what they and the enchant add
}

const DELAY = 900; // the pointer rests this long before the box shows (the user's wish, 10.12)
const LAYOUT = 250; // after this rest the box is laid out hidden: its card is loaded and measured before it shows, so it does not jump

export function useHoverTip(all: All | null) {
  const [info, setInfo] = useState<TipInfo | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const due = useRef<number | undefined>(undefined);
  const ready = useRef(false); // the rest is over: the box may show
  const point = useRef<[number, number]>([0, 0]);
  const anchor = useRef<HTMLElement | null>(null); // the element under the pointer: only a scroll that moves it hides the box
  const boxRef = useRef<HTMLDivElement>(null);
  const texts = useRef(new Map<string, string | null>());
  const items = useRef(new Map<string, string | null>());

  // the tip window: the main window's inner corner and the monitor's work area (physical pixels), read when a tooltip opens
  const screen = useRef<{ origin: [number, number]; area: ScreenArea; scale: number } | null>(null);
  const sent = useRef(""); // the markup the tip window has
  const frame = useRef(0);
  const place = useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    if (!ready.current) return;
    if (!tipOutside) {
      if (!el.classList.contains("on")) el.classList.add("on");
      const { x, y } = tipPlace(point.current, [el.offsetWidth, el.offsetHeight], [window.innerWidth, window.innerHeight]);
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      el.style.visibility = "visible";
      return;
    }
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const at = screen.current, box = boxRef.current;
      if (!at || !box) return;
      const ratio = window.devicePixelRatio;
      const cursor: [number, number] = [Math.round(at.origin[0] + point.current[0] * ratio), Math.round(at.origin[1] + point.current[1] * ratio)];
      const html = box.innerHTML, fresh = html !== sent.current;
      sent.current = html;
      showTip({ cls: fresh ? box.className : null, html: fresh ? html : null, cursor, area: at.area, scale: at.scale });
    });
  }, []);
  // after every change of the content (a card loads and grows) the box is measured and placed again
  useLayoutEffect(place, [info, text, itemId, place]);
  useEffect(() => {
    if (!info) return;
    const el = boxRef.current;
    const grow = el && typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (el && grow) grow.observe(el);
    // the tip window copies the markup: a number popping in or an icon loading changes it without a change of size
    const change = el && tipOutside && typeof MutationObserver !== "undefined" ? new MutationObserver(place) : null;
    if (el && change) change.observe(el, { subtree: true, childList: true, attributes: true, characterData: true });
    if (tipOutside && !screen.current) {
      Promise.all([getCurrentWindow().innerPosition(), currentMonitor()]).then(([inner, monitor]) => {
        if (!monitor) return;
        const a = monitor.workArea;
        screen.current = { origin: [inner.x, inner.y], area: { x: a.position.x, y: a.position.y, width: a.size.width, height: a.size.height }, scale: monitor.scaleFactor };
        place();
      }).catch(() => {});
    }
    const gone = () => { window.clearTimeout(timer.current); window.clearTimeout(due.current); ready.current = false; setInfo(null); };
    // a scrolled list moves the element away from the pointer; another one (the hidden chat taking a line) does not
    const scrolled = (e: Event) => { const at = anchor.current, by = e.target; if (!at || !(by instanceof Node) || by.contains(at)) gone(); };
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("pointerdown", gone, true);
    return () => { grow?.disconnect(); change?.disconnect(); window.removeEventListener("scroll", scrolled, true); window.removeEventListener("pointerdown", gone, true); };
  }, [info, place]);
  useEffect(() => {
    if (info || !tipOutside) return;
    cancelAnimationFrame(frame.current);
    screen.current = null; // the window may move before the next tooltip
    sent.current = "";
    hideTip();
  }, [info]);
  useEffect(() => () => { window.clearTimeout(timer.current); window.clearTimeout(due.current); if (tipOutside) hideTip(); }, []);

  const show = useCallback((tip: TipInfo) => {
    window.clearTimeout(timer.current);
    window.clearTimeout(due.current);
    ready.current = false;
    due.current = window.setTimeout(() => { ready.current = true; place(); }, DELAY);
    timer.current = window.setTimeout(() => {
      setInfo(tip);
      setText(null);
      setItemId(tip.item?.id ?? null);
      if (!all || tip.item) return;
      if (tip.byName) {
        if (items.current.has(tip.name)) { setItemId(items.current.get(tip.name) ?? null); return; }
        itemByName(all, tip.name).then((got) => { items.current.set(tip.name, got?.id ?? null); setItemId(got?.id ?? null); }).catch(() => {});
        return;
      }
      if (texts.current.has(tip.name)) { setText(texts.current.get(tip.name) ?? null); return; }
      skillText(all, tip.name).then((t) => { texts.current.set(tip.name, t); setText(t); }).catch(() => {});
    }, LAYOUT);
  }, [all, place]);
  const hide = useCallback(() => { window.clearTimeout(timer.current); window.clearTimeout(due.current); ready.current = false; setInfo(null); }, []);

  const bind = (tip: TipInfo) => ({
    onMouseEnter: (e: MouseEvent<HTMLElement>) => { anchor.current = e.currentTarget; point.current = [e.clientX, e.clientY]; show(tip); },
    onMouseMove: (e: MouseEvent<HTMLElement>) => { point.current = [e.clientX, e.clientY]; if (!tipOutside) place(); },
    onMouseLeave: hide,
    onFocus: (e: FocusEvent<HTMLElement>) => { // the keyboard: by the element's corner
      anchor.current = e.currentTarget;
      const r = e.currentTarget.getBoundingClientRect();
      point.current = [r.right, r.top];
      show(tip);
    },
    onBlur: hide,
  });

  const box = info && (
    <div ref={boxRef} className={`gear-tip${itemId ? " card" : ""}`} role="tooltip" style={{ visibility: "hidden" }}>
      {itemId ? <ItemTip id={itemId} info={info} /> : (
        <>
          <header>
            {info.icon ? <Icon name={info.icon} size={36} /> : <span className="icon blank" style={{ width: 36, height: 36 }} />}
            <div><b>{info.name}</b><small>{info.kind}</small></div>
          </header>
          {text && <p className="txt"><SkillText text={text} /></p>}
          {!text && info.lines.length > 0 && <ul>{info.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
        </>
      )}
    </div>
  );
  return { bind, box };
}

/** An item's tooltip: the card «База данных» shows for it. */
function ItemTip({ id, info }: { id: string; info: TipInfo }) {
  const answer = useSpec(id);
  const own = info.item;
  const card = <CardBody id={id} answer={answer} className="in-db"
    fallback={{ name: info.name, icon: own?.icon ?? info.icon ?? "", grade: own?.grade ?? "", level: own?.level, kind: own?.kind ?? info.kind }} />;
  return info.stones ? <StoneUi.Provider value={info.stones}>{card}</StoneUi.Provider> : card;
}
