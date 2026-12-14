// Живые формы для моделей природы: ствол и ветка вдоль кривой (tube), ярус хвои, комок листвы,
// камень с гранями-сколами, травинка, лист-перо. Всё — сетки Geo из mesh.ts (метры, y — вверх).
//
// Обход треугольников — как у lathe в mesh.ts: снаружи против часовой. Нормали считаются по готовым
// треугольникам (smoothNormals — гладко, flatNormals — грани), поэтому форму можно мять после построения.
// Тонкие вещи (травинка, лист, лепесток) двусторонние: у них две стороны с противоположными нормалями.

import type { Geo, Vec3 } from './mesh.ts';

export const TAU = Math.PI * 2;

// ---------- векторы ----------

const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul3 = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len3 = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit3 = (a: Vec3): Vec3 => {
  const l = len3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export { add3, sub3, mul3, dot3, cross3 };

/** Точка на отрезке a → b. */
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------- сетка из колец ----------

/**
 * Поверхность из колец точек одинаковой длины: кольцо k и k+1 сшиваются полосой. closed — кольцо
 * замкнуто (ствол), иначе — полоса с краями (травинка). Обход — как у lathe: кольца идут «снизу вверх»
 * по профилю, точки в кольце — против часовой, если смотреть с конца профиля. Совпавшие точки
 * (полюс, острый кончик) дают вырожденные треугольники — они пропускаются.
 */
export function rings(rs: Vec3[][], closed = true): Geo {
  const g: Geo = { p: [], n: [], i: [] };
  const cols = rs[0].length;
  for (const r of rs) for (const v of r) g.p.push(v[0], v[1], v[2]);
  const at = (k: number, s: number) => k * cols + (closed ? s % cols : s);
  const same = (a: number, b: number) => Math.abs(g.p[a * 3] - g.p[b * 3]) + Math.abs(g.p[a * 3 + 1] - g.p[b * 3 + 1]) + Math.abs(g.p[a * 3 + 2] - g.p[b * 3 + 2]) < 1e-7;
  for (let k = 0; k + 1 < rs.length; k++) {
    for (let s = 0; s < (closed ? cols : cols - 1); s++) {
      const a0 = at(k, s), a1 = at(k, s + 1), b0 = at(k + 1, s), b1 = at(k + 1, s + 1);
      if (!same(a0, a1) && !same(a0, b0) && !same(a1, b0)) g.i.push(a0, b0, a1);
      if (!same(a1, b1) && !same(a1, b0) && !same(b0, b1)) g.i.push(a1, b0, b1);
    }
  }
  g.n = new Array(g.p.length).fill(0);
  return smoothNormals(g);
}

/** Гладкие нормали: сумма нормалей граней (с весом площади) по совпадающим точкам. */
export function smoothNormals(g: Geo): Geo {
  const key = (k: number) => `${Math.round(g.p[k] * 1e4)},${Math.round(g.p[k + 1] * 1e4)},${Math.round(g.p[k + 2] * 1e4)}`;
  const acc = new Map<string, Vec3>();
  const faceN = (t: number): Vec3 => {
    const [a, b, c] = [g.i[t], g.i[t + 1], g.i[t + 2]].map((v) => [g.p[v * 3], g.p[v * 3 + 1], g.p[v * 3 + 2]] as Vec3);
    return cross3(sub3(b, a), sub3(c, a));
  };
  for (let t = 0; t < g.i.length; t += 3) {
    const n = faceN(t);
    for (let j = 0; j < 3; j++) {
      const k = key(g.i[t + j] * 3);
      acc.set(k, add3(acc.get(k) ?? [0, 0, 0], n));
    }
  }
  const n: number[] = [];
  for (let v = 0; v < g.p.length; v += 3) n.push(...unit3(acc.get(key(v)) ?? [0, 1, 0]));
  return extras({ p: g.p, n, i: g.i }, g);
}

/** Переносит uv и цвета вершин из src в g (число вершин то же). */
export function extras(g: Geo, src: Geo): Geo {
  if (src.uv) g.uv = src.uv;
  if (src.c) g.c = src.c;
  return g;
}

/** Нормали граней: у каждого треугольника свои вершины — острые сколы камня. */
export function flatNormals(g: Geo): Geo {
  const out: Geo = { p: [], n: [], i: [] };
  if (g.uv) out.uv = [];
  if (g.c) out.c = [];
  for (let t = 0; t < g.i.length; t += 3) {
    const ids = [g.i[t], g.i[t + 1], g.i[t + 2]];
    const [a, b, c] = ids.map((v) => [g.p[v * 3], g.p[v * 3 + 1], g.p[v * 3 + 2]] as Vec3);
    const n = unit3(cross3(sub3(b, a), sub3(c, a)));
    const base = out.p.length / 3;
    [a, b, c].forEach((v, j) => {
      out.p.push(...v);
      out.n.push(...n);
      if (g.uv) out.uv!.push(g.uv[ids[j] * 2], g.uv[ids[j] * 2 + 1]);
      if (g.c) out.c!.push(g.c[ids[j] * 3], g.c[ids[j] * 3 + 1], g.c[ids[j] * 3 + 2]);
    });
    out.i.push(base, base + 1, base + 2);
  }
  return out;
}

/** Склеивает куски сетки в один. */
export function merge(...gs: Geo[]): Geo {
  const out: Geo = { p: [], n: [], i: [] };
  const withUv = gs.some((g) => g.uv), withC = gs.some((g) => g.c);
  if (withUv) out.uv = [];
  if (withC) out.c = [];
  for (const g of gs) {
    const base = out.p.length / 3;
    const count = g.p.length / 3;
    for (let k = 0; k < g.p.length; k++) out.p.push(g.p[k]);
    for (let k = 0; k < g.n.length; k++) out.n.push(g.n[k]);
    for (const i of g.i) out.i.push(base + i);
    if (withUv) for (let k = 0; k < count * 2; k++) out.uv!.push(g.uv ? g.uv[k] : 0);
    if (withC) for (let k = 0; k < count * 3; k++) out.c!.push(g.c ? g.c[k] : 1);
  }
  return out;
}

/** Вторая сторона тонкой формы: те же точки, нормали наружу с обратной стороны. */
export function doubleSided(g: Geo): Geo {
  const back: Geo = extras({ p: [...g.p], n: g.n.map((v) => -v), i: [] }, g);
  for (let t = 0; t < g.i.length; t += 3) back.i.push(g.i[t], g.i[t + 2], g.i[t + 1]);
  return merge(g, back);
}

/** Сдвигает каждую точку функцией f(точка) → новая точка (нормали потом пересчитать). */
export function warp(g: Geo, f: (v: Vec3) => Vec3): Geo {
  const p: number[] = [];
  for (let k = 0; k < g.p.length; k += 3) p.push(...f([g.p[k], g.p[k + 1], g.p[k + 2]]));
  return extras({ p, n: g.n, i: g.i }, g);
}

// ---------- ствол и ветка ----------

/**
 * Трубка вдоль ломаной path с радиусами radii (по точке): ствол, ветка, стебель, бревно.
 * Рамка кольца переносится вдоль кривой без закрутки. Радиус 0 на конце — острый кончик.
 * wobble(точка k, угол) — множитель радиуса: кора неровная, корни выпирают.
 * cap — закрыть начало и/или конец плоским торцом (у бревна видны срезы).
 */
export function tube(
  path: Vec3[],
  radii: number[],
  segments: number,
  { wobble, capStart = false, capEnd = false }: { wobble?: (k: number, ang: number) => number; capStart?: boolean; capEnd?: boolean } = {},
): Geo {
  const tangents = path.map((_, k) => unit3(sub3(path[Math.min(k + 1, path.length - 1)], path[Math.max(k - 1, 0)])));
  // Первая нормаль — любая, перпендикулярная касательной; дальше — перенос вдоль кривой.
  let up: Vec3 = Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let N = unit3(cross3(cross3(tangents[0], up), tangents[0]));
  const rs: Vec3[][] = [];
  path.forEach((c, k) => {
    const T = tangents[k];
    if (k > 0) N = unit3(sub3(N, mul3(T, dot3(N, T))));
    const B = cross3(N, T);
    const ring: Vec3[] = [];
    for (let s = 0; s < segments; s++) {
      const ang = (TAU * s) / segments;
      const r = radii[k] * (wobble ? wobble(k, ang) : 1);
      ring.push(add3(c, add3(mul3(N, Math.cos(ang) * r), mul3(B, Math.sin(ang) * r))));
    }
    rs.push(ring);
  });
  let g = rings(rs, true);
  const cap = (ring: Vec3[], outward: Vec3) => {
    const c = ring.reduce((s, v) => add3(s, mul3(v, 1 / ring.length)), [0, 0, 0] as Vec3);
    const cg: Geo = { p: [...c], n: [...outward], i: [] };
    for (const v of ring) cg.p.push(...v), cg.n.push(...outward);
    for (let s = 0; s < ring.length; s++) {
      const a = 1 + s, b = 1 + ((s + 1) % ring.length);
      const fn = cross3(sub3(ring[(s + 1) % ring.length], c), sub3(ring[s], c));
      // Обход так, чтобы торец смотрел по outward.
      if (dot3(fn, outward) > 0) cg.i.push(0, b, a);
      else cg.i.push(0, a, b);
    }
    // Проверка обхода по первому треугольнику: нормаль грани — по outward.
    const [i0, i1, i2] = cg.i;
    const P = (i: number): Vec3 => [cg.p[i * 3], cg.p[i * 3 + 1], cg.p[i * 3 + 2]];
    if (dot3(cross3(sub3(P(i1), P(i0)), sub3(P(i2), P(i0))), outward) < 0) for (let t = 0; t < cg.i.length; t += 3) [cg.i[t + 1], cg.i[t + 2]] = [cg.i[t + 2], cg.i[t + 1]];
    return cg;
  };
  if (capStart && radii[0] > 0) g = merge(g, cap(rs[0], mul3(tangents[0], -1)));
  if (capEnd && radii[radii.length - 1] > 0) g = merge(g, cap(rs[rs.length - 1], tangents[tangents.length - 1]));
  return g;
}

/** Плавная кривая через точки (Катмулл — Ром): steps точек на каждый отрезок. */
export function spline(pts: Vec3[], steps: number): Vec3[] {
  if (pts.length < 3) {
    const out: Vec3[] = [];
    for (let k = 0; k <= steps; k++) out.push(lerp3(pts[0], pts[pts.length - 1], k / steps));
    return out;
  }
  const out: Vec3[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const p0 = pts[Math.max(k - 1, 0)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(k + 2, pts.length - 1)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------- тело вращения с неровным краем ----------

/**
 * Как lathe, но каждую точку можно сдвинуть: radius(колонка, ряд) — множитель радиуса, lift(колонка, ряд) —
 * сдвиг по высоте. Так делается ярус хвои с рваным свисающим краем и комок листвы.
 * Профиль — снизу вверх по поверхности (как у lathe): наружу смотрит та сторона, что справа по ходу.
 */
export function latheBent(
  profile: { r: number; y: number }[],
  segments: number,
  radius: (col: number, row: number) => number = () => 1,
  lift: (col: number, row: number) => number = () => 0,
): Geo {
  const rs: Vec3[][] = profile.map((pt, row) => {
    const ring: Vec3[] = [];
    for (let s = 0; s < segments; s++) {
      const ang = (TAU * s) / segments;
      const r = pt.r * radius(s, row);
      ring.push([Math.cos(ang) * r, pt.y + lift(s, row), Math.sin(ang) * r]);
    }
    return ring;
  });
  return rings(rs, true);
}

/** Шумная функция угла: сумма двух-трёх синусов со случайными фазами — край кроны не по циркулю. */
export function angleNoise(rand: () => number, amp: number, lobes = [3, 5, 7]): (ang: number) => number {
  const ph = lobes.map(() => rand() * TAU);
  const am = lobes.map(() => 0.5 + rand());
  const total = am.reduce((s, v) => s + v, 0);
  return (ang) => 1 + (amp * lobes.reduce((s, l, k) => s + am[k] * Math.sin(l * ang + ph[k]), 0)) / total;
}

/**
 * Ярус хвои: «юбка» от ствола вниз и наружу, рваный свисающий край, снизу — подбой к стволу.
 * r — радиус края, h — высота яруса, droop — насколько опускается край (доля h).
 */
export function conTier(r: number, h: number, segments: number, rand: () => number, { droop = 0.25, jag = 0.18, rows = 3 } = {}): Geo {
  const edge = angleNoise(rand, jag, [4, 7, 11]);
  const colJitter = Array.from({ length: segments }, () => 0.9 + rand() * 0.2);
  // Профиль снизу вверх по наружной поверхности: подбой у ствола → край → верхушка.
  const prof: { r: number; y: number }[] = [{ r: r * 0.18, y: h * 0.16 }, { r: r * 0.72, y: h * 0.02 }];
  for (let k = 0; k <= rows; k++) {
    const t = k / rows; // 0 — край, 1 — верх: склон вогнутый, у края пологий
    prof.push({ r: r * (1 - t) * (1 - 0.15 * t), y: h * (t * t * 0.35 + t * 0.65) });
  }
  // Край (ряд 2) — самый широкий и опущенный; верх (последний ряд) — точка.
  const last = prof.length - 1;
  return latheBent(
    prof,
    segments,
    (s, row) => (row === last ? 0 : row >= 1 && row <= 3 ? edge((TAU * s) / segments) * colJitter[s] : 1),
    (s, row) => (row === 2 ? -h * droop * edge((TAU * s) / segments + 1) : row === 1 ? -h * droop * 0.6 : 0),
  );
}

/**
 * Комок листвы: шар с буграми (несколько «выпуклостей» в случайных направлениях) и слегка приплюснутым
 * низом. r — радиус, lumps — сколько бугров, amp — их высота (доля r).
 */
export function foliageBlob(r: number, segments: number, rowsN: number, rand: () => number, { lumps = 6, amp = 0.28, flatBottom = 0.35 } = {}): Geo {
  const dirs: Vec3[] = [];
  for (let k = 0; k < lumps; k++) {
    const a = rand() * TAU, y = rand() * 1.6 - 0.6;
    dirs.push(unit3([Math.cos(a), y, Math.sin(a)]));
  }
  const prof: { r: number; y: number }[] = [];
  for (let k = 0; k <= rowsN; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / rowsN;
    prof.push({ r: k === 0 || k === rowsN ? 0 : Math.cos(a), y: Math.sin(a) });
  }
  const base = latheBent(prof, segments);
  return smoothNormals(
    warp(base, (v) => {
      const d = unit3(v);
      let k = 1;
      for (const b of dirs) k += amp * Math.pow(Math.max(0, dot3(d, b)), 3);
      const y = v[1] < 0 ? v[1] * (1 - flatBottom) : v[1];
      return [v[0] * r * k, y * r * k, v[2] * r * k];
    }),
  );
}

// ---------- камень ----------

/**
 * Камень со сколами: неровный эллипсоид size (x, y, z), срезанный несколькими плоскостями (cuts) —
 * получаются плоские грани-сколы, как у настоящего валуна. sink — насколько низ уходит в землю (м):
 * ниже −sink всё срезано ровно (камень «сидит» в земле и на склоне). Нормали — по граням.
 */
export function rockGeo(size: Vec3, rand: () => number, { segments = 9, rowsN = 6, cuts = 5, sink = 0.15, round = 0.12, boxy = 0.6 } = {}): Geo {
  // Профиль «скруглённый ящик» (степень boxy < 1): у камня плоский верх и крутые бока, а не яйцо.
  const sp = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), boxy);
  const prof: { r: number; y: number }[] = [];
  for (let k = 0; k <= rowsN; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / rowsN;
    prof.push({ r: k === 0 || k === rowsN ? 0 : sp(Math.cos(a)), y: sp(Math.sin(a)) });
  }
  const jitter = Array.from({ length: segments * (rowsN + 1) }, () => 1 - round + rand() * round * 2);
  const g = latheBent(prof, segments, (s, row) => jitter[row * segments + s]);
  const planes = Array.from({ length: cuts }, () => {
    const a = rand() * TAU, y = rand() * 1.4 - 0.2;
    return { n: unit3([Math.cos(a), y, Math.sin(a)]), d: 0.55 + rand() * 0.25 };
  });
  const half: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const cut = warp(g, (v) => {
    let p = v;
    for (const { n, d } of planes) {
      const over = dot3(p, n) - d;
      if (over > 0) p = sub3(p, mul3(n, over));
    }
    // Низ: эллипсоид стоит так, что его низ на −sink, и срезан по −sink.
    const y = Math.max(p[1] * half[1] + half[1] - sink, -sink);
    return [p[0] * half[0], y, p[2] * half[2]];
  });
  return flatNormals(cut);
}

/**
 * Мох или снег на камне: грани сетки g, что смотрят вверх (нормаль y > minUp), чуть приподнятые
 * над камнем по нормали (lift). Лежит по форме камня, а не шапкой.
 */
/**
 * Камень «рубленый»: как rockGeo, но грани, целиком лежащие на плоскости среза, — плоские (чистый скол),
 * а нетронутые места — гладкие (скругление между сколами). Так камень читается крупными плоскостями
 * с мягкими рёбрами, а не россыпью мелких треугольников.
 */
export function chiseledRock(size: Vec3, rand: () => number, { segments = 9, rowsN = 6, cuts = 8, sink = 0.15, round = 0.05, boxy = 0.6 } = {}): Geo {
  const sp = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), boxy);
  const prof: { r: number; y: number }[] = [];
  for (let k = 0; k <= rowsN; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / rowsN;
    prof.push({ r: k === 0 || k === rowsN ? 0 : sp(Math.cos(a)), y: sp(Math.sin(a)) });
  }
  const jitter = Array.from({ length: segments * (rowsN + 1) }, () => 1 - round + rand() * round * 2);
  const g = latheBent(prof, segments, (sg, row) => jitter[row * segments + sg]);
  const planes = Array.from({ length: cuts }, () => {
    const a = rand() * TAU, y = rand() * 1.0 - 0.35;
    return { n: unit3([Math.cos(a), y, Math.sin(a)]), d: 0.4 + rand() * 0.3 };
  });
  // Срез сверху (чуть наклонный): у камня плоская макушка, а не пик, где сходятся боковые сколы.
  const ta = rand() * TAU;
  planes.push({ n: unit3([Math.cos(ta) * 0.25, 1, Math.sin(ta) * 0.25]), d: 0.62 + rand() * 0.15 });
  const half: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const plane: number[] = [];
  const p: number[] = [];
  for (let v = 0; v < g.p.length; v += 3) {
    let q: Vec3 = [g.p[v], g.p[v + 1], g.p[v + 2]];
    let id = -1;
    planes.forEach(({ n, d }, k) => {
      const over = dot3(q, n) - d;
      if (over > -1e-6) {
        q = sub3(q, mul3(n, over));
        id = k;
      }
    });
    let y = q[1] * half[1] + half[1] - sink;
    if (y <= -sink) (y = -sink), (id = planes.length); // низ — тоже срез (по земле)
    plane.push(id);
    p.push(q[0] * half[0], y, q[2] * half[2]);
  }
  const smooth = smoothNormals({ p, n: [], i: g.i });
  const out: Geo = { p: [], n: [], i: [] };
  for (let t = 0; t < g.i.length; t += 3) {
    const ids = [g.i[t], g.i[t + 1], g.i[t + 2]];
    const [A, B, C] = ids.map((k) => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]] as Vec3);
    const fn = cross3(sub3(B, A), sub3(C, A));
    if (len3(fn) < 1e-10) continue;
    const flat = plane[ids[0]] >= 0 && plane[ids[0]] === plane[ids[1]] && plane[ids[1]] === plane[ids[2]];
    const base = out.p.length / 3;
    ids.forEach((k, j) => {
      out.p.push(...[A, B, C][j]);
      out.n.push(...(flat ? unit3(fn) : ([smooth.n[k * 3], smooth.n[k * 3 + 1], smooth.n[k * 3 + 2]] as Vec3)));
    });
    out.i.push(base, base + 1, base + 2);
  }
  return out;
}

export function topCover(g: Geo, minUp: number, lift: number): Geo {
  const out: Geo = { p: [], n: [], i: [] };
  for (let t = 0; t < g.i.length; t += 3) {
    const ids = [g.i[t], g.i[t + 1], g.i[t + 2]];
    const P = ids.map((k) => [g.p[k * 3], g.p[k * 3 + 1], g.p[k * 3 + 2]] as Vec3);
    const fn = unit3(cross3(sub3(P[1], P[0]), sub3(P[2], P[0])));
    if (fn[1] < minUp) continue;
    const base = out.p.length / 3;
    for (const v of P) out.p.push(v[0] + fn[0] * lift, v[1] + fn[1] * lift, v[2] + fn[2] * lift), out.n.push(...fn);
    out.i.push(base, base + 1, base + 2);
  }
  return out;
}

// ---------- тонкие формы ----------

/**
 * Травинка, стебель-лента или лист: лента от base в направлении dir длиной len, шириной width у корня
 * (к кончику сходится в точку), изогнута на bend (м) в сторону side. Двусторонняя.
 */
export function blade(base: Vec3, dir: Vec3, side: Vec3, len: number, width: number, bend: number, steps = 3, tipWidth = 0): Geo {
  const d = unit3(dir), s = unit3(side);
  const out = unit3(cross3(s, d)); // куда клонится лента
  const left: Vec3[] = [], right: Vec3[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const c = add3(add3(base, mul3(d, len * t)), mul3(out, bend * t * t));
    const w = (width * (1 - t) + tipWidth * t) / 2;
    left.push(add3(c, mul3(s, -w)));
    right.push(add3(c, mul3(s, w)));
  }
  // Кольца из двух точек (лево, право) по длине — открытая полоса.
  const g = rings(left.map((l, k) => [l, right[k]]), false);
  return doubleSided(g);
}

/**
 * Лист-перо (папоротник): лента вдоль изогнутой кривой с зубчатым краем — ширина то полная, то узкая.
 * pts — средняя линия, width — ширина у основания, teeth — сколько зубцов. Двусторонний.
 */
export function frond(pts: Vec3[], up: Vec3, width: number, teeth: number): Geo {
  const n = teeth * 2;
  const line = pts.length - 1 >= n ? pts : resample(pts, n);
  const ringsList: Vec3[][] = [];
  line.forEach((c, k) => {
    const t = k / (line.length - 1);
    const dir = unit3(sub3(line[Math.min(k + 1, line.length - 1)], line[Math.max(k - 1, 0)]));
    const side = unit3(cross3(dir, up));
    const full = width * Math.sin(Math.PI * (0.15 + 0.85 * t)) * (1 - t * 0.6);
    const w = (k % 2 === 0 ? full : full * 0.35) / 2;
    ringsList.push([add3(c, mul3(side, -w)), add3(c, mul3(side, w))]);
  });
  return doubleSided(rings(ringsList, false));
}

/** Равномерно переразбивает ломаную на n отрезков. */
export function resample(pts: Vec3[], n: number): Vec3[] {
  const lens = [0];
  for (let k = 1; k < pts.length; k++) lens.push(lens[k - 1] + len3(sub3(pts[k], pts[k - 1])));
  const total = lens[lens.length - 1];
  const out: Vec3[] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const at = (total * k) / n;
    while (j + 1 < lens.length - 1 && lens[j + 1] < at) j++;
    const t = (at - lens[j]) / (lens[j + 1] - lens[j] || 1);
    out.push(lerp3(pts[j], pts[j + 1], Math.min(1, Math.max(0, t))));
  }
  return out;
}

/** Цветок-звёздочка: плоский диск из petals лепестков (через один — длинный и короткий радиус). Двусторонний. */
export function petalDisc(r: number, petals: number, inner = 0.35): Geo {
  const ring: Vec3[] = [];
  for (let k = 0; k < petals * 2; k++) {
    const a = (TAU * k) / (petals * 2);
    const rr = k % 2 === 0 ? r : r * inner;
    ring.push([Math.cos(a) * rr, 0, Math.sin(a) * rr]);
  }
  const center: Vec3[] = ring.map(() => [0, r * 0.15, 0] as Vec3);
  // Кольца «центр → край»: смотрят вверх. Обход — как у lathe (снаружи против часовой).
  return doubleSided(rings([ring, center], true));
}
