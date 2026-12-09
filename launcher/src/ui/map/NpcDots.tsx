// Thousands of an NPC's points on one canvas, instead of a button each: «Кто роняет» can put 6 800 on one map, and that many
// elements lag on every move. The map itself finds the dot under the pointer (core/map/spawns.ts dotAt): the canvas takes no
// clicks, so the icons under it keep theirs. The same pink game cross as .map-npc (an area's one a little bigger); the spawn
// areas behind them.
import { memo, useEffect, useRef, useState } from "react";
import { PLACE_ICON } from "./mapData";

/** The game's blue map cross turned dark pink: the mark of an NPC (map.css .map-npc img uses the same filter). */
export const NPC_CROSS_FILTER = "hue-rotate(108deg) saturate(2.2) brightness(1.25)";

export const CANVAS_FROM = 200; // more points than this are drawn here; fewer stay buttons (keyboard, hover styles)

export interface Circle { x: number; y: number; d: number } // screen pixels: centre and diameter

export const NpcDots = memo(function NpcDots({ dots, areas, chosen, zones, width, height }: {
  dots: [number, number][]; areas: Circle[]; chosen: number; zones: boolean[]; width: number; height: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cross, setCross] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!PLACE_ICON) return;
    const img = new Image();
    img.onload = () => setCross(img);
    img.src = PLACE_ICON;
  }, []);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const scale = window.devicePixelRatio || 1;
    el.width = Math.round(width * scale); el.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const a of areas) { // as .map-spawn: a soft blue glow, at least 90 px wide
      const r = Math.max(a.d, 90) / 2;
      if (a.x + r < 0 || a.y + r < 0 || a.x - r > width || a.y - r > height) continue;
      const glow = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, r);
      glow.addColorStop(0, "rgba(70,130,255,.5)"); glow.addColorStop(0.45, "rgba(70,130,255,.3)");
      glow.addColorStop(0.7, "rgba(70,130,255,.12)"); glow.addColorStop(1, "rgba(70,130,255,0)");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill();
    }
    // one mark drawn once, then copied: much faster than a path for each of thousands
    const sprite = (size: number) => {
      const s = document.createElement("canvas");
      s.width = s.height = Math.ceil((size + 6) * scale);
      const c = s.getContext("2d")!;
      c.setTransform(scale, 0, 0, scale, 0, 0);
      const m = (size + 6) / 2;
      if (cross) { // the game's cross, dark pink
        c.filter = `${NPC_CROSS_FILTER} drop-shadow(0 1px 1.5px rgba(0,0,0,.8))`;
        c.drawImage(cross, 3, 3, size, size);
      } else { // no map pictures: a pink dot
        c.fillStyle = "rgba(0,0,0,.55)"; c.beginPath(); c.arc(m, m, size / 2 + 2, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#ff3aa8"; c.beginPath(); c.arc(m, m, size / 2, 0, Math.PI * 2); c.fill();
      }
      return s;
    };
    const small = sprite(dots.length > 1500 ? 14 : 18);
    const zone = sprite(24);
    for (let i = 0; i < dots.length; i++) {
      const [x, y] = dots[i];
      if (x < -20 || y < -20 || x > width + 20 || y > height + 20 || i === chosen) continue;
      const mark = zones[i] ? zone : small;
      const half = mark.width / scale / 2;
      ctx.drawImage(mark, x - half, y - half, half * 2, half * 2);
    }
    if (dots[chosen]) { // the chosen one on top, bigger and glowing
      const big = sprite(30);
      const m = big.width / scale / 2;
      ctx.shadowColor = "rgba(255,58,168,.95)"; ctx.shadowBlur = 10;
      ctx.drawImage(big, dots[chosen][0] - m, dots[chosen][1] - m, m * 2, m * 2);
      ctx.shadowBlur = 0;
    }
  }, [dots, areas, chosen, zones, cross, width, height]);
  return <canvas ref={canvas} className="map-dots" style={{ width, height }} aria-hidden="true" />;
});
