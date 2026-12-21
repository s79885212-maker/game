// Большие постройки Рунгарда (art/models/buildings/landmarks): храм, ратуша, палата, казармы, донжон,
// стены, башни, ворота и мост. Собственный генератор и атлас, поэтому и проверки свои; дома — в buildings.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindHeight } from '../src/world/props.ts';
import { loadProps } from '../src/world/load.ts';

const MODELS = join(import.meta.dirname, '..', 'art', 'models');
const DIR = 'buildings/landmarks';
const marks = loadProps().kinds.filter((k) => k.webModel?.startsWith(`${DIR}/`));

interface Mesh { min: number[]; max: number[]; tris: number; images: string[]; points: Float32Array[] }

/** Сетка .glb: границы, число треугольников, ссылки на картинки и позиции вершин. */
function readGlb(file: string): Mesh {
  const b = readFileSync(join(MODELS, file));
  assert.equal(b.subarray(0, 4).toString(), 'glTF', `${file}: это не GLB (файл LFS не скачан? git lfs pull)`);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = b.subarray(20 + jsonLen + 8);
  const mesh: Mesh = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0, images: (json.images ?? []).map((i: { uri: string }) => i.uri), points: [] };
  for (const node of json.nodes) assert.ok(!node.translation && !node.rotation && !node.scale && !node.matrix, `${file}: узел со сдвигом`);
  for (const m of json.meshes) {
    for (const prim of m.primitives) {
      const acc = json.accessors[prim.attributes.POSITION];
      const view = json.bufferViews[acc.bufferView];
      const from = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const points = new Float32Array(acc.count * 3);
      const stride = view.byteStride ?? 12;
      for (let i = 0; i < acc.count; i++) for (let a = 0; a < 3; a++) points[i * 3 + a] = bin.readFloatLE(from + i * stride + a * 4);
      mesh.points.push(points);
      mesh.tris += json.accessors[prim.indices].count / 3;
      for (let i = 0; i < 3; i++) {
        mesh.min[i] = Math.min(mesh.min[i], acc.min[i]);
        mesh.max[i] = Math.max(mesh.max[i], acc.max[i]);
      }
    }
  }
  return mesh;
}

test('большие постройки: все девять видов с моделями, файлы и атласы на месте', () => {
  assert.deepEqual(marks.map((k) => k.id).sort(), ['barracks', 'castle_keep', 'city_gate', 'city_wall', 'guild_hall', 'stone_bridge', 'temple', 'town_hall', 'wall_tower']);
  for (const k of marks) {
    assert.equal(k.modelFit, 'origin', k.id);
    assert.equal(k.webLods?.length, 2, `${k.id}: нужны LOD1 и LOD2`);
    const files = [k.model!, k.model!.replace(/obj$/, 'mtl'), k.webModel!, ...k.webLods!.map((l) => l.model)];
    // Unity берёт уровни рядом с model по имени: _lod0 → _lod1, _lod2.
    for (const n of [1, 2]) files.push(k.model!.replace('_lod0', `_lod${n}`));
    for (const f of files) assert.ok(existsSync(join(MODELS, f)), `${k.id}: нет art/models/${f}`);
    for (const f of [k.webModel!, ...k.webLods!.map((l) => l.model)]) {
      for (const uri of readGlb(f).images) assert.ok(existsSync(join(MODELS, DIR, 'models', uri)), `${f}: нет картинки ${uri}`);
    }
  }
});

test('большие постройки: фигуры в высоту модели, фундамент в земле, уровни подробности совпадают', () => {
  for (const k of marks) {
    const near = readGlb(k.webModel!);
    assert.ok(Math.abs(near.max[1] - kindHeight(k)) < 0.05, `${k.id}: высота фигур ${kindHeight(k)}, модели ${near.max[1]}`);
    assert.ok(near.min[1] <= -1, `${k.id}: фундамент должен уходить в землю (низ ${near.min[1]})`);
    let tris = near.tris;
    for (const lod of k.webLods!) {
      const far = readGlb(lod.model);
      assert.ok(far.tris < tris / 2, `${lod.model}: ${far.tris} треугольников, уровнем ближе ${tris}`);
      tris = far.tris;
      assert.ok(Math.abs(far.max[1] - near.max[1]) < 0.1, `${lod.model}: другая высота (${far.max[1]} против ${near.max[1]})`);
      for (const i of [0, 2]) {
        const [a, b] = [Math.abs(far.min[i] - near.min[i]), Math.abs(far.max[i] - near.max[i])];
        assert.ok(a < 0.7 && b < 0.7, `${lod.model}: другие границы по ${'xyz'[i]} (${a.toFixed(2)}, ${b.toFixed(2)})`);
      }
    }
    assert.ok(tris < 4000, `${k.id}: вдали ${tris} треугольников`);
  }
});

test('стены: звено закрывает шаг 3,2 м, симметрично по толщине (стены города идут лицом внутрь, замка — наружу)', () => {
  const wall = marks.find((k) => k.id === 'city_wall')!;
  for (const f of [wall.webModel!, ...wall.webLods!.map((l) => l.model)]) {
    const m = readGlb(f);
    assert.ok(m.min[0] <= -1.6 && m.max[0] >= 1.6, `${f}: короче шага (${m.min[0]}…${m.max[0]})`);
    assert.ok(Math.abs(m.min[2] + m.max[2]) < 0.02, `${f}: стороны разные (${m.min[2]}…${m.max[2]})`);
  }
});

test('ворота: в проёме 6 × 4,5 м нет ни одной вершины на всех уровнях подробности', () => {
  const gate = marks.find((k) => k.id === 'city_gate')!;
  assert.equal(gate.radius, 0, 'проходимость ворот держат столкновения башен, не самой арки');
  for (const f of [gate.webModel!, ...gate.webLods!.map((l) => l.model)]) {
    for (const p of readGlb(f).points) {
      for (let i = 0; i < p.length; i += 3) {
        assert.ok(!(Math.abs(p[i]) < 3 && p[i + 1] > 0.12 && p[i + 1] < 4.5), `${f}: вершина в проёме (${p[i].toFixed(2)}, ${p[i + 1].toFixed(2)}, ${p[i + 2].toFixed(2)})`);
      }
    }
  }
});
