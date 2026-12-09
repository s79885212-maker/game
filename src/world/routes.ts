// Проверка области пешком: куда герой доходит от старта, за сколько проходятся квесты, где застревает
// и можно ли обойти головоломку, стоящую на тропе. Правило шага — src/world/walk.ts (как в песочнице).
// Без Node API: отчёт пишет tools/walk.ts, тесты — tests/walk.test.ts.

import type { Area, AreaPoint, Vec2 } from './area.ts';
import type { Terrain, TerrainParams } from './terrain.ts';
import { polylineDistance } from './terrain.ts';
import type { Prop, PropsParams } from './props.ts';
import type { Pocket, Reach, WalkGrid, WalkOverlay } from './walk.ts';
import { cellOf, cellsNear, findTraps, makeWalker, pathTo, reach, walkGrid } from './walk.ts';

export interface Leg {
  from: string;
  to: string;
  /** Длина пути пешком, м; Infinity — не дойти. */
  length: number;
  /** По прямой, м. */
  straight: number;
  path: Vec2[];
}

export interface QuestRoute {
  quest: string;
  name: string;
  legs: Leg[];
  length: number;
}

export interface PointReach {
  point: AreaPoint;
  /** Путь от старта, м; Infinity — не дойти. */
  length: number;
}

export interface Bypass {
  puzzle: string;
  road: string;
  /** Длина тропы между точками до и после головоломки, м. */
  roadLength: number;
  /** Пешком в обход, м; Infinity — не обойти. */
  walkLength: number;
  path: Vec2[];
}

export interface RouteReport {
  grid: WalkGrid;
  forward: Reach;
  backward: Reach;
  /** Где вообще можно стоять, м². */
  standArea: number;
  /** Куда можно дойти от старта, м². */
  reachArea: number;
  traps: Pocket[];
  points: PointReach[];
  quests: QuestRoute[];
  bypasses: Bypass[];
}

/** Насколько далеко вдоль тропы от головоломки ставить точки «до» и «после», м. */
const BYPASS_SPAN = 20;

/** Точка на ломаной на расстоянии s от начала (с обрезкой по краям). */
function pointAlong(points: Vec2[], s: number): Vec2 {
  let left = Math.max(0, s);
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1];
    const [bx, bz] = points[k];
    const len = Math.hypot(bx - ax, bz - az);
    if (left <= len) return [ax + ((bx - ax) * left) / len, az + ((bz - az) * left) / len];
    left -= len;
  }
  return points[points.length - 1];
}

/** Расстояние вдоль ломаной до ближайшей к (x, z) её точки. */
function arcPosition(points: Vec2[], [x, z]: Vec2): number {
  let best = Infinity;
  let bestS = 0;
  let acc = 0;
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1];
    const [bx, bz] = points[k];
    const len = Math.hypot(bx - ax, bz - az);
    const u = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (len * len))) : 0;
    const d = Math.hypot(ax + (bx - ax) * u - x, az + (bz - az) * u - z);
    if (d < best) {
      best = d;
      bestS = acc + u * len;
    }
    acc += len;
  }
  return bestS;
}

const pathLength = (pts: Vec2[]) => pts.reduce((sum, p, k) => (k ? sum + Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0), 0);

/**
 * Головоломки, решённые по-настоящему (src/world/puzzles.ts): мир в момент, когда проход открыт
 * (лёд на реке, сгоревшие заросли), и какие головоломки он решает.
 */
export interface SolvedWorld {
  overlay: WalkOverlay;
  puzzles: Set<string>;
}

export function checkRoutes(area: Area, t: Terrain, p: TerrainParams, props: Prop[], pp: PropsParams, solvedWorld?: SolvedWorld): RouteReport {
  // Досягаемость и квесты — когда головоломки решены, иначе лагерь за зарослями «недосягаем».
  // Решённые по-настоящему (solvedWorld) — тем миром, что оставило заклинание; остальные — условно:
  // объект на точке головоломки просто убираем. Обход головоломок — наоборот, без решений.
  const real = solvedWorld?.puzzles ?? new Set<string>();
  const puzzles = new Set(area.points.filter((q) => q.kind === 'puzzle' && !real.has(q.id)).map((q) => q.id));
  const solved = props.filter((pr) => !(pr.point && puzzles.has(pr.point)));
  const walker = makeWalker(area, t, p, solved, pp, solvedWorld?.overlay);
  const grid = walkGrid(area, walker, p.walkCheck.step);
  const blockedGrid = walkGrid(area, makeWalker(area, t, p, props, pp), p.walkCheck.step);
  const kinds = new Map(pp.kinds.map((k) => [k.id, k]));
  const cellArea = grid.step * grid.step;

  /** Клетки, которые считаются «дошёл до точки»: рядом с точкой (у точки на обрыве/в воде — в радиусе onRadius). */
  const goalCells = (pt: AreaPoint) => {
    const radius = pt.on ? p.walkCheck.onRadius : (kinds.get(pt.model ?? '')?.radius ?? 0) + 1.5;
    return cellsNear(grid, pt.pos, radius);
  };

  const start = area.points.find((q) => q.kind === 'start')!;
  const startCell = cellOf(grid, start.pos);
  const forward = reach(grid, [startCell]);
  const backward = reach(grid, [startCell], { reverse: true });

  let standArea = 0;
  let reachArea = 0;
  for (let i = 0; i < grid.n * grid.n; i++) {
    if (forward.dist[i] < Infinity) reachArea += cellArea;
    const x = ((i % grid.n) + 0.5) * grid.step;
    const z = (Math.floor(i / grid.n) + 0.5) * grid.step;
    if (walker.canStand(x, z)) standArea += cellArea;
  }

  const points = area.points.map((pt) => {
    let length = Infinity;
    for (const c of goalCells(pt)) length = Math.min(length, forward.dist[c]);
    return { point: pt, length };
  });

  // Квесты: от шага к шагу, каждый следующий отрезок начинается там, где закончился предыдущий.
  const byId = new Map(area.points.map((q) => [q.id, q]));
  const quests = area.quests.map((q) => {
    const legs: Leg[] = [];
    let sources = [...goalCells(byId.get(q.steps[0])!)];
    for (let k = 1; k < q.steps.length; k++) {
      const a = byId.get(q.steps[k - 1])!;
      const b = byId.get(q.steps[k])!;
      const goals = goalCells(b);
      const r = sources.length ? reach(grid, sources, { goals }) : null;
      const straight = Math.hypot(b.pos[0] - a.pos[0], b.pos[1] - a.pos[1]);
      if (!r || r.reached < 0) {
        legs.push({ from: a.id, to: b.id, length: Infinity, straight, path: [] });
        sources = [...goals];
        continue;
      }
      const path = pathTo(grid, r, r.reached);
      legs.push({ from: a.id, to: b.id, length: r.dist[r.reached], straight, path });
      sources = [r.reached];
    }
    return { quest: q.id, name: q.name, legs, length: legs.reduce((s, l) => s + l.length, 0) };
  });

  // Головоломки на тропах: можно ли пройти от тропы «до» к тропе «после», не решая её.
  const bypasses: Bypass[] = [];
  for (const pt of area.points.filter((q) => q.kind === 'puzzle')) {
    for (const road of area.roads) {
      if (polylineDistance(pt.pos[0], pt.pos[1], road.points) > road.width / 2 + 4) continue;
      const s = arcPosition(road.points, pt.pos);
      const total = pathLength(road.points);
      const s0 = Math.max(0, s - BYPASS_SPAN);
      const s1 = Math.min(total, s + BYPASS_SPAN);
      if (s - s0 < 5 || s1 - s < 5) continue; // головоломка в конце тропы — обходить нечего
      const a = pointAlong(road.points, s0);
      const b = pointAlong(road.points, s1);
      const r = reach(blockedGrid, [...cellsNear(blockedGrid, a, 1.5)], { goals: cellsNear(blockedGrid, b, 1.5) });
      bypasses.push({
        puzzle: pt.id,
        road: road.id,
        roadLength: s1 - s0,
        walkLength: r.reached < 0 ? Infinity : r.dist[r.reached],
        path: r.reached < 0 ? [] : pathTo(blockedGrid, r, r.reached),
      });
    }
  }

  return { grid, forward, backward, standArea, reachArea, traps: findTraps(grid, forward, backward), points, quests, bypasses };
}
