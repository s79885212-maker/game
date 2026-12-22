// Карта вида воды: куда течёт река, где вода бурлит, где болотная муть и сколько метров до берега.
// Это картинка, не правила игры: уровень воды, глубину и брод считает terrain.ts, сюда он только отдаёт рельеф.
// Одна карта на песочницу (web/valley-water.js) и на Unity (npm run terrain → waterflow.rgba8 → ToonWater.shader).
//
// Течение — вдоль линии реки из area.json (точки идут вниз по течению): быстрее на середине, тише у берега и там, где
// река вошла в озеро. Бурлит под водопадом и на перекатах (мелко и быстро).
//
// Четыре байта на узел сетки рельефа: r, g — течение (x, z) × скорость 0..1; b — выше 127 бурление, ниже — муть болота;
// a — метры до берега, от −8 (суша) до +8 (вода).

import type { Area, River, Vec2 } from './area.ts';
import type { Terrain } from './terrain.ts';

/** Дальше стольких метров от берега расстояние не различаем. */
export const SHORE_REACH = 8;
/** Насколько далеко (м) бурлит вода под водопадом. */
const FALL_REACH = 22;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const byte = (v: number) => Math.round(clamp01(v) * 255);

/** Река, подготовленная к расчёту: её прямоугольник с запасом. */
interface Stream {
  river: River;
  reach: number;
  box: [number, number, number, number];
}

function streams(area: Area): Stream[] {
  return area.rivers.map((river) => {
    const reach = river.width / 2 + 26;
    const xs = river.points.map((p) => p[0]);
    const zs = river.points.map((p) => p[1]);
    return { river, reach, box: [Math.min(...xs) - reach, Math.min(...zs) - reach, Math.max(...xs) + reach, Math.max(...zs) + reach] };
  });
}

/** Течение в точке: направление × скорость 0..1. Поворот реки сглажен: ближние отрезки тянут каждый на себя. */
export function flowAt(list: Stream[], x: number, z: number): Vec2 {
  let fx = 0;
  let fz = 0;
  let total = 0;
  let speed = 0;
  for (const { river, reach, box } of list) {
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue;
    const half = river.width / 2;
    for (let i = 1; i < river.points.length; i++) {
      const [ax, az] = river.points[i - 1];
      const [bx, bz] = river.points[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const dx = (bx - ax) / len;
      const dz = (bz - az) / len;
      const s = Math.min(len, Math.max(0, (x - ax) * dx + (z - az) * dz));
      const d = Math.hypot(x - ax - dx * s, z - az - dz * s);
      if (d > reach) continue;
      const w = 1 / (4 + d * d) ** 2;
      fx += dx * w;
      fz += dz * w;
      total += w;
      // На середине — 1, у кромки русла — 0.45, за руслом (озеро, заводь) быстро стихает.
      const k = d <= half ? 1 - 0.55 * (d / half) ** 2 : 0.45 * Math.exp(-(d - half) / 7);
      if (k > speed) speed = k;
    }
  }
  if (!total) return [0, 0];
  const l = Math.hypot(fx, fz);
  return l < 1e-9 ? [0, 0] : [(fx / l) * speed, (fz / l) * speed];
}

/** Точки берега: где между соседними узлами глубина меняет знак. По клеткам 8 м, чтобы искать только ближние. */
function shorePoints(t: Terrain, depth: Float32Array): Map<number, number[]> {
  const { res, cell } = t;
  const out = new Map<number, number[]>();
  const add = (x: number, z: number) => {
    const key = Math.floor(x / SHORE_REACH) + Math.floor(z / SHORE_REACH) * 4096;
    const list = out.get(key);
    if (list) list.push(x, z);
    else out.set(key, [x, z]);
  };
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const a = depth[ix + iz * res];
      if (Number.isNaN(a)) continue;
      if (ix + 1 < res) {
        const b = depth[ix + 1 + iz * res];
        if (a > 0 !== b > 0 && !Number.isNaN(b)) add((ix + a / (a - b)) * cell, iz * cell);
      }
      if (iz + 1 < res) {
        const b = depth[ix + (iz + 1) * res];
        if (a > 0 !== b > 0 && !Number.isNaN(b)) add(ix * cell, (iz + a / (a - b)) * cell);
      }
    }
  }
  return out;
}

/**
 * Гладь, продлённая на сушу: узел без воды берёт уровень соседней воды, и так rings раз.
 * Без этого у берега нет глубины «со стороны суши» и кромка идёт ступеньками.
 */
export function spreadWater(t: Terrain, rings: number): Float32Array {
  const { res } = t;
  const out = Float32Array.from(t.water);
  // Край известного: только его соседи могут измениться — вся карта каждый раз не обходится.
  let front: number[] = [];
  for (let i = 0; i < out.length; i++) if (!Number.isNaN(out[i])) front.push(i);
  for (let ring = 0; ring < rings; ring++) {
    const next = new Map<number, number>();
    for (const i of front) {
      const ix = i % res;
      const iz = (i - ix) / res;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const jx = ix + dx;
          const jz = iz + dz;
          if (jx < 0 || jz < 0 || jx >= res || jz >= res) continue;
          const j = jx + jz * res;
          if (!Number.isNaN(out[j])) continue;
          const had = next.get(j);
          if (had === undefined || out[i] > had) next.set(j, out[i]);
        }
      }
    }
    for (const [j, w] of next) out[j] = w;
    front = [...next.keys()];
  }
  return out;
}

/**
 * Карта вида воды: res × res × 4 байта (описание — в начале файла). falls — где вода падает (водопады), координаты области.
 */
export function waterLookMap(area: Area, t: Terrain, falls: Vec2[] = []): Uint8Array {
  const { res, cell, heights } = t;
  const n = res * res;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) out.set([128, 128, 128, 0], i * 4);
  const level = spreadWater(t, Math.ceil(SHORE_REACH / cell));
  const depth = new Float32Array(n);
  for (let i = 0; i < n; i++) depth[i] = level[i] - heights[i];
  const shore = shorePoints(t, depth);
  const list = streams(area);
  const marsh = new Set(area.surfaces.flatMap((s, i) => (s.id === 'marsh' ? [i] : [])));

  /** Доля болота вокруг узла — в круге около 10 м, 0..1. */
  const murkAt = (ix: number, iz: number) => {
    let wet = 0;
    let all = 0;
    for (let dz = -5; dz <= 5; dz++) {
      for (let dx = -5; dx <= 5; dx++) {
        const jx = ix + dx;
        const jz = iz + dz;
        if (jx < 0 || jz < 0 || jx >= res || jz >= res || dx * dx + dz * dz > 27) continue;
        const j = jx + jz * res;
        if (!Number.isNaN(t.water[j])) continue; // считаем только сушу вокруг
        all++;
        if (marsh.has(t.surface[j])) wet++;
      }
    }
    return all > 4 ? wet / all : 0;
  };

  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const i = ix + iz * res;
      if (Number.isNaN(depth[i])) continue;
      const x = ix * cell;
      const z = iz * cell;
      const d = depth[i];
      const [fx, fz] = flowAt(list, x, z);
      const speed = Math.hypot(fx, fz);

      let near = SHORE_REACH;
      const kx = Math.floor(x / SHORE_REACH);
      const kz = Math.floor(z / SHORE_REACH);
      for (let bz = kz - 1; bz <= kz + 1; bz++) {
        for (let bx = kx - 1; bx <= kx + 1; bx++) {
          const pts = shore.get(bx + bz * 4096);
          if (!pts) continue;
          for (let k = 0; k < pts.length; k += 2) near = Math.min(near, Math.hypot(x - pts[k], z - pts[k + 1]));
        }
      }

      // Перекат: мелко и быстро. Водопад: бурлит у подножия и стихает к краю круга.
      let churn = d > 0 ? clamp01((0.9 - d) / 0.6) * clamp01((speed - 0.45) / 0.4) * 0.55 : 0;
      for (const [wx, wz] of falls) {
        const k = 1 - Math.hypot(x - wx, z - wz) / FALL_REACH;
        if (k > 0) churn = Math.max(churn, clamp01(k * 1.5));
      }
      const murk = churn > 0 ? 0 : murkAt(ix, iz);

      out[i * 4] = byte(0.502 + fx * 0.498);
      out[i * 4 + 1] = byte(0.502 + fz * 0.498);
      out[i * 4 + 2] = byte(0.502 + churn * 0.498 - murk * 0.498);
      out[i * 4 + 3] = byte(0.5 + (d > 0 ? near : -near) / (2 * SHORE_REACH));
    }
  }
  return out;
}

/** Где в области падает вода: точки, у объекта которых метка `liquid` и нет глади под ним (водопад). */
export function fallPoints(area: Area, kinds: { id: string; tags: string[]; parts: { size: number[] }[] }[]): Vec2[] {
  const falling = new Set(kinds.filter((k) => k.tags.includes('liquid') && k.tags.includes('wet') && k.parts.some((p) => p.size[1] > 5)).map((k) => k.id));
  return area.points.filter((p) => p.model && falling.has(p.model)).map((p) => p.pos);
}

export type WaterStreams = Stream[];
export const waterStreams = streams;
