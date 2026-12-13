// Генератор рельефа: схема области (data/area.json) + параметры (data/terrain.json) → сетка высот,
// воды и поверхностей. Без зависимостей и без Node API: тот же код запустится в браузере.
//
// Порядок построения:
//   1. высота основы (base) по шуму;
//   2. зоны по порядку плавно перекрывают высоту (у плато у линии обрыва — отвесная стена);
//   3. горы по краю;
//   4. лёгкое сглаживание, тропы врезаются в склоны;
//   5. реки прорезают русла, вода в руслах и в зонах relief "water";
//   6. поверхности: зоны (с рваными краями) → крутые склоны в скалу → тропы → вода.

import type { Area, Relief, Vec2, Zone } from './area.ts';
import { inZone } from './area.ts';
import { fbm, ridged, valueNoise } from './noise.ts';

export interface NoiseLayer {
  scale: number;
  octaves: number;
  /** Только у mountains: гребни возводятся в эту целую степень (1–4) — хребты острее, долины между ними шире. */
  power?: number;
}

export interface TerrainParams {
  resolution: number;
  seed: number;
  maxHeight: number;
  noise: { gentle: NoiseLayer; hills: NoiseLayer; mountains: NoiseLayer; plateau: NoiseLayer; border: NoiseLayer; contrast: number };
  blend: Partial<Record<Relief, number>> & { default: number };
  cliff: { blend: number; edgeTolerance: number };
  roads: { maxSlope: number; shoulder: number };
  river: { bank: number; bankSlope: number; shallowDepth: number; shoreAbove: number };
  surfaces: { jitter: number; jitterScale: number; rockSlope: number; shore: string };
  walkableSlope: number;
  wadeDepth: number;
  /** Длина отрезка (м), на котором меряется уклон при ходьбе и в maxPathSlope. */
  slopeProbe: number;
  /** Скорость ходьбы героя, м/с: песочница и время маршрутов в отчёте. */
  walkSpeed: number;
  /** Прыжок: на какой уступ герой запрыгивает (м), ускорение падения (м/с²). */
  jump: { height: number; gravity: number };
  /** Лазание: метка, близость к объекту с ней (м), скорость лазания в Unity (м/с). */
  climb: { tag: string; reach: number; speed: number };
  walkCheck: {
    step: number;
    onRadius: number;
    maxTrapArea: number;
    /** Головоломка решена, если путь через проход не длиннее puzzleDetour × прямая. */
    puzzleDetour: number;
    /** Сколько секунд мира смотреть после решения (держится ли проход). */
    puzzleWatch: number;
    /** Сколько ударов оружием пробовать. */
    maxHits: number;
  };
  smoothPasses: number;
}

export interface Terrain {
  /** Сторона области в метрах. */
  size: number;
  /** Точек по стороне. */
  res: number;
  /** Шаг сетки в метрах. */
  cell: number;
  /** Высота земли, м. Индекс = ix + iz * res. */
  heights: Float32Array;
  /** Высота поверхности воды, м; NaN — воды нет. */
  water: Float32Array;
  /** Номер поверхности в area.surfaces. */
  surface: Uint8Array;
}

// ---------- мелкая математика ----------

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth01 = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Расстояние от точки до отрезка. */
function segmentDistance(x: number, z: number, [ax, az]: Vec2, [bx, bz]: Vec2): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : clamp01(((x - ax) * dx + (z - az) * dz) / len2);
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

/** Расстояние до ломаной (реки, тропы, обрыва). */
export function polylineDistance(x: number, z: number, pts: Vec2[]): number {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, segmentDistance(x, z, pts[i - 1], pts[i]));
  return d;
}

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
/** Прямоугольник вокруг зоны: снаружи него зона точно не действует (быстрый отсев на большой карте). */
export function zoneBox(zone: Zone, pad = 0): Box {
  if (zone.circle) {
    const [cx, cz] = zone.circle.center;
    const r = zone.circle.radius + pad;
    return [cx - r, cz - r, cx + r, cz + r];
  }
  return boxOf(zone.polygon ?? [], pad);
}
const inBox = (b: Box, x: number, z: number) => x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3];

/** Насколько глубоко точка внутри зоны, в метрах: > 0 внутри, < 0 снаружи. */
export function insideDistance(zone: Zone, x: number, z: number): number {
  if (zone.circle) return zone.circle.radius - Math.hypot(x - zone.circle.center[0], z - zone.circle.center[1]);
  const poly = zone.polygon!;
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, segmentDistance(x, z, poly[i], poly[(i + 1) % poly.length]));
  return inZone([x, z], zone) ? d : -d;
}

// ---------- высоты ----------

/** Свой номер шума для каждого типа рельефа, чтобы холмы и плато не повторяли друг друга. */
const RELIEF_SEED: Record<string, number> = { gentle: 1, hills: 2, plateau: 3, border: 4, jitterX: 5, jitterZ: 6, mountains: 7 };

function reliefHeight(relief: Relief, [lo, hi]: [number, number], x: number, z: number, p: TerrainParams): number {
  if (relief === 'flat' || relief === 'water' || relief === 'keep') return (lo + hi) / 2;
  if (relief === 'mountains') {
    // Гребни: 1 у линии хребта, вниз к долинам. Степень (целая, умножением — одинаково в TS и C#) прижимает
    // склоны к низу диапазона: хребты остаются острыми, а между ними — широкие долины, а не сплошное плато.
    const m = p.noise.mountains;
    const r = ridged(x / m.scale, z / m.scale, p.seed * 31 + RELIEF_SEED.mountains, m.octaves);
    let k = 1;
    for (let i = 0; i < (m.power ?? 1); i++) k *= r;
    return lo + (hi - lo) * k;
  }
  const layer = p.noise[relief];
  const n = fbm(x / layer.scale, z / layer.scale, p.seed * 31 + RELIEF_SEED[relief], layer.octaves);
  return lo + (hi - lo) * clamp01((n - 0.5) * p.noise.contrast + 0.5);
}

type Segment = [Vec2, Vec2];

/** Зона, подготовленная к расчёту: рёбра многоугольника разделены на пологие и обрывы. */
interface ZoneShape {
  zone: Zone;
  /** Снаружи этого прямоугольника вес зоны — ноль. */
  box: Box;
  blend: number;
  slopeEdges: Segment[];
  cliffEdges: Segment[];
  /** Рёбра, разложенные по клеткам: ищем только ближние (дальше blend вес всё равно 1). */
  slopeIndex: EdgeIndex;
  cliffIndex: EdgeIndex;
}

/**
 * Рёбра многоугольника по клеткам сетки со стороной cell ≥ радиуса поиска: чтобы найти все рёбра ближе
 * radius, хватает своей клетки и восьми соседних. У длинных рваных контуров (лес, озеро) так в десятки
 * раз меньше рёбер на точку, а ответ тот же: дальние рёбра дали бы вес 1, как и «рёбер рядом нет».
 */
interface EdgeIndex {
  cell: number;
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  buckets: Segment[][];
}

function edgeIndex(edges: Segment[], radius: number): EdgeIndex {
  const cell = Math.max(radius, 8);
  if (!edges.length) return { cell, x0: 0, z0: 0, nx: 0, nz: 0, buckets: [] };
  const [x0, z0, x1, z1] = boxOf(edges.flat());
  const nx = Math.floor((x1 - x0) / cell) + 1;
  const nz = Math.floor((z1 - z0) / cell) + 1;
  const buckets: Segment[][] = Array.from({ length: nx * nz }, () => []);
  for (const e of edges) {
    const [ex0, ez0, ex1, ez1] = boxOf(e);
    for (let iz = Math.floor((ez0 - z0) / cell); iz <= Math.floor((ez1 - z0) / cell); iz++) {
      for (let ix = Math.floor((ex0 - x0) / cell); ix <= Math.floor((ex1 - x0) / cell); ix++) buckets[ix + iz * nx].push(e);
    }
  }
  return { cell, x0, z0, nx, nz, buckets };
}

/** Расстояние до ближайшего ребра, если оно ближе index.cell; иначе Infinity. */
function nearEdgeDistance(index: EdgeIndex, x: number, z: number): number {
  let d = Infinity;
  if (!index.nx) return d;
  const cx = Math.floor((x - index.x0) / index.cell);
  const cz = Math.floor((z - index.z0) / index.cell);
  for (let iz = Math.max(0, cz - 1); iz <= Math.min(index.nz - 1, cz + 1); iz++) {
    for (let ix = Math.max(0, cx - 1); ix <= Math.min(index.nx - 1, cx + 1); ix++) {
      for (const [a, b] of index.buckets[ix + iz * index.nx]) d = Math.min(d, segmentDistance(x, z, a, b));
    }
  }
  return d;
}

/**
 * Ребро плато — обрыв, если оба его конца лежат на линии обрыва из area.cliffs (с допуском).
 * Ребро по краю карты (оба конца на одной стороне квадрата) — не край зоны: горы доходят до полосы border
 * в полную силу, без канавы-перехода вдоль края. Остальные рёбра — пологий склон шириной blend[relief].
 */
function prepareZone(zone: Zone, area: Area, p: TerrainParams): ZoneShape {
  const blend = zone.blend ?? p.blend[zone.relief] ?? p.blend.default;
  const slopeEdges: Segment[] = [];
  const cliffEdges: Segment[] = [];
  const poly = zone.polygon ?? [];
  const nearCliff = (pt: Vec2) => area.cliffs.some((c) => polylineDistance(pt[0], pt[1], c.points) <= p.cliff.edgeTolerance);
  const size = area.size;
  const onMapEdge = ([a, b]: Segment) =>
    (a[0] === 0 && b[0] === 0) || (a[1] === 0 && b[1] === 0) || (a[0] === size && b[0] === size) || (a[1] === size && b[1] === size);
  for (let i = 0; i < poly.length; i++) {
    const edge: Segment = [poly[i], poly[(i + 1) % poly.length]];
    if (onMapEdge(edge)) continue;
    if (zone.relief === 'plateau' && nearCliff(edge[0]) && nearCliff(edge[1])) cliffEdges.push(edge);
    else slopeEdges.push(edge);
  }
  return { zone, box: zoneBox(zone), blend, slopeEdges, cliffEdges, slopeIndex: edgeIndex(slopeEdges, blend), cliffIndex: edgeIndex(cliffEdges, p.cliff.blend) };
}

/** Насколько точка «внутри» зоны: 0 — снаружи или на краю, 1 — полностью во власти зоны. */
function zoneWeight(s: ZoneShape, x: number, z: number, p: TerrainParams): number {
  const { zone } = s;
  if (!inBox(s.box, x, z)) return 0;
  if (zone.circle) {
    const inside = zone.circle.radius - Math.hypot(x - zone.circle.center[0], z - zone.circle.center[1]);
    return inside <= 0 ? 0 : smooth01(inside / s.blend);
  }
  if (!inZone([x, z], zone)) return 0;
  let w = smooth01(nearEdgeDistance(s.slopeIndex, x, z) / s.blend);
  if (s.cliffEdges.length) w = Math.min(w, smooth01(nearEdgeDistance(s.cliffIndex, x, z) / p.cliff.blend));
  return w;
}

/** Расстояние до края карты. */
const edgeDistance = (x: number, z: number, size: number) => Math.min(x, z, size - x, size - z);

function borderWeight(area: Area, x: number, z: number): number {
  const w = area.border.width;
  return smooth01((w - edgeDistance(x, z, area.size)) / w);
}

function smooth(h: Float32Array, res: number) {
  const src = h.slice();
  for (let iz = 1; iz < res - 1; iz++) {
    for (let ix = 1; ix < res - 1; ix++) {
      let s = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) s += src[ix + dx + (iz + dz) * res];
      h[ix + iz * res] = s / 9;
    }
  }
}

/** Билинейная высота прямо из массива (во время генерации, когда Terrain ещё не собран). */
function sampleGrid(h: Float32Array, res: number, cell: number, x: number, z: number): number {
  const fx = Math.min(res - 1.000001, Math.max(0, x / cell));
  const fz = Math.min(res - 1.000001, Math.max(0, z / cell));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const ax = fx - ix;
  const az = fz - iz;
  const at = (dx: number, dz: number) => h[ix + dx + (iz + dz) * res];
  return lerp(lerp(at(0, 0), at(1, 0), ax), lerp(at(0, 1), at(1, 1), ax), az);
}

/**
 * Врезает тропу в рельеф. Высота вдоль тропы — рельеф, сглаженный так, чтобы уклон
 * нигде не превышал maxSlope (проход вперёд и назад с ограничением шага). Полотно тропы
 * ровно по этому профилю, по бокам — откос к исходному рельефу.
 */
function gradeRoad(h: Float32Array, res: number, cell: number, road: { width: number; points: Vec2[] }, p: TerrainParams) {
  // Профиль: точки через ~1 м с накопленной длиной.
  const samples: { x: number; z: number; s: number }[] = [];
  let s = 0;
  for (let k = 1; k < road.points.length; k++) {
    const [ax, az] = road.points[k - 1];
    const [bx, bz] = road.points[k];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len));
    for (let j = k === 1 ? 0 : 1; j <= steps; j++) {
      samples.push({ x: ax + ((bx - ax) * j) / steps, z: az + ((bz - az) * j) / steps, s: s + (len * j) / steps });
    }
    s += len;
  }
  const prof = samples.map((q) => sampleGrid(h, res, cell, q.x, q.z));
  const grade = Math.tan((p.roads.maxSlope * Math.PI) / 180);
  for (let k = 1; k < prof.length; k++) {
    const ds = samples[k].s - samples[k - 1].s;
    prof[k] = Math.min(Math.max(prof[k], prof[k - 1] - grade * ds), prof[k - 1] + grade * ds);
  }
  for (let k = prof.length - 2; k >= 0; k--) {
    const ds = samples[k + 1].s - samples[k].s;
    prof[k] = Math.min(Math.max(prof[k], prof[k + 1] - grade * ds), prof[k + 1] + grade * ds);
  }

  // Клетки рядом с тропой: высота ближайшей точки профиля, к краю откоса — обратно к рельефу.
  // Каждая точка профиля «штампует» клетки в квадрате reach вокруг себя и запоминает, ближе ли она
  // прежней лучшей (при равенстве — более ранняя, как при переборе всех точек). Так работа растёт
  // с длиной тропы, а не с площадью её прямоугольника — на большой карте это в сотни раз быстрее.
  const half = road.width / 2;
  const reach = half + p.roads.shoulder;
  const best = new Map<number, { d2: number; k: number }>();
  for (let k = 0; k < samples.length; k++) {
    const q = samples[k];
    const ix0 = Math.max(0, Math.floor((q.x - reach) / cell));
    const ix1 = Math.min(res - 1, Math.ceil((q.x + reach) / cell));
    const iz0 = Math.max(0, Math.floor((q.z - reach) / cell));
    const iz1 = Math.min(res - 1, Math.ceil((q.z + reach) / cell));
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const d2 = (q.x - ix * cell) ** 2 + (q.z - iz * cell) ** 2;
        if (d2 >= reach * reach) continue;
        const i = ix + iz * res;
        const b = best.get(i);
        if (!b) best.set(i, { d2, k });
        else if (d2 < b.d2) {
          b.d2 = d2;
          b.k = k;
        }
      }
    }
  }
  for (const [i, { d2, k }] of best) {
    const d = Math.sqrt(d2);
    if (d >= reach) continue;
    h[i] = lerp(prof[k], h[i], smooth01((d - half) / p.roads.shoulder));
  }
}

// ---------- генерация ----------

/**
 * Расстояние (м) от каждой клетки до ближайшей клетки набора `from` и уровень воды той клетки.
 * Два прохода «фаской» по сетке (соседи по стороне и по диагонали) — быстро и достаточно точно.
 */
function distanceTo(from: (i: number) => boolean, level: Float32Array, res: number, cell: number) {
  const n = res * res;
  const dist = new Float32Array(n);
  const lvl = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    dist[i] = from(i) ? 0 : Infinity;
    lvl[i] = level[i];
  }
  const diag = cell * Math.SQRT2;
  const relax = (i: number, jx: number, jz: number, w: number) => {
    if (jx < 0 || jz < 0 || jx >= res || jz >= res) return;
    const j = jx + jz * res;
    if (dist[j] + w < dist[i]) {
      dist[i] = dist[j] + w;
      lvl[i] = lvl[j];
    }
  };
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const i = ix + iz * res;
      relax(i, ix - 1, iz, cell);
      relax(i, ix - 1, iz - 1, diag);
      relax(i, ix, iz - 1, cell);
      relax(i, ix + 1, iz - 1, diag);
    }
  }
  for (let iz = res - 1; iz >= 0; iz--) {
    for (let ix = res - 1; ix >= 0; ix--) {
      const i = ix + iz * res;
      relax(i, ix + 1, iz, cell);
      relax(i, ix + 1, iz + 1, diag);
      relax(i, ix, iz + 1, cell);
      relax(i, ix - 1, iz + 1, diag);
    }
  }
  return { dist, lvl };
}

/**
 * Берега любой воды (реки, заводь, чаша водопада) не круче river.bankSlope: сушу у кромки срезаем
 * по этому склону, дно у кромки поднимаем до пологого. Иначе герой спустится к воде и не выберется.
 * У обрывов не трогаем — там стена нужна (водопад падает с обрыва в чашу).
 */
function limitShores(
  area: Area,
  heights: Float32Array,
  water: Float32Array,
  res: number,
  cell: number,
  p: TerrainParams,
  coord: (i: number) => Vec2,
  deck: Uint8Array,
) {
  const tan = Math.tan((p.river.bankSlope * Math.PI) / 180);
  const wet = (i: number) => !Number.isNaN(water[i]) && water[i] > heights[i];
  const out = distanceTo(wet, water, res, cell); // от суши до воды
  const inside = distanceTo((i) => !wet(i), water, res, cell); // от воды до суши
  const cliffGap = p.cliff.edgeTolerance + 6;
  const nearCliff = (i: number) => {
    const [x, z] = coord(i);
    return area.cliffs.some((c) => polylineDistance(x, z, c.points) < cliffGap);
  };
  // Кромка воды лежит посередине между последним сухим и первым мокрым узлом — расстояния считаем от неё.
  const edge = cell / 2;
  for (let i = 0; i < res * res; i++) {
    if (deck[i]) continue; // настил моста — не берег
    if (wet(i)) {
      const floor = water[i] - (inside.dist[i] - edge) * tan;
      if (heights[i] < floor && !nearCliff(i)) heights[i] = floor;
    } else if (out.dist[i] < p.river.bank) {
      const ceil = out.lvl[i] + (out.dist[i] - edge) * tan;
      if (heights[i] > ceil && !nearCliff(i)) heights[i] = ceil;
    }
  }
}

/**
 * Клетки под настилами мостов: полоса дороги с road.bridge шириной width/2 + 1 м — там, где она идёт над руслом
 * (ближе половины ширины реки + bank). Остальная дорога — как обычно.
 */
function bridgeDecks(area: Area, res: number, cell: number, bank: number): Uint8Array {
  const deck = new Uint8Array(res * res);
  const bridges = area.roads.filter((r) => r.bridge);
  if (!bridges.length) return deck;
  for (const road of bridges) {
    const half = road.width / 2 + 1;
    const [bx0, bz0, bx1, bz1] = boxOf(road.points, half);
    for (let iz = Math.max(0, Math.floor(bz0 / cell)); iz <= Math.min(res - 1, Math.ceil(bz1 / cell)); iz++) {
      for (let ix = Math.max(0, Math.floor(bx0 / cell)); ix <= Math.min(res - 1, Math.ceil(bx1 / cell)); ix++) {
        const x = ix * cell;
        const z = iz * cell;
        if (polylineDistance(x, z, road.points) >= half) continue;
        if (area.rivers.some((r) => polylineDistance(x, z, r.points) < r.width / 2 + bank)) deck[ix + iz * res] = 1;
      }
    }
  }
  return deck;
}

/** Зоны, разложенные по клеткам ZONE_BUCKET м (номера по убыванию): точке нужны только зоны её клетки. */
const ZONE_BUCKET = 64;
interface ZoneGrid { nb: number; list: number[][] }
function zoneBuckets(boxes: Box[], size: number): ZoneGrid {
  const nb = Math.floor(size / ZONE_BUCKET) + 1;
  const list: number[][] = Array.from({ length: nb * nb }, () => []);
  const cl = (v: number) => Math.min(nb - 1, Math.max(0, Math.floor(v / ZONE_BUCKET)));
  for (let k = boxes.length - 1; k >= 0; k--) {
    const [x0, z0, x1, z1] = boxes[k];
    for (let bz = cl(z0); bz <= cl(z1); bz++) for (let bx = cl(x0); bx <= cl(x1); bx++) list[bx + bz * nb].push(k);
  }
  return { nb, list };
}
/** Клетка точки (за краем карты — крайняя клетка: туда же попали и зоны, чей прямоугольник выходит за край). */
function bucketOf(g: ZoneGrid, x: number, z: number): number {
  const bx = Math.min(g.nb - 1, Math.max(0, Math.floor(x / ZONE_BUCKET)));
  const bz = Math.min(g.nb - 1, Math.max(0, Math.floor(z / ZONE_BUCKET)));
  return bx + bz * g.nb;
}

/**
 * Номер последней по списку тропы, под которой узел сетки (ближе width/2 к её ломаной), или −1.
 * Тропу «штампуем» по отрезкам: проверяем только узлы рядом с каждым отрезком, а не весь её прямоугольник.
 */
function roadIndexGrid(area: Area, res: number, cell: number): Int32Array {
  const at = new Int32Array(res * res).fill(-1);
  for (let k = 0; k < area.roads.length; k++) {
    const { points, width } = area.roads[k];
    const half = width / 2;
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1];
      const b = points[j];
      const ix0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - half) / cell));
      const ix1 = Math.min(res - 1, Math.ceil((Math.max(a[0], b[0]) + half) / cell));
      const iz0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - half) / cell));
      const iz1 = Math.min(res - 1, Math.ceil((Math.max(a[1], b[1]) + half) / cell));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          if (segmentDistance(ix * cell, iz * cell, a, b) < half) at[ix + iz * res] = k;
        }
      }
    }
  }
  return at;
}

export function generateTerrain(area: Area, p: TerrainParams): Terrain {
  const res = p.resolution;
  const size = area.size;
  const cell = size / (res - 1);
  const n = res * res;
  const heights = new Float32Array(n);
  const water = new Float32Array(n).fill(NaN);
  const surface = new Uint8Array(n);
  const coord = (i: number): Vec2 => [(i % res) * cell, Math.floor(i / res) * cell];

  // 1–3. Основа, зоны, горы по краю.
  const [blo, bhi] = area.border.height;
  const shapes = area.zones.filter((z) => z.relief !== 'keep' && z.height).map((z) => prepareZone(z, area, p));
  for (let i = 0; i < n; i++) {
    const [x, z] = coord(i);
    let h = reliefHeight(area.base.relief, area.base.height, x, z, p);
    for (const s of shapes) {
      const a = zoneWeight(s, x, z, p);
      if (a > 0) h = lerp(h, reliefHeight(s.zone.relief, s.zone.height!, x, z, p), a);
    }
    const tb = borderWeight(area, x, z);
    if (tb > 0) {
      const r = ridged(x / p.noise.border.scale, z / p.noise.border.scale, p.seed * 31 + RELIEF_SEED.border, p.noise.border.octaves);
      h = lerp(h, blo + (bhi - blo) * r, tb);
    }
    heights[i] = h;
  }

  // 4. Сглаживание лесенки от сетки.
  for (let k = 0; k < p.smoothPasses; k++) smooth(heights, res);

  // 4б. Тропы врезаются в склоны (до рек: русло потом прорежет дорогу у моста).
  for (const road of area.roads) gradeRoad(heights, res, cell, road, p);

  // 5. Русла рек и вода. Под мостами (road.bridge) русло не режется: настил остаётся на высоте дороги.
  const deck = bridgeDecks(area, res, cell, p.river.bank + 2);
  const bankTan = Math.tan((p.river.bankSlope * Math.PI) / 180);
  for (const river of area.rivers) {
    const level = river.waterLevel ?? area.waterLevel;
    const half = river.width / 2;
    const reach = half + p.river.bank;
    // Только клетки в прямоугольнике русла с берегами — остальным река ничего не делает.
    const [bx0, bz0, bx1, bz1] = boxOf(river.points, reach);
    const ix0 = Math.max(0, Math.floor(bx0 / cell));
    const ix1 = Math.min(res - 1, Math.ceil(bx1 / cell));
    const iz0 = Math.max(0, Math.floor(bz0 / cell));
    const iz1 = Math.min(res - 1, Math.ceil(bz1 / cell));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const i = ix + iz * res;
      if (deck[i]) continue;
      const [x, z] = coord(i);
      const d = polylineDistance(x, z, river.points);
      if (d >= reach) continue;
      const shallow = (river.shallows ?? []).some((s) => Math.hypot(x - s[0], z - s[1]) < river.width);
      const depth = shallow ? p.river.shallowDepth : river.depth;
      let target: number;
      if (d < half) {
        // Дно: самое глубокое посередине, у кромки — чуть ниже воды и почти ровно (S-кривая), чтобы
        // из мелкой полосы у берега можно было выйти на сушу.
        const k = smooth01(1 - d / half);
        target = level - p.river.shoreAbove - (depth - p.river.shoreAbove) * k;
        water[i] = Number.isNaN(water[i]) ? level : Math.max(water[i], level);
      } else {
        // Берег: не круче bankSlope от кромки воды. Срезаем только то, что выше этого склона,
        // поэтому низкий луг у реки не трогаем, а крутые места становятся проходимыми.
        target = level + p.river.shoreAbove + (d - half) * bankTan;
      }
      heights[i] = Math.min(heights[i], target);
    }
  }
  for (const zone of area.zones) {
    if (zone.relief !== 'water') continue;
    const [bx0, bz0, bx1, bz1] = zoneBox(zone);
    for (let iz = Math.max(0, Math.floor(bz0 / cell)); iz <= Math.min(res - 1, Math.ceil(bz1 / cell)); iz++) {
      for (let ix = Math.max(0, Math.floor(bx0 / cell)); ix <= Math.min(res - 1, Math.ceil(bx1 / cell)); ix++) {
        const i = ix + iz * res;
        const [x, z] = coord(i);
        if (heights[i] < area.waterLevel && insideDistance(zone, x, z) > 0) water[i] = area.waterLevel;
      }
    }
  }
  limitShores(area, heights, water, res, cell, p, coord, deck);
  // Вода не может стоять ниже дна.
  for (let i = 0; i < n; i++) if (!Number.isNaN(water[i]) && water[i] <= heights[i]) water[i] = NaN;

  // 6. Поверхности.
  const ids = new Map(area.surfaces.map((s, k) => [s.id, k]));
  const rock = ids.get(area.border.surface)!;
  const earth = ids.get('earth');
  const waterSurf = ids.get('water');
  const js = p.surfaces.jitterScale;
  const t: Terrain = { size, res, cell, heights, water, surface };
  const zoneBoxes = area.zones.map((zone) => zoneBox(zone));
  const zoneGrid = zoneBuckets(zoneBoxes, size);
  const roadSurface = area.roads.map((road) => (road.surface !== undefined ? ids.get(road.surface) : undefined) ?? earth!);
  const roadAt = roadIndexGrid(area, res, cell);
  for (let i = 0; i < n; i++) {
    const [x, z] = coord(i);
    // Рваные края зон: проверяем зону в слегка сдвинутой точке.
    const jx = x + (valueNoise(x / js, z / js, p.seed * 31 + RELIEF_SEED.jitterX) - 0.5) * 2 * p.surfaces.jitter;
    const jz = z + (valueNoise(x / js, z / js, p.seed * 31 + RELIEF_SEED.jitterZ) - 0.5) * 2 * p.surfaces.jitter;
    let s = ids.get(area.base.surface)!;
    let top: Zone | null = null;
    // Действует последняя по списку зона, в которой точка: перебираем зоны её клетки с конца до первой.
    for (const k of zoneGrid.list[bucketOf(zoneGrid, jx, jz)]) {
      const zone = area.zones[k];
      if (inBox(zoneBoxes[k], jx, jz) && inZone([jx, jz], zone)) {
        s = ids.get(zone.surface)!;
        top = zone;
        break;
      }
    }
    if (top?.relief !== 'keep' && (slopeAtIndex(t, i) > p.surfaces.rockSlope || borderWeight(area, x, z) > 0.5)) s = rock;
    if (earth !== undefined && roadAt[i] >= 0) s = roadSurface[roadAt[i]];
    if (waterSurf !== undefined) {
      if (!Number.isNaN(water[i])) s = waterSurf;
      else if (s === waterSurf) s = ids.get(p.surfaces.shore) ?? ids.get(area.base.surface)!; // зона «вода», а здесь сухо — берег
    }
    surface[i] = s;
  }
  return t;
}

// ---------- запросы к готовому рельефу ----------

function slopeAtIndex(t: Terrain, i: number): number {
  const { res, heights, cell } = t;
  const ix = i % res;
  const iz = Math.floor(i / res);
  const x0 = heights[Math.max(ix - 1, 0) + iz * res];
  const x1 = heights[Math.min(ix + 1, res - 1) + iz * res];
  const z0 = heights[ix + Math.max(iz - 1, 0) * res];
  const z1 = heights[ix + Math.min(iz + 1, res - 1) * res];
  const gx = (x1 - x0) / (2 * cell);
  const gz = (z1 - z0) / (2 * cell);
  return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
}

const toIndex = (t: Terrain, x: number, z: number) => {
  const ix = Math.min(t.res - 1, Math.max(0, Math.round(x / t.cell)));
  const iz = Math.min(t.res - 1, Math.max(0, Math.round(z / t.cell)));
  return ix + iz * t.res;
};

/** Высота земли в любой точке (билинейно между узлами сетки). */
export function heightAt(t: Terrain, x: number, z: number): number {
  const fx = Math.min(t.res - 1.000001, Math.max(0, x / t.cell));
  const fz = Math.min(t.res - 1.000001, Math.max(0, z / t.cell));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const ax = fx - ix;
  const az = fz - iz;
  // Без вспомогательных функций: heightAt зовут тысячи раз за кадр (ходьба, луч клика, снаряды).
  const i = ix + iz * t.res;
  const h = t.heights;
  return lerp(lerp(h[i], h[i + 1], ax), lerp(h[i + t.res], h[i + t.res + 1], ax), az);
}

/** Крутизна склона в градусах в ближайшем узле. */
export function slopeAt(t: Terrain, x: number, z: number): number {
  return slopeAtIndex(t, toIndex(t, x, z));
}

/** Уровень воды в точке или null, если там суша. */
export function waterAt(t: Terrain, x: number, z: number): number | null {
  const w = t.water[toIndex(t, x, z)];
  return Number.isNaN(w) ? null : w;
}

/** Номер поверхности (индекс в area.surfaces) в точке. */
export function surfaceAt(t: Terrain, x: number, z: number): number {
  return t.surface[toIndex(t, x, z)];
}

/** Метки земли в точке — по ним работают реакции заклинаний с миром. */
export function tagsAt(t: Terrain, area: Area, x: number, z: number): string[] {
  return area.surfaces[surfaceAt(t, x, z)].tags;
}

/**
 * Самый крутой подъём вдоль ломаной (в градусах), шагом step метров.
 * Участки, где под ногами вода, пропускаются: там мост или брод.
 */
export function maxPathSlope(t: Terrain, points: Vec2[], step = 1): { slope: number; at: Vec2 } {
  let worst = { slope: 0, at: points[0] };
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1];
    const [bx, bz] = points[k];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / step));
    for (let s = 0; s < steps; s++) {
      const x0 = ax + ((bx - ax) * s) / steps;
      const z0 = az + ((bz - az) * s) / steps;
      const x1 = ax + ((bx - ax) * (s + 1)) / steps;
      const z1 = az + ((bz - az) * (s + 1)) / steps;
      if (waterAt(t, x0, z0) !== null || waterAt(t, x1, z1) !== null) continue;
      const rise = Math.abs(heightAt(t, x1, z1) - heightAt(t, x0, z0));
      const slope = (Math.atan(rise / (len / steps)) * 180) / Math.PI;
      if (slope > worst.slope) worst = { slope, at: [x0, z0] };
    }
  }
  return worst;
}
