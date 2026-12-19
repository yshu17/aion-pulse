// Many gathering spots on one canvas, instead of a button each: Brusthonin's Titanium alone has 404, and a few
// resources switched on made every move of the map lag (each button with its icon and two drop shadows is laid out and
// painted again). The map finds the spot under the pointer itself (core/map/spawns.ts dotAt): the canvas takes no clicks.
// Each icon is drawn once with its shadow into a small sprite, then copied for every spot.
import { memo, useEffect, useRef, useState } from "react";

export interface GatherDot { x: number; y: number; icon: string | null } // screen pixels, the icon's URL

export const GatherDots = memo(function GatherDots({ dots, px, width, height }: {
  dots: GatherDot[]; px: number; width: number; height: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  useEffect(() => { // load each icon once; a new one redraws the canvas when it is ready
    for (const url of new Set(dots.map((d) => d.icon).filter((u): u is string => !!u))) {
      if (images[url]) continue;
      const img = new Image();
      img.onload = () => setImages((was) => (was[url] ? was : { ...was, [url]: img }));
      img.src = url;
    }
  }, [dots, images]);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const scale = window.devicePixelRatio || 1;
    el.width = Math.round(width * scale); el.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const pad = 4, full = px + pad * 2;
    const sprites = new Map<string, HTMLCanvasElement>();
    const sprite = (url: string | null) => {
      const key = url ?? "";
      let s = sprites.get(key);
      if (s) return s;
      s = document.createElement("canvas");
      s.width = s.height = Math.ceil(full * scale);
      const c = s.getContext("2d")!;
      c.setTransform(scale, 0, 0, scale, 0, 0);
      const img = url ? images[url] : undefined;
      if (img) { // as .map-gather: the icon with a black shadow
        c.filter = "drop-shadow(0 0 2px #000) drop-shadow(0 0 1px #000)";
        c.drawImage(img, pad, pad, px, px);
      } else { // no icon (or not loaded yet): the green dot of .map-gather > i
        const m = full / 2;
        c.fillStyle = "#000"; c.beginPath(); c.arc(m, m, px * 0.3 + 2, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#7fd36b"; c.beginPath(); c.arc(m, m, px * 0.3, 0, Math.PI * 2); c.fill();
      }
      sprites.set(key, s);
      return s;
    };
    const half = full / 2;
    for (const d of dots) {
      if (d.x < -half || d.y < -half || d.x > width + half || d.y > height + half) continue;
      ctx.drawImage(sprite(d.icon), d.x - half, d.y - half, full, full);
    }
  }, [dots, images, px, width, height]);
  return <canvas ref={canvas} className="map-dots map-gather-dots" style={{ width, height }} aria-hidden="true" />;
});
