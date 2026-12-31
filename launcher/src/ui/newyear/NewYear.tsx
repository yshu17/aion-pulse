// The New Year theme (mock-up: docs/concepts/new-year): a garland along the window's top edge, a hat on the logo, snow with a
// drift at the bottom that the pointer and a jerk of the window blow away. The counting is core/newyear. All of it is
// decoration: nothing takes a click, and with the window not in use (the game is in front) the snow stands still and costs nothing.
// `paused`: a panel with a blurred background is open, which would blur every frame of the snow anew.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { memo, useEffect, useRef, useState } from "react";

import { DRIFT_TOP, Snow } from "../../core/newyear/snow";
import { platform } from "../platform";
import "./newyear.css";

export type SnowAmount = "off" | "low" | "mid" | "high";
const FLAKES: Record<string, number> = { low: 35, mid: 70, high: 140 };
const LAMPS = ["#ff8c1a", "#4fd1c5", "#ff6b70", "#5fa8ff", "#5fd38d"];
const ARC = 170, SAG = 9, PER_ARC = 5; // px an arc of the wire, how low it hangs, lamps on it
const GLOW_MS = 160, GLOW_STEPS = 22, PHASES = 3; // the lamps: three groups in turn, a round in 3.5 s
const CALM_MS = 26;     // falling snow: about 30 pictures a second; between them nothing is asked of the screen
const FRAME_MS = 15;    // snow in the wind: 60, whatever the screen can do
const MOVE_MS = 2500;   // the snow lives on this long after a move: dragging by the title bar takes the focus off the page
const JUMP = 400;       // px between two events: not a drag but a maximised, restored or hidden window

const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export const Hat = () => (
  <svg className="ny-hat" viewBox="0 0 54 44" aria-hidden="true">
    <path d="M8 32C10 14 24 3 38 7c7 2 10 8 10 15-4-3-8-3-10 0 2 4 3 7 3 10Z" fill="#d4303a" />
    <path d="M8 32C10 14 24 3 38 7c-11 1-19 11-20 25Z" fill="#e8505a" opacity=".55" />
    <rect x="3" y="29" width="43" height="11" rx="5.5" fill="#f4f6fb" /><rect x="3" y="35" width="43" height="5" rx="2.5" fill="#cfd8e8" opacity=".7" />
    <circle cx="47" cy="24" r="6" fill="#f4f6fb" />
  </svg>
);

export const Garland = memo(function Garland({ paused }: { paused: boolean }) {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const fit = () => setW(window.innerWidth);
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  // The lamps glow by a timer, six changes a second: a CSS animation would make a 240 Hz screen draw the window 240 times a second.
  const strip = useRef<SVGSVGElement>(null);
  useEffect(() => {
    let timer = 0, n = 0;
    const lit = [...strip.current!.querySelectorAll<SVGGElement>(".phase")];
    const glow = () => { n++; lit.forEach((g, i) => { g.style.opacity = (.75 + .25 * Math.cos((n / GLOW_STEPS + i / PHASES) * 2 * Math.PI)).toFixed(2); }); };
    const set = () => { clearInterval(timer); timer = !paused && !still && document.hasFocus() ? window.setInterval(glow, GLOW_MS) : 0; };
    glow();
    set();
    addEventListener("focus", set);
    addEventListener("blur", set);
    return () => { clearInterval(timer); removeEventListener("focus", set); removeEventListener("blur", set); };
  }, [paused]);
  const arcs = Math.max(3, Math.round(w / ARC)), step = w / arcs;
  const wire = `M0 1${Array.from({ length: arcs }, (_, i) => ` Q${(i + .5) * step} ${1 + SAG * 2} ${(i + 1) * step} 1`).join("")}`;
  const lamp = (k: number) => {
    const t = (k % PER_ARC + .5) / PER_ARC, color = LAMPS[k % LAMPS.length];
    return <g key={k} transform={`translate(${(Math.floor(k / PER_ARC) + t) * step} ${1 + 4 * SAG * t * (1 - t)}) rotate(${(t - .5) * -16})`}>
      <circle cy="5.5" r="7" fill={color} opacity=".22" /><ellipse cy="5.6" rx="2.5" ry="3.7" fill={color} /><ellipse cx="-.8" cy="4.4" rx=".7" ry="1.1" fill="#fff" opacity=".7" /></g>;
  };
  const all = Array.from({ length: arcs * PER_ARC }, (_, k) => k);
  return <svg ref={strip} className="ny-garland" aria-hidden="true"><path className="wire" d={wire} />
    {Array.from({ length: PHASES }, (_, i) => <g key={i} className="phase">{all.filter((k) => k % PHASES === i).map(lamp)}</g>)}</svg>;
});

function paint(ctx: CanvasRenderingContext2D, s: Snow, white: CanvasGradient) {
  const { w, h, drift, column } = s, dot = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill(); };
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#eef4ff";
  for (const f of s.flakes) { ctx.globalAlpha = .22 + f.r * .17; dot(f.x, f.y, f.r); }
  for (const p of s.puffs) { ctx.globalAlpha = Math.max(0, .8 * (1 - p.age / p.life)); dot(p.x, p.y, p.r); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h - drift[0]);
  for (let i = 1; i < drift.length; i++) ctx.quadraticCurveTo((i - 1) * column, h - drift[i - 1], (i - .5) * column, h - (drift[i - 1] + drift[i]) / 2);
  ctx.lineTo(w, h - drift[drift.length - 1]);
  ctx.lineTo(w, h);
  ctx.fill();
}

export const SnowLayer = memo(function SnowLayer({ amount, paused }: { amount: SnowAmount; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), snow = useRef<Snow>(null);
  snow.current ??= new Snow();
  snow.current.amount = FLAKES[amount] ?? FLAKES.mid;
  const halt = useRef(paused), stir = useRef(() => {});
  useEffect(() => { halt.current = paused; stir.current(); }, [paused]);
  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext("2d")!, s = snow.current!;
    let white: CanvasGradient, frame = 0, rest = 0, last = 0, movedAt = -MOVE_MS, focused = document.hasFocus(), dead = false;
    const fit = () => {
      const w = window.innerWidth, h = window.innerHeight, d = devicePixelRatio || 1;
      if (!w || !h) return; // minimised
      el.width = Math.round(w * d);
      el.height = Math.round(h * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      white = ctx.createLinearGradient(0, h - DRIFT_TOP, 0, h);
      white.addColorStop(0, "#f6f9ff");
      white.addColorStop(1, "#b9c9e4");
      s.resize(w, h);
      paint(ctx, s, white);
    };
    const alive = () => !dead && !halt.current && !document.hidden && s.w > 0 && (focused || performance.now() - movedAt < MOVE_MS);
    const tick = (now: number) => {
      if (!alive()) { frame = 0; last = 0; return; } // stands still: not a single frame is asked for
      const lively = s.lively;
      if (lively || !last) frame = requestAnimationFrame(tick);
      else { frame = 0; rest = window.setTimeout(() => { rest = 0; frame = requestAnimationFrame(tick); }, CALM_MS); }
      if (!last) { last = now; return; }
      if (now - last < FRAME_MS) return;
      const passed = (now - last) / 1000;
      last = now;
      s.step(Math.min(.05, passed), passed);
      paint(ctx, s, white);
    };
    const wake = () => { if (!frame && !rest && alive()) frame = requestAnimationFrame(tick); };
    stir.current = wake;

    let at: { x: number; y: number; t: number } | null = null;
    const pointer = (e: PointerEvent) => {
      const t = performance.now(), dt = at ? (t - at.t) / 1000 : 1;
      if (frame || rest) { if (at && dt < .2) { const k = 1 / Math.max(.008, dt); s.sweep(e.clientX, e.clientY, (e.clientX - at.x) * k, (e.clientY - at.y) * k); } else s.sweep(e.clientX, e.clientY, 0, 0); }
      at = { x: e.clientX, y: e.clientY, t };
    };
    const focus = () => { focused = true; wake(); }, blur = () => { focused = false; };
    addEventListener("resize", fit);
    addEventListener("pointermove", pointer, { passive: true });
    addEventListener("focus", focus);
    addEventListener("blur", blur);
    document.addEventListener("visibilitychange", wake);

    let place: { x: number; y: number } | null = null, off: (() => void) | null = null;
    if (platform !== null) getCurrentWindow().onMoved(({ payload: p }) => {
      const d = devicePixelRatio || 1, dx = place ? (p.x - place.x) / d : 0, dy = place ? (p.y - place.y) / d : 0;
      place = { x: p.x, y: p.y };
      if (Math.abs(dx) > JUMP || Math.abs(dy) > JUMP) return;
      s.moved(dx, dy);
      movedAt = performance.now();
      wake();
    }).then((stop) => { if (dead) stop(); else off = stop; }).catch(() => {});

    fit();
    wake();
    return () => {
      dead = true;
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      off?.();
      removeEventListener("resize", fit);
      removeEventListener("pointermove", pointer);
      removeEventListener("focus", focus);
      removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return <canvas ref={canvas} className="ny-snow" aria-hidden="true" />;
});
