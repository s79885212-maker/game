// Модели окружения из кода: npm run models → art/models/<file>.glb + .obj + .mtl
// Рецепты — data/models.json (размеры, цвета палитры, seed), форма деталей — tools/models/recipes.ts.
// GLB читает веб-песочница (поле webModel в data/props.json), Blender, Meshy и Mixamo; OBJ — Unity
// без пакетов (поле model). Тот же рецепт — та же модель на любой машине.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildCreatures, buildModels, buildNature } from './models/build.ts';
import { toGlb, toObj } from './models/export.ts';
import { bounds, triangleCount } from './models/mesh.ts';
import { ATLAS_FILE, ATLAS_SIZE, atlasRgba, foliageAtlas } from './models/textures.ts';
import { encodePng } from './png.ts';

const ROOT = join(import.meta.dirname, '..');
const data = JSON.parse(readFileSync(join(ROOT, 'data', 'models.json'), 'utf8'));
// Природа — много файлов (варианты × уровни): печатаем по строке на вид, а не на файл.
const only = process.argv[2];
// Существа строятся долго — только когда их просят (npm run models creatures [вид…]) или при полной сборке.
const creatures = JSON.parse(readFileSync(join(ROOT, 'data', 'creatures.json'), 'utf8'));
const wantCreatures = !only || only === 'creatures' || only in creatures.species || only === 'moth';
const creatureOnly = only && only !== 'creatures' ? process.argv.slice(2) : undefined;
const all = [
  ...(only === 'creatures' || (only && wantCreatures) ? [] : [...buildModels(data.models), ...buildNature(data.nature ?? {})]),
  ...(wantCreatures ? buildCreatures(creatures, creatureOnly) : []),
].filter((b) => !only || wantCreatures || b.id.startsWith(only) || ('kind' in b && b.kind === only));

// Атлас листвы (пучки листьев, хвоя, лист папоротника) — общий для всех крон: одна текстура → один материал.
// Модели ссылаются на него относительным путём из папки art/models/nature/.
if (all.some((b) => 'kind' in b && b.kind !== 'creature')) {
  const atlas = join(ROOT, 'art', 'models', 'nature', ATLAS_FILE);
  mkdirSync(dirname(atlas), { recursive: true });
  writeFileSync(atlas, encodePng(ATLAS_SIZE, ATLAS_SIZE, 'rgba8', atlasRgba(foliageAtlas())));
  console.log(`атлас листвы ${ATLAS_SIZE}² → art/models/nature/${ATLAS_FILE}`);
}

for (const { id, file, budget, model } of all) {
  const base = join(ROOT, 'art', 'models', file);
  mkdirSync(dirname(base), { recursive: true });
  const name = file.split('/').pop()!;
  writeFileSync(`${base}.glb`, toGlb(model));
  const { obj, mtl } = toObj(model, `${name}.mtl`);
  writeFileSync(`${base}.obj`, obj);
  writeFileSync(`${base}.mtl`, mtl);
  const [lo, hi] = bounds(model);
  const tris = triangleCount(model);
  const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]].map((v) => v.toFixed(2)).join(' × ');
  console.log(`${id.padEnd(14)} ${String(tris).padStart(5)} / ${budget} треуг.  ${size} м  → art/models/${file}.glb|.obj${tris > budget ? '  ⚠ больше бюджета' : ''}`);
}
