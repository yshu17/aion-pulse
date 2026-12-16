// The page of the tooltip's window (ui/tipLink.ts): the markup the main window laid out, measured here (its own size, its
// pictures loaded) and placed by the pointer inside the monitor's work area. The window takes no clicks and no focus:
// the pointer stays on the main window under it.
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { screenTipPlace } from "../core/gear/tips";
import { onTipHide, onTipShow, type TipShow } from "./tipLink";
import "./itemCard.css";
import "./bestiary/bestiary.css";
import "./gear/gear.css";
import "./sideBadge.css"; // the card comes as ready HTML, without SideBadge.tsx and its styles: «Элы/Асмо/Все» need them here

export function TipWindow() {
  const [tip, setTip] = useState<{ cls: string; html: string; n: number } | null>(null);
  const where = useRef<TipShow | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const last = useRef("");

  const place = useCallback(async () => {
    const el = box.current, at = where.current;
    if (!el || !at) return;
    const ratio = window.devicePixelRatio;
    const size: [number, number] = [Math.ceil(el.offsetWidth * ratio), Math.ceil(el.offsetHeight * ratio)];
    if (!size[0] || !size[1]) return;
    const { x, y } = screenTipPlace(at.cursor, size, at.area, at.scale);
    const key = `${size}:${Math.round(x)}:${Math.round(y)}`;
    if (key === last.current && shown.current) return;
    last.current = key;
    const win = getCurrentWindow();
    await win.setSize(new PhysicalSize(size[0], size[1])).catch(() => {});
    await win.setPosition(new PhysicalPosition(Math.round(x), Math.round(y))).catch(() => {});
    if (!shown.current) { shown.current = true; await win.show().catch(() => {}); }
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("card-mode", "tip-mode");
    const win = getCurrentWindow();
    win.setIgnoreCursorEvents(true).catch(() => {});
    const off = [
      onTipShow((t) => {
        where.current = t;
        if (t.cls === null || t.html === null) { place(); return; }
        const fresh = !shown.current; // a new tooltip fades in; a change of the shown one (a picture loaded) does not
        setTip((old) => ({ cls: t.cls!, html: t.html!, n: fresh || !old ? (old?.n ?? 0) + 1 : old.n }));
      }),
      onTipHide(() => { shown.current = false; last.current = ""; where.current = null; setTip(null); win.hide().catch(() => {}); }),
    ];
    return () => { off.forEach((p) => p.then((stop) => stop())); };
  }, [place]);

  // a new markup is measured once laid out, and again whenever it grows (a picture loads)
  useLayoutEffect(() => { place(); }, [tip, place]);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const grow = new ResizeObserver(() => { place(); });
    grow.observe(el);
    return () => grow.disconnect();
  }, [tip, place]);

  return tip ? <div key={tip.n} ref={box} className={tip.cls} dangerouslySetInnerHTML={{ __html: tip.html }} /> : null;
}
