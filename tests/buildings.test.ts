// Дома из набора зданий (art/models/buildings): виды в data/props.json ставят модели «как сделаны»
// (modelFit: origin), поэтому фигуры вида должны быть в размер модели — по ним высота, тень и попадания,
// а уровни подробности (webLods) — совпадать друг с другом, иначе дом «прыгает» при смене уровня.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindHeight, kindModelVariants, validateProps } from '../src/world/props.ts';
import { loadArea, loadKnownTags, loadProps } from '../src/world/load.ts';

const MODELS = join(import.meta.dirname, '..', 'art', 'models');
// Дома — виды из набора зданий (модель как сделана); природа с modelSet — в tests/nature.test.ts.
// Храм, замок, стены и другие большие постройки — в tests/landmarks.test.ts.
const houses = loadProps().kinds.filter((k) => k.modelFit === 'origin' && !k.modelSet && !k.model?.includes('/landmarks/'));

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

// Дома Рунгарда (art/models/buildings/town, source/town_run.py): 8 видов по 3–4 фасада, у каждого фасада свои три уровня.
const town = loadProps().kinds.filter((k) => k.modelSet?.startsWith('buildings/town/'));
/** Пятно дома в плане города (tools/city-gen.ts → FOOT): [ширина по фасаду, глубина], м. */
const FOOT: Record<string, [number, number]> = {
  townhouse_a: [6.5, 8], townhouse_b: [8, 8], townhouse_c: [7.5, 8], shop_house: [7.5, 8], corner_house: [8, 8], poor_house: [6, 7],
  workshop: [10, 8], warehouse: [10, 16],
};
const trianglesOf = (file: string): number => {
  const b = readFileSync(join(MODELS, file));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  return json.meshes.reduce((n: number, m: any) => n + m.primitives.reduce((k: number, p: any) => k + json.accessors[p.indices].count / 3, 0), 0);
};

test('дома Рунгарда: 8 видов по 3–4 фасада, все файлы уровней и текстуры на месте', () => {
  assert.deepEqual(town.map((k) => k.id).sort(), Object.keys(FOOT).sort());
  for (const k of town) {
    const variants = kindModelVariants(k);
    assert.ok(variants.length >= 3 && variants.length <= 4, `${k.id}: фасадов ${variants.length}`);
    variants.forEach((levels, v) => {
      const letter = String.fromCharCode(97 + v);
      assert.deepEqual(levels.map((l) => l.file), [0, 1, 2].map((n) => `${k.modelSet}_${letter}_lod${n}`), `${k.id}: у фасада свой дальний уровень`);
      for (const l of levels) for (const ext of ['.glb', '.obj', '.mtl']) assert.ok(existsSync(join(MODELS, l.file + ext)), `нет art/models/${l.file}${ext}`);
    });
  }
  for (const tex of ['town_atlas.png', 'town_houses_far.png']) assert.ok(existsSync(join(MODELS, 'buildings', 'textures', tex)), tex);
});

test('дома Рунгарда: дом в своём пятне, высота близка к фигурам, уровни совпадают и упрощаются', () => {
  for (const k of town) {
    const [w, d] = FOOT[k.id];
    for (const levels of kindModelVariants(k)) {
      const b = levels.map((l) => glbBounds(`${l.file}.glb`));
      const t = levels.map((l) => trianglesOf(`${l.file}.glb`));
      const name = levels[0].file;
      // Соседи в ряду стоят вплотную: вбок выступает только свес крыши, назад — свес, вперёд — вынос этажа, навес, крыльцо.
      assert.ok(b[0].min[0] > -w / 2 - 0.8 && b[0].max[0] < w / 2 + 0.95, `${name}: вылезает вбок ${b[0].min[0]}…${b[0].max[0]}`);
      assert.ok(b[0].min[2] > -d / 2 - 1.2 && b[0].max[2] < d / 2 + 2, `${name}: вылезает на улицу ${b[0].min[2]}…${b[0].max[2]}`);
      assert.ok(b[0].min[1] <= -0.9, `${name}: фундамент должен уходить в землю`);
      const h = kindHeight(k);
      assert.ok(b[0].max[1] > h * 0.9 && b[0].max[1] < h * 1.16, `${name}: высота ${b[0].max[1]}, фигуры ${h}`);
      for (const far of b.slice(1)) {
        assert.ok(Math.abs(far.max[1] - b[0].max[1]) < 1.1, `${name}: уровни разной высоты (${far.max[1]} и ${b[0].max[1]})`);
        for (const i of [0, 2]) assert.ok(Math.abs(far.min[i] - b[0].min[i]) < 0.9 && Math.abs(far.max[i] - b[0].max[i]) < 0.9, `${name}: другие границы по ${'xyz'[i]}`);
      }
      assert.ok(t[0] <= 50000 && t[1] <= 14000 && t[2] <= 400, `${name}: треугольников ${t.join(' / ')}`);
      assert.ok(t[1] < t[0] * 0.5 && t[2] < t[1] * 0.1, `${name}: уровни почти не упрощаются ${t.join(' / ')}`);
    }
  }
});

test('дома Рунгарда: проверка props.json ловит ошибки в modelFar', () => {
  const props = loadProps();
  const area = loadArea();
  assert.deepEqual(validateProps(props, area, loadKnownTags()), []);
  const broken = structuredClone(props);
  broken.kinds.find((k) => k.id === 'townhouse_a')!.modelLods = [25];
  (broken.kinds.find((k) => k.id === 'townhouse_b') as any).modelFar = 'each';
  const problems = validateProps(broken, area, loadKnownTags()).filter((p) => p.includes('modelFar'));
  assert.equal(problems.length, 2, problems.join('\n'));
});
