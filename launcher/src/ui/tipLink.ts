// The tooltip's own window («tip» in tauri.conf.json): a hover tooltip of the main window may be taller or wider than
// the room the program's window has, so it is drawn in a window of its own over everything, anywhere on the monitor.
// The main window lays the tooltip out hidden (useHoverTip) and sends its markup, the pointer and the monitor's work area;
// the tip window shows that markup with the same styles, measures it there and places itself (core/gear/tips.ts
// screenTipPlace). Physical pixels of the screen throughout.
import { emitTo, listen, UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import type { ScreenArea } from "../core/gear/tips";

import { platform } from "./platform";

export const TIP = "tip";

/** What to show: the tooltip's classes and inner markup (null: only moved), the pointer and the monitor it is on. */
export interface TipShow { cls: string | null; html: string | null; cursor: [number, number]; area: ScreenArea; scale: number }

/** True inside the tooltip's window. */
export const isTip = platform !== null && getCurrentWindow().label === TIP;
/** The main window draws its tooltips in the tip window (the program); in a plain browser they stay in the page. */
export const tipOutside = platform !== null && !isTip;

export const showTip = (tip: TipShow) => emitTo(TIP, "tip-show", tip).catch(() => {});
export const hideTip = () => emitTo(TIP, "tip-hide", null).catch(() => {});

export const onTipShow = (handler: (tip: TipShow) => void): Promise<UnlistenFn> => listen<TipShow>("tip-show", (e) => handler(e.payload));
export const onTipHide = (handler: () => void): Promise<UnlistenFn> => listen("tip-hide", () => handler());
