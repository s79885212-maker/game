// Текстура листвы для крон и кустов (стиль Genshin: крона из «пучков» листьев с прозрачными краями).
// Рисуется кодом, без чужих картинок: npm run models → art/models/nature/textures/foliage.png.
//
// Атлас 1024×1024, четыре участка по 512×512 (координаты как в glTF: u вправо, v вниз):
//   broad  — пучок широких листьев (дуб, кусты, заросли, изгородь);
//   small  — пучок мелких круглых листьев на тонких веточках (берёза);
//   pine   — пучок длинной хвои веером из веточки (сосна);
//   frond  — еловая лапа: веточка слева направо, хвоя по обе стороны.
// Картинка серая с прозрачностью: цвет даёт краска и цвета вершин, текстура — силуэт пучка
// и светотень внутри (задние листья темнее, кончики светлее, прожилка). Поэтому один атлас
// годится на все породы и все оттенки листвы.

import { random } from './mesh.ts';

export const ATLAS_SIZE = 1024;
export const ATLAS_FILE = 'textures/foliage.png';

/** Участок атласа в долях (u0, v0) — левый верхний угол, (u1, v1) — правый нижний. */
export interface Region {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export type RegionName = 'broad' | 'small' | 'pine' | 'frond';

// Отступ 6 пикселей внутри участка: на дальних mip-уровнях соседний участок не «протекает».
const pad = 6 / ATLAS_SIZE;
/** Полоса под участком broad (пиксели 476..506 по y, 8..504 по x) — белая и сплошная: множитель 1 для коры и сердцевины крон. */
const SOLID_Y0 = 476, SOLID_Y1 = 506;
export const REGIONS: Record<RegionName, Region> = {
  broad: { u0: 0 + pad, v0: 0 + pad, u1: 0.5 - pad, v1: (SOLID_Y0 - 8) / ATLAS_SIZE },
  small: { u0: 0.5 + pad, v0: 0 + pad, u1: 1 - pad, v1: 0.5 - pad },
  pine: { u0: 0 + pad, v0: 0.5 + pad, u1: 0.5 - pad, v1: 1 - pad },
  frond: { u0: 0.5 + pad, v0: 0.5 + pad, u1: 1 - pad, v1: 1 - pad },
};

/**
 * Точка сплошной полосы: сердцевина кроны (тёмный объём внутри, чтобы не было сквозных дыр) берёт
 * uv отсюда и рисуется тем же материалом, что и листья, — одна отрисовка на всю листву дерева.
 */
export const SOLID_UV: [number, number] = [0.25, (SOLID_Y0 + SOLID_Y1) / 2 / ATLAS_SIZE];

/** Атлас: rgba 0..1 (rgb одинаковые — светлота), размер ATLAS_SIZE². */
export interface Atlas {
  size: number;
  shade: Float32Array;
  alpha: Float32Array;
}

const TILE = ATLAS_SIZE / 2;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Рисует лист (или хвоинку, веточку) в атлас поверх уже нарисованного.
 * (x, y) — основание в пикселях атласа, ang — куда растёт (рад, 0 — вправо, π/2 — вниз),
 * len и wid — длина и ширина в пикселях, round — форма (0 — острый ланцет, 1 — почти круг),
 * shade — светлота 0..1, tip — насколько светлее к кончику, vein — прожилка.
 */
function leaf(a: Atlas, x: number, y: number, ang: number, len: number, wid: number, shade: number, { round = 0.5, tip = 0.15, vein = 0.12, fold = 0.06, bend = 0 } = {}) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const reach = len + wid;
  const x0 = Math.max(0, Math.floor(x - reach)), x1 = Math.min(a.size - 1, Math.ceil(x + reach));
  const y0 = Math.max(0, Math.floor(y - reach)), y1 = Math.min(a.size - 1, Math.ceil(y + reach));
  const half = wid / 2;
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const rx = px + 0.5 - x, ry = py + 0.5 - y;
      const s = rx * dx + ry * dy; // вдоль листа
      let c = -rx * dy + ry * dx; // поперёк
      const t = s / len;
      if (t < -0.05 || t > 1.05) continue;
      c -= bend * len * t * t; // лист изогнут дугой
      // Ширина по длине: острый кончик, у основания черешок. round поднимает плечи листа.
      const tt = clamp01(t);
      const prof = Math.pow(Math.sin(Math.PI * Math.pow(tt, 0.85)), 0.55 + 0.6 * (1 - round)) * (1 - 0.2 * tt);
      const w = half * prof;
      const d = Math.abs(c) - w;
      // Сглаженный край: покрытие пикселя по расстоянию до края (поперёк и по концам).
      const edge = clamp01(0.5 - d) * clamp01(s + 0.5) * clamp01(len - s + 0.5);
      if (edge <= 0) continue;
      let v = shade * (1 - tip + tip * (0.4 + 0.6 * tt));
      if (Math.abs(c) < Math.max(0.7, wid * 0.05) && tt > 0.05 && tt < 0.9) v *= 1 - vein; // прожилка
      if (c > 0) v *= 1 - fold; // лист чуть сложен вдоль прожилки: одна половина темнее
      v *= 0.9 + 0.1 * clamp01(1 - Math.abs(c) / (w + 0.01)); // к краю чуть темнее — объём
      const i = px + py * a.size;
      const al = edge;
      const outA = al + a.alpha[i] * (1 - al);
      a.shade[i] = outA > 0 ? (v * al + a.shade[i] * a.alpha[i] * (1 - al)) / outA : v;
      a.alpha[i] = outA;
    }
  }
}

/** Тонкая веточка ломаной: цепочка узких «листьев». */
function twig(a: Atlas, pts: [number, number][], w0: number, w1: number, shade: number) {
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
    const t = (k - 1) / Math.max(1, pts.length - 1);
    const w = w0 + (w1 - w0) * t;
    leaf(a, ax, ay, Math.atan2(by - ay, bx - ax), Math.hypot(bx - ax, by - ay) + w, w * 2.2, shade, { round: 1, tip: 0, vein: 0, fold: 0 });
  }
}

/** Пучок широких листьев: листья от центра наружу, задние темнее, верхние и передние светлее. */
function drawBroad(a: Atlas, ox: number, oy: number) {
  const rand = random(9101);
  const cx = ox + TILE / 2, cy = oy + TILE * 0.46;
  const R = TILE * 0.34;
  // Веточки под листьями — чтобы в просветах читалось дерево, а не пустота.
  for (let k = 0; k < 5; k++) {
    const ang = -Math.PI / 2 + (k - 2) * 0.55 + (rand() - 0.5) * 0.3;
    const L = R * (0.75 + rand() * 0.25);
    twig(a, [[cx, cy + R * 0.55], [cx + Math.cos(ang) * L * 0.5, cy + R * 0.55 + Math.sin(ang) * L * 0.5], [cx + Math.cos(ang) * L, cy + R * 0.5 + Math.sin(ang) * L]], 3.2, 1.2, 0.32);
  }
  // Слои листьев: от задних (тёмных, ближе к центру) к передним (светлым, по краю и сверху).
  const leaves: { x: number; y: number; ang: number; len: number; z: number }[] = [];
  for (let k = 0; k < 110; k++) {
    const ang = rand() * Math.PI * 2;
    const rr = R * Math.sqrt(rand()) * 0.86;
    const x = cx + Math.cos(ang) * rr, y = cy + Math.sin(ang) * rr * 0.92;
    const out = Math.atan2(y - cy, x - cx);
    // Лист растёт наружу с разбросом; нижние слегка свисают.
    const dir = out + (rand() - 0.5) * 1.1 + (Math.sin(out) > 0 ? 0.25 : 0);
    const len = TILE * (0.13 + rand() * 0.07);
    leaves.push({ x, y, ang: dir, len, z: rr / R + rand() * 0.35 - (y - cy) / R * 0.35 });
  }
  leaves.sort((p, q) => p.z - q.z);
  for (const l of leaves) {
    const top = clamp01(0.5 - (l.y - cy) / (R * 2.2));
    const shade = 0.5 + 0.32 * clamp01(l.z / 1.2) + 0.18 * top + (rand() - 0.5) * 0.08;
    leaf(a, l.x - Math.cos(l.ang) * l.len * 0.45, l.y - Math.sin(l.ang) * l.len * 0.45, l.ang, l.len, l.len * (0.46 + rand() * 0.1), Math.min(1, shade), { round: 0.55, tip: 0.18, vein: 0.14, fold: 0.07, bend: (rand() - 0.5) * 0.18 });
  }
}

/** Пучок берёзы: тонкие свисающие веточки, по ним мелкие круглые листья с зубчиком на конце. */
function drawSmall(a: Atlas, ox: number, oy: number) {
  const rand = random(9203);
  const cx = ox + TILE / 2, top = oy + TILE * 0.08;
  const stems = 7;
  const leaves: { x: number; y: number; ang: number; len: number; z: number }[] = [];
  for (let s = 0; s < stems; s++) {
    // Веточки из верхней точки расходятся и свисают дугой.
    const spread = (s / (stems - 1) - 0.5) * 2;
    const pts: [number, number][] = [];
    const L = TILE * (0.72 + rand() * 0.18);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      pts.push([cx + spread * TILE * 0.36 * Math.sin(t * 1.4) + (rand() - 0.5) * 3, top + L * t * (0.75 + 0.25 * t)]);
    }
    twig(a, pts, 1.8, 0.8, 0.3);
    for (let k = 1; k < 13; k++) {
      const t = k / 13;
      const fi = t * 8, i0 = Math.floor(fi), f = fi - i0;
      const p0 = pts[i0], p1 = pts[Math.min(8, i0 + 1)];
      const x = p0[0] + (p1[0] - p0[0]) * f, y = p0[1] + (p1[1] - p0[1]) * f;
      const side = k % 2 ? 1 : -1;
      const ang = Math.PI / 2 + side * (0.6 + rand() * 0.7) - spread * 0.3;
      leaves.push({ x, y, ang, len: TILE * (0.1 + rand() * 0.045) * (1 - 0.25 * t), z: rand() });
    }
  }
  leaves.sort((p, q) => p.z - q.z);
  for (const l of leaves) leaf(a, l.x, l.y, l.ang, l.len, l.len * 0.72, 0.55 + 0.45 * l.z, { round: 0.85, tip: 0.12, vein: 0.1, fold: 0.08 });
}

/** Пучок сосны: веточка снизу вверх, из неё веерами длинная хвоя. */
function drawPine(a: Atlas, ox: number, oy: number) {
  const rand = random(9307);
  const bx = ox + TILE / 2, by = oy + TILE * 0.96;
  const stemTop: [number, number] = [bx + TILE * 0.03, oy + TILE * 0.3];
  twig(a, [[bx, by], [(bx + stemTop[0]) / 2 - 4, (by + stemTop[1]) / 2], stemTop], 5, 2.5, 0.35);
  // Несколько «кистей» хвои вдоль веточки: нижние шире и темнее, верхняя — светлая.
  const brushes = 5;
  for (let b = 0; b < brushes; b++) {
    const t = 0.25 + (0.75 * b) / (brushes - 1);
    const x = bx + (stemTop[0] - bx) * t, y = by + (stemTop[1] - by) * t;
    const n = 34 + b * 4;
    const spread = 1.35 - 0.55 * t;
    const len = TILE * (0.3 - 0.06 * t);
    for (let k = 0; k < n; k++) {
      const u = (k + rand()) / n - 0.5;
      const ang = -Math.PI / 2 + u * 2 * spread + (rand() - 0.5) * 0.12;
      const l = len * (0.65 + rand() * 0.4) * (1 - 0.3 * Math.abs(u));
      const shade = 0.45 + 0.35 * t + 0.2 * rand();
      leaf(a, x, y, ang, l, 4.2 + rand() * 1.5, Math.min(1, shade), { round: 0.9, tip: 0.3, vein: 0, fold: 0.1, bend: (rand() - 0.5) * 0.12 + u * 0.08 });
    }
  }
}

/** Еловая лапа: веточка слева направо с прогибом, по сторонам короткая хвоя и боковые веточки. */
function drawFrond(a: Atlas, ox: number, oy: number) {
  const rand = random(9409);
  const x0 = ox + TILE * 0.03, x1 = ox + TILE * 0.9, y0 = oy + TILE * 0.36;
  const axis = (t: number): [number, number] => [x0 + (x1 - x0) * t, y0 + TILE * 0.12 * Math.sin(Math.PI * t * 0.9) + TILE * 0.05 * t];
  twig(a, Array.from({ length: 9 }, (_, k) => axis(k / 8)), 4.5, 1.5, 0.32);
  // Боковые веточки: вперёд и вбок, тоже в хвое.
  const branches: { p: [number, number]; ang: number; len: number }[] = [];
  for (let k = 1; k < 9; k++) {
    const t = k / 9;
    for (const side of [-1, 1]) {
      const p = axis(t);
      const ang = side * (0.75 + rand() * 0.2) + 0.08;
      branches.push({ p, ang, len: TILE * 0.34 * (1 - 0.55 * t) * (0.8 + rand() * 0.3) });
    }
  }
  const needles = (p: [number, number], ang: number, len: number, density: number, shade0: number) => {
    const n = Math.round(len / 2.6 * density);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const x = p[0] + Math.cos(ang) * len * t, y = p[1] + Math.sin(ang) * len * t;
      for (const side of [-1, 1]) {
        const na = ang + side * (0.85 + rand() * 0.35);
        const nl = TILE * 0.065 * (1 - 0.45 * t) * (0.8 + rand() * 0.4);
        leaf(a, x, y, na, nl, 3.6 + rand(), Math.min(1, shade0 + 0.25 * t + rand() * 0.15), { round: 0.9, tip: 0.3, vein: 0, fold: 0.12 });
      }
    }
  };
  for (const b of branches) {
    twig(a, [b.p, [b.p[0] + Math.cos(b.ang) * b.len, b.p[1] + Math.sin(b.ang) * b.len]], 2.2, 1, 0.32);
    needles(b.p, b.ang, b.len, 1, 0.48);
  }
  const L = x1 - x0;
  needles([x0, y0], 0.12, L * 0.98, 1.15, 0.55);
}

/**
 * Рисует атлас. Под прозрачными местами — средний серый (а не чёрный): на дальних mip-уровнях
 * край листьев не темнеет. Прозрачность на mip-уровнях Unity сохраняет сама (mipMapsPreserveCoverage).
 */
export function foliageAtlas(): Atlas {
  const size = ATLAS_SIZE;
  const a: Atlas = { size, shade: new Float32Array(size * size), alpha: new Float32Array(size * size) };
  drawBroad(a, 0, 0);
  drawSmall(a, TILE, 0);
  drawPine(a, 0, TILE);
  drawFrond(a, TILE, TILE);
  for (let y = SOLID_Y0; y < SOLID_Y1; y++) for (let x = 8; x < TILE - 8; x++) (a.shade[x + y * size] = 1), (a.alpha[x + y * size] = 1);
  // Цвет под прозрачным — размытый цвет соседних листьев (несколько проходов «расширения»).
  const known = new Float32Array(a.alpha);
  const val = new Float32Array(a.shade);
  for (let pass = 0; pass < 8; pass++) {
    const nk = new Float32Array(known), nv = new Float32Array(val);
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = x + y * size;
        if (known[i] > 0.5) continue;
        let s = 0, w = 0;
        for (const j of [i - 1, i + 1, i - size, i + size]) if (known[j] > 0.01) (s += val[j] * known[j]), (w += known[j]);
        if (w > 0) (nv[i] = s / w), (nk[i] = Math.min(1, w));
      }
    }
    known.set(nk);
    val.set(nv);
  }
  for (let i = 0; i < size * size; i++) if (a.alpha[i] < 0.5) a.shade[i] = known[i] > 0.01 ? val[i] : 0.7;
  return a;
}

/** Атлас как RGBA 8 бит для PNG. */
export function atlasRgba(a: Atlas): Uint8Array {
  const out = new Uint8Array(a.size * a.size * 4);
  for (let i = 0; i < a.size * a.size; i++) {
    // Светлота сжата в 0,62..1: тень и свет кроны дают шейдер и цвет вершин, текстура — только рисунок листьев.
    const v = Math.round((0.62 + 0.38 * clamp01(a.shade[i])) * 255);
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = Math.round(clamp01(a.alpha[i]) * 255);
  }
  return out;
}

/** Точка участка (s, t ∈ 0..1 внутри участка) → uv атласа. */
export const regionUv = (r: Region, s: number, t: number): [number, number] => [r.u0 + (r.u1 - r.u0) * s, r.v0 + (r.v1 - r.v0) * t];
