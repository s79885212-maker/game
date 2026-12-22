// Дома из набора зданий (art/models/buildings): виды в data/props.json ставят модели «как сделаны»
// (modelFit: origin), поэтому фигуры вида должны быть в размер модели — по ним высота, тень и попадания,
// а уровни подробности (webLods) — совпадать друг с другом, иначе дом «прыгает» при смене уровня.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindHeight } from '../src/world/props.ts';
import { loadProps } from '../src/world/load.ts';

const MODELS = join(import.meta.dirname, '..', 'art', 'models');
// Дома — виды из набора зданий (модель как сделана); природа с modelSet — в tests/nature.test.ts.
const houses = loadProps().kinds.filter((k) => k.modelFit === 'origin' && !k.modelSet);

/** Границы сетки .glb по JSON-части файла (min/max позиций, узлы без сдвигов). */
function glbBounds(file: string): { min: number[]; max: number[] } {
  const b = readFileSync(join(MODELS, file));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const node of json.nodes) assert.ok(!node.translation && !node.rotation && !node.scale && !node.matrix, `${file}: узел со сдвигом`);
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const acc = json.accessors[prim.attributes.POSITION];
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], acc.min[i]);
        max[i] = Math.max(max[i], acc.max[i]);
      }
    }
  }
  return { min, max };
}

// Модели «как сделаны» не из набора зданий (руины и прочее) проверяют свои тесты: tests/ruins.test.ts.
for (let i = houses.length - 1; i >= 0; i--) if (!houses[i].model!.startsWith('buildings/')) houses.splice(i, 1);

test('дома: виды из набора зданий есть, файлы моделей и текстур на месте', () => {
  assert.deepEqual(houses.map((k) => k.id).sort(), ['cottage', 'farmhouse', 'manor', 'smithy', 'tavern']);
  for (const k of houses) {
    for (const f of [k.model!, k.webModel!, ...(k.webLods ?? []).map((l) => l.model)]) {
      assert.ok(existsSync(join(MODELS, f)), `${k.id}: нет art/models/${f}`);
    }
  }
  for (const tex of ['town_atlas.png', 'town_far_atlas.png']) assert.ok(existsSync(join(MODELS, 'buildings', 'textures', tex)), tex);
});

test('дома: фигуры в размер модели, фундамент в земле, уровни подробности совпадают', () => {
  for (const k of houses) {
    const near = glbBounds(k.webModel!);
    assert.ok(Math.abs(near.max[1] - kindHeight(k)) < 0.05, `${k.id}: высота фигур ${kindHeight(k)}, модели ${near.max[1]}`);
    assert.ok(near.min[1] < 0, `${k.id}: фундамент должен уходить в землю (низ ${near.min[1]})`);
    // Середина над точкой: дом не сдвинут вбок больше, чем на навес.
    assert.ok(Math.abs(near.min[0] + near.max[0]) < 1, `${k.id}: модель не над точкой по x`);
    for (const lod of k.webLods ?? []) {
      const far = glbBounds(lod.model);
      assert.ok(Math.abs(far.max[1] - near.max[1]) < 0.05, `${lod.model}: другая высота`);
      // Коробка вдали — без крыльца, балкона и свесов: короче не больше чем на 0,7 м с края.
      for (const i of [0, 2]) {
        assert.ok(Math.abs(far.min[i] - near.min[i]) < 0.7 && Math.abs(far.max[i] - near.max[i]) < 0.7, `${lod.model}: другие границы по ${'xyz'[i]}`);
      }
    }
  }
});
