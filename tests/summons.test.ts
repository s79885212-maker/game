// Вид призванных существ: data/summons.json, файлы моделей и их уровни подробности (npm run summons).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateSummonLook } from '../src/world/summon-look.ts';
import { DATA_DIR, loadKnownTags, loadSummonLook } from '../src/world/load.ts';
import { numbersOf, readGlb } from '../tools/models/glb.ts';
import { distanceTo } from '../tools/models/summon-sway.ts';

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
  b.models.fire_spirit!.lights[0]!.color = 'рыжий';
  b.models.water_spirit!.lights[0]!.beat = 'water'; // у воды рун нет
  b.surfaces.rune_bark!.runes = [0.2, 0.4, 3, 2]; // свечение ушло бы в минус
  b.surfaces.water!.pulse = [1, 1];
  delete b.surfaces.ice!.frost;
  b.effects.smoke!.max = 3;
  b.effects.sparks!.life = [2, 1];
  b.lod.far = 0.9;
  b.fallback.heavyTags.push('пухлый');
  const problems = validateSummonLook(b, materials, loadKnownTags());
  for (const part of ['byMaterial.cheese', 'byMaterial.ice', 'materials.golem_stone', 'dust_burst', 'fire_spirit.lights[0].color', 'water_spirit.lights[0].beat', 'surfaces.rune_bark.runes', 'surfaces.water.pulse', 'surfaces.ice: нет поля frost', 'effects.smoke.max', 'effects.sparks.life', 'lod:', 'fallback.heavyTags']) {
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
    for (const bone of [...m.lights.map((l) => l.bone), ...m.fx.map((f) => f.bone)]) assert.ok(nodes.has(bone), `нет кости ${bone}`);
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

test('существа: у качающихся частей записано расстояние до коры на всех уровнях', () => {
  for (const [id, m] of Object.entries(look.models)) {
    const glb = readGlb(readFileSync(join(MODELS, m.file)));
    for (const mesh of glb.json.meshes) for (const p of mesh.primitives) {
      const sways = look.surfaces[m.materials[glb.json.materials[p.material].name]!]!.sway;
      const loose = p.attributes.TEXCOORD_1;
      assert.equal(loose !== undefined, sways !== undefined, `${id}: ${mesh.name}`);
      if (loose === undefined || !sways) continue;
      const far = numbersOf(glb, loose).filter((_, i) => i % 2 === 0);
      assert.ok(far.some((d) => d < sways[3]! * 0.2) && far.some((d) => d > sways[3]! * 0.5), `${id}: ${mesh.name} — нет прижатых или свободных вершин`);
    }
  }
});

test('существа: расстояние до ближайшей точки коры', () => {
  const solid = [0, 0, 0, 0.55, 0, 0];
  const near = distanceTo(solid);
  assert.equal(near(0, 0, 0), 0);
  assert.ok(Math.abs(near(0.3, 0, 0) - 0.25) < 1e-6);
  assert.ok(Math.abs(near(0, 0.31, 0) - 0.31) < 1e-6);
  assert.equal(near(5, 5, 5), 1);
});

test('существа: текстуры частиц на месте', () => {
  for (const e of Object.values(look.effects)) {
    if (e.look === 'stone' || e.look === 'ice') continue; // объёмные осколки — сетка из кода
    assert.ok(existsSync(join(MODELS, 'summons', 'particles', `${e.look}.png`)), e.look);
  }
});
