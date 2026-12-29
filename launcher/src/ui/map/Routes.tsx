// The walk of the NPC that was searched for (core/map/routes.ts): its paths with a walking figure on each, and the
// button that copies a place as the game's map link.
import type { Route, XY } from "../../core/map/routes";
import { posLink } from "../../core/map/gathering";
import { IconCopy } from "../icons";
import { copyText } from "./GatherPanel";

export function RouteLayer({ routes, stands, name, screen, width, height, onPick }: {
  routes: Route[]; stands: XY[]; name: string; screen(p: XY): XY; width: number; height: number; onPick(r: Route): void;
}) {
  return (
    <>
      <svg className="map-routes" width={width} height={height} aria-hidden="true">
        {routes.map((r, i) => {
          const d = r.lines.map((line) => "M" + line.map((k) => screen(r.points[k]).map(Math.round).join(" ")).join("L")).join("");
          return <g key={i}><path className="glow" d={d} /><path className="edge" d={d} /><path className="line" d={d} /><path className="steps" d={d} /></g>;
        })}
        {stands.map((p, i) => { const [x, y] = screen(p); return <circle key={`s${i}`} className="stand" cx={x} cy={y} r={6} />; })}
      </svg>
      {routes.map((r, i) => {
        const [x, y] = screen(r.mark);
        if (x < -20 || y < -20 || x > width + 20 || y > height + 20) return null;
        return (
          <button key={i} className="map-walker" style={{ left: x, top: y }} aria-label={`${name}, ходит`} title={`${name}: ходит, около ${r.metres} м`} onClick={() => onPick(r)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="13" cy="4" r="2.2" />
              <path d="M12.5 8 10.5 14 8 20M10.5 14l4 2.5 1 4.5M7.5 12.5 9.5 9l3-1 2.5 3 3 1.5" />
            </svg>
          </button>
        );
      })}
    </>
  );
}

/** «Скопировать координаты»: the same link the game puts into the chat for a map mark (Ctrl + right click). */
export function CopyCoords({ name, mapId, at, notify }: { name: string; mapId: string; at: XY; notify(text: string): void }) {
  return (
    <button className="btn primary map-near-btn" onClick={() => copyText(posLink(name, mapId, at)).then((ok) => notify(ok ? "Координаты скопированы в буфер" : "Не удалось скопировать в буфер"))}>
      <IconCopy /> Скопировать координаты
    </button>
  );
}
