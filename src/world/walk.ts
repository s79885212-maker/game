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
//   • магия меняет правило через WalkOverlay (src/world/effects.ts): лёд и корни держат над водой,
//     сгоревшие заросли не мешают. Если лёд растаял под ногами — из глубокой воды можно идти
//     только туда, где мельче (к берегу), чтобы герой не застрял.
//
// На этом правиле — поиск путей по сетке клеток: кто куда может дойти, за сколько, и где герой
// застревает (дошёл, а обратно к старту дороги нет).

import type { Area, Vec2 } from './area.ts';
import type { Terrain, TerrainParams } from './terrain.ts';
import { heightAt, waterAt } from './terrain.ts';
import type { KindOf, Prop, PropsParams } from './props.ts';
import { indexProps, maxSolidRadius, solidAt } from './props.ts';

/** Как магия меняет ходьбу: что держит над водой и какой сейчас вид у объекта. */
export interface WalkOverlay {
  /** Держит ли место героя над водой (лёд, корни). */
  holdsAt(x: number, z: number): boolean;
  kindOf: KindOf;
}

export interface Walker {
  /** Можно ли шагнуть из (fx, fz) в (tx, tz). */
  canStep(fx: number, fz: number, tx: number, tz: number): boolean;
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
  /** Крутизна склона в точке (тангенс): разности высот на ±slopeProbe/2 по обеим осям. */
  const half = p.slopeProbe / 2;
  const steepness = (x: number, z: number) =>
    Math.hypot(ground(x + half, z) - ground(x - half, z), ground(x, z + half) - ground(x, z - half)) / p.slopeProbe;

  return {
    min,
    max,
    canStand: (x, z) => inside(x, z) && !solid(x, z) && !deep(x, z),
    canStep(fx, fz, tx, tz) {
      if (!inside(tx, tz)) return false;
      const blocker = solid(tx, tz);
      if (blocker && Math.hypot(tx - blocker.x, tz - blocker.z) <= Math.hypot(fx - blocker.x, fz - blocker.z)) return false;
      if (deep(tx, tz) && (!deep(fx, fz) || depth(tx, tz) > depth(fx, fz))) return false;
      const run = Math.hypot(tx - fx, tz - fz);
      if (run === 0) return true;
      const k = p.slopeProbe / run;
      const rise = ground(fx + (tx - fx) * k, fz + (tz - fz) * k) - ground(fx, fz);
      if (rise <= 0) return true;
      return rise / p.slopeProbe <= maxRise && steepness(tx, tz) <= maxRise;
    },
  };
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

/** Куча по расстоянию для Дейкстры (индексы клеток). */
class MinHeap {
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
 */
export function reach(g: WalkGrid, sources: number[], opts: { reverse?: boolean; goals?: Set<number> } = {}): Reach {
  const { n, step, walker } = g;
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
      if (nd >= dist[j]) continue;
      const tx = (jx + 0.5) * step;
      const tz = (jz + 0.5) * step;
      const ok = opts.reverse ? walker.canStep(tx, tz, x, z) : walker.canStep(x, z, tx, tz);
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
