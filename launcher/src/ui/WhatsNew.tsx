// «Что нового» after an update (docs/concepts/whats-new, variant A): once, on the first start of a newer version, a notice at
// the bottom («Pulse+ обновлён до X») and, on «Что нового», a window with the notes of every release skipped since the last
// start (core/update/whatsNew.ts). The last version is kept in localStorage; the local build and the browser show nothing.
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { REPO } from "../core/update/plus";
import { afterUpdate, missedReleases, releasesApi, type Release } from "../core/update/whatsNew";
import { FADE } from "./fx";
import { IconCheck } from "./icons";
import { platform } from "./platform";

const LAST = "pulse.lastVersion";
const ALL_RELEASES = `https://github.com/${REPO}/releases`;

const read = (): string => { try { return localStorage.getItem(LAST) ?? ""; } catch { return ""; } };
const write = (version: string) => { try { localStorage.setItem(LAST, version); } catch { /* shown again next start */ } };

const versions = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "версия" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "версии" : "версий");

interface Found { from: string; to: string; releases: Release[] | null }

export function WhatsNew() {
  const [found, setFound] = useState<Found | null>(null);
  const [notice, setNotice] = useState(false);
  const [open, setOpen] = useState(false);
  const ok = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (import.meta.env.DEV && !platform && location.search.includes("whatsnew")) { // the dev page only: «?whatsnew» shows 2.5.5 → 2.5.8
      fetch(releasesApi(REPO)).then((r) => r.text()).then((body) => {
        setFound({ from: "2.5.5", to: "2.5.8", releases: missedReleases(body, "2.5.5", "2.5.8") });
        setNotice(true);
      }).catch(() => {});
      return;
    }
    if (!platform || import.meta.env.VITE_PULSE_BUILT) return;
    let alive = true;
    platform.updateStatus().then(async ({ version }) => {
      const span = afterUpdate(read(), version);
      write(version);
      if (!span || !alive) return;
      setFound({ ...span, releases: null });
      setNotice(true);
      try {
        const [body] = await platform!.httpFetch(releasesApi(REPO), "GET");
        const releases = missedReleases(body, span.from, span.to);
        if (alive) setFound({ ...span, releases: releases.length ? releases : null });
      } catch { /* no network: the notice without «Что нового» */ }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    ok.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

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
              {releases && <button className="btn primary" onClick={() => { setOpen(true); setNotice(false); }}>Что нового</button>}
              <button className="btn" onClick={() => setNotice(false)}>Закрыть</button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && found && releases && (
          <m.div key="whats-new-dlg" className="wn-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE}>
            <m.div className="wn-dlg" role="dialog" aria-modal="true" aria-labelledby="wn-title"
              initial={{ scale: 0.97 }} animate={{ scale: 1 }} exit={{ scale: 0.97 }} transition={FADE}>
              <header>
                <div className="wn-t">
                  <h2 id="wn-title">Что нового</h2>
                  <p>Всё, что вышло с вашей прошлой версии.</p>
                  <div className="wn-path" aria-label="Версии">
                    <span className="was">{found.from}</span>→
                    {[...releases].reverse().map((r) => <span key={r.tag} className={r.tag === found.to ? "now" : ""}>{r.tag}</span>)}
                  </div>
                </div>
                <button className="btn wn-x" aria-label="Закрыть" onClick={() => setOpen(false)}>✕</button>
              </header>
              <div className="wn-list">
                {releases.map((r) => (
                  <section key={r.tag} className="wn-ver">
                    <h3>Версия {r.tag} <small>{r.date}</small>{r.tag === found.to && <span className="wn-tag">у вас</span>}</h3>
                    <ul>{r.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </section>
                ))}
              </div>
              <footer>
                <button className="link" onClick={() => (platform ? platform.openUrl(ALL_RELEASES) : window.open(ALL_RELEASES))}>Все версии на GitHub</button>
                <button ref={ok} autoFocus className="btn primary" onClick={() => setOpen(false)}>Понятно</button>
              </footer>
            </m.div>
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
}
