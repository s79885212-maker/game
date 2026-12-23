// Рисованные бесшовные текстуры земли: по одной на слой (рисунки — ground-drawings.ts) и общий мягкий шум (noise).
// Рисуются кодом, без чужих картинок. Стиль — docs/art/style-guide.md: гладкие пятна и формы, без фото и мелкой грязи.
//
// Цвета в текстуре нет: его даёт палитра (цвет поверхности из area.json, оттенки из data/ground.json). В каналах —
//   R, G — наклон поверхности по x и z (128 — ровно), из него шейдер считает рельеф от солнца;
//   B    — тон: 128 — основной цвет, темнее — к тёмному оттенку, светлее — к светлому (в среднем ровно 128);
//   A    — высота 0..255. Выше STONE — второй цвет слоя: камешек, упавший лист, мох; низины — третий: лужа, шов.
// noise — четыре независимых мягких шума в четырёх каналах: из них шейдер собирает рваный край дороги и пятна.
// Шум — текстурой, а не формулой: так песочница, Unity и снимки рисуют одни и те же клочья на одних местах.
//
// Без зависимостей и Node API: песочница рисует текстуры сама при загрузке, npm run terrain пишет их в PNG для Unity.

import { blobs, clamp01, wrap } from './ground-canvas.ts';
import type { Field } from './ground-canvas.ts';
import { DRAWINGS } from './ground-drawings.ts';

export { STONE } from './ground-canvas.ts';

export interface GroundTexture {
  size: number;
  /** RGBA подряд, строка за строкой; u — вправо, v — вниз. */
  data: Uint8Array;
}

export type GroundLayer = keyof typeof DRAWINGS;
/** Слои по порядку: место в списке — номер слоя в карте земли и в шейдерах. */
export const GROUND_LAYERS = Object.keys(DRAWINGS) as GroundLayer[];
export const NOISE_SIZE = 256;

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
  return pack(DRAWINGS[layer](size, p.tile, p.seed), p.tile, p.relief);
}

/** Мягкий шум: четыре канала, каждый — два слоя плавных пятен, края сходятся. 16 крупных пятен на сторону. */
export function noiseTexture(seed: number): GroundTexture {
  const n = NOISE_SIZE;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      for (let c = 0; c < 4; c++) {
        const v = blobs((x / n) * 16, (y / n) * 16, 16, seed + c * 5) * 0.72 + blobs((x / n) * 40, (y / n) * 40, 40, seed + c * 5 + 1) * 0.28;
        // Растягиваем: у суммы шумов края 0 и 1 почти не встречаются.
        data[(x + y * n) * 4 + c] = Math.round(clamp01((v - 0.5) * 1.7 + 0.5) * 255);
      }
    }
  }
  return { size: n, data };
}
