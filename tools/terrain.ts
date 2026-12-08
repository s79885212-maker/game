// Генерация рельефа области в файлы для песочницы и движка:
//   npm run terrain
// Вход: data/area.json (что где) + data/terrain.json (как строить).
// Выход в build/terrain/ (не в git — пересобирается командой):
//   heightmap.png   — высоты, 16-bit оттенки серого, 0 = 0 м, 65535 = maxHeight
//   heightmap.r16   — то же сырыми байтами (little-endian) для Unity: Import Raw, Depth 16, Byte Order Windows
//   water.png       — уровень воды в той же шкале, 0 = воды нет
//   surfaces.png    — номер поверхности (8-bit), расшифровка в terrain.json
//   terrain.json    — размеры, шкала высот, список поверхностей с метками и цветами
// И картинка для глаз: docs/world/terrain-preview.png (тени, горизонтали через 5 м, цвета поверхностей).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateArea } from '../src/world/area.ts';
import { generateTerrain, slopeAt } from '../src/world/terrain.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { loadArea, loadKnownTags, loadTerrainParams } from '../src/world/load.ts';
import { encodePng } from './png.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'build', 'terrain');
const PREVIEW = join(ROOT, 'docs', 'world', 'terrain-preview.png');
const CONTOUR_STEP = 5; // м, горизонтали на превью

const area = loadArea();
const params = loadTerrainParams();
const problems = validateArea(area, loadKnownTags());
if (problems.length) {
  console.error('В data/area.json есть ошибки:\n- ' + problems.join('\n- '));
  process.exit(1);
}

const started = performance.now();
const t = generateTerrain(area, params);
const ms = Math.round(performance.now() - started);
const { res, heights, water, surface } = t;
const n = res * res;

// ---------- файлы для движка ----------
const to16 = (h: number) => Math.round(Math.min(1, Math.max(0, h / params.maxHeight)) * 65535);
const h16 = new Uint16Array(n);
const w16 = new Uint16Array(n);
for (let i = 0; i < n; i++) {
  h16[i] = to16(heights[i]);
  w16[i] = Number.isNaN(water[i]) ? 0 : Math.max(1, to16(water[i]));
}
const raw = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) raw.writeUInt16LE(h16[i], i * 2);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'heightmap.png'), encodePng(res, res, 'gray16', h16));
writeFileSync(join(OUT_DIR, 'heightmap.r16'), raw);
writeFileSync(join(OUT_DIR, 'water.png'), encodePng(res, res, 'gray16', w16));
writeFileSync(join(OUT_DIR, 'surfaces.png'), encodePng(res, res, 'gray8', surface));

let minH = Infinity;
let maxH = -Infinity;
for (const h of heights) {
  minH = Math.min(minH, h);
  maxH = Math.max(maxH, h);
}
const meta = {
  _note: 'Сгенерировано npm run terrain из data/area.json и data/terrain.json. Не править руками.',
  area: area.id,
  size: area.size,
  resolution: res,
  cellSize: t.cell,
  heightScale: params.maxHeight,
  heightRange: [round(minH), round(maxH)],
  waterLevel: area.waterLevel,
  coordinates: 'Пиксель (0,0) — северо-западный угол. x — на восток, z — на юг. В движке: worldX = x - size/2, worldZ = z - size/2.',
  files: {
    heightmap: 'heightmap.png (16-bit) / heightmap.r16 (little-endian): метры = значение / 65535 * heightScale',
    water: 'water.png (16-bit): уровень воды в той же шкале, 0 — воды нет',
    surfaces: 'surfaces.png (8-bit): номер в списке surfaces',
  },
  surfaces: area.surfaces.map((s, index) => ({ index, ...s })),
};
writeFileSync(join(OUT_DIR, 'terrain.json'), JSON.stringify(meta, null, 2) + '\n');

// ---------- превью для глаз ----------
writeFileSync(PREVIEW, encodePng(res, res, 'rgb8', renderPreview(t)));

function round(v: number) {
  return Math.round(v * 10) / 10;
}

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Цвет поверхности × освещение с северо-запада, вода с учётом глубины, горизонтали. */
function renderPreview(t: Terrain): Uint8Array {
  const { res, heights, water, surface, cell } = t;
  const colors = area.surfaces.map((s) => hexToRgb(s.color));
  const waterRgb = hexToRgb(area.surfaces.find((s) => s.id === 'water')?.color ?? '#3d7fc0');
  const img = new Uint8Array(res * res * 3);
  const light = [-0.5, 0.7, -0.5]; // свет сверху с северо-запада (x, y, z)
  const ll = Math.hypot(...light);
  const h = (ix: number, iz: number) => heights[Math.min(res - 1, Math.max(0, ix)) + Math.min(res - 1, Math.max(0, iz)) * res];
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const i = ix + iz * res;
      const gx = (h(ix + 1, iz) - h(ix - 1, iz)) / (2 * cell);
      const gz = (h(ix, iz + 1) - h(ix, iz - 1)) / (2 * cell);
      const nl = Math.hypot(gx, 1, gz);
      const lambert = Math.max(0, (-gx * light[0] + 1 * light[1] - gz * light[2]) / (nl * ll));
      const shade = 0.45 + 0.75 * lambert;
      let [r, g, b] = colors[surface[i]].map((c) => c * shade);
      if (!Number.isNaN(water[i])) {
        const depth = Math.min(1, (water[i] - heights[i]) / 3);
        [r, g, b] = waterRgb.map((c) => c * (1 - 0.35 * depth));
      }
      const band = Math.floor(heights[i] / CONTOUR_STEP);
      if (band !== Math.floor(h(ix + 1, iz) / CONTOUR_STEP) || band !== Math.floor(h(ix, iz + 1) / CONTOUR_STEP)) {
        r *= 0.72;
        g *= 0.72;
        b *= 0.72;
      }
      img[i * 3] = Math.min(255, r);
      img[i * 3 + 1] = Math.min(255, g);
      img[i * 3 + 2] = Math.min(255, b);
    }
  }
  return img;
}

// ---------- сводка ----------
let walk = 0;
let wet = 0;
const cover = new Array(area.surfaces.length).fill(0);
for (let iz = 0; iz < res; iz++) {
  for (let ix = 0; ix < res; ix++) {
    const i = ix + iz * res;
    cover[surface[i]]++;
    if (!Number.isNaN(water[i])) wet++;
    else if (slopeAt(t, ix * t.cell, iz * t.cell) <= params.walkableSlope) walk++;
  }
}
const pct = (v: number) => `${Math.round((v / n) * 1000) / 10}%`;
console.log(`Рельеф ${area.name}: ${res}×${res} точек, шаг ${t.cell.toFixed(2)} м, ${ms} мс`);
console.log(`  высоты ${round(minH)}–${round(maxH)} м, вода ${pct(wet)}, можно пройти пешком ${pct(walk)}`);
console.log('  поверхности: ' + area.surfaces.map((s, k) => `${s.name} ${pct(cover[k])}`).join(', '));
console.log(`  файлы: ${OUT_DIR}`);
console.log(`  превью: ${PREVIEW}`);
