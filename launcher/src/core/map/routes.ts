/**
 * Walking NPCs out of their points in one zone. pulse.db holds places, not paths: an NPC (not a monster, not a thing) with
 * several places of one name close to each other is taken for one that walks, and the places are joined by the shortest
 * tree. Pure.
 *
 *   walkRoutes(rows)            the walks in rows: the points of one zone with their NPC
 *   standing(rows)              the places in rows that stand alone, outside every walk
 *   isStill(name)               a name of a thing that never walks (nikes, towers, boxes, gathering items)
 *
 * The thresholds and the names are those the user checked on the mockup (docs/concepts/npc-routes).
 */

export interface WalkRow { name: string; kind: string; x: number; y: number }
export type XY = [number, number];

export interface Route {
  name: string;
  kind: string;
  points: XY[]; // game coordinates
  lines: number[][]; // polylines of indexes into points
  mark: XY; // the point nearest to the middle
  metres: number;
}

const SAME = 2, STEP = 50, RADIUS = 350, TWIG = 9; // metres: one place; the longest step; a walk's radius; a side twig

const ITEMS = new Set(["AB1_HiddenNPC_Q2071", "Аделла", "Амефра", "Бедро дракона", "Болотное растение", "Большая тыква", "Бумажная птица", "Выгоревшие останки", "Высушенный женьшень", "Гробница Тяорунга", "Дикий женьшень", "Дикий зерногнил", "Драна", "Древний кувшин", "Древний меч", "Древняя окаменелость", "Древняя реликвия", "Жареный фогус", "Жемчужная раковина", "Журнал лаборатории", "Заброшенная куча руды", "Замаскированное убежище", "Земляная насыпь", "Комок шерсти брохума", "Контейнер ракеума", "Коралловый риф", "Котел брауни", "Красный дневник", "Кувшин племени дун-дун", "Кувшин с питьевой водой", "Неграненый хрусталь", "Обломок Дерадикона", "Обломок крепости", "Обработанная аделла", "Огромная драна", "Одиумовая руда", "Окаменелость", "Осколок верхней части каменного изваяния", "Осколок фундамента каменного изваяния", "Очищенный ракеум", "Передвижная пушка центральной палубы", "Платформа повстанцев", "Полированный одиум", "Правый генератор телепорта", "Прибрежная раковина", "Признание повстанца", "Приказ повстанцев", "Пустой каменный гроб", "Ребро дракона", "Руины", "Секретная записка", "Скрытый ход для побега", "Старый документ", "Стебель зрелого зерногнила", "Стена волны", "Странная пушка", "Сушеный женьшень", "Тележка эфира", "Труп в гробу", "Убежище шпионов", "Украденная ценность Элизиума", "Улей", "Усилитель полетов", "Хранилище оружия балауров", "Чаша", "Ядро из плеча", "Трипид", "Мяун"]);
const STILL = new RegExp(
  "(?<!\\p{L})(?:ник[аиу]?|мина|щит|щиты|гриб|груда|кость|кости|вход|выход|врата|дверь|яйцо|куст|печать)(?!\\p{L})|башн|бастион|турел|вышк|"
  + "(?<!\\p{L})(?:камни|кристалл|веревк|западн|ловушк|бочк|бочонок|корзин|мешок|припасы|знамя|флаг|стату|телег|клетк|повозк|грязь|цветок|"
  + "надгроб|плита|алтар|обелиск|портал|фрагмент)|люциферин|камень|ящик|сундук|призывпортала",
  "iu",
);

export const isStill = (name: string): boolean => STILL.test(name) || ITEMS.has(name);

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Groups in which each point is within `reach` of another one of the group. */
function clusters(points: XY[], reach: number): XY[][] {
  const parent = points.map((_, i) => i);
  const top = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const grid = new Map<string, number[]>();
  points.forEach(([x, y], i) => {
    const cx = Math.floor(x / reach), cy = Math.floor(y / reach);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (dist(points[i], points[j]) <= reach) parent[top(i)] = top(j);
    }
    const cell = grid.get(`${cx},${cy}`);
    if (cell) cell.push(i); else grid.set(`${cx},${cy}`, [i]);
  });
  const out = new Map<number, XY[]>();
  points.forEach((p, i) => { const t = top(i); const g = out.get(t); if (g) g.push(p); else out.set(t, [p]); });
  return [...out.values()];
}

const middle = (points: XY[]): XY => [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];

/** Places close to each other make one walk; a long string of them is cut where it leaves the radius. */
function walks(places: XY[]): XY[][] {
  const out: XY[][] = [];
  for (const group of clusters(places, STEP)) {
    let rest = [...group].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    while (rest.length) {
      const c = middle(rest);
      if (rest.every((p) => dist(p, c) <= RADIUS)) { out.push(rest); break; }
      const head = rest[0];
      out.push(rest.filter((p) => dist(p, head) <= RADIUS));
      rest = rest.filter((p) => dist(p, head) > RADIUS);
    }
  }
  return out;
}

/** The edges of the shortest tree over the points (Prim): the shape of the walk, with no invented jumps. */
function tree(points: XY[]): [number, number][] {
  const best = new Map<number, [number, number]>(); // point -> distance to the tree, its nearest point there
  for (let i = 1; i < points.length; i++) best.set(i, [dist(points[0], points[i]), 0]);
  const edges: [number, number][] = [];
  while (best.size) {
    let next = -1, d = Infinity, from = 0;
    for (const [i, [di, f]] of best) if (di < d) { next = i; d = di; from = f; }
    best.delete(next);
    edges.push([from, next]);
    for (const [k, [dk]] of best) { const n = dist(points[next], points[k]); if (n < dk) best.set(k, [n, next]); }
  }
  return edges;
}

/** The tree as polylines between its ends and forks; side twigs shorter than TWIG are left out. */
function chains(points: XY[], edges: [number, number][]): number[][] {
  const near = new Map<number, Set<number>>();
  const link = (a: number, b: number) => (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b);
  for (const [a, b] of edges) { link(a, b); link(b, a); }
  const other = (i: number, back: number) => [...near.get(i)!].find((j) => j !== back)!;
  for (const leaf of [...near.keys()].filter((i) => near.get(i)!.size === 1)) {
    if (near.get(leaf)!.size !== 1) continue;
    const path = [leaf];
    let length = 0;
    while (path.length < 2 || near.get(path[path.length - 1])!.size === 2) {
      const end = path[path.length - 1];
      const step = other(end, path.length < 2 ? -1 : path[path.length - 2]);
      length += dist(points[end], points[step]);
      path.push(step);
    }
    if (length < TWIG && near.get(path[path.length - 1])!.size > 2) {
      for (let k = 1; k < path.length; k++) { near.get(path[k - 1])!.delete(path[k]); near.get(path[k])!.delete(path[k - 1]); }
    }
  }
  const used = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const fork = (i: number) => (near.get(i)!.size === 2 ? 1 : 0);
  const out: number[][] = [];
  for (const start of [...near.keys()].sort((a, b) => fork(a) - fork(b) || a - b)) {
    for (const step of [...near.get(start)!].sort((a, b) => a - b)) {
      if (used.has(key(start, step))) continue;
      const path = [start, step];
      used.add(key(start, step));
      while (near.get(path[path.length - 1])!.size === 2) {
        const end = path[path.length - 1], next = other(end, path[path.length - 2]);
        if (used.has(key(end, next))) break;
        used.add(key(end, next));
        path.push(next);
      }
      out.push(path);
    }
  }
  return out;
}

export function standing(rows: WalkRow[]): XY[] {
  return walks(clusters(rows.map((r): XY => [r.x, r.y]), SAME).map((g) => g[0])).filter((g) => g.length < 2).map((g) => g[0]);
}

export function walkRoutes(rows: WalkRow[]): Route[] {
  const byName = new Map<string, WalkRow[]>(); // NPCs of one name and kind with several ids are one here
  for (const r of rows) {
    if (!r.name || r.kind === "Монстр" || r.kind === "Объект" || isStill(r.name)) continue;
    const key = `${r.name}\n${r.kind}`;
    const list = byName.get(key);
    if (list) list.push(r); else byName.set(key, [r]);
  }
  const out: Route[] = [];
  for (const list of byName.values()) {
    const { name, kind } = list[0];
    const places = clusters(list.map((r): XY => [r.x, r.y]), SAME).map((g) => g.reduce((a, b) => (b[0] - a[0] || b[1] - a[1]) < 0 ? b : a));
    for (const points of walks(places).filter((g) => g.length >= 2)) {
      const c = middle(points);
      const edges = tree(points);
      out.push({
        name, kind, points, lines: chains(points, edges),
        mark: points.reduce((a, b) => (dist(b, c) < dist(a, c) ? b : a)),
        metres: Math.round(edges.reduce((s, [a, b]) => s + dist(points[a], points[b]), 0)),
      });
    }
  }
  return out;
}
