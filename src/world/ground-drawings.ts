// Рисунки поверхностей земли — по функции на слой: луг, лес, горный луг, пашня, песок, болото, скала, мостовая, плиты
// руин, утоптанная земля. Стиль — docs/art/style-guide.md, раздел 7: гладкие пятна и формы, без фото и мелкой грязи.
// Рисунок — это тон (темнее или светлее цвета места) и высота; цвета и глубину задаёт data/ground.json.

import { hash } from './noise.ts';
import { blade, blobs, cells, clamp01, clover, leaf, random, smooth, STONE, stone, wrap } from './ground-canvas.ts';
import type { Field } from './ground-canvas.ts';

const blank = (n: number, tone: number, height: number): Field => ({ n, tone: new Float32Array(n * n).fill(tone), height: new Float32Array(n * n).fill(height) });
/** Красит холст по точкам: paint(u, v) → [тон, высота], u и v — доли 0..1. */
function fill(f: Field, paint: (u: number, v: number) => [number, number]) {
  for (let y = 0; y < f.n; y++) for (let x = 0; x < f.n; x++) [f.tone[x + y * f.n], f.height[x + y * f.n]] = paint((x + 0.5) / f.n, (y + 0.5) / f.n);
}

function drawMeadow(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0.24, 0.08);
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

function drawEarth(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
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

/** Лесная подстилка: мягкие кочки мха, хвоя вразброс, упавшие листья и пара веточек. */
function drawForest(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
  const rnd = random(seed);
  const px = n / tile;
  fill(f, (u, v) => {
    // Мох — пухлые подушки: у каждой светлый верх и тёмная складка к соседней.
    const wx = (blobs(u * 7, v * 7, 7, seed + 3) - 0.5) * 0.9, wy = (blobs(u * 7, v * 7, 7, seed + 4) - 0.5) * 0.9;
    const c = cells(u * 9 + wx, v * 9 + wy, 9, 9, seed + 5, 0.4);
    const puff = smooth(0, 0.55, c.d2 - c.d1);
    const patch = smooth(0.42, 0.56, blobs(u * 4, v * 4, 4, seed + 6));
    return [0.34 + patch * (0.1 + puff * 0.14) + (blobs(u * 21, v * 21, 21, seed + 7) - 0.5) * 0.1, 0.14 + patch * puff * 0.34 + blobs(u * 5, v * 5, 5, seed + 8) * 0.1];
  });
  // Хвоя: тонкие прямые мазки, гуще там, где мха нет.
  for (let i = 0; i < 230 * tile * tile; i++) {
    const x = rnd() * n, y = rnd() * n;
    if (blobs((x / n) * 4, (y / n) * 4, 4, seed + 6) > 0.5 && rnd() < 0.75) continue;
    blade(f, x, y, rnd() * Math.PI * 2, (0.07 + rnd() * 0.07) * px, 0.009 * px, 0.36 + rnd() * 0.32, 0.38, (rnd() - 0.5) * 0.25);
  }
  // Листья — выше STONE: шейдер красит их бурым (accent).
  for (let i = 0; i < 11 * tile * tile; i++) {
    const x = rnd() * n, y = rnd() * n;
    if (blobs((x / n) * 3, (y / n) * 3, 3, seed + 9) < 0.46 && rnd() < 0.8) continue;
    leaf(f, x, y, rnd() * Math.PI * 2, (0.05 + rnd() * 0.05) * px, (0.026 + rnd() * 0.02) * px, 0.4 + rnd() * 0.35, STONE + 0.08);
  }
  for (let i = 0; i < 1.2 * tile * tile; i++) blade(f, rnd() * n, rnd() * n, rnd() * Math.PI * 2, (0.2 + rnd() * 0.2) * px, 0.022 * px, 0.36, STONE + 0.22, (rnd() - 0.5) * 0.4);
  return f;
}

/** Горный луг: короткая сухая трава куртинами, между ними проплешины с мелкими камнями. */
function drawHighland(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
  const rnd = random(seed);
  const px = n / tile;
  const bare = (x: number, y: number) => blobs((x / n) * 5, (y / n) * 5, 5, seed + 2);
  fill(f, (u, v) => [0.3 + (blobs(u * 11, v * 11, 11, seed + 1) - 0.5) * 0.2, 0.1 + blobs(u * 5, v * 5, 5, seed + 2) * 0.12]);
  for (let i = 0; i < 26 * tile * tile; i++) {
    const x = rnd() * n, y = rnd() * n;
    if (bare(x, y) > 0.47) continue;
    stone(f, x, y, (0.012 + 0.04 * rnd() ** 3) * px, rnd);
  }
  for (const [perM, tone, height] of [[330, 0.4, 0.25], [270, 0.56, 0.42], [90, 0.72, 0.56]]) {
    for (let i = 0; i < perM * tile * tile; i++) {
      const x = rnd() * n, y = rnd() * n;
      if (bare(x, y) < 0.42 + (rnd() - 0.5) * 0.12) continue;
      const lock = blobs((x / n) * 4, (y / n) * 4, 4, seed + 11);
      blade(f, x, y, lock * Math.PI * 5 + (rnd() - 0.5) * 1.8, (0.07 + rnd() * 0.08) * px, (0.012 + rnd() * 0.01) * px, tone + (rnd() - 0.5) * 0.16, height, (rnd() - 0.5) * 0.5);
    }
  }
  return f;
}

/** Пашня: ровные борозды вдоль z с комьями земли и соломой на гребнях. */
function drawField(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
  const rnd = random(seed);
  const px = n / tile;
  const rows = Math.round(tile / 0.55);
  const ridge = (u: number, v: number) => 0.5 - 0.5 * Math.cos((u * rows + (blobs(u * 4, v * 4, 4, seed + 1) - 0.5) * 0.35) * Math.PI * 2);
  fill(f, (u, v) => {
    const r = ridge(u, v);
    // Комья: мелкие подушки, заметнее на склонах борозды.
    const c = cells(u * 26, v * 26, 26, 26, seed + 2, 0.45);
    const clod = smooth(0.02, 0.4, c.d2 - c.d1);
    return [0.23 + r * 0.38 + clod * 0.04 + (hash(c.id, 7, seed) - 0.5) * 0.06, 0.09 + r * 0.42 + clod * 0.035];
  });
  for (let i = 0; i < 260 * tile * tile; i++) {
    const x = rnd() * n, y = rnd() * n;
    const r = ridge(x / n, y / n);
    if (r < 0.55 + rnd() * 0.3) continue;
    blade(f, x, y, Math.PI / 2 + (rnd() - 0.5) * 1.6 + (rnd() < 0.5 ? Math.PI : 0), (0.07 + rnd() * 0.11) * px, (0.011 + rnd() * 0.008) * px, 0.62 + rnd() * 0.25, 0.56 + rnd() * 0.06, (rnd() - 0.5) * 0.3);
  }
  return f;
}

/** Песок: плавная рябь от ветра, гребни раздваиваются; кое-где ракушка или камешек. */
function drawSand(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
  const rnd = random(seed);
  const px = n / tile;
  const waves = Math.round(tile / 0.2);
  fill(f, (u, v) => {
    const bend = (blobs(u * 3, v * 3, 3, seed + 1) - 0.5) * 3.4 + (blobs(u * 8, v * 8, 8, seed + 2) - 0.5) * 0.9;
    const t = v * waves + bend - Math.floor(v * waves + bend);
    // Гребень несимметричный: пологий с ветра, крутой за ним.
    const crest = t < 0.7 ? smooth(0, 0.7, t) : 1 - smooth(0.7, 1, t);
    const calm = smooth(0.3, 0.55, blobs(u * 3, v * 3, 3, seed + 4));
    const soft = blobs(u * 5, v * 5, 5, seed + 5);
    return [0.42 + crest * calm * 0.2 + (smooth(0.4, 0.5, soft) + smooth(0.55, 0.65, soft) - 1) * 0.06, 0.15 + crest * calm * 0.34 + soft * 0.1];
  });
  for (let i = 0; i < 5 * tile * tile; i++) stone(f, rnd() * n, rnd() * n, (0.007 + 0.018 * rnd() ** 3) * px, rnd);
  return f;
}

/** Болото: лужи между кочками, на кочках мокрая трава. Высота ниже 0,2 — вода (ground.json → low). */
function drawMarsh(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
  const rnd = random(seed);
  const px = n / tile;
  const mound = (u: number, v: number) => blobs(u * 4, v * 4, 4, seed + 1) * 0.65 + blobs(u * 9, v * 9, 9, seed + 2) * 0.35;
  fill(f, (u, v) => {
    const m = smooth(0.4, 0.62, mound(u, v));
    return [0.26 + m * 0.2 + (blobs(u * 17, v * 17, 17, seed + 3) - 0.5) * 0.12 * m, 0.08 + m * 0.5];
  });
  for (const [perM, tone, up] of [[300, 0.4, 0.05], [210, 0.56, 0.14], [70, 0.7, 0.24]]) {
    for (let i = 0; i < perM * tile * tile; i++) {
      const x = rnd() * n, y = rnd() * n;
      const m = smooth(0.4, 0.62, mound(x / n, y / n));
      if (m < 0.42 + rnd() * 0.3) continue;
      const lock = blobs((x / n) * 5, (y / n) * 5, 5, seed + 11);
      blade(f, x, y, lock * Math.PI * 5 + (rnd() - 0.5) * 1.6, (0.09 + rnd() * 0.12) * px, (0.014 + rnd() * 0.012) * px, tone + (rnd() - 0.5) * 0.14, 0.12 + m * 0.5 + up, (rnd() - 0.5) * 0.5);
    }
  }
  // Ряска на воде — мелкие светлые кружки у берега.
  for (let i = 0; i < 90 * tile * tile; i++) {
    const x = rnd() * n, y = rnd() * n, m = mound(x / n, y / n);
    if (m > 0.45 || m < 0.36) continue;
    clover(f, x, y, rnd() * 6.3, (0.006 + rnd() * 0.005) * px, 0.6, 0.24);
  }
  return f;
}

/** Скала: крупные рубленые плиты со своим наклоном, трещины между ними, на верхушках мох (выше STONE). */
function drawRock(n: number, tile: number, seed: number): Field {
  const f = blank(n, 0, 0);
  const big = Math.round(tile / 0.75), small = big * 3;
  const warp = (u: number, v: number, s: number) => (blobs(u * 6, v * 6, 6, seed + s) - 0.5) * 0.7;
  fill(f, (u, v) => {
    const a = cells(u * big + warp(u, v, 1), v * big + warp(u, v, 2), big, big, seed + 3, 0.42);
    const b = cells(u * small + warp(u, v, 4), v * small + warp(u, v, 5), small, small, seed + 6, 0.42);
    // Плита наклонена в свою сторону — грани ловят солнце по-разному.
    const tilt = (hash(a.id, 1, seed) - 0.5) * a.dx + (hash(a.id, 2, seed) - 0.5) * a.dy;
    const chip = (hash(b.id, 1, seed) - 0.5) * b.dx + (hash(b.id, 2, seed) - 0.5) * b.dy;
    // Трещина не по каждой грани: сплошная сетка выглядит высохшей грязью, а не скалой.
    const crack = (1 - smooth(0.02, 0.1, a.d2 - a.d1)) * smooth(0.44, 0.6, blobs(u * 7, v * 7, 7, seed + 13));
    const thin = (1 - smooth(0.02, 0.12, b.d2 - b.d1)) * 0.4 * smooth(0.5, 0.62, blobs(u * 5, v * 5, 5, seed + 12));
    const h = 0.4 + tilt * 0.62 + chip * 0.16 - crack * 0.32 - thin * 0.1;
    const tone = 0.5 + (hash(a.id, 3, seed) - 0.5) * 0.26 + tilt * 0.12 + (hash(b.id, 3, seed) - 0.5) * 0.12 - crack * 0.3 - thin * 0.14 + (blobs(u * 9, v * 9, 9, seed + 8) - 0.5) * 0.1;
    // Мох — пухлыми пятнами, чаще вдоль трещин.
    const moss = blobs(u * 4, v * 4, 4, seed + 9) + (1 - smooth(0, 0.35, a.d2 - a.d1)) * 0.12 + (blobs(u * 19, v * 19, 19, seed + 10) - 0.5) * 0.22;
    const m = smooth(0.7, 0.73, moss);
    return [tone + (0.5 + (blobs(u * 27, v * 27, 27, seed + 11) - 0.5) * 0.3 - tone) * m, clamp01(h) * (1 - m) + (STONE + 0.06 + smooth(0.71, 0.84, moss) * 0.2) * m];
  });
  return f;
}

/** Камни кладкой: ряды со сдвигом, у каждого свой размер и тон, верх округлый. Шов — низкий (там мох и земля). */
function setts(n: number, seed: number, cols: number, rows: number, o: { gap: number; round: number; wear: number; jitter: number }): Field {
  const f = blank(n, 0, 0);
  fill(f, (u, v) => {
    const wx = (blobs(u * 5, v * 5, 5, seed + 1) - 0.5) * o.jitter, wy = (blobs(u * 5, v * 5, 5, seed + 2) - 0.5) * o.jitter;
    const y = v * rows + wy, row = Math.floor(y), wr = wrap(row, rows);
    const x = u * cols + wx + (wr % 2) * 0.5 + (hash(wr, 3, seed) - 0.5) * 0.3;
    // Границы камня в ряду гуляют: одни длиннее, другие короче.
    const edge = (i: number) => i + (hash(wrap(i, cols), wr, seed + 5) - 0.5) * 0.44;
    let i = Math.floor(x);
    if (x < edge(i)) i--;
    else if (x >= edge(i + 1)) i++;
    const id = wrap(i, cols) + wr * cols;
    const aspect = rows / cols; // ширина камня в долях высоты ряда
    const left = (x - edge(i)) * aspect, right = (edge(i + 1) - x) * aspect, top = y - row, low = 1 - top;
    // Скруглённый прямоугольник: расстояние до края камня в долях высоты ряда.
    const hx = Math.min(left, right), hy = Math.min(top, low), r = o.round;
    const d = hx < r && hy < r ? r - Math.hypot(r - hx, r - hy) : Math.min(hx, hy);
    const rough = (blobs(u * 23, v * 23, 23, seed + 6) - 0.5) * 0.09;
    const inside = smooth(o.gap, o.gap + 0.07, d + rough);
    const dome = smooth(o.gap, o.gap + 0.34, d + rough);
    const own = hash(id, 1, seed) - 0.5;
    const tilt = ((hash(id, 2, seed) - 0.5) * (top - 0.5) + (hash(id, 4, seed) - 0.5) * (left - right) * 0.4) * o.wear;
    const chip = smooth(0.62, 0.72, blobs(u * 13, v * 13, 13, seed + 7)) * 0.07;
    const joint = blobs(u * 11, v * 11, 11, seed + 8);
    return [
      (0.34 + (joint - 0.5) * 0.3) * (1 - inside) + (0.52 + own * 0.3 + dome * 0.06 - chip) * inside,
      0.08 * joint + inside * (0.3 + dome * 0.2 + own * 0.09 + tilt * 0.22 - chip * 0.5),
    ];
  });
  return f;
}

/** Мостовая Рунгарда: некрупный тёсаный булыжник, стёртый колёсами и ногами. */
const drawCobble = (n: number, tile: number, seed: number) => setts(n, seed, Math.round(tile / 0.27), Math.round(tile / 0.4) * 2, { gap: 0.07, round: 0.3, wear: 1, jitter: 0.5 });

/** Плиты руин: крупные, треснувшие, в швах трава. */
function drawRuins(n: number, tile: number, seed: number): Field {
  const f = setts(n, seed, Math.round(tile / 0.95), Math.round(tile / 1.4) * 2, { gap: 0.035, round: 0.07, wear: 0.6, jitter: 0.12 });
  const rnd = random(seed + 50);
  const px = n / tile;
  // Трещины через плиты: ломаная по границам крупных ячеек, местами.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n, i = x + y * n;
      const c = cells(u * 4 + (blobs(u * 9, v * 9, 9, seed + 21) - 0.5) * 0.6, v * 4 + (blobs(u * 9, v * 9, 9, seed + 22) - 0.5) * 0.6, 4, 4, seed + 23, 0.4);
      const k = (1 - smooth(0.012, 0.03, c.d2 - c.d1)) * smooth(0.5, 0.6, blobs(u * 3, v * 3, 3, seed + 24));
      if (f.height[i] < 0.25) continue;
      f.tone[i] -= k * 0.24;
      f.height[i] -= k * 0.2;
    }
  }
  // Трава из швов ложится на плиты.
  for (let k = 0; k < 900 * tile * tile; k++) {
    const x = rnd() * n, y = rnd() * n;
    if (f.height[Math.floor(x) + Math.floor(y) * n] > 0.16) continue;
    blade(f, x, y, rnd() * Math.PI * 2, (0.05 + rnd() * 0.07) * px, 0.014 * px, 0.4 + rnd() * 0.3, STONE + 0.1, (rnd() - 0.5) * 0.5);
  }
  return f;
}

/** Слой → рисунок. Порядок — номер слоя в карте и в шейдерах: новые только в конец. */
export const DRAWINGS = {
  meadow: drawMeadow,
  earth: drawEarth,
  forest: drawForest,
  highland: drawHighland,
  field: drawField,
  sand: drawSand,
  marsh: drawMarsh,
  rock: drawRock,
  cobble: drawCobble,
  ruins: drawRuins,
};
