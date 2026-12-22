// Вид призванных существ: data/summons.json, файлы моделей и их уровни подробности (npm run summons).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateSummonLook } from '../src/world/summon-look.ts';
import { DATA_DIR, loadKnownTags, loadSummonLook } from '../src/world/load.ts';
import { readGlb } from '../tools/models/glb.ts';

const MODELS = join(import.meta.dirname, '..', 'art', 'models');
const look = loadSummonLook();
const materials = JSON.parse(readFileSync(join(DATA_DIR, 'magic', 'materials.json'), 'utf8')).materials.map((m: { id: string }) => m.id);
const CLIPS = ['idle', 'spawn', 'strike', 'vanish', 'walk', 'windup'];

test('существа: data/summons.json без ошибок', () => {
  assert.deepEqual(validateSummonLook(look, materials, loadKnownTags()), []);
});

test('существа: проверка ловит ошибки', () => {
  const b = structuredClone(look);
  b.byMaterial.cheese = 'stone_golem';
  b.byMaterial.ice = 'yeti';
  b.models.stone_golem!.materials.golem_stone = 'velvet';
  b.models.lava_golem!.fx[0]!.effect = 'dust_burst'; // всплеск не может идти постоянно
  b.models.fire_spirit!.light.color = 'рыжий';
  b.surfaces.water!.pulse = [1, 1];
  delete b.surfaces.ice!.frost;
  b.effects.smoke!.max = 3;
  b.effects.sparks!.life = [2, 1];
  b.lod.far = 0.9;
  b.fallback.heavyTags.push('пухлый');
  const problems = validateSummonLook(b, materials, loadKnownTags());
  for (const part of ['byMaterial.cheese', 'byMaterial.ice', 'materials.golem_stone', 'dust_burst', 'fire_spirit.light.color', 'surfaces.water.pulse', 'surfaces.ice: нет поля frost', 'effects.smoke.max', 'effects.sparks.life', 'lod:', 'fallback.heavyTags']) {
    assert.ok(problems.some((p) => p.includes(part)), `нет проблемы про «${part}»:\n${problems.join('\n')}`);
  }
});

for (const [id, m] of Object.entries(look.models)) {
  test(`существа: модель ${id} — материалы, кости, клипы, карты и уровни на месте`, () => {
    const file = join(MODELS, m.file);
    assert.ok(existsSync(file), `нет art/models/${m.file}`);
    const { json } = readGlb(readFileSync(file));
    assert.deepEqual(json.materials.map((x) => x.name).sort(), Object.keys(m.materials).sort());
    const nodes = new Set(json.nodes.map((n) => n.name));
    for (const bone of [m.light.bone, ...m.fx.map((f) => f.bone)]) assert.ok(nodes.has(bone), `нет кости ${bone}`);
    assert.deepEqual((json.animations ?? []).map((a) => a.name).sort(), CLIPS);
    for (const map of json.materials.flatMap((x) => Object.values(x.extras.maps) as string[])) {
      assert.ok(existsSync(join(MODELS, 'summons', 'textures', `${map}.png`)), `нет карты ${map}`);
    }
    // Дальние уровни заметно легче ближнего и каждый на том же скелете.
    const triangles = [0, 0, 0];
    for (const n of json.nodes) {
      if (n.mesh === undefined) continue;
      const level = Number(/_lod(\d)$/.exec(n.name ?? '')?.[1] ?? 0);
      assert.ok(n.skin !== undefined, `${n.name}: без скелета`);
      for (const p of json.meshes[n.mesh]!.primitives) triangles[level]! += json.accessors[p.indices]!.count / 3;
    }
    assert.ok(triangles[1]! < triangles[0]! * 0.6 && triangles[2]! < triangles[1]! * 0.5 && triangles[2]! > 500, triangles.join(' / '));
  });
}

test('существа: текстуры частиц на месте', () => {
  for (const e of Object.values(look.effects)) {
    if (e.look === 'stone' || e.look === 'ice') continue; // объёмные осколки — сетка из кода
    assert.ok(existsSync(join(MODELS, 'summons', 'particles', `${e.look}.png`)), e.look);
  }
});
