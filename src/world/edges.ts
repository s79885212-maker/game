// Быстрая геометрия для генератора рельефа (terrain.ts): расстояние до рёбер, контур по строкам сетки,
// зоны по клеткам. Без зависимостей и без Node API.
//
// Главное правило: здесь только ОТСЕВ лишней работы. Числа считаются теми же формулами, что и «в лоб»,
// поэтому карта совпадает до бита (проверка — tests/edges.test.ts). Меняете формулу — меняется карта,
// а с ней и эталон для C# (npm run golden:world).

import type { Vec2, Zone } from './area.ts';
import { inZone } from './area.ts';

export type Segment = [Vec2, Vec2];

/** Прямоугольник [minX, minZ, maxX, maxZ] вокруг точек, расширенный на pad метров. */
export type Box = [number, number, number, number];
export function boxOf(pts: Vec2[], pad = 0): Box {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) {
    if (x < x0) x0 = x;
    if (z < z0) z0 = z;
    if (x > x1) x1 = x;
    if (z > z1) z1 = z;
  }
  return [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
}

/** Расстояние от точки до отрезка. */
export function segmentDistance(x: number, z: number, a: Vec2, b: Vec2): number {
  // Без деструктуризации: функцию зовут миллионы раз, а разбор [ax, az] идёт через итератор массива.
  const ax = a[0], az = a[1];
  const dx = b[0] - ax;
  const dz = b[1] - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 === 0 ? 0 : ((x - ax) * dx + (z - az) * dz) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

/** Расстояние до ломаной (реки, тропы, обрыва). */
export function polylineDistance(x: number, z: number, pts: Vec2[]): number {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, segmentDistance(x, z, pts[i - 1], pts[i]));
  return d;
}

/** Ломаная → её отрезки. */
export function segmentsOf(pts: Vec2[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < pts.length; i++) out.push([pts[i - 1], pts[i]]);
  return out;
}

// ---------- ближайшее ребро ----------

/** Сторона клетки индекса рёбер, м. */
const EDGE_BUCKET = 16;
/** Половина диагонали клетки: дальше от её середины точки клетки не бывают. */
const EDGE_REACH = (EDGE_BUCKET / 2) * Math.SQRT2;
/** На ребро 5 чисел: ax, az, dx, dz, квадрат длины. */
const EDGE = 5;

/**
 * Поиск ближайшего ребра в пределах radius. Карта поделена на клетки; для клетки один раз отбираются рёбра,
 * которые могут быть ближайшими хоть к одной её точке (обычно 1–4 из сотен), и дальше перебираются только они.
 * Клетки считаются по мере надобности.
 */
export interface EdgeIndex {
  radius: number;
  edges: Float64Array;
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  buckets: (Float64Array | undefined)[];
}

export function edgeIndex(segments: Segment[], radius: number): EdgeIndex {
  const edges = new Float64Array(segments.length * EDGE);
  segments.forEach(([a, b], i) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    edges.set([a[0], a[1], dx, dz, dx * dx + dz * dz], i * EDGE);
  });
  if (!segments.length) return { radius, edges, x0: 0, z0: 0, nx: 0, nz: 0, buckets: [] };
  const [x0, z0, x1, z1] = boxOf(segments.flat(), radius);
  const nx = Math.floor((x1 - x0) / EDGE_BUCKET) + 1;
  const nz = Math.floor((z1 - z0) / EDGE_BUCKET) + 1;
  return { radius, edges, x0, z0, nx, nz, buckets: new Array(nx * nz).fill(undefined) };
}

/** Квадрат расстояния от точки до ребра, записанного в data с места e. */
function edgeDistance2(data: Float64Array, e: number, x: number, z: number): number {
  const ax = data[e], az = data[e + 1], dx = data[e + 2], dz = data[e + 3], len2 = data[e + 4];
  let t = len2 === 0 ? 0 : ((x - ax) * dx + (z - az) * dz) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = x - (ax + t * dx);
  const qz = z - (az + t * dz);
  return qx * qx + qz * qz;
}

/**
 * Рёбра, которые могут быть ближайшими к точкам клетки. Если от середины до ближайшего ребра d, то для любой
 * точки клетки ближайшее ребро не дальше d + 2·EDGE_REACH от середины; а дальше radius + EDGE_REACH не ищем.
 */
function bucketEdges(index: EdgeIndex, k: number): Float64Array {
  const { edges } = index;
  const cx = index.x0 + ((k % index.nx) + 0.5) * EDGE_BUCKET;
  const cz = index.z0 + (Math.floor(k / index.nx) + 0.5) * EDGE_BUCKET;
  const dist: number[] = [];
  let nearest = Infinity;
  for (let e = 0; e < edges.length; e += EDGE) {
    const d = Math.sqrt(edgeDistance2(edges, e, cx, cz));
    dist.push(d);
    if (d < nearest) nearest = d;
  }
  const limit = Math.min(nearest + 2 * EDGE_REACH, index.radius + EDGE_REACH) + 1e-6;
  const picked: number[] = [];
  dist.forEach((d, i) => {
    if (d <= limit) for (let j = 0; j < EDGE; j++) picked.push(edges[i * EDGE + j]);
  });
  return Float64Array.from(picked);
}

/** Расстояние до ближайшего ребра, если оно ближе index.radius; иначе — любое число не меньше radius или Infinity. */
export function nearEdgeDistance(index: EdgeIndex, x: number, z: number): number {
  const bx = Math.floor((x - index.x0) / EDGE_BUCKET);
  const bz = Math.floor((z - index.z0) / EDGE_BUCKET);
  if (bx < 0 || bz < 0 || bx >= index.nx || bz >= index.nz) return Infinity;
  const k = bx + bz * index.nx;
  const data = (index.buckets[k] ??= bucketEdges(index, k));
  // Дорогой Math.hypot — только для рёбер, которые могут оказаться ближе найденного. Запас 1e-12 прикрывает
  // округление квадрата, поэтому ответ тот же, что при переборе всех рёбер.
  let d = Infinity;
  let limit = Infinity;
  for (let e = 0; e < data.length; e += EDGE) {
    if (edgeDistance2(data, e, x, z) >= limit) continue;
    const ax = data[e], az = data[e + 1], dx = data[e + 2], dz = data[e + 3], len2 = data[e + 4];
    let t = len2 === 0 ? 0 : ((x - ax) * dx + (z - az) * dz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const v = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
    if (v < d) {
      d = v;
      limit = v * v * (1 + 1e-12);
    }
  }
  return d;
}

// ---------- контур по строкам сетки ----------

/**
 * Где строка z пересекает контур: координаты x по возрастанию. Точка (x, z) внутри контура, если справа
 * от неё (x < пересечения) нечётное число пересечений, — то же правило и та же формула, что в pointInPolygon,
 * но рёбра перебираются один раз на строку, а не на каждую точку.
 */
export function rowCrossings(poly: Vec2[], z: number): number[] {
  const out: number[] = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const zi = poly[i][1];
    const zj = poly[j][1];
    if (zi > z === zj > z) continue;
    const xi = poly[i][0];
    out.push(((poly[j][0] - xi) * (z - zi)) / (zj - zi) + xi);
  }
  return out.sort((a, b) => a - b);
}

// ---------- зоны по клеткам ----------

/** Сторона клетки списка зон, м. */
const ZONE_BUCKET = 8;

/**
 * Для каждой клетки — зоны, которые могут её накрыть, от последней к первой (действует последняя по списку).
 * Число k ≥ 0 — границу зоны k надо проверить точно; ~k (отрицательное) — вся клетка внутри зоны k,
 * проверять нечего, и зоны под ней уже не важны.
 */
export interface ZoneGrid {
  nb: number;
  list: number[][];
}

export function zoneGrid(zones: Zone[], boxes: Box[], size: number): ZoneGrid {
  const nb = Math.floor(size / ZONE_BUCKET) + 1;
  const list: number[][] = Array.from({ length: nb * nb }, () => []);
  const closed = new Uint8Array(nb * nb);
  /** Последняя зона, чей контур задел клетку. */
  const touched = new Int32Array(nb * nb).fill(-1);
  const cl = (v: number) => bucketAt(v, nb);
  const pad = 1e-6; // запас на округление у самой границы клетки
  const reach = (ZONE_BUCKET / 2) * Math.SQRT2 + pad;
  for (let k = boxes.length - 1; k >= 0; k--) {
    const poly = zones[k].polygon;
    if (poly) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [x0, z0, x1, z1] = boxOf([poly[j], poly[i]], pad);
        for (let bz = cl(z0); bz <= cl(z1); bz++) {
          for (let bx = cl(x0); bx <= cl(x1); bx++) {
            // Длинное косое ребро задевает не все клетки своего прямоугольника. Крайние клетки карты помечаем
            // всегда: к ним относится и всё, что за краем.
            const inner = bx > 0 && bz > 0 && bx < nb - 1 && bz < nb - 1;
            if (inner && segmentDistance((bx + 0.5) * ZONE_BUCKET, (bz + 0.5) * ZONE_BUCKET, poly[j], poly[i]) > reach) continue;
            touched[bx + bz * nb] = k;
          }
        }
      }
    }
    const [x0, z0, x1, z1] = boxes[k];
    for (let bz = cl(z0); bz <= cl(z1); bz++) {
      // Внутри ли середины клеток этой строки — по пересечениям строки с контуром.
      const cross = poly ? rowCrossings(poly, (bz + 0.5) * ZONE_BUCKET) : [];
      let passed = 0;
      for (let bx = cl(x0); bx <= cl(x1); bx++) {
        const b = bx + bz * nb;
        while (passed < cross.length && cross[passed] <= (bx + 0.5) * ZONE_BUCKET) passed++;
        if (closed[b]) continue;
        if (!poly || touched[b] === k) {
          list[b].push(k);
        } else if ((cross.length - passed) % 2) {
          // Контур клетку не задел, а её середина внутри — значит, внутри вся клетка.
          list[b].push(~k);
          closed[b] = 1;
        }
      }
    }
  }
  return { nb, list };
}

/** Номер клетки по одной оси (за краем карты — крайняя клетка: туда же попали и зоны, выходящие за край). */
const bucketAt = (v: number, nb: number) => Math.min(nb - 1, Math.max(0, Math.floor(v / ZONE_BUCKET)));

/** Номер последней по списку зоны, в которой точка, или −1. */
export function topZone(g: ZoneGrid, zones: Zone[], boxes: Box[], x: number, z: number): number {
  const list = g.list[bucketAt(x, g.nb) + bucketAt(z, g.nb) * g.nb];
  for (let i = 0; i < list.length; i++) {
    const k = list[i];
    if (k < 0) return ~k;
    const b = boxes[k];
    if (x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3] && inZone([x, z], zones[k])) return k;
  }
  return -1;
}
