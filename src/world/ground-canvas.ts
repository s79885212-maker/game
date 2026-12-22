// Кисти для рисованных текстур земли (ground-drawings.ts): холст с тоном и высотой, мягкие пятна, ячейки, мазки травы,
// листья, камни. Всё повторяется через край холста, поэтому рисунок бесшовный. Без зависимостей и Node API.

import { hash } from './noise.ts';

/** Высота (0..1), с которой в рисунке начинается второй цвет слоя: камешек, упавший лист, мох (ground.json → accent). */
export const STONE = 0.66;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Поток случайных чисел 0..1 от сида. */
export function random(seed: number): () => number {
  let k = 0;
  return () => hash(k++, seed * 7 + 3, seed);
}

/**
 * Округлые пятна 0..1 с повтором через period: наклоны в узлах вместо значений (шум Перлина), поэтому
 * пятна не вытягиваются вдоль осей квадратиками, как у обычного мягкого шума.
 */
export function blobs(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const g = (i: number, j: number) => {
    const a = hash(wrap(ix + i, period), wrap(iy + j, period), seed) * Math.PI * 2;
    return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j);
  };
  const u = f(fx), v = f(fy);
  const top = g(0, 0) * (1 - u) + g(1, 0) * u, low = g(0, 1) * (1 - u) + g(1, 1) * u;
  return clamp01(0.5 + (top * (1 - v) + low * v) * 0.8);
}

/** Холст текстуры: тон и высота 0..1. */
export interface Field {
  n: number;
  tone: Float32Array;
  height: Float32Array;
}

/** Обходит пиксели квадрата вокруг (x, y) с переходом через край: put(номер пикселя, dx, dy). */
export function stamp(n: number, x: number, y: number, reach: number, put: (i: number, dx: number, dy: number) => void) {
  const r = Math.ceil(reach);
  const cx = Math.floor(x), cy = Math.floor(y);
  for (let j = -r; j <= r; j++) {
    const row = wrap(cy + j, n) * n;
    for (let i = -r; i <= r; i++) put(row + wrap(cx + i, n), cx + i + 0.5 - x, cy + j + 0.5 - y);
  }
}

/** Ячейки Вороного с повтором: расстояние до ближнего и второго центра, номер ячейки и сдвиг от её центра. */
export function cells(x: number, y: number, cx: number, cy: number, seed: number, jitter = 0.35): { d1: number; d2: number; id: number; dx: number; dy: number } {
  const out = { d1: 9, d2: 9, id: 0, dx: 0, dy: 0 };
  const jx = Math.floor(x), jy = Math.floor(y);
  for (let j = jy - 1; j <= jy + 1; j++) {
    for (let i = jx - 1; i <= jx + 1; i++) {
      const wi = wrap(i, cx), wj = wrap(j, cy);
      const px = i + 0.5 + (hash(wi, wj, seed) - 0.5) * 2 * jitter, py = j + 0.5 + (hash(wi, wj, seed + 1) - 0.5) * 2 * jitter;
      const d = Math.hypot(px - x, py - y);
      if (d < out.d1) Object.assign(out, { d2: out.d1, d1: d, id: wi + wj * cx, dx: x - px, dy: y - py });
      else if (d < out.d2) out.d2 = d;
    }
  }
  return out;
}

/** Травинка мазком: основание (x, y), угол, длина и ширина в пикселях; у корня темнее, к кончику светлее и выше. */
export function blade(f: Field, x: number, y: number, ang: number, len: number, wid: number, tone: number, height: number, bend: number) {
  const { n } = f;
  const dx = Math.cos(ang), dy = Math.sin(ang);
  // Прямоугольник вокруг мазка: основание, кончик (с изгибом) и ширина.
  const tx = x + dx * len - dy * bend * len, ty = y + dy * len + dx * bend * len;
  const x0 = Math.floor(Math.min(x, tx) - wid), x1 = Math.ceil(Math.max(x, tx) + wid);
  const y0 = Math.floor(Math.min(y, ty) - wid), y1 = Math.ceil(Math.max(y, ty) + wid);
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const rx = px + 0.5 - x, ry = py + 0.5 - y;
      const t = (rx * dx + ry * dy) / len;
      if (t <= 0 || t >= 1) continue;
      const c = -rx * dy + ry * dx - bend * len * t * t;
      if (Math.abs(c) > wid * 0.5 + 1) continue;
      // Широкая у первой трети, острый кончик.
      const w = wid * 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t * 0.94 + 0.06, 0.62)), 0.8);
      const cover = clamp01(w - Math.abs(c) + 0.5) * smooth(0, 0.12, t);
      if (cover <= 0) continue;
      // Половина у прожилки чуть темнее — лист сложен, форма читается без мелких деталей.
      const v = tone - 0.16 * (1 - t) + (c > 0 ? -0.045 : 0.03);
      const h = height * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1))) + 0.1 * (1 - Math.abs(c) / (w + 0.5));
      const i = wrap(px, n) + wrap(py, n) * n;
      f.tone[i] += (v - f.tone[i]) * cover;
      f.height[i] += (h - f.height[i]) * cover;
    }
  }
}

/** Листик клевера — три круглые доли. */
export function clover(f: Field, x: number, y: number, ang: number, r: number, tone: number, height: number) {
  for (let k = 0; k < 3; k++) {
    const a = ang + (k * Math.PI * 2) / 3;
    const cx = x + Math.cos(a) * r * 0.95, cy = y + Math.sin(a) * r * 0.95;
    stamp(f.n, cx, cy, r + 1, (i, dx, dy) => {
      const d = Math.hypot(dx, dy);
      const cover = clamp01(r - d + 0.5);
      if (cover <= 0) return;
      const inner = (dx * Math.cos(a) + dy * Math.sin(a)) / r; // −1 у стебля, 1 у края
      const v = tone + 0.07 * inner + (Math.abs(inner - 0.1) < 0.16 ? 0.05 : 0); // светлая подкова, как у клевера
      f.tone[i] += (v - f.tone[i]) * cover;
      f.height[i] += (height + 0.08 * (1 - (d / r) ** 2) - f.height[i]) * cover;
    });
  }
}

/** Камешек: скруглённая неровная форма с плоским верхом; под ним — тёмная полоска тени на земле. */
export function stone(f: Field, x: number, y: number, r: number, rnd: () => number) {
  const ang = rnd() * Math.PI, squash = 0.62 + rnd() * 0.3;
  const a1 = rnd() * 6.3, a2 = rnd() * 6.3, tone = 0.5 + (rnd() - 0.5) * 0.34;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  stamp(f.n, x, y, r * 1.6 + 2, (i, dx, dy) => {
    const lx = dx * ca + dy * sa, ly = (-dx * sa + dy * ca) / squash;
    const th = Math.atan2(ly, lx);
    const rim = r * (1 + 0.1 * Math.sin(th * 2 + a1) + 0.07 * Math.sin(th * 3 + a2));
    const d = Math.hypot(lx, ly) / rim;
    // Ямка вокруг: земля чуть просела, у самого камня темнее.
    const dent = 1 - smooth(1, 1.45, d);
    if (d >= 1 && dent > 0) {
      f.tone[i] -= 0.2 * dent * (1 - f.tone[i] * 0.3);
      f.height[i] -= 0.1 * dent;
    }
    const cover = clamp01((1 - d) * r + 0.5);
    if (cover <= 0) return;
    const dome = 1 - Math.pow(Math.min(1, d), 3.2);
    f.height[i] += (STONE + 0.06 + 0.26 * dome - f.height[i]) * cover;
    f.tone[i] += (tone + 0.08 * dome - f.tone[i]) * cover;
  });
}

/** Упавший лист: овал с острым кончиком и прожилкой, лежит чуть выше земли. */
export function leaf(f: Field, x: number, y: number, ang: number, len: number, wid: number, tone: number, height: number) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  stamp(f.n, x, y, len * 0.5 + 2, (i, dx, dy) => {
    const t = (dx * ca + dy * sa) / len + 0.5, c = -dx * sa + dy * ca;
    if (t < 0 || t > 1) return;
    const w = wid * 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.8);
    const cover = clamp01(w - Math.abs(c) + 0.5);
    if (cover <= 0) return;
    const vein = Math.abs(c) < Math.max(0.6, wid * 0.05) ? -0.12 : 0;
    f.tone[i] += (tone + (c > 0 ? -0.05 : 0.05) + vein - f.tone[i]) * cover;
    f.height[i] += (height + 0.12 * (Math.abs(c) / (w + 0.5)) - f.height[i]) * cover;
  });
}
