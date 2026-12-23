// Гладкие тела существ: поле расстояний из простых фигур (эллипсоиды, капсулы-конусы), слитых мягким
// объединением, и сетка по нему (поверхностные сети). Шея плавно переходит в тело, лапа — в плечо, без стыков.
// Каждая фигура привязана к кости: вес вершины к костям — от близких фигур, плавно (до 4 костей),
// цвет вершины — смесь окраса близких фигур. Без зависимостей.

import type { Vec3 } from './mesh.ts';

/** Поворот фигуры: углы Эйлера (рад) — сначала x, потом y, потом z. */
export type Euler = [number, number, number];

export type Shape =
  /** Эллипсоид: центр, полуоси, поворот. */
  | { kind: 'ell'; c: Vec3; r: Vec3; rot?: Euler }
  /** Капсула с разными радиусами на концах (конус со скруглёнными концами). */
  | { kind: 'cap'; a: Vec3; b: Vec3; ra: number; rb: number };

export interface Blob {
  shape: Shape;
  /** Номер кости. */
  bone: number;
  /** Насколько мягко сливается с остальным телом, м (радиус «перетекания»). 0 — жёсткий стык. */
  blend: number;
  /** Окрас: точка и нормаль поверхности → цвет rgb 0..1. */
  paint: (p: Vec3, n: Vec3) => Vec3;
  /** Вычесть из тела (глазницы, рот). */
  carve?: boolean;
  /** Неровность поверхности: точка → сдвиг наружу, м (шерсть, мох). */
  bump?: (p: Vec3) => number;
}

const rotInv = (p: Vec3, e: Euler): Vec3 => {
  // Обратный поворот: z, потом y, потом x с минусом.
  let [x, y, z] = p;
  let c = Math.cos(-e[2]), s = Math.sin(-e[2]);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(-e[1]); s = Math.sin(-e[1]);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(-e[0]); s = Math.sin(-e[0]);
  [y, z] = [y * c - z * s, y * s + z * c];
  return [x, y, z];
};

/** Расстояние до фигуры (у эллипсоида — приближённое, но гладкое). */
export function shapeDist(s: Shape, p: Vec3): number {
  if (s.kind === 'ell') {
    let q: Vec3 = [p[0] - s.c[0], p[1] - s.c[1], p[2] - s.c[2]];
    if (s.rot) q = rotInv(q, s.rot);
    const k0 = Math.hypot(q[0] / s.r[0], q[1] / s.r[1], q[2] / s.r[2]);
    const k1 = Math.hypot(q[0] / (s.r[0] * s.r[0]), q[1] / (s.r[1] * s.r[1]), q[2] / (s.r[2] * s.r[2]));
    return k1 < 1e-9 ? -Math.min(...s.r) : (k0 * (k0 - 1)) / k1;
  }
  const ab: Vec3 = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]];
  const ap: Vec3 = [p[0] - s.a[0], p[1] - s.a[1], p[2] - s.a[2]];
  const L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1e-9;
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L2));
  const r = s.ra + (s.rb - s.ra) * t;
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - r;
}

/** Мягкий минимум (полином): k — ширина перехода. */
export const smin = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** Мягкое вычитание b из a. */
const ssub = (a: number, b: number, k: number) => -smin(-a, b, k);

export function field(blobs: Blob[], p: Vec3): number {
  let d = Infinity;
  for (const b of blobs) {
    if (b.carve) continue;
    let e = shapeDist(b.shape, p);
    if (b.bump && e < 0.08) e -= b.bump(p);
    d = d === Infinity ? e : smin(d, e, b.blend);
  }
  for (const b of blobs) if (b.carve) d = ssub(d, shapeDist(b.shape, p), b.blend);
  return d;
}

export interface SkinnedGeo {
  p: number[];
  n: number[];
  i: number[];
  c: number[];
  /** По 4 кости и 4 веса на вершину. */
  joints: number[];
  weights: number[];
}

/** Сырая сетка: точки и треугольники. */
export interface RawMesh {
  P: Vec3[];
  I: number[];
}

/**
 * Поверхностные сети на решётке с шагом h внутри [lo, hi]: вершина в каждой клетке, через которую проходит
 * поверхность (среднее пересечений рёбер клетки), четырёхугольник на каждое пересечённое ребро решётки.
 * Поле считается только около поверхности: сначала грубая решётка, потом мелкая там, где поле близко к нулю.
 */
export function surfaceNets(f: (p: Vec3) => number, lo: Vec3, hi: Vec3, h: number): RawMesh {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const F = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const pos = (i: number, j: number, k: number): Vec3 => [lo[0] + i * h, lo[1] + j * h, lo[2] + k * h];
  // Грубая проба через 4 клетки: где поле дальше от нуля, чем диагональ блока, мелкие клетки не считаются.
  const B = 4;
  const reach = h * B * 0.9;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const cx = Math.min(bi + B / 2, nx - 1), cy = Math.min(bj + B / 2, ny - 1), cz = Math.min(bk + B / 2, nz - 1);
    const d = f(pos(cx, cy, cz));
    const far = Math.abs(d) > reach * 1.2;
    for (let k = bk; k < Math.min(bk + B + 1, nz); k++) for (let j = bj; j < Math.min(bj + B + 1, ny); j++) for (let i = bi; i < Math.min(bi + B + 1, nx); i++) {
      if (far) {
        if (F[at(i, j, k)] === 0) F[at(i, j, k)] = d;
      } else F[at(i, j, k)] = f(pos(i, j, k));
    }
  }

  const vid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cat = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const P: Vec3[] = [];
  const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Array<number>(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let neg = 0;
    for (let q = 0; q < 8; q++) {
      v[q] = F[at(i + (q & 1), j + ((q >> 1) & 1), k + ((q >> 2) & 1))];
      if (v[q] < 0) neg++;
    }
    if (neg === 0 || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1, bx = b & 1, by = (b >> 1) & 1, bz = (b >> 2) & 1;
      sx += ax + (bx - ax) * t; sy += ay + (by - ay) * t; sz += az + (bz - az) * t;
      n++;
    }
    vid[cat(i, j, k)] = P.length;
    P.push([lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h]);
  }

  const I: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Диагональ — по короткой стороне: меньше длинных узких треугольников.
    const l1 = Math.hypot(P[a][0] - P[c][0], P[a][1] - P[c][1], P[a][2] - P[c][2]);
    const l2 = Math.hypot(P[b][0] - P[d][0], P[b][1] - P[d][1], P[b][2] - P[d][2]);
    const t = l1 <= l2 ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    // Обход — против часовой стрелки, если смотреть снаружи (лицевая сторона наружу, как в glTF).
    if (flip) I.push(...t);
    else for (let q = 0; q < 6; q += 3) I.push(t[q], t[q + 2], t[q + 1]);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = F[at(i, j, k)], b = F[at(i + 1, j, k)];
    if (a < 0 === b < 0) continue;
    quad(vid[cat(i, j - 1, k - 1)], vid[cat(i, j, k - 1)], vid[cat(i, j, k)], vid[cat(i, j - 1, k)], a < 0);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = F[at(i, j, k)], b = F[at(i, j + 1, k)];
    if (a < 0 === b < 0) continue;
    quad(vid[cat(i - 1, j, k - 1)], vid[cat(i - 1, j, k)], vid[cat(i, j, k)], vid[cat(i, j, k - 1)], a < 0);
  }
  for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = F[at(i, j, k)], b = F[at(i, j, k + 1)];
    if (a < 0 === b < 0) continue;
    quad(vid[cat(i - 1, j - 1, k)], vid[cat(i, j - 1, k)], vid[cat(i, j, k)], vid[cat(i - 1, j, k)], a < 0);
  }
  return { P, I };
}

/** Градиент поля (единичный) — нормаль поверхности. */
export function fieldNormal(f: (p: Vec3) => number, p: Vec3, e: number): Vec3 {
  const g: Vec3 = [
    f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]),
    f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]),
    f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e]),
  ];
  const l = Math.hypot(g[0], g[1], g[2]) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}

/** Притянуть точку к поверхности (два шага Ньютона по градиенту). */
export function projectTo(f: (p: Vec3) => number, p: Vec3, e: number): Vec3 {
  let q = p;
  for (let it = 0; it < 3; it++) {
    const d = f(q);
    if (Math.abs(d) < 1e-5) break;
    const n = fieldNormal(f, q, e);
    q = [q[0] - n[0] * d, q[1] - n[1] * d, q[2] - n[2] * d];
  }
  return q;
}

/** Сглаживание по соседям с возвратом на поверхность (убирает «ступеньки» решётки). */
export function relax(f: (p: Vec3) => number, m: RawMesh, passes: number, e: number): RawMesh {
  const nb: number[][] = m.P.map(() => []);
  for (let t = 0; t < m.I.length; t += 3) {
    const [a, b, c] = [m.I[t], m.I[t + 1], m.I[t + 2]];
    nb[a].push(b, c); nb[b].push(a, c); nb[c].push(a, b);
  }
  let Q = m.P.map((p) => projectTo(f, p, e));
  for (let pass = 0; pass < passes; pass++) {
    Q = Q.map((p, k) => {
      if (!nb[k].length) return p;
      let x = 0, y = 0, z = 0;
      for (const j of nb[k]) { x += Q[j][0]; y += Q[j][1]; z += Q[j][2]; }
      const s = nb[k].length;
      return projectTo(f, [p[0] * 0.4 + (x / s) * 0.6, p[1] * 0.4 + (y / s) * 0.6, p[2] * 0.4 + (z / s) * 0.6], e);
    });
  }
  return { P: Q, I: m.I };
}

/**
 * Упрощение сетки до target треугольников: стягивание рёбер по квадратичной ошибке (Гарланд — Хекберт).
 * Вершина ставится в лучшую из трёх точек (конец, другой конец, середина); стягивание, которое
 * перевернуло бы треугольник, пропускается. weight(p) > 1 бережёт места (глаза, морда): там ошибка дороже.
 */
export function decimate(m: RawMesh, target: number, weight: (p: Vec3) => number = () => 1, pin?: number[]): RawMesh {
  const P = m.P.map((p) => [...p] as Vec3);
  const tris: number[][] = [];
  for (let t = 0; t < m.I.length; t += 3) tris.push([m.I[t], m.I[t + 1], m.I[t + 2]]);
  const alive = tris.map(() => true);
  const vf: Set<number>[] = P.map(() => new Set());
  tris.forEach((t, k) => t.forEach((v) => vf[v].add(k)));
  const Q: Float64Array[] = P.map(() => new Float64Array(10));
  const faceNormal = (t: number[]): [number, number, number, number] => {
    const [a, b, c] = t.map((v) => P[v]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    return [n[0] / (l || 1), n[1] / (l || 1), n[2] / (l || 1), l / 2];
  };
  const addQ = (q: Float64Array, a: number, b: number, c: number, d: number, w: number) => {
    q[0] += w * a * a; q[1] += w * a * b; q[2] += w * a * c; q[3] += w * a * d;
    q[4] += w * b * b; q[5] += w * b * c; q[6] += w * b * d;
    q[7] += w * c * c; q[8] += w * c * d; q[9] += w * d * d;
  };
  tris.forEach((t) => {
    const [nx, ny, nz, area] = faceNormal(t);
    const d = -(nx * P[t[0]][0] + ny * P[t[0]][1] + nz * P[t[0]][2]);
    for (const v of t) addQ(Q[v], nx, ny, nz, d, area * weight(P[v]) + 1e-9);
  });
  // «Булавки»: вершина на границе цветов (пятно, обводка глаза) держится за своё место — квадрика
  // расстояния до исходной точки. Иначе на ровном месте границы цвета расползаются в длинные клинья.
  if (pin) {
    for (let v = 0; v < P.length; v++) {
      const w = pin[v];
      if (!w) continue;
      const [x, y, z] = P[v];
      const q = Q[v];
      q[0] += w; q[4] += w; q[7] += w;
      q[3] -= w * x; q[6] -= w * y; q[8] -= w * z;
      q[9] += w * (x * x + y * y + z * z);
    }
  }
  const err = (q: Float64Array, p: Vec3) => {
    const [x, y, z] = p;
    return q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  };
  const ver = new Int32Array(P.length);
  // Куча (минимум сверху): [цена, a, b, версия a, версия b, x, y, z].
  const heap: number[][] = [];
  const hpush = (e: number[]) => {
    heap.push(e);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const hpop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1, r = l + 1;
        let m2 = k;
        if (l < heap.length && heap[l][0] < heap[m2][0]) m2 = l;
        if (r < heap.length && heap[r][0] < heap[m2][0]) m2 = r;
        if (m2 === k) break;
        [heap[m2], heap[k]] = [heap[k], heap[m2]];
        k = m2;
      }
    }
    return top;
  };
  const sumQ = (a: number, b: number) => {
    const q = new Float64Array(10);
    for (let k = 0; k < 10; k++) q[k] = Q[a][k] + Q[b][k];
    return q;
  };
  const candidate = (a: number, b: number) => {
    const q = sumQ(a, b);
    const mid: Vec3 = [(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, (P[a][2] + P[b][2]) / 2];
    let best = mid, cost = err(q, mid);
    for (const c of [P[a], P[b]]) {
      const e = err(q, c);
      if (e < cost) { cost = e; best = [...c] as Vec3; }
    }
    hpush([cost, a, b, ver[a], ver[b], best[0], best[1], best[2]]);
  };
  const neighbours = (v: number) => {
    const s = new Set<number>();
    for (const f of vf[v]) for (const u of tris[f]) if (u !== v) s.add(u);
    return s;
  };
  for (let v = 0; v < P.length; v++) for (const u of neighbours(v)) if (u > v) candidate(v, u);
  let count = tris.length;
  const flips = (v: number, other: number, np: Vec3) => {
    for (const f of vf[v]) {
      const t = tris[f];
      if (t.includes(other)) continue;
      const before = faceNormal(t);
      const save = P[v];
      P[v] = np;
      const after = faceNormal(t);
      P[v] = save;
      if (before[0] * after[0] + before[1] * after[1] + before[2] * after[2] < 0.3 || after[3] < 1e-12) return true;
    }
    return false;
  };
  while (count > target && heap.length) {
    const [, a, b, va, vb, x, y, z] = hpop();
    if (ver[a] !== va || ver[b] !== vb || !vf[a].size || !vf[b].size) continue;
    const np: Vec3 = [x, y, z];
    // Общих соседей у концов ребра должно быть ровно два — иначе стягивание ломает сетку.
    const na = neighbours(a), nb = neighbours(b);
    let common = 0;
    for (const u of na) if (nb.has(u)) common++;
    if (common !== 2) continue;
    if (flips(a, b, np) || flips(b, a, np)) continue;
    for (const f of vf[b]) {
      const t = tris[f];
      if (t.includes(a)) {
        alive[f] = false;
        count--;
        for (const u of t) if (u !== b) vf[u].delete(f);
      } else {
        t[t.indexOf(b)] = a;
        vf[a].add(f);
      }
    }
    vf[b].clear();
    P[a] = np;
    for (let k = 0; k < 10; k++) Q[a][k] += Q[b][k];
    ver[a]++;
    ver[b]++;
    for (const u of neighbours(a)) candidate(a, u);
  }
  // Сжать: только живые вершины и треугольники.
  const remap = new Int32Array(P.length).fill(-1);
  const out: RawMesh = { P: [], I: [] };
  tris.forEach((t, k) => {
    if (!alive[k]) return;
    for (const v of t) {
      if (remap[v] < 0) { remap[v] = out.P.length; out.P.push(P[v]); }
      out.I.push(remap[v]);
    }
  });
  return out;
}

/**
 * Сетка существа: поле → поверхностные сети (шаг h) → сглаживание → упрощение до target треугольников →
 * на поверхность. Потом нормали по полю, окрас и вес костей по близости фигур.
 * soft — ширина, на которой соседние кости делят вес вершины, м.
 */
export function polygonize(blobs: Blob[], lo: Vec3, hi: Vec3, h: number, target: number, soft = 0.05, care: (p: Vec3) => number = () => 1, colorPin = 4): SkinnedGeo {
  const f = (p: Vec3) => field(blobs, p);
  const e = h * 0.3;
  let raw = relax(f, surfaceNets(f, lo, hi, h), 2, e);
  if (raw.I.length / 3 > target) {
    // Где цвет меняется резко (пятна, обводка глаз, нос), вершины держатся на месте.
    const fine = skin(blobs, raw.P, raw.I, e, soft);
    const diff = new Float64Array(raw.P.length);
    for (let t = 0; t < raw.I.length; t += 3) {
      for (let q = 0; q < 3; q++) {
        const a = raw.I[t + q], b = raw.I[t + ((q + 1) % 3)];
        const d = Math.abs(fine.c[a * 3] - fine.c[b * 3]) + Math.abs(fine.c[a * 3 + 1] - fine.c[b * 3 + 1]) + Math.abs(fine.c[a * 3 + 2] - fine.c[b * 3 + 2]);
        if (d > diff[a]) diff[a] = d;
        if (d > diff[b]) diff[b] = d;
      }
    }
    const area = h * h * 0.5;
    const pins = Array.from(diff, (d) => (d > 0.04 ? area * colorPin * Math.min(1, d / 0.15) : 0));
    raw = decimate(raw, target, care, pins);
  }
  const Q = raw.P.map((p) => projectTo(f, p, e));
  return skin(blobs, Q, raw.I, e, soft);
}

/** Нормали, окрас и веса костей для точек на поверхности поля. */
export function skin(blobs: Blob[], Q: Vec3[], I: number[], e: number, soft: number): SkinnedGeo {
  const f = (p: Vec3) => field(blobs, p);
  const out: SkinnedGeo = { p: [], n: [], i: I, c: [], joints: [], weights: [] };
  const solid = blobs.filter((b) => !b.carve);
  for (const p of Q) {
    const n = fieldNormal(f, p, e);
    out.p.push(...p);
    out.n.push(...n);
    // Вклад фигур: чем ближе фигура к этой точке поверхности, тем больше её вес и её окрас.
    const ds = solid.map((b) => shapeDist(b.shape, p));
    const dmin = Math.min(...ds);
    let wsum = 0;
    const col: Vec3 = [0, 0, 0];
    const byBone = new Map<number, number>();
    solid.forEach((b, k) => {
      const w = Math.exp(-Math.max(0, ds[k] - dmin) / Math.max(soft, b.blend * 0.5));
      if (w < 1e-3) return;
      wsum += w;
      const c = b.paint(p, n);
      col[0] += c[0] * w; col[1] += c[1] * w; col[2] += c[2] * w;
      byBone.set(b.bone, (byBone.get(b.bone) ?? 0) + w);
    });
    out.c.push(col[0] / wsum, col[1] / wsum, col[2] / wsum);
    const top = [...byBone.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).filter(([, w], q, arr) => q === 0 || w > arr[0][1] * 0.04);
    const tw = top.reduce((s, [, w]) => s + w, 0);
    for (let q = 0; q < 4; q++) {
      out.joints.push(top[q]?.[0] ?? 0);
      out.weights.push(top[q] ? top[q][1] / tw : 0);
    }
  }
  return out;
}

/** Плавный шум 3D (значения в решётке, кубическая интерполяция) — пятна окраса, шерсть, мох. */
export function noise3(p: Vec3, seed = 0): number {
  const h = (x: number, y: number, z: number) => {
    let v = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 2147483647);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  const fx = Math.floor(p[0]), fy = Math.floor(p[1]), fz = Math.floor(p[2]);
  const s = (t: number) => t * t * (3 - 2 * t);
  const tx = s(p[0] - fx), ty = s(p[1] - fy), tz = s(p[2] - fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(fx, fy, fz), h(fx + 1, fy, fz), tx), l(h(fx, fy + 1, fz), h(fx + 1, fy + 1, fz), tx), ty),
    l(l(h(fx, fy, fz + 1), h(fx + 1, fy, fz + 1), tx), l(h(fx, fy + 1, fz + 1), h(fx + 1, fy + 1, fz + 1), tx), ty),
    tz,
  );
}
