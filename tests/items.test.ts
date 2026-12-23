// Мелкие предметы и оружие (art/models/items, art/models/weapons; сборка — art/models/items/source/run.py): файлы на месте,
// размеры сходятся с фигурами и радиусами, уровни упрощаются, плетень стыкуется, хват оружия — в нуле.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindHeight, kindModelVariants } from '../src/world/props.ts';
import { DATA_DIR, loadProps } from '../src/world/load.ts';

const MODELS = join(import.meta.dirname, '..', 'art', 'models');
/** Вид → вариантов, предел треугольников ближнего, среднего и дальнего уровня. */
const KINDS: Record<string, [number, number, number, number]> = {
  chest: [2, 3500, 750, 180], campfire: [2, 2200, 750, 210], tent: [2, 2400, 700, 120], well: [2, 5500, 1000, 270],
  market_stall: [4, 6200, 1700, 200], cart: [3, 6000, 1800, 200], fence: [3, 1700, 60, 30], haystack: [2, 1500, 350, 50],
};

interface Glb { min: number[]; max: number[]; tris: number; points: number[][]; nodes: any[]; materials: any[]; image: string }
function readGlb(file: string): Glb {
  const b = readFileSync(join(MODELS, file));
  assert.equal(b.toString('latin1', 0, 4), 'glTF', `${file}: не .glb — файлы LFS скачаны? (git lfs pull)`);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
  const bin = b.subarray(28 + n);
  const points: number[][] = [];
  let tris = 0;
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    const at = node.translation ?? [0, 0, 0];
    for (const p of json.meshes[node.mesh].primitives) {
      tris += json.accessors[p.indices].count / 3;
      const a = json.accessors[p.attributes.POSITION];
      const from = json.bufferViews[a.bufferView].byteOffset;
      for (let i = 0; i < a.count; i++) points.push([0, 1, 2].map((k) => bin.readFloatLE(from + i * 12 + k * 4) + at[k]));
    }
  }
  const by = (f: (...v: number[]) => number) => [0, 1, 2].map((k) => points.reduce((m, p) => f(m, p[k]), points[0][k]));
  return { min: by(Math.min), max: by(Math.max), tris, points, nodes: json.nodes, materials: json.materials, image: json.images[0].uri };
}

const props = loadProps();
const kindOf = (id: string) => props.kinds.find((k) => k.id === id)!;

test('предметы: у каждого вида свой набор, все файлы трёх уровней и атлас на месте', () => {
  assert.ok(existsSync(join(MODELS, 'items', 'textures', 'items_atlas.png')));
  for (const [id, [variants]] of Object.entries(KINDS)) {
    const k = kindOf(id);
    assert.equal(k.modelSet, `items/${id}`);
    assert.equal(k.modelFit, 'origin', id);
    assert.ok(k.parts.length > 0, `${id}: фигуры остаются запасным видом`);
    const sets = kindModelVariants(k);
    assert.equal(sets.length, variants, id);
    for (const l of sets.flat()) for (const ext of ['.glb', '.obj', '.mtl']) assert.ok(existsSync(join(MODELS, l.file + ext)), `нет art/models/${l.file}${ext}`);
  }
});

test('предметы: высота близка к фигурам, твёрдая часть — в радиусе вида, треугольники в пределах', () => {
  for (const [id, [, ...limit]] of Object.entries(KINDS)) {
    const k = kindOf(id);
    for (const levels of kindModelVariants(k)) {
      const g = levels.map((l) => readGlb(`${l.file}.glb`));
      const name = levels[0].file;
      const h = kindHeight(k);
      assert.ok(g[0].max[1] > h * 0.8 && g[0].max[1] < h * 1.36, `${name}: высота ${g[0].max[1]}, фигуры ${h}`);
      assert.ok(g[0].min[1] <= 0.001, `${name}: низ не касается земли`);
      g.forEach((q, i) => {
        assert.ok(q.tris <= limit[i], `${name}: уровень ${i} — ${q.tris} треугольников, предел ${limit[i]}`);
        assert.equal(q.image, 'textures/items_atlas.png');
      });
      assert.ok(g[1].tris < g[0].tris * 0.5 && g[2].tris < g[1].tris, `${name}: уровни не упрощаются ${g.map((q) => q.tris)}`);
      // Круг столкновения закрывает то, что стоит на уровне ног у самой середины: герой не заходит внутрь колодца и стога.
      if (k.radius > 0) for (const a of [0, 1, 2, 3]) {
        const reach = Math.max(...g[0].points.filter((p) => p[1] > 0.1 && p[1] < 1.2).map((p) => [p[0], p[2], -p[0], -p[2]][a]));
        assert.ok(reach < 2.8, `${name}: выступает на ${reach}`);
      }
    }
  }
});

test('плетень: на стыке звеньев (x = ±1,1) прутья всех вариантов сходятся', () => {
  for (const [near0] of kindModelVariants(kindOf('fence'))) {
    const g = readGlb(`${near0.file}.glb`);
    assert.ok(g.min[0] > -1.13 && g.max[0] < 1.13, 'звено длиннее шага 2,2 м');
    for (const side of [-1, 1]) {
      const end = g.points.filter((p) => p[0] * side > 1.08);
      for (let row = 0; row < 8; row++) {
        const y = 0.1 + 0.108 * row;
        const near = end.filter((p) => Math.abs(p[1] - y) < 0.0535);
        assert.ok(near.length >= 5, `${near0.file}: нет прута ${row} на стыке`);
        const mid = (k: number) => (Math.min(...near.map((p) => p[k])) + Math.max(...near.map((p) => p[k]))) / 2;
        assert.ok(Math.abs(mid(1) - y) < 0.012 && Math.abs(mid(2)) < 0.012, `${near0.file}: прут ${row} на стыке ушёл в (${mid(1)}, ${mid(2)})`);
      }
    }
  }
});

test('костёр светится: пламя — отдельный материал с излучением; у сундука крышка — свой узел с осью', () => {
  for (const f of ['campfire_a_lod0', 'campfire_a_lod2', 'campfire_b_lod0']) {
    const g = readGlb(`items/${f}.glb`);
    assert.ok(g.materials.some((m) => m.emissiveFactor?.some((c: number) => c > 0)), f);
  }
  const lid = readGlb('items/chest_a_lod0.glb').nodes.find((n) => n.name === 'lid');
  assert.ok(lid?.translation?.[1] > 0.4 && lid.translation[2] < -0.2, 'ось крышки — сзади сверху');
});

test('оружие: у каждой строки weapons.json есть модель, хват в нуле, длина — из данных', () => {
  const { weapons, kinds } = JSON.parse(readFileSync(join(DATA_DIR, 'weapons.json'), 'utf8'));
  for (const w of weapons) {
    assert.ok(w.mesh, `${w.id}: нет mesh`);
    for (const ext of ['.glb', '.obj', '.mtl']) assert.ok(existsSync(join(MODELS, w.mesh + ext)), `нет art/models/${w.mesh}${ext}`);
    const g = readGlb(`${w.mesh}.glb`);
    assert.ok(g.tris <= 1500, `${w.id}: ${g.tris} треугольников`);
    assert.equal(g.image, '../items/textures/items_atlas.png');
    for (const n of ['tip', 'mid']) assert.ok(g.nodes.some((q) => q.name === n && q.translation), `${w.id}: нет узла ${n}`);
    assert.ok(g.materials.some((m) => m.name === 'ItemsGlow'), `${w.id}: нечему светиться при зачаровании`);
    assert.equal(g.materials.some((m) => m.emissiveFactor), w.glow !== null, `${w.id}: свечение не как в данных`);
    // Рукоять тоньше кулака обходит ноль: рядом с серединой хвата есть вершины, а толще 5 см ничего нет.
    const grip = g.points.filter((p) => Math.abs(p[1]) < 0.09 && Math.hypot(p[0], p[2]) < 0.05);
    assert.ok(grip.length >= 6, `${w.id}: в нуле нет рукояти`);
    const model = kinds.find((k: any) => k.id === w.kind).model;
    if (model === 'blade') assert.ok(Math.abs(g.max[1] - (0.13 + w.length)) < 0.01, `${w.id}: остриё на ${g.max[1]}`);
    else assert.ok(Math.abs(g.max[1] - g.min[1] - w.length) < 0.05, `${w.id}: размер ${g.max[1] - g.min[1]}, в данных ${w.length}`);
  }
});
