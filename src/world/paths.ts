// Натуральные тропинки: утоптанная земля по дорогам из area.json (у которых нет своей поверхности —
// мостовой). Сетка рельефа — 2 м, и тропа шириной 2 м на ней — «ступеньки» из клеток. Поэтому тропа
// рисуется отдельно: гладкая кривая через точки дороги, неровные края (ширина гуляет по шуму), колеи на
// широких трактах, край плавно уходит в траву. Земля под тропой красится цветом соседней поверхности.
// Числа — data/paths.json. Общее для песочницы (web/valley-paths.js) и Unity (tools/terrain.ts →
// build/terrain/paths.json → TerrainBuilder красит слой «тропа» в карте поверхностей).

import type { Area, Vec2 } from './area.ts';
import type { Terrain } from './terrain.ts';
import { hash, valueNoise } from './noise.ts';

export interface PathParams {
  /** Шаг по длине тропы, м. */
  step: number;
  /** Насколько лента выше земли, м (чтобы не мерцала). */
  lift: number;
  /** Ширина мягкого края (м) с каждой стороны: тропа в нём переходит в траву. */
  edge: number;
  /** Неровность края: доля ширины и длина волны шума, м. */
  wobble: { amp: number; scale: number };
  /** Поверхности дорог, по которым идёт натуральная тропа (без поля surface — это earth). */
  surfaces: string[];
  /** Колеи: только на дорогах не уже minWidth; offset — доля полуширины от середины, width — ширина колеи, м. */
  ruts: { minWidth: number; offset: number; width: number; wander: number };
  colors: { center: string; worn: string; rut: string; edge: string };
  /** Камешки по краю тропы: в среднем один на every метров с каждой стороны. */
  pebbles: { every: number; onRoad: number };
  /** Узлы рельефа под тропой (ближе width/2 + reach м) красятся в цвет соседней поверхности. */
  underReach: number;
}

/** Точка середины тропы: место, направление (единичный вектор вдоль), полуширина левого и правого края. */
export interface PathSample {
  x: number;
  z: number;
  dx: number;
  dz: number;
  left: number;
  right: number;
  /** Пройдено от начала тропы, м. */
  along: number;
}

export interface NaturalPath {
  road: string;
  width: number;
  /** Колеи есть (широкая дорога, тракт). */
  ruts: boolean;
  samples: PathSample[];
}

/** Дороги с натуральной тропой: без своей поверхности или с поверхностью из params.surfaces. */
export function naturalRoads(area: Area, params: PathParams) {
  return area.roads.filter((r) => params.surfaces.includes(r.surface ?? 'earth'));
}

/**
 * Кривая Катмулла — Рома через точки (центростремительная: без петель и острых углов, когда соседние
 * отрезки дороги разной длины), пересчитанная с шагом step (м).
 */
export function smoothLine(points: Vec2[], step: number): Vec2[] {
  if (points.length < 2) return points.slice();
  const dense: Vec2[] = [];
  const P = (k: number): Vec2 => {
    if (k < 0) return [2 * points[0][0] - points[1][0], 2 * points[0][1] - points[1][1]];
    const n = points.length - 1;
    if (k > n) return [2 * points[n][0] - points[n - 1][0], 2 * points[n][1] - points[n - 1][1]];
    return points[k];
  };
  const knot = (a: Vec2, b: Vec2) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  for (let k = 0; k < points.length - 1; k++) {
    const p0 = P(k - 1), p1 = P(k), p2 = P(k + 1), p3 = P(k + 2);
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(1, Math.ceil(len / (step * 0.5)));
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
    // Схема Барри — Голдмана с узлами по корню длины отрезка.
    const mix = (a: Vec2, b: Vec2, ta: number, tb: number, t: number): Vec2 => {
      const u = (t - ta) / (tb - ta);
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    };
    for (let s = 0; s < n; s++) {
      const t = t1 + ((t2 - t1) * s) / n;
      const a1 = mix(p0, p1, 0, t1, t), a2 = mix(p1, p2, t1, t2, t), a3 = mix(p2, p3, t2, t3, t);
      const b1 = mix(a1, a2, 0, t2, t), b2 = mix(a2, a3, t1, t3, t);
      dense.push(mix(b1, b2, t1, t2, t));
    }
  }
  dense.push(points[points.length - 1]);
  // Равный шаг по длине.
  const out: Vec2[] = [dense[0]];
  let carry = 0;
  for (let k = 1; k < dense.length; k++) {
    const a = dense[k - 1], b = dense[k];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let pos = step - carry;
    while (pos <= seg) {
      const t = pos / seg;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      pos += step;
    }
    carry = seg - (pos - step);
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
  return out;
}

/** Тропы с неровными краями: по одной на дорогу. seed — общий сид мира (props.json → seed). */
export function naturalPaths(area: Area, params: PathParams, seed: number): NaturalPath[] {
  return naturalRoads(area, params).map((road, k) => {
    const line = smoothLine(road.points, params.step);
    const half = road.width / 2;
    let along = 0;
    const samples = line.map((p, i): PathSample => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (i > 0) along += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]);
      // Края гуляют независимо: шум вдоль тропы, свой у каждой стороны.
      const w = (side: number) => 1 + (valueNoise(along / params.wobble.scale, side * 7.3 + k * 3.1, seed + 811) - 0.5) * 2 * params.wobble.amp;
      // У концов тропа сужается — не обрывается ровным краем.
      const total = (line.length - 1) * params.step;
      const end = Math.min(1, Math.min(along, total - along) / Math.max(1, road.width) + 0.35);
      return { x: p[0], z: p[1], dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l, left: half * w(0) * end, right: half * w(1) * end, along };
    });
    return { road: road.id, width: road.width, ruts: road.width >= params.ruts.minWidth, samples };
  });
}

/**
 * Земля под тропами. surface — поверхность для цвета: узлы на натуральной дороге (и чуть шире — underReach)
 * получают поверхность ближайшего узла, что не на дороге (копия t.surface; сама сетка поверхностей — магия,
 * шаги, Unity — не меняется). onPath — 1 у узлов на самой тропе (ближе полуширины): там не растёт трава.
 */
export function pathGround(area: Area, t: Terrain, params: PathParams): { surface: Uint8Array; onPath: Uint8Array } {
  const { res, cell } = t;
  const out = Uint8Array.from(t.surface);
  const earth = area.surfaces.findIndex((s) => s.id === 'earth');
  const road = new Uint8Array(res * res);
  const onPath = new Uint8Array(res * res);
  const roads = naturalRoads(area, params);
  for (const r of roads) {
    const reach = r.width / 2 + params.underReach;
    for (const p of smoothLine(r.points, cell * 0.5)) {
      const ix0 = Math.max(0, Math.floor((p[0] - reach) / cell)), ix1 = Math.min(res - 1, Math.ceil((p[0] + reach) / cell));
      const iz0 = Math.max(0, Math.floor((p[1] - reach) / cell)), iz1 = Math.min(res - 1, Math.ceil((p[1] + reach) / cell));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const d = Math.hypot(ix * cell - p[0], iz * cell - p[1]);
          if (d < reach) road[ix + iz * res] = 1;
          if (d < r.width / 2 + 0.3) onPath[ix + iz * res] = 1;
        }
      }
    }
  }
  // Красим только узлы «земля» (цвет дороги): воду, мостовую и камень под тропой не трогаем.
  // Мостовая рядом (город) — не образец: из-под мягкого края тропы должна быть видна трава, а не булыжник.
  const paved = new Set(area.roads.filter((r) => r.surface && !params.surfaces.includes(r.surface)).map((r) => area.surfaces.findIndex((s) => s.id === r.surface)));
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const i = ix + iz * res;
      if (!road[i] || t.surface[i] !== earth) continue;
      // Ближайший узел не на дороге и не «земля» — по кольцам до 6 клеток.
      let found = -1;
      for (let ring = 1; ring <= 6 && found < 0; ring++) {
        for (let dz = -ring; dz <= ring && found < 0; dz++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
            const jx = ix + dx, jz = iz + dz;
            if (jx < 0 || jz < 0 || jx >= res || jz >= res) continue;
            const j = jx + jz * res;
            // Ближайшее место вне дорог. «Земля» тоже годится: это двор или площадь, а не сама дорога.
            if (!road[j] && !paved.has(t.surface[j])) {
              found = t.surface[j];
              break;
            }
          }
        }
      }
      if (found >= 0) out[i] = found;
    }
  }
  return { surface: out, onPath };
}

/** Есть ли в месте трава, 0..1 (плавно между узлами): по поверхности для цвета (pathGround). Вода не считается помехой. */
export function grassyGround(area: Area, t: Terrain, surface: Uint8Array): (x: number, z: number) => number {
  const bare = new Set(area.surfaces.flatMap((s, i) => (['earth', 'cobble', 'ruins', 'rock', 'sand', 'ore', 'crystal', 'tar'].includes(s.id) ? [i] : [])));
  const at = (ix: number, iz: number) => (bare.has(surface[Math.min(t.res - 1, Math.max(0, ix)) + Math.min(t.res - 1, Math.max(0, iz)) * t.res]) ? 0 : 1);
  return (x, z) => {
    const u = x / t.cell, v = z / t.cell, ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz;
    return (at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx) * (1 - fz) + (at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx) * fz;
  };
}

/** Камешки по краям троп: место и поворот, детерминированно. */
export function pathPebbles(paths: NaturalPath[], params: PathParams, seed: number): { x: number; z: number; rot: number; scale: number }[] {
  const out: { x: number; z: number; rot: number; scale: number }[] = [];
  paths.forEach((path, k) => {
    for (let i = 0; i < path.samples.length; i++) {
      const s = path.samples[i];
      for (const side of [-1, 1]) {
        if (hash(i, k * 2 + (side > 0 ? 1 : 0), seed + 823) > params.step / params.pebbles.every) continue;
        const half = side < 0 ? s.left : s.right;
        // На дороге — между колеёй и краем, мельче (крупные с дороги убрали), остальные — у самого края.
        const onRoad = hash(i, k * 2 + (side > 0 ? 1 : 0), seed + 859) < params.pebbles.onRoad;
        const off = onRoad ? half * (0.62 + hash(i, k, seed + 829) * 0.25) : half + (hash(i, k, seed + 829) - 0.3) * params.edge * 0.8;
        // Нормаль к тропе (влево — side −1): (−dz, dx).
        out.push({ x: s.x - s.dz * off * side, z: s.z + s.dx * off * side, rot: hash(i, k, seed + 839) * Math.PI * 2, scale: (0.7 + hash(k, i, seed + 853) * 0.6) * (onRoad ? 0.5 : 1) });
      }
    }
  });
  return out;
}

/** Пучок травы у дороги: место, поворот, размер; dry — сухая трава. */
export interface PathTuft { x: number; z: number; rot: number; scale: number; dry: boolean }

/**
 * Живая трава на клочьях, что заходят на дорогу, и между колеями: ровно там, где трава нарисована на земле
 * (grass — маска ground-shade.ts, больше нуля — трава). near(x, z, r) — рядом ли место (песочница и снимки берут только
 * округу камеры). Детерминированно: место пучка зависит только от дороги и номера сэмпла.
 */
export function pathTufts(
  paths: NaturalPath[],
  params: PathParams,
  tufts: { perM2: number; reach: number; edge: [number, number]; middle: [number, number] },
  seed: number,
  grass: (x: number, z: number, e: number, q: number) => number,
  near: (x: number, z: number, r: number) => boolean = () => true,
  turfAt: (x: number, z: number) => number = () => 1,
): PathTuft[] {
  const out: PathTuft[] = [];
  for (const some of pathTuftSteps(paths, params, tufts, seed, grass, near, turfAt)) out.push(...some);
  return out;
}

/** То же по сэмплам дороги: после каждого можно прерваться (песочница собирает траву понемногу за кадр). */
export function* pathTuftSteps(
  paths: NaturalPath[],
  params: PathParams,
  tufts: { perM2: number; reach: number; edge: [number, number]; middle: [number, number] },
  seed: number,
  grass: (x: number, z: number, e: number, q: number) => number,
  near: (x: number, z: number, r: number) => boolean = () => true,
  turfAt: (x: number, z: number) => number = () => 1,
): Generator<PathTuft[]> {
  for (const [k, path] of paths.entries()) {
    for (const [i, s] of path.samples.entries()) {
      const L = s.left + tufts.reach, R = s.right + tufts.reach;
      if (!near(s.x, s.z, Math.max(L, R))) continue;
      const out: PathTuft[] = [];
      const h = (s.left + s.right) / 2;
      const w = path.ruts ? rutWander(path, k, params, s.along, seed) * h : 0;
      const n = Math.round((L + R) * params.step * tufts.perM2);
      for (let j = 0; j < n; j++) {
        const r = (c: number) => hash(i * 64 + j, k, seed + c);
        const off = -L + (L + R) * r(941);
        const ahead = (r(947) - 0.5) * params.step;
        const x = s.x - s.dz * off + s.dx * ahead, z = s.z + s.dx * off + s.dz * ahead;
        const e = off < 0 ? -off - s.left : off - s.right;
        const q = path.ruts ? Math.abs(off - w) - params.ruts.offset * h : NO_RUT;
        const g = grass(x, z, e, q);
        if (g < 0.04 || turfAt(x, z) < 0.6) continue;
        const middle = path.ruts && q < 0;
        const [lo, hi] = middle ? tufts.middle : tufts.edge;
        // Ближе к голой земле трава ниже: её приминают.
        const grow = Math.min(1, 0.75 + g * 0.6);
        out.push({ x, z, rot: r(953) * Math.PI * 2, scale: (lo + (hi - lo) * r(967)) * grow, dry: r(971) < (middle ? 0.3 : 0.1) });
      }
      yield out;
    }
  }
}

/** Сдвиг обеих колей вбок в этом месте, доля полуширины: телеги не едут по линейке. */
function rutWander(path: NaturalPath, k: number, params: PathParams, along: number, seed: number): number {
  return path.ruts ? (valueNoise(along / 13, k * 4.7, seed + 887) - 0.5) * 2 * params.ruts.wander : 0;
}

/** Проверка data/paths.json. Пустой список — всё в порядке. */
export function validatePaths(p: PathParams, area: Area): string[] {
  const problems: string[] = [];
  const pos = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (!pos(p.step)) problems.push('paths: step — метры > 0');
  if (!pos(p.edge)) problems.push('paths: edge — метры > 0');
  if (!(p.lift >= 0)) problems.push('paths: lift ≥ 0');
  if (!(p.wobble?.amp >= 0 && p.wobble.amp < 0.8) || !pos(p.wobble?.scale)) problems.push('paths: wobble — amp от 0 до 0,8 и scale > 0');
  const ids = new Set(area.surfaces.map((s) => s.id));
  for (const s of p.surfaces ?? []) if (!ids.has(s)) problems.push(`paths: неизвестная поверхность ${s}`);
  for (const [k, c] of Object.entries(p.colors ?? {})) if (!/^#[0-9a-f]{6}$/i.test(String(c))) problems.push(`paths: цвет ${k} — #rrggbb`);
  if (!pos(p.pebbles?.every) || !(p.pebbles.onRoad >= 0 && p.pebbles.onRoad <= 1)) problems.push('paths: pebbles — every > 0, onRoad от 0 до 1');
  if (!(p.underReach >= 0)) problems.push('paths: underReach ≥ 0');
  if (!pos(p.ruts?.minWidth) || !(p.ruts.offset > 0 && p.ruts.offset < 1) || !pos(p.ruts.width)) problems.push('paths: ruts — minWidth > 0, offset от 0 до 1, width > 0');
  if (!(p.ruts?.wander >= 0 && p.ruts.wander <= 0.15)) problems.push('paths: ruts.wander — доля полуширины от 0 до 0,15');
  return problems;
}

/** Лента тропы для отрисовки: строки поперёк тропы по сэмплам, в каждой across точек. */
export interface PathRibbon {
  across: number;
  rows: number;
  /** x, y, z точек (координаты области, y — высота земли + lift). */
  pos: Float32Array;
  /** r, g, b, a точек, 0..1: край прозрачный, середина — земля с пятнами и колеями. Простой вид — без ground.json. */
  rgba: Float32Array;
  /**
   * Место точки на дороге для рисунка вблизи (ground-shade.ts → RoadPoint), по 4 числа: e — м от края (минус —
   * внутри), q — м от середины колеи (минус — к середине дороги; NO_RUT — колей нет), ax и az — вбок от середины.
   */
  road: Float32Array;
  /** По числу на точку: 1 — вокруг трава (дорога утоплена в дёрн), 0 — голая земля, мостовая или камень (город). */
  turf: Float32Array;
}

/** Значение q у дорог без колей. */
export const NO_RUT = 9;
/** Насколько e больше края в воде: трава «закрывает» дорогу, и лента там прозрачна. */
const WET_EDGE = 3;

const rgb01 = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

/**
 * Лента k-й тропы. turfAt(x, z) — есть ли там трава, 0..1 (grassyGround). heightAt(x, z) — высота земли, wet(x, z) — там вода (в воде тропа прозрачна: брод — это
 * вода). Поперёк: внешний край (прозрачно) → середина мягкого края → край тропы → середина (и колеи у трактов).
 */
export function pathRibbon(trail: NaturalPath, k: number, params: PathParams, seed: number, heightAt: (x: number, z: number) => number, wet: (x: number, z: number) => boolean, turfAt: (x: number, z: number) => number = () => 1): PathRibbon {
  const across = trail.ruts ? 13 : 9;
  const rows = trail.samples.length;
  const pos = new Float32Array(rows * across * 3);
  const rgba = new Float32Array(rows * across * 4);
  const road = new Float32Array(rows * across * 4);
  const turf = new Float32Array(rows * across);
  const c = { center: rgb01(params.colors.center), worn: rgb01(params.colors.worn), rut: rgb01(params.colors.rut), edge: rgb01(params.colors.edge) };
  const lerp3 = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const e = params.edge;
  let v = 0;
  trail.samples.forEach((p, i) => {
    const L = p.left, R = p.right;
    const h = (L + R) / 2;
    const ro = params.ruts.offset * h, rw = params.ruts.width / 2;
    const w = rutWander(trail, k, params, p.along, seed) * h;
    // Смещение от середины (минус — влево), какая это точка: 0 — внешний край, 1 — середина края,
    // 2 — край тропы, 3 — внутри, 4 — колея.
    const pts: [number, number][] = trail.ruts
      ? [[-(L + e), 0], [-(L + e * 0.45), 1], [-L * 0.9, 2], [w - (ro + rw), 3], [w - ro, 4], [w - (ro - rw), 3], [w, 3], [w + ro - rw, 3], [w + ro, 4], [w + ro + rw, 3], [R * 0.9, 2], [R + e * 0.45, 1], [R + e, 0]]
      : [[-(L + e), 0], [-(L + e * 0.45), 1], [-L * 0.9, 2], [-L * 0.4, 3], [0, 3], [R * 0.4, 3], [R * 0.9, 2], [R + e * 0.45, 1], [R + e, 0]];
    const worn = valueNoise(p.along / 6, k * 5.3, seed + 901); // светлые вытоптанные пятна
    // На крутом повороте внутренний край короче радиуса поворота, а точки поперёк идут по порядку —
    // иначе лента складывается (изнанка вверх, двойная прозрачность).
    const prev = trail.samples[Math.max(0, i - 1)], next = trail.samples[Math.min(rows - 1, i + 1)];
    const turn = prev.dx * next.dz - prev.dz * next.dx; // > 0 — поворот к +нормали (−dz, dx)
    const angle = Math.acos(Math.min(1, Math.max(-1, prev.dx * next.dx + prev.dz * next.dz)));
    const reach = angle > 1e-4 ? (0.9 * Math.hypot(next.x - prev.x, next.z - prev.z)) / angle : Infinity;
    let last = -Infinity;
    for (const q of pts) {
      if (turn > 0 && q[0] > reach) q[0] = reach;
      if (turn < 0 && q[0] < -reach) q[0] = -reach;
      q[0] = Math.max(q[0], last + 0.01);
      last = q[0];
    }
    pts.forEach(([off, role], col) => {
      // Нормаль к тропе: (−dz, dx).
      const x = p.x - p.dz * off, z = p.z + p.dx * off;
      pos[v * 3] = x;
      pos[v * 3 + 1] = heightAt(x, z) + params.lift;
      pos[v * 3 + 2] = z;
      let rgb: number[];
      let a = 1;
      if (role === 0) [rgb, a] = [c.edge, 0];
      else if (role === 1) [rgb, a] = [lerp3(c.center, c.edge, 0.7), 0.4 + hash(i, col, seed + 911) * 0.3];
      else if (role === 2) [rgb, a] = [lerp3(c.center, c.edge, 0.3), 0.92];
      else if (role === 4) rgb = c.rut;
      else rgb = lerp3(c.center, c.worn, Math.max(0, worn - 0.45) * (col === (across - 1) / 2 ? 1.6 : 1));
      const sp = 0.92 + hash(i, col, seed + 907) * 0.14; // мелкий разброс оттенка — земля не заливка
      rgba[v * 4] = rgb[0] * sp;
      rgba[v * 4 + 1] = rgb[1] * sp;
      rgba[v * 4 + 2] = rgb[2] * sp;
      turf[v] = turfAt(x, z);
      const inWater = wet(x, z);
      rgba[v * 4 + 3] = inWater ? 0 : a;
      const side = col === (across - 1) / 2 ? 0 : off < w ? -1 : 1;
      road[v * 4] = inWater ? e + WET_EDGE : side === 0 ? -h : off < 0 ? -off - L : off - R;
      road[v * 4 + 1] = trail.ruts ? Math.abs(off - w) - ro : NO_RUT;
      road[v * 4 + 2] = -p.dz * side;
      road[v * 4 + 3] = p.dx * side;
      v++;
    });
  });
  return { across, rows, pos, rgba, road, turf };
}

/** Индексы треугольников ленты для строк from…to (включительно). */
export function ribbonIndex(r: PathRibbon, from: number, to: number): number[] {
  const idx: number[] = [];
  for (let i = from; i < to; i++) {
    for (let c = 0; c < r.across - 1; c++) {
      // Против часовой, если смотреть сверху: лицевая сторона — вверх (у three.js изнанка не рисуется).
      const a = (i - from) * r.across + c, b = a + 1, d = a + r.across, e2 = d + 1;
      idx.push(a, b, d, b, e2, d);
    }
  }
  return idx;
}
