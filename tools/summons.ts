// Модели призванных существ из папки художника → art/models/summons/ (npm run summons -- <папка rpg-summons>).
//
//   models/*.glb    → <id>.glb      — без картинок внутри, с дальними уровнями (tools/models/summon-glb.ts)
//   textures/*.png  → textures/     — карты как есть; только те, на которые ссылаются модели
//   particles/*.png → particles/    — текстуры частиц
//   *_color_epic.png → docs/art/summons/ — концепты для сравнения (в Unity не попадают)
//
// Какое вещество каким существом выглядит, свет, шейдеры и частицы — data/summons.json.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb } from './models/glb.ts';
import { buildSummonGlb } from './models/summon-glb.ts';
import { withSway } from './models/summon-sway.ts';
import { loadSummonLook } from '../src/world/load.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'art', 'models', 'summons');
const CONCEPTS = join(ROOT, 'docs', 'art', 'summons');

const from = process.argv[2];
if (!from || !existsSync(join(from, 'models'))) {
  console.error('Укажите папку с моделями: npm run summons -- <папка rpg-summons> (в ней models/, textures/, particles/)');
  process.exit(1);
}
for (const dir of [OUT, join(OUT, 'textures'), join(OUT, 'particles'), CONCEPTS]) mkdirSync(dir, { recursive: true });

// Какие материалы качаются (surfaces.sway): им в модель пишется, насколько вершина далеко от коры.
const look = loadSummonLook();
const swaying = (file: string) => {
  const model = Object.values(look.models).find((m) => m.file === `summons/${file}`);
  return new Set(Object.entries(model?.materials ?? {}).filter(([, s]) => look.surfaces[s]?.sway).map(([name]) => name));
};

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);
for (const file of readdirSync(join(from, 'models')).filter((f) => f.endsWith('.glb')).sort()) {
  const source = readFileSync(join(from, 'models', file));
  const m = buildSummonGlb(withSway(readGlb(source), swaying(file)));
  const out = writeGlb(m.glb);
  writeFileSync(join(OUT, file), out);
  const maps = new Set<string>(m.glb.json.materials.flatMap((x) => Object.values(x.extras.maps) as string[]));
  for (const map of maps) copyFileSync(join(from, 'textures', `${map}.png`), join(OUT, 'textures', `${map}.png`));
  console.log(`${file}: ${mb(source.length)} → ${mb(out.length)} МБ, треугольников ${m.triangles.join(' / ')}, рост ${m.height.toFixed(2)} м, карт ${maps.size}`);
}
for (const file of readdirSync(join(from, 'particles'))) if (file.endsWith('.png')) copyFileSync(join(from, 'particles', file), join(OUT, 'particles', file));

const concepts = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? concepts(join(dir, f)) : f.endsWith('_color_epic.png') ? [join(dir, f)] : []));
for (const file of concepts(from)) copyFileSync(file, join(CONCEPTS, basename(file)));
