// Витрина моделей природы без Unity и браузера: все виды и варианты в ряд на лужайке.
//   npm run models:sheet                       → build/shots/nature-sheet.png (все виды, ближний уровень)
//   npm run models:sheet -- папка pine oak     → только эти виды
//   npm run models:sheet -- папка pine --lods  → вид по уровням подробности (lod0, lod1, дальний) рядом
//   npm run models:sheet -- папка log --zoom=2 → крупнее (камера ближе)
// Модели строятся из data/models.json в памяти (как npm run models) — файлы в art/models не нужны.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildNature } from './models/build.ts';
import type { BuiltNature } from './models/build.ts';
import { bounds } from './models/mesh.ts';
import { createCanvas, DEFAULT_LIGHT, drawPieces, norm, rgb255 } from './render/raster.ts';
import type { MeshPiece, V3 } from './render/raster.ts';
import { encodePng } from './png.ts';
import { modelPieces } from './render/pieces.ts';

const ROOT = join(import.meta.dirname, '..');
const args = process.argv.slice(2);
const outDir = args[0] && !/^[a-z_]+$/.test(args[0]) ? args.shift()! : join(ROOT, 'build', 'shots');
const lods = args.includes('--lods');
/** --zoom=2 — камера вдвое ближе (крупный план мелких видов: пни, брёвна). */
const zoom = Number(args.find((a) => a.startsWith('--zoom='))?.slice(7) ?? 1) || 1;
const only = args.filter((a) => !a.startsWith('--'));
const data = JSON.parse(readFileSync(join(ROOT, 'data', 'models.json'), 'utf8'));
const all = buildNature(data.nature);
/** Витрины по умолчанию: виды, которые хорошо смотрятся рядом (по высоте). */
const SHEETS: Record<string, string[]> = {
  conifers: ['pine', 'spruce'],
  trees: ['oak', 'birch', 'dead_tree'],
  rocks: ['crag', 'boulder', 'stone', 'pebbles'],
  shrubs: ['thicket', 'hedge', 'bush', 'reed', 'log', 'stump'],
  ground: ['grass', 'flowers', 'fern', 'mushroom', 'pebbles'],
};
const sheets = only.length ? { [only.join('-')]: only } : SHEETS;
const pieces = (b: BuiltNature): MeshPiece[] => modelPieces(b.model);
mkdirSync(outDir, { recursive: true });

for (const [sheet, ids] of Object.entries(sheets)) {
  const built = ids.flatMap((id) => all.filter((b) => b.kind === id && (lods || b.level === 0)));
  // Один ряд слева направо, промежуток — по ширине соседей.
  const place: { b: BuiltNature; at: V3 }[] = [];
  let x = 0;
  let depth = 0;
  for (const b of built) {
    const [lo, hi] = bounds(b.model);
    const gap = Math.max(0.15, (hi[1] - lo[1]) * 0.08);
    x += -lo[0] + gap;
    place.push({ b, at: [x, 0, 0] });
    x += hi[0] + gap;
    depth = Math.max(depth, hi[2] - lo[2]);
  }
  const width = x;
  const maxH = Math.max(...built.map((b) => bounds(b.model)[1][1]));

  const W = 1600, H = 1000;
  // Камера спереди-сверху (25°), расстояние — чтобы весь ряд влез по ширине.
  const fov = 34;
  const hfov = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * (W / H));
  const centre: V3 = [width / 2, maxH * 0.4, 0];
  const dist = Math.max((width / 2 + 1) / Math.tan(hfov / 2), (maxH * 0.6 + depth * 0.35) / Math.tan((fov * Math.PI) / 360)) + depth * 0.4;
  const distZ = dist / zoom;
  const el = (25 * Math.PI) / 180;
  const cam = { eye: [centre[0], centre[1] + distZ * Math.sin(el), centre[2] + distZ * Math.cos(el)] as V3, at: centre, fov, far: dist * 4, fogNear: dist * 3 };
  // Солнце спереди-слева: на витрине видна освещённая сторона.
  const cv = createCanvas(W, H, cam, { ...DEFAULT_LIGHT, sun: norm([-0.55, 0.7, 0.45]) });

  // Лужайка: клетки 1 м двух оттенков зелени из палитры.
  const step = maxH > 3 ? 2 : 0.5;
  const g1 = rgb255('#7fb058'), g2 = rgb255('#5a9744');
  for (let gx = -4; gx < width + 4; gx += step) {
    for (let gz = depth + 6; gz > -depth - 6; gz -= step) {
      const c = Math.round((gx + gz) / step) % 2 === 0 ? g1 : g2;
      const up: [V3, V3, V3] = [[0, 1, 0], [0, 1, 0], [0, 1, 0]];
      cv.tri([gx, 0, gz], [gx + step, 0, gz], [gx + step, 0, gz - step], c, up);
      cv.tri([gx, 0, gz], [gx + step, 0, gz - step], [gx, 0, gz - step], c, up);
    }
  }
  for (const { b, at } of place) drawPieces(cv, pieces(b), at, 0.35);

  const name = `nature-${sheet}${lods ? '-lods' : ''}.png`;
  writeFileSync(join(outDir, name), encodePng(W, H, 'rgb8', cv.finish()));
  console.log(`${join(outDir, name)}: ${place.length} моделей`);
}
