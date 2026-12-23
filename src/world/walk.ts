// Ходьба по области: одно правило шага для песочницы и для проверки маршрутов.
// Без зависимостей и без Node API. Координаты — метры области (x на восток, z на юг).
//
// Правило шага (то же, что видит игрок в песочнице):
//   • не за край области (горы по краю);
//   • не внутрь «твёрдого» объекта — ствола, валуна, стены (если уже внутри — можно только отходить);
//   • не в воду глубже wadeDepth;
//   • вверх — только по земле не круче walkableSlope: и подъём по ходу, и крутизна самого склона
//     (как slopeLimit в Unity и floor_max_angle в Godot). Иначе крутой склон проходится зигзагом:
//     поперёк склона подъём по ходу маленький. Обе величины меряются на отрезке slopeProbe;
//   • вниз — можно всегда (спрыгнуть с обрыва можно, забраться обратно — нет);
//   • герой прыгает (решено 10 дек 2026): в прыжке берёт уступ до jump.height, если наверху ровно
//     (не круче walkableSlope), — крутой склон прыжками не взять, глубокую воду не перепрыгнуть;
//   • герой лазает там, где есть метка climb.tag (лоза от магии корней, груда камней от обвала, плющ,
//     открытая дверь в жиле): у места (поверхность, состояние от магии) или у объекта ближе climb.reach.
//     Там вверх можно по любой крутизне. Враги не прыгают и не лазают;
//   • магия меняет правило через WalkOverlay (src/world/effects.ts): лёд и корни держат над водой,
//     сгоревшие заросли не мешают. Если лёд растаял под ногами — из глубокой воды можно идти
//     только туда, где мельче (к берегу), чтобы герой не застрял.
//
// На этом правиле — поиск путей по сетке клеток: кто куда может дойти, за сколько, и где герой
// застревает (дошёл, а обратно к старту дороги нет).

import type { Area, Vec2 } from './area.ts';
import type { Terrain, TerrainParams } from './terrain.ts';
import { heightAt, surfaceAt, waterAt } from './terrain.ts';
import type { KindOf, Prop, PropsParams } from './props.ts';
import { indexProps, maxSolidRadius, solidAt } from './props.ts';

/** Как магия меняет ходьбу: что держит над водой и какой сейчас вид у объекта. */
export interface WalkOverlay {
  /** Держит ли место героя над водой (лёд, корни). */
  holdsAt(x: number, z: number): boolean;
  /** Есть ли у места метка от магии (лоза, груда камней дают climb.tag). Метки поверхности и объекты walker смотрит сам. */
  hasTag?(x: number, z: number, tag: string): boolean;
  kindOf: KindOf;
}

export interface Walker {
  /**
   * Можно ли шагнуть из (fx, fz) в (tx, tz). hero — шагает герой: он лазает там, где можно (враги — нет);
   * airborne — герой в прыжке: берёт уступ до jump.height.
   */
  canStep(fx: number, fz: number, tx: number, tz: number, hero?: boolean, airborne?: boolean): boolean;
  /** Можно ли тут лезть вверх (метка climb.tag у места или объекта рядом). */
  climbable(x: number, z: number): boolean;
  /** Можно ли стоять в точке: внутри области, не в объекте, не глубоко в воде. */
  canStand(x: number, z: number): boolean;
  /** Край играбельной части: от min до max по обеим осям. */
  min: number;
  max: number;
}

export function makeWalker(
  area: Area,
  t: Terrain,
  p: TerrainParams,
  props: Prop[] = [],
  pp?: PropsParams,
  overlay?: WalkOverlay,
): Walker {
  const min = area.border.width;
  const max = area.size - area.border.width;
  const maxRise = Math.tan((p.walkableSlope * Math.PI) / 180);
  const kinds = new Map((pp?.kinds ?? []).map((k) => [k.id, k]));
  const index = indexProps(props);
  const reach = pp ? maxSolidRadius(pp) : 0;
  const hero = pp?.heroRadius ?? 0;
  const kindOf = overlay ? (pr: Prop) => overlay.kindOf(pr) : undefined;
  const solid = (x: number, z: number) => (props.length ? solidAt(index, kinds, x, z, hero, reach, kindOf) : null);
  /** Глубина воды над дном (0 — суша или вода держит героя). */
  const depth = (x: number, z: number) => {
    const w = waterAt(t, x, z);
    if (w === null || overlay?.holdsAt(x, z)) return 0;
    return w - heightAt(t, x, z);
  };
  const deep = (x: number, z: number) => depth(x, z) > p.wadeDepth;
  /** Высота, по которой идёт герой: на льду и корнях — уровень воды, иначе земля. */
  const ground = overlay
    ? (x: number, z: number) => {
        const h = heightAt(t, x, z);
        if (!overlay.holdsAt(x, z)) return h;
        const w = waterAt(t, x, z);
        return w === null ? h : Math.max(h, w);
      }
    : (x: number, z: number) => heightAt(t, x, z);
  const inside = (x: number, z: number) => x >= min && x <= max && z >= min && z <= max;
  // Лазание: метка у поверхности, у состояния места (overlay) или у объекта ближе climb.reach.
  const climbTag = p.climb.tag;
  const climbSurface = (area.surfaces ?? []).map((s) => s.tags.includes(climbTag));
  const anyClimbSurface = climbSurface.some(Boolean);
  const climbKinds = (pp?.kinds ?? []).filter((k) => k.tags.includes(climbTag));
  const reachOf = (k: { radius: number; climb?: number }) => k.radius + (k.climb ?? p.climb.reach);
  const climbReach = Math.max(0, ...climbKinds.map(reachOf));
  // Объект может стать лазучим от магии (дверь открылась) — тогда смотрим все объекты рядом, иначе только лазучие.
  const climbProps = overlay ? props : props.filter((pr) => kinds.get(pr.kind)?.tags.includes(climbTag));
  const climbIndex = indexProps(climbProps);
  const propClimb = (x: number, z: number) => {
    if (!climbProps.length) return false;
    for (const pr of climbIndex.near(x, z, climbReach + 1)) {
      const changed = kindOf?.(pr);
      const k = changed === undefined ? kinds.get(pr.kind) : changed;
      if (k && k.tags.includes(climbTag) && Math.hypot(x - pr.x, z - pr.z) <= k.radius * pr.scale + (k.climb ?? p.climb.reach)) return true;
    }
    return false;
  };
  const climbable = (x: number, z: number) =>
    (anyClimbSurface && climbSurface[surfaceAt(t, x, z)]) || !!overlay?.hasTag?.(x, z, climbTag) || propClimb(x, z);
  /** Крутизна склона в точке (тангенс): разности высот на ±slopeProbe/2 по обеим осям. */
  const half = p.slopeProbe / 2;
  const steepness = (x: number, z: number) =>
    Math.hypot(ground(x + half, z) - ground(x - half, z), ground(x, z + half) - ground(x, z - half)) / p.slopeProbe;

  return {
    min,
    max,
    canStand: (x, z) => inside(x, z) && !solid(x, z) && !deep(x, z),
    climbable,
    canStep(fx, fz, tx, tz, hero = false, airborne = false) {
      if (!inside(tx, tz)) return false;
      const blocker = solid(tx, tz);
      if (blocker && Math.hypot(tx - blocker.x, tz - blocker.z) <= Math.hypot(fx - blocker.x, fz - blocker.z)) return false;
      if (deep(tx, tz) && (!deep(fx, fz) || depth(tx, tz) > depth(fx, fz))) return false;
      const run = Math.hypot(tx - fx, tz - fz);
      if (run === 0) return true;
      const k = p.slopeProbe / run;
      const rise = ground(fx + (tx - fx) * k, fz + (tz - fz) * k) - ground(fx, fz);
      if (rise <= 0) return true;
      if (rise / p.slopeProbe <= maxRise && steepness(tx, tz) <= maxRise) return true;
      if (!hero) return false;
      if (climbable(fx, fz) || climbable(tx, tz)) return true;
      // Прыжок: уступ не выше jump.height, а там, куда приземлился (slopeProbe вперёд), — ровно.
      return airborne && rise <= p.jump.height && steepness(fx + (tx - fx) * k, fz + (tz - fz) * k) <= maxRise;
    },
  };
}

/**
 * Дойдёт ли тот, кто дороги не ищет (враг: идёт прямо, упёрся — в обход под ±45° и ±90°), из (fx, fz) до (tx, tz).
 * Проходит путь шагами по step м; топчется на месте 12 шагов подряд или упёрся совсем — не дойдёт.
 * Так стая волков решает, на какую добычу идти (src/world/enemies.ts → hunt).
 */
export function greedyReach(walker: Walker, fx: number, fz: number, tx: number, tz: number, step = 1): boolean {
  let x = fx;
  let z = fz;
  let best = Math.hypot(tx - x, tz - z);
  let idle = 0;
  const limit = (best / step) * 3 + 20;
  for (let i = 0; i < limit; i++) {
    const len = Math.hypot(tx - x, tz - z);
    if (len < step * 2) return true;
    const dx = ((tx - x) / len) * step;
    const dz = ((tz - z) / len) * step;
    let moved = false;
    for (const turn of [0, 0.785, -0.785, 1.571, -1.571]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const nx = x + dx * c - dz * s;
      const nz = z + dx * s + dz * c;
      if (walker.canStep(x, z, nx, nz)) {
        x = nx;
        z = nz;
        moved = true;
        break;
      }
    }
    if (!moved) return false;
    const d = Math.hypot(tx - x, tz - z);
    if (d < best - step / 2) {
      best = d;
      idle = 0;
    } else if (++idle > 12) return false;
  }
  return false;
}

// ---------- сетка и поиск путей ----------

/** Сетка клеток step×step м по всей области; клетка i — центр ((i % n + 0.5)·step, (⌊i / n⌋ + 0.5)·step). */
export interface WalkGrid {
  n: number;
  step: number;
  walker: Walker;
}

export function walkGrid(area: Area, walker: Walker, step = 1): WalkGrid {
  return { n: Math.ceil(area.size / step), step, walker };
}

export const cellOf = (g: WalkGrid, [x, z]: Vec2) =>
  Math.min(g.n - 1, Math.max(0, Math.floor(x / g.step))) + Math.min(g.n - 1, Math.max(0, Math.floor(z / g.step))) * g.n;
export const centerOf = (g: WalkGrid, i: number): Vec2 => [((i % g.n) + 0.5) * g.step, (Math.floor(i / g.n) + 0.5) * g.step];

const NEIGHBOURS: [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/** Куча по расстоянию (индексы клеток): для Дейкстры здесь и для поиска дороги врагов (path.ts). */
export class MinHeap {
  private idx: number[] = [];
  private key: number[] = [];
  get size() {
    return this.idx.length;
  }
  push(i: number, k: number) {
    const a = this.idx;
    const b = this.key;
    let c = a.length;
    a.push(i);
    b.push(k);
    while (c > 0) {
      const parent = (c - 1) >> 1;
      if (b[parent] <= k) break;
      a[c] = a[parent];
      b[c] = b[parent];
      c = parent;
    }
    a[c] = i;
    b[c] = k;
  }
  pop(): [number, number] {
    const a = this.idx;
    const b = this.key;
    const top: [number, number] = [a[0], b[0]];
    const li = a.pop()!;
    const lk = b.pop()!;
    if (a.length) {
      let c = 0;
      for (;;) {
        const l = 2 * c + 1;
        if (l >= a.length) break;
        const r = l + 1;
        const m = r < a.length && b[r] < b[l] ? r : l;
        if (b[m] >= lk) break;
        a[c] = a[m];
        b[c] = b[m];
        c = m;
      }
      a[c] = li;
      b[c] = lk;
    }
    return top;
  }
}

export interface Reach {
  /** Длина пути (м) до каждой клетки; Infinity — не дойти. */
  dist: Float64Array;
  /** Откуда пришли в клетку (для восстановления пути); −1 — начало или не дошли. */
  prev: Int32Array;
  /** Клетка-цель, на которой поиск остановился (если цели заданы и достигнуты), иначе −1. */
  reached: number;
}

/**
 * Дейкстра по сетке. reverse: искать, ОТКУДА можно дойти до sources (шаги проверяются в обратную сторону).
 * goals: остановиться на первой достигнутой клетке из этого набора.
 * maxDist: дальше этого пути (м) не искать — для вопроса «дойти ли короче N метров» хватает пятачка вокруг,
 * а не всей карты (на 2 км карте это в сотни раз быстрее).
 */
export function reach(g: WalkGrid, sources: number[], opts: { reverse?: boolean; goals?: Set<number>; maxDist?: number } = {}): Reach {
  const { n, step, walker } = g;
  const maxDist = opts.maxDist ?? Infinity;
  // Float64, не Float32: при округлении вверх путь той же длины казался бы короче, и клетки
  // раскрывались бы заново по каждому из равных путей (а в сетке их комбинаторно много).
  const dist = new Float64Array(n * n).fill(Infinity);
  const prev = new Int32Array(n * n).fill(-1);
  const heap = new MinHeap();
  for (const s of sources) {
    dist[s] = 0;
    heap.push(s, 0);
  }
  while (heap.size) {
    const [i, d] = heap.pop();
    if (d > dist[i]) continue;
    if (opts.goals?.has(i)) return { dist, prev, reached: i };
    const ix = i % n;
    const iz = Math.floor(i / n);
    const [x, z] = centerOf(g, i);
    for (const [dx, dz, len] of NEIGHBOURS) {
      const jx = ix + dx;
      const jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue;
      const j = jx + jz * n;
      const nd = d + len * step;
      if (nd >= dist[j] || nd > maxDist) continue;
      const tx = (jx + 0.5) * step;
      const tz = (jz + 0.5) * step;
      // Ищем пути героя: он лазает и прыгает.
      const ok = opts.reverse ? walker.canStep(tx, tz, x, z, true, true) : walker.canStep(x, z, tx, tz, true, true);
      if (!ok) continue;
      dist[j] = nd;
      prev[j] = i;
      heap.push(j, nd);
    }
  }
  return { dist, prev, reached: -1 };
}

/** Путь до клетки по результату reach: список центров клеток от начала до конца. */
export function pathTo(g: WalkGrid, r: Reach, cell: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = cell; i !== -1; i = r.prev[i]) out.push(centerOf(g, i));
  return out.reverse();
}

/** Клетки, где можно стоять, не дальше radius м от точки — цели для точек на обрыве или в воде. */
export function cellsNear(g: WalkGrid, [x, z]: Vec2, radius: number): Set<number> {
  const out = new Set<number>();
  const r = Math.ceil(radius / g.step);
  const c = cellOf(g, [x, z]);
  const cx = c % g.n;
  const cz = Math.floor(c / g.n);
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const jx = cx + dx;
      const jz = cz + dz;
      if (jx < 0 || jz < 0 || jx >= g.n || jz >= g.n) continue;
      const j = jx + jz * g.n;
      const [px, pz] = centerOf(g, j);
      if (Math.hypot(px - x, pz - z) <= radius && g.walker.canStand(px, pz)) out.add(j);
    }
  }
  return out;
}

export interface Pocket {
  /** Площадь, м². */
  area: number;
  /** Центр пятна. */
  center: Vec2;
  cells: number[];
}

/**
 * Ловушки: клетки, куда от старта дойти можно, а вернуться к старту — нет. Сгруппированы в пятна
 * (соседние по стороне клетки), крупные первыми.
 */
export function findTraps(g: WalkGrid, forward: Reach, backward: Reach): Pocket[] {
  const n = g.n;
  const trap = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (forward.dist[i] < Infinity && backward.dist[i] === Infinity) trap[i] = 1;
  const seen = new Uint8Array(n * n);
  const pockets: Pocket[] = [];
  for (let i = 0; i < n * n; i++) {
    if (!trap[i] || seen[i]) continue;
    const cells: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const cx = c % n;
      const cz = Math.floor(c / n);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const jx = cx + dx;
        const jz = cz + dz;
        if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue;
        const j = jx + jz * n;
        if (trap[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    let sx = 0;
    let sz = 0;
    for (const c of cells) {
      const [x, z] = centerOf(g, c);
      sx += x;
      sz += z;
    }
    pockets.push({ area: cells.length * g.step * g.step, center: [sx / cells.length, sz / cells.length], cells });
  }
  return pockets.sort((a, b) => b.area - a.area);
}
