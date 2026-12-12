import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildModels } from '../tools/models/build.ts';
import { toGlb, toObj } from '../tools/models/export.ts';
import { bounds, triangleCount } from '../tools/models/mesh.ts';
import { kindHeight } from '../src/world/props.ts';
import { loadProps } from '../src/world/load.ts';

const ROOT = join(import.meta.dirname, '..');
const recipes = JSON.parse(readFileSync(join(ROOT, 'data', 'models.json'), 'utf8')).models;
const built = buildModels(recipes);

test('модели: в бюджете треугольников, основание на земле, середина над точкой', () => {
  for (const { id, budget, model } of built) {
    const tris = triangleCount(model);
    assert.ok(tris > 0 && tris <= budget, `${id}: ${tris} треугольников, бюджет ${budget}`);
    const [lo, hi] = bounds(model);
    assert.ok(Math.abs(lo[1]) < 1e-6, `${id}: низ на y = ${lo[1]}`);
    assert.ok(Math.abs(lo[0] + hi[0]) < 1e-6 && Math.abs(lo[2] + hi[2]) < 1e-6, `${id}: не по центру`);
    for (const p of model.pieces) assert.ok(/^#[0-9a-f]{6}$/i.test(p.paint.color), `${id}: цвет ${p.paint.color}`);
  }
});

test('модели: высота как в рецепте', () => {
  for (const { id, model } of built) {
    const r = recipes[id];
    const want = r.height + (r.plinth ?? 0);
    const [lo, hi] = bounds(model);
    assert.ok(Math.abs(hi[1] - lo[1] - want) < 0.01, `${id}: высота ${(hi[1] - lo[1]).toFixed(3)}, в рецепте ${want}`);
  }
});

test('модели: GLB и OBJ собираются, у манекена в T-позе есть скелет', () => {
  for (const { id, model } of built) {
    const glb = toGlb(model);
    assert.equal(glb.readUInt32LE(0), 0x46546c67, `${id}: не glTF`);
    assert.equal(glb.readUInt32LE(8), glb.length, `${id}: длина в заголовке`);
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
    assert.equal(json.asset.version, '2.0');
    if (model.bones) assert.equal(json.skins[0].joints.length, model.bones.length, `${id}: кости`);
    const { obj, mtl } = toObj(model, `${id}.mtl`);
    const faces = obj.split('\n').filter((l) => l.startsWith('f ')).length;
    assert.equal(faces, triangleCount(model), `${id}: граней в OBJ`);
    for (const m of obj.matchAll(/^usemtl (\S+)$/gm)) assert.ok(mtl.includes(`newmtl ${m[1]}`), `${id}: нет материала ${m[1]}`);
  }
  const rig = built.find((b) => b.model.bones)!;
  const names = rig.model.bones!.map((b) => b.name);
  for (const n of ['Hips', 'Spine', 'Head', 'LeftArm', 'RightHand', 'LeftUpLeg', 'RightFoot']) assert.ok(names.includes(n), `нет кости ${n}`);
});

test('модели: у видов props.json с моделью из кода высота фигур совпадает с моделью, файлы на месте', () => {
  const props = loadProps();
  const byFile = new Map(built.map((b) => [b.file, b]));
  for (const kind of props.kinds) {
    for (const path of [kind.model, kind.webModel]) {
      if (!path) continue;
      const file = path.replace(/\.(glb|obj|fbx)$/, '');
      const b = byFile.get(file);
      if (!b) continue; // модель не из генератора (Meshy, Blender)
      assert.ok(existsSync(join(ROOT, 'art', 'models', path)), `${kind.id}: нет art/models/${path} — запустите npm run models`);
      const [lo, hi] = bounds(b.model);
      assert.ok(Math.abs(hi[1] - lo[1] - kindHeight(kind)) < 0.01, `${kind.id}: фигуры высотой ${kindHeight(kind)}, модель ${(hi[1] - lo[1]).toFixed(2)}`);
    }
  }
});
