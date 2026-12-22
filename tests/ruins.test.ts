// Руины, водопад и мельница (art/models/ruins): святилище, врата, колонны, кристаллы, печать, дверь рудника
// (закрытая и открытая), водопад, ветряная мельница. Свой генератор и атлас — свои проверки; дома — в buildings.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindHeight, kindModelVariants } from '../src/world/props.ts';
import { loadArea, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { generateTerrain, heightAt } from '../src/world/terrain.ts';

const MODELS = join(import.meta.dirname, '..', 'art', 'models');
const DIR = 'ruins/models';
const kinds = loadProps().kinds.filter((k) => (k.webModel ?? k.modelSet)?.startsWith(`${DIR}/`));
const kind = (id: string) => kinds.find((k) => k.id === id)!;

interface Mesh { min: number[]; max: number[]; tris: number; images: string[]; nodes: string[]; materials: string[]; prims: { material: string; points: number[][] }[] }

function readGlb(file: string): Mesh {
  const b = readFileSync(join(MODELS, file));
  assert.equal(b.subarray(0, 4).toString(), 'glTF', `${file}: это не GLB (файл LFS не скачан? git lfs pull)`);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = b.subarray(20 + jsonLen + 8);
  const m: Mesh = {
    min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0, prims: [],
    images: (json.images ?? []).map((i: { uri: string }) => i.uri), nodes: json.nodes.map((n: { name: string }) => n.name),
    materials: json.materials.map((q: { name: string }) => q.name),
  };
  for (const n of json.nodes) assert.ok(!n.translation && !n.rotation && !n.scale && !n.matrix, `${file}: узел со сдвигом`);
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const acc = json.accessors[prim.attributes.POSITION];
      const view = json.bufferViews[acc.bufferView];
      const from = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const points = Array.from({ length: acc.count }, (_, i) => [0, 1, 2].map((a) => bin.readFloatLE(from + i * (view.byteStride ?? 12) + a * 4)));
      m.prims.push({ material: json.materials[prim.material].name, points });
      m.tris += json.accessors[prim.indices].count / 3;
      for (let a = 0; a < 3; a++) {
        m.min[a] = Math.min(m.min[a], acc.min[a]);
        m.max[a] = Math.max(m.max[a], acc.max[a]);
      }
    }
  }
  return m;
}

/** Все модели вида по уровням, без расширения: у набора — по списку на вариант. */
const levelsOf = (k: (typeof kinds)[number]): string[][] =>
  k.modelSet
    ? kindModelVariants(k).map((v) => v.map((l) => l.file))
    : [[k.webModel!, ...(k.webLods ?? []).map((l) => l.model)].map((f) => f.replace(/\.glb$/, ''))];

test('руины: у всех девяти видов есть модели — файлы уровней, материалы и картинки на месте', () => {
  assert.deepEqual(kinds.map((k) => k.id).sort(), ['column', 'crystal', 'gate', 'ore_door', 'ore_door_open', 'seal', 'shrine', 'waterfall', 'windmill']);
  assert.equal(levelsOf(kind('column')).length, 4);
  assert.equal(levelsOf(kind('crystal')).length, 3);
  for (const k of kinds) {
    assert.equal(k.modelFit, 'origin', k.id);
    if (k.model) assert.equal(k.model, `${levelsOf(k)[0][0]}.obj`, `${k.id}: Unity и песочница берут одну модель`);
    for (const levels of levelsOf(k)) {
      assert.equal(levels.length, 3, `${k.id}: нужны три уровня`);
      for (const f of levels) {
        for (const ext of ['.glb', '.obj', '.mtl']) assert.ok(existsSync(join(MODELS, f + ext)), `нет art/models/${f}${ext}`);
        for (const uri of readGlb(`${f}.glb`).images) assert.ok(existsSync(join(MODELS, DIR, uri)), `${f}: нет картинки ${uri}`);
      }
    }
  }
});

test('руины: высота — как у фигур, низ в земле, уровни подробности совпадают и упрощаются', () => {
  for (const k of kinds) {
    levelsOf(k).forEach((levels, v) => {
      const m = levels.map((f) => readGlb(`${f}.glb`));
      const name = levels[0];
      // Колонны b, c, d — обломанные, кристаллы разного роста: ниже фигур можно, выше — нет.
      const h = kindHeight(k);
      assert.ok(m[0].max[1] < h * 1.06, `${name}: высота ${m[0].max[1]}, фигуры ${h}`);
      if (v === 0) assert.ok(m[0].max[1] > h * 0.94, `${name}: высота ${m[0].max[1]}, фигуры ${h}`);
      assert.ok(m[0].min[1] < -0.15, `${name}: низ должен уходить в землю (${m[0].min[1]})`);
      assert.ok(m[1].tris < m[0].tris * 0.6 && (m[2].tris < m[1].tris * 0.35 || m[2].tris <= 60), `${name}: треугольников ${m.map((q) => q.tris).join(' / ')}`);
      assert.ok(m[2].tris <= 550, `${name}: вдали ${m[2].tris} треугольников`);
      for (const far of m.slice(1)) {
        assert.ok(Math.abs(far.max[1] - m[0].max[1]) < 0.25, `${name}: уровни разной высоты (${far.max[1]} и ${m[0].max[1]})`);
        // Вдали нет крыльца мельницы и мелких камней: короче не больше чем на метр с края.
        // Водопад вдали наклонён по скату редкой земли песочницы (README.md) — по глубине он другой.
        for (const a of k.id === 'waterfall' ? [0] : [0, 2]) {
          assert.ok(Math.abs(far.min[a] - m[0].min[a]) < 1 && Math.abs(far.max[a] - m[0].max[a]) < 1, `${name}: другие границы по ${'xyz'[a]}`);
        }
      }
    });
  }
});

test('врата руин: проход свободен на всех уровнях подробности', () => {
  assert.equal(kind('gate').radius, 0);
  for (const f of levelsOf(kind('gate'))[0]) {
    for (const p of readGlb(`${f}.glb`).prims) {
      for (const [x, y, z] of p.points) assert.ok(!(Math.abs(x) < 1.4 && y > 0.15 && y < 4.7), `${f}: вершина в проходе (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
    }
  }
});

test('дверь рудника: закрытая и открытая — одна и та же рама, открытая — пролом до самого верха', () => {
  assert.equal(kind('ore_door').becomes?.energized, 'ore_door_open');
  const [shut, open] = ['ore_door', 'ore_door_open'].map((id) => readGlb(`${levelsOf(kind(id))[0][0]}.glb`));
  for (const a of [0, 1, 2]) {
    assert.ok(Math.abs(shut.min[a] - open.min[a]) < 0.05 && Math.abs(shut.max[a] - open.max[a]) < 0.05, `рама сдвинулась по ${'xyz'[a]}`);
  }
});

test('мельница: крылья — отдельная часть, чтобы их можно было вращать', () => {
  for (const f of levelsOf(kind('windmill'))[0]) assert.ok(readGlb(`${f}.glb`).nodes.some((n) => n.endsWith('_sails')), f);
});

test('водопад: вода своим материалом, ручей не тонет в земле (рельеф у водопада меняли? см. art/models/ruins/README.md)', () => {
  const [near] = levelsOf(kind('waterfall'))[0];
  const m = readGlb(`${near}.glb`);
  const water = m.prims.filter((p) => p.material === 'RuinsFlow');
  assert.equal(water.length, 1);
  const area = loadArea();
  const terrain = generateTerrain(area, loadTerrainParams());
  const at = area.points.find((p) => p.id === 'waterfall')!;
  const stream = water[0].points.filter(([, y, z]) => z > 1.6 && z < 8 && y < 2);
  assert.ok(stream.length > 50, `точек ручья ${stream.length}`);
  const under = stream.filter(([x, y, z]) => heightAt(terrain, at.pos[0] + x, at.pos[1] + z) - at.y! > y + 0.12);
  assert.ok(under.length < stream.length * 0.1, `под землёй ${under.length} точек ручья из ${stream.length}`);
});
