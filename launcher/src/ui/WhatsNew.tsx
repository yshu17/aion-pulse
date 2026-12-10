// «Что нового» (docs/concepts/whats-new variant A, docs/concepts/devblog): one window, two ways in.
//  - After an update: once, on the first start of a newer version, a notice at the bottom («Pulse+ обновлён до X»);
//    «Что нового» opens the window with every release skipped since the last start.
//  - In the settings, next to the search (NewsButton): the same window as a dev blog of the 3 newest releases; a dot
//    while the current version's notes are not opened yet.
// The notes come from GitHub (core/update/whatsNew.ts) and are kept in localStorage: without the network the window
// shows the saved ones. The last version and the opened one are kept in localStorage too.
import { AnimatePresence, m } from "motion/react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { REPO } from "../core/update/plus";
import { afterUpdate, latestReleases, missedReleases, releasesApi, type Release } from "../core/update/whatsNew";
import { FADE } from "./fx";
import { IconCheck, IconExternal } from "./icons";
import { platform } from "./platform";

const LAST = "pulse.lastVersion"; // the version of the last start
const SEEN = "pulse.newsSeen"; // the version whose notes were opened
const SAVED = "pulse.releases"; // the last answer of GitHub, for a start without the network
const SMALL = "pulse.newsSmall"; // «мелкие правки» shown: "0" hides them
const ALL_RELEASES = `https://github.com/${REPO}/releases`;
const BLOG = 3;

const read = (key: string): string => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* not kept: asked again */ } };

const versions = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "версия" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "версии" : "версий");
const openAll = () => (platform ? platform.openUrl(ALL_RELEASES) : window.open(ALL_RELEASES));

/** The releases' list from GitHub, saved for the next time; offline: the saved one. */
async function fetchReleases(): Promise<{ body: string; offline: boolean }> {
  try {
    const body = platform ? (await platform.httpFetch(releasesApi(REPO), "GET"))[0] : await (await fetch(releasesApi(REPO))).text();
    if (body.trim().startsWith("[")) { write(SAVED, body); return { body, offline: false }; }
  } catch { /* no network: the saved notes */ }
  return { body: read(SAVED), offline: true };
}

/** «**жирное**» of the notes as bold. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <Fragment key={i}>{p}</Fragment>))}</>;
}

function Part({ kind, title, items }: { kind: string; title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <>
      <div className={`wn-kind ${kind}`}><i />{title}</div>
      <ul className={kind}>{items.map((t, i) => <li key={i}><Rich text={t} /></li>)}</ul>
    </>
  );
}

interface DialogProps { releases: Release[]; current: string; from?: string; offline?: boolean; onClose(): void }

/** The window: the versions as anchors on top, «Смотреть все» → the releases on GitHub, a version per block. */
export function NewsDialog({ releases, current, from, offline, onClose }: DialogProps) {
  const [small, setSmall] = useState(read(SMALL) !== "0");
  const [on, setOn] = useState(releases[0]?.tag ?? "");
  const list = useRef<HTMLDivElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  const picked = useRef(0); // while a clicked version scrolls into view the spy keeps it lit
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    ok.current?.focus();
    const esc = (e: KeyboardEvent) => { // over the settings: Esc closes this window only
      if (e.key !== "Escape") return;
      e.stopPropagation(); e.stopImmediatePropagation(); close.current();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, []);

  const go = (tag: string) => {
    const box = list.current, block = box?.querySelector<HTMLElement>(`[data-tag="${tag}"]`);
    if (!box || !block) return;
    picked.current = Date.now(); setOn(tag);
    box.scrollTo({ top: block.offsetTop - box.offsetTop, behavior: "smooth" });
  };
  const spy = () => {
    const box = list.current;
    if (!box || Date.now() - picked.current < 700) return;
    const blocks = [...box.querySelectorAll<HTMLElement>("[data-tag]")];
    let cur = blocks[0];
    for (const b of blocks) if (b.offsetTop - box.offsetTop <= box.scrollTop + 30) cur = b;
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) cur = blocks[blocks.length - 1];
    if (cur) setOn(cur.dataset.tag ?? "");
  };
  const toggleSmall = (v: boolean) => { setSmall(v); write(SMALL, v ? "1" : "0"); };
  const blog = !from;

  return (
    <m.div className="wn-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE}>
      <m.div className={`wn-dlg${blog ? " blog" : ""}`} role="dialog" aria-modal="true" aria-labelledby="wn-title"
        initial={{ scale: 0.97 }} animate={{ scale: 1 }} exit={{ scale: 0.97 }} transition={FADE}>
        <header>
          <div className="wn-t">
            <h2 id="wn-title">Что нового</h2>
            <p>{blog ? "Дев-блог последних версий, новая сверху." :"Всё, что вышло с вашей прошлой версии."}
              {current && ` У вас ${current}.`}{offline && " Нет сети — показаны сохранённые заметки."}</p>
            <div className="wn-path" aria-label="Версии">
              {from && <><span className="was">{from}</span>→</>}
              {releases.map((r) => <button type="button" key={r.tag} className={on === r.tag ? "on" : ""} aria-current={on === r.tag || undefined} onClick={() => go(r.tag)}>{r.tag}</button>)}
              <button type="button" className="wn-all" title="Открыть все релизы на GitHub" onClick={openAll}>Смотреть все<IconExternal /></button>
              <label className="wn-small"><input type="checkbox" checked={small} onChange={(e) => toggleSmall(e.target.checked)} />мелкие правки</label>
            </div>
          </div>
          <button className="btn wn-x" aria-label="Закрыть" onClick={onClose}>✕</button>
        </header>
        <div className="wn-list" ref={list} onScroll={spy}>
          {releases.map((r) => (
            <section key={r.tag} className="wn-ver" data-tag={r.tag}>
              <h3>Версия {r.tag} <small>{r.date}</small>{r.tag === current && <span className="wn-tag">у вас</span>}</h3>
              {r.say && <p className="wn-say"><Rich text={r.say} /></p>}
              <Part kind="add" title="Новое" items={r.items} />
              <Part kind="fix" title="Исправлено" items={r.fix} />
              {small && <Part kind="small" title="Мелкие правки" items={r.small} />}
            </section>
          ))}
        </div>
        <footer>
          <span className="wn-foot">{blog ? "Старые версии — «Смотреть все»" : `${releases.length} ${versions(releases.length)} с прошлого запуска`}</span>
          <button ref={ok} className="btn primary" onClick={onClose}>Понятно</button>
        </footer>
      </m.div>
    </m.div>
  );
}

interface Found { from: string; to: string; releases: Release[] | null }

/** The notice after an update and its window. */
export function WhatsNew() {
  const [found, setFound] = useState<Found | null>(null);
  const [notice, setNotice] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV && !platform && location.search.includes("whatsnew")) { // the dev page only: «?whatsnew» shows 2.5.5 → 2.5.8
      fetchReleases().then(({ body }) => {
        setFound({ from: "2.5.5", to: "2.5.8", releases: missedReleases(body, "2.5.5", "2.5.8") });
        setNotice(true);
      }).catch(() => {});
      return;
    }
    if (!platform || import.meta.env.VITE_PULSE_BUILT) return;
    let alive = true;
    platform.updateStatus().then(async ({ version }) => {
      const span = afterUpdate(read(LAST), version);
      write(LAST, version);
      if (!span || !alive) return;
      setFound({ ...span, releases: null });
      setNotice(true);
      const { body } = await fetchReleases();
      const releases = missedReleases(body, span.from, span.to);
      if (alive) setFound({ ...span, releases: releases.length ? releases : null });
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const releases = found?.releases ?? null;
  return (
    <>
      <AnimatePresence>
        {notice && found && !open && (
          <m.div key="whats-new" className="update-notice whats-new" role="status" aria-live="polite"
            initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={FADE}>
            <div className="wn-head"><span className="wn-ok" aria-hidden="true"><IconCheck /></span><b>Pulse+ обновлён до {found.to}</b></div>
            {releases && releases.length > 1 && (
              <p className="muted">С прошлого запуска вышло {releases.length} {versions(releases.length)}: <em>{[...releases].reverse().map((r) => r.tag).join(", ")}</em>.</p>
            )}
            <div className="r">
              {releases && <button className="btn primary" onClick={() => { setOpen(true); setNotice(false); write(SEEN, found.to); }}>Что нового</button>}
              <button className="btn" onClick={() => setNotice(false)}>Закрыть</button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && found && releases && <NewsDialog key="whats-new-dlg" releases={releases} current={found.to} from={found.from} onClose={() => setOpen(false)} />}
      </AnimatePresence>
    </>
  );
}

const IconNews = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l1.9 4.6L19 8.2l-3.8 3.4 1.1 5L12 14l-4.3 2.6 1.1-5L5 8.2l5.1-.6z" />
  </svg>
);

/** «Что нового» next to the settings' search: the dev blog of the newest releases. */
export function NewsButton(): ReactNode {
  const [current, setCurrent] = useState("");
  const [seen, setSeen] = useState(read(SEEN));
  const [shown, setShown] = useState<{ releases: Release[]; offline: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => { platform?.updateStatus().then(({ version }) => setCurrent(version)).catch(() => {}); }, []);

  const open = async () => {
    if (busy) return;
    setBusy(true);
    const { body, offline } = await fetchReleases();
    setBusy(false);
    const releases = latestReleases(body, BLOG);
    if (!releases.length) { openAll(); return; } // nothing saved and no network: the page itself
    setShown({ releases, offline });
    const top = current || releases[0].tag;
    write(SEEN, top); setSeen(top);
  };
  const close = () => { setShown(null); button.current?.focus(); };
  const unread = !!current && seen !== current;

  return (
    <>
      <button ref={button} type="button" className="ph-news" aria-busy={busy || undefined}
        aria-label={`Что нового${current ? ` в версии ${current}` : ""}${unread ? ", есть непрочитанное" : ""}`} onClick={open}>
        <IconNews />Что нового{current && <span className="v">{current}</span>}{unread && <span className="pip" aria-hidden="true" />}
      </button>
      {createPortal( // out of the settings panel: its glass and scale would hold a fixed window inside it
        <AnimatePresence>
          {shown && <NewsDialog key="news-dlg" releases={shown.releases} current={current} offline={shown.offline} onClose={close} />}
        </AnimatePresence>, document.body)}
    </>
  );
}
