// Рисованные бесшовные текстуры земли: луг (meadow), утоптанная земля (earth) и общий мягкий шум (noise).
// Рисуются кодом, без чужих картинок. Стиль — docs/art/style-guide.md: гладкие пятна и формы, без фото и мелкой грязи.
//
// Цвета в текстуре нет: его даёт палитра (цвет поверхности из area.json, оттенки из data/ground.json). В каналах —
//   R, G — наклон поверхности по x и z (128 — ровно), из него шейдер считает рельеф от солнца;
//   B    — тон: 128 — основной цвет, темнее — к тёмному оттенку, светлее — к светлому (в среднем ровно 128);
//   A    — высота 0..255. У земли всё выше STONE — камешек (шейдер красит его в цвет камня).
// noise — четыре независимых мягких шума в четырёх каналах: из них шейдер собирает рваный край дороги и пятна.
// Шум — текстурой, а не формулой: так песочница, Unity и снимки рисуют одни и те же клочья на одних местах.
//
// Без зависимостей и Node API: песочница рисует текстуры сама при загрузке, npm run terrain пишет их в PNG для Unity.

import { hash } from './noise.ts';

export interface GroundTexture {
  size: number;
  /** RGBA подряд, строка за строкой; u — вправо, v — вниз. */
  data: Uint8Array;
}

export type GroundLayer = 'meadow' | 'earth';

/** Высота (0..1), с которой в текстуре земли начинается камешек. */
export const STONE = 0.66;
export const NOISE_SIZE = 256;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Поток случайных чисел 0..1 от сида. */
function random(seed: number): () => number {
  let k = 0;
  return () => hash(k++, seed * 7 + 3, seed);
}

/** Мягкий шум 0..1, который повторяется через period клеток решётки: края текстуры сходятся. */
function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const fx = f(x - ix), fy = f(y - iy);
  const h = (i: number, j: number) => hash(wrap(i, period), wrap(j, period), seed);
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/**
 * Округлые пятна 0..1 с повтором через period: наклоны в узлах вместо значений (шум Перлина), поэтому
 * пятна не вытягиваются вдоль осей квадратиками, как у обычного мягкого шума.
 */
function blobs(x: number, y: number, period: number, seed: number): number {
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
interface Field {
  n: number;
  tone: Float32Array;
  height: Float32Array;
}

/** Обходит пиксели квадрата вокруг (x, y) с переходом через край: put(номер пикселя, dx, dy). */
function stamp(n: number, x: number, y: number, reach: number, put: (i: number, dx: number, dy: number) => void) {
  const r = Math.ceil(reach);
  const cx = Math.floor(x), cy = Math.floor(y);
  for (let j = -r; j <= r; j++) {
    const row = wrap(cy + j, n) * n;
    for (let i = -r; i <= r; i++) put(row + wrap(cx + i, n), cx + i + 0.5 - x, cy + j + 0.5 - y);
  }
}

// ---------- луг ----------

/** Травинка мазком: основание (x, y), угол, длина и ширина в пикселях; у корня темнее, к кончику светлее и выше. */
function blade(f: Field, x: number, y: number, ang: number, len: number, wid: number, tone: number, height: number, bend: number) {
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
function clover(f: Field, x: number, y: number, ang: number, r: number, tone: number, height: number) {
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

function drawMeadow(n: number, tile: number, seed: number): Field {
  const f: Field = { n, tone: new Float32Array(n * n).fill(0.24), height: new Float32Array(n * n).fill(0.08) };
  const rnd = random(seed);
  const px = n / tile; // пикселей в метре
  // Слои снизу вверх: нижние мазки темнее и ниже, верхние светлее. Направление гуляет плавно — трава лежит прядями.
  const layers = [
    { perM: 420, tone: 0.36, height: 0.22, len: [0.14, 0.24], wid: [0.026, 0.042] },
    { perM: 300, tone: 0.48, height: 0.45, len: [0.12, 0.21], wid: [0.02, 0.034] },
    { perM: 110, tone: 0.62, height: 0.7, len: [0.09, 0.18], wid: [0.014, 0.025] },
  ];
  layers.forEach((l, k) => {
    const count = Math.round(l.perM * tile * tile);
    for (let i = 0; i < count; i++) {
      const x = rnd() * n, y = rnd() * n;
      const lock = blobs((x / n) * 4, (y / n) * 4, 4, seed + 11);
      const patch = blobs((x / n) * 4, (y / n) * 4, 4, seed + 23); // пятна посветлее и потемнее
      if (k === 2 && patch < 0.42) continue; // верхних светлых травинок местами нет — остаются спокойные тёмные пятна
      const ang = lock * Math.PI * 5 + (rnd() - 0.5) * 1.5;
      const len = (l.len[0] + (l.len[1] - l.len[0]) * rnd()) * px;
      const wid = (l.wid[0] + (l.wid[1] - l.wid[0]) * rnd()) * px;
      blade(f, x, y, ang, len, wid, l.tone + (patch - 0.5) * 0.3 + (rnd() - 0.5) * 0.12, l.height, (rnd() - 0.5) * 0.35);
    }
    if (k !== 1) return;
    // Клевер — куртинами между средним и верхним слоем травы.
    for (let c = 0; c < 9; c++) {
      const cx = rnd() * n, cy = rnd() * n, spread = (0.12 + rnd() * 0.14) * px;
      for (let i = 0; i < 26; i++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * spread;
        clover(f, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rnd() * 6.3, (0.011 + rnd() * 0.006) * px, 0.5 + rnd() * 0.16, 0.6);
      }
    }
  });
  return f;
}

// ---------- утоптанная земля ----------

/** Камешек: скруглённая неровная форма с плоским верхом; под ним — тёмная полоска тени на земле. */
function stone(f: Field, x: number, y: number, r: number, rnd: () => number) {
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

function drawEarth(n: number, tile: number, seed: number): Field {
  const f: Field = { n, tone: new Float32Array(n * n), height: new Float32Array(n * n) };
  const rnd = random(seed);
  const px = n / tile;
  // Плитки подсохшей земли: ячейки Вороного с гнутыми границами; трещины — только пятнами, где земля пересохла.
  const cells = Math.max(3, Math.round(tile / 0.36));
  const site = (i: number, j: number): [number, number] => {
    const wi = wrap(i, cells), wj = wrap(j, cells);
    return [i + 0.15 + hash(wi, wj, seed + 41) * 0.7, j + 0.15 + hash(wi, wj, seed + 43) * 0.7];
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = x + y * n;
      const u = x / n, v = y / n;
      const broad = blobs(u * 4, v * 4, 4, seed + 1) * 0.6 + blobs(u * 9, v * 9, 9, seed + 2) * 0.4;
      const small = blobs(u * 23, v * 23, 23, seed + 3);
      // Пятна «кистью»: мягкие ступени, а не ровный градиент.
      const steps = smooth(0.4, 0.46, broad) * 0.5 + smooth(0.55, 0.61, broad) * 0.5;
      let tone = 0.41 + steps * 0.17 + (smooth(0.6, 0.68, small) + smooth(0.32, 0.4, small) - 1) * 0.045;
      let h = 0.3 + (broad - 0.5) * 0.24 + (small - 0.5) * 0.12;
      const wx = u * cells + (blobs(u * 11, v * 11, 11, seed + 5) - 0.5) * 0.7;
      const wy = v * cells + (blobs(u * 11, v * 11, 11, seed + 6) - 0.5) * 0.7;
      let d1 = 9, d2 = 9;
      for (let j = Math.floor(wy) - 1; j <= Math.floor(wy) + 1; j++) {
        for (let k = Math.floor(wx) - 1; k <= Math.floor(wx) + 1; k++) {
          const s = site(k, j);
          const d = Math.hypot(s[0] - wx, s[1] - wy);
          if (d < d1) [d1, d2] = [d, d1];
          else if (d < d2) d2 = d;
        }
      }
      const dry = smooth(0.56, 0.78, blobs(u * 3, v * 3, 3, seed + 7));
      const gap = d2 - d1; // 0 на границе плиток
      const width = 0.034 * dry; // трещина сужается к краю сухого пятна
      const crack = width > 0.004 ? 1 - smooth(width * 0.45, width, gap) : 0;
      const lip = (1 - smooth(width, width + 0.12, gap)) * dry; // края плитки чуть приподняты
      tone += lip * 0.06 - crack * 0.26;
      h += lip * 0.07 - crack * 0.22;
      f.tone[i] = tone;
      f.height[i] = clamp01(h);
    }
  }
  // Камешки: россыпями разного размера, крупных мало.
  const count = Math.round(42 * tile * tile);
  for (let k = 0; k < count; k++) {
    const x = rnd() * n, y = rnd() * n;
    if (blobs((x / n) * 3, (y / n) * 3, 3, seed + 9) < 0.5 && rnd() < 0.85) continue;
    const big = rnd();
    stone(f, x, y, (0.008 + 0.034 * big ** 4) * px, rnd);
  }
  return f;
}

// ---------- сборка каналов ----------

/** Тон и высота → RGBA: наклоны из высоты (relief — перепад высот текстуры, м), средний тон ровно 0,5. */
function pack(f: Field, tile: number, relief: number): GroundTexture {
  const { n } = f;
  const mean = f.tone.reduce((s, v) => s + v, 0) / f.tone.length;
  const data = new Uint8Array(n * n * 4);
  const step = (2 * tile) / n; // метров между соседями слева и справа
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = x + y * n;
      const sx = ((f.height[wrap(x - 1, n) + y * n] - f.height[wrap(x + 1, n) + y * n]) * relief) / step;
      const sz = ((f.height[x + wrap(y - 1, n) * n] - f.height[x + wrap(y + 1, n) * n]) * relief) / step;
      const l = Math.hypot(sx, 1, sz);
      data[i * 4] = Math.round((sx / l) * 127 + 128);
      data[i * 4 + 1] = Math.round((sz / l) * 127 + 128);
      data[i * 4 + 2] = Math.round(clamp01(f.tone[i] - mean + 0.502) * 255);
      data[i * 4 + 3] = Math.round(clamp01(f.height[i]) * 255);
    }
  }
  return { size: n, data };
}

/** Текстура слоя. size — сторона в пикселях, tile — сторона в метрах мира, relief — перепад высот в ней, м. */
export function groundTexture(layer: GroundLayer, size: number, p: { tile: number; relief: number; seed: number }): GroundTexture {
  return pack(layer === 'meadow' ? drawMeadow(size, p.tile, p.seed) : drawEarth(size, p.tile, p.seed), p.tile, p.relief);
}

/** Мягкий шум: четыре канала, каждый — два слоя плавных пятен, края сходятся. 16 крупных пятен на сторону. */
export function noiseTexture(seed: number): GroundTexture {
  const n = NOISE_SIZE;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      for (let c = 0; c < 4; c++) {
        const v = periodicNoise((x / n) * 16, (y / n) * 16, 16, seed + c * 5) * 0.72 + periodicNoise((x / n) * 40, (y / n) * 40, 40, seed + c * 5 + 1) * 0.28;
        // Растягиваем: у суммы шумов края 0 и 1 почти не встречаются.
        data[(x + y * n) * 4 + c] = Math.round(clamp01((v - 0.5) * 1.5 + 0.5) * 255);
      }
    }
  }
  return { size: n, data };
}
