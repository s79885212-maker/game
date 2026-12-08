// Генерация рельефа области в файлы для песочницы и движка:
//   npm run terrain
// Вход: data/area.json (что где) + data/terrain.json (как строить).
// Выход в build/terrain/ (не в git — пересобирается командой):
//   heightmap.png   — высоты, 16-bit оттенки серого, 0 = 0 м, 65535 = maxHeight
//   heightmap.r16   — то же сырыми байтами (little-endian) для Unity: Import Raw, Depth 16, Byte Order Windows
//   water.png       — уровень воды в той же шкале, 0 = воды нет
//   surfaces.png    — номер поверхности (8-bit), расшифровка в terrain.json
//   terrain.json    — размеры, шкала высот, список поверхностей с метками и цветами
//   props.json      — объекты (деревья, камни, дома, объекты на точках) в координатах движка + их виды
// И картинка для глаз: docs/world/terrain-preview.png (тени, горизонтали через 5 м, цвета поверхностей).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateArea } from '../src/world/area.ts';
import { generateTerrain, slopeAt } from '../src/world/terrain.ts';
import { placeProps, validateProps } from '../src/world/props.ts';
import { loadArea, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { encodePng } from './png.ts';
import { renderPreview } from './preview.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'build', 'terrain');
const PREVIEW = join(ROOT, 'docs', 'world', 'terrain-preview.png');

const area = loadArea();
const params = loadTerrainParams();
const propsParams = loadProps();
const problems = validateArea(area, loadKnownTags());
if (problems.length) {
  console.error('В data/area.json есть ошибки:\n- ' + problems.join('\n- '));
  process.exit(1);
}
const propProblems = validateProps(propsParams, area, loadKnownTags());
if (propProblems.length) {
  console.error('В data/props.json есть ошибки:\n- ' + propProblems.join('\n- '));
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

// Объекты: те же, что в песочнице. Координаты — сразу движковые (центр карты в 0), поворот в градусах.
const props = placeProps(area, t, propsParams);
const half = area.size / 2;
const propsOut = {
  _note: 'Сгенерировано npm run terrain из data/area.json и data/props.json. Не править руками.',
  coordinates:
    'x — на восток, z — на юг, центр карты в (0, 0); y — высота основания в метрах. rotY — градусы против часовой стрелки, если смотреть сверху (0 — лицом на юг, +z). Фигуры вида: size — [x, высота, z] при scale 1, y — низ фигуры над основанием.',
  kinds: propsParams.kinds,
  instances: props.map((p) => ({
    kind: p.kind,
    x: round(p.x - half),
    y: round(p.y),
    z: round(p.z - half),
    rotY: Math.round((p.rot * 180) / Math.PI),
    scale: Math.round(p.scale * 100) / 100,
    ...(p.point ? { point: p.point } : {}),
  })),
};
writeFileSync(join(OUT_DIR, 'props.json'), JSON.stringify(propsOut) + '\n');

// ---------- превью для глаз ----------
writeFileSync(PREVIEW, encodePng(res, res, 'rgb8', renderPreview(area, t, props, propsParams)));

function round(v: number) {
  return Math.round(v * 10) / 10;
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
const byKind = new Map<string, number>();
for (const p of props) byKind.set(p.kind, (byKind.get(p.kind) ?? 0) + 1);
console.log(`  объекты: ${props.length} из бюджета ${propsParams.budget} — ` + [...byKind].map(([k, n]) => `${k} ${n}`).join(', '));
console.log(`  файлы: ${OUT_DIR}`);
console.log(`  превью: ${PREVIEW}`);
