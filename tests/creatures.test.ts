import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inZone } from '../src/world/area.ts';
import { generateTerrain, slopeAt, surfaceAt, waterAt } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { placeCreatures, validateCreatures } from '../src/world/creatures.ts';
import { loadArea, loadCombat, loadCreatures, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { buildCreatures, SPECIES } from '../tools/models/build.ts';
import { clipPose, posed } from '../tools/models/creatures.ts';
import { toGlb } from '../tools/models/export.ts';
import { bounds, triangleCount } from '../tools/models/mesh.ts';

const area = loadArea();
const pp = loadProps();
const data = loadCreatures();
const t = generateTerrain(area, loadTerrainParams());
const props = placeProps(area, t, pp);
const places = placeCreatures(area, t, props, pp, data);

// Модели — на самом грубом уровне каждого вида (быстро); ближние уровни проверяет npm run models по бюджету.
const coarse = Object.fromEntries(Object.entries(data.species).map(([id, s]) => [id, { ...s, lods: [s.lods[s.lods.length - 1]] }]));
const built = buildCreatures({ species: coarse, moth: data.moth });

test('существа: data/creatures.json без ошибок', () => {
  assert.deepEqual(validateCreatures(data, area, pp), []);
});

test('существа: проверка ловит ошибки в данных', () => {
  const bad = structuredClone(data);
  bad.herds[0].surfaces.push('lava');
  bad.herds[0].avoid!.push({ point: 'nowhere', radius: 10 });
  bad.herds.push({ ...bad.herds[0], species: 'wolf' });
  bad.species.deer.lods[1].distance = 0;
  bad.species.deer.colors.coat = 'orange';
  bad.swarms.kinds.push('ufo');
  bad.herds[1].around = { point: 'nohome', radius: [50, 20] };
  const problems = validateCreatures(bad, area, pp);
  for (const part of ['lava', 'nowhere', 'враг', 'не дальше', 'coat', 'ufo', 'nohome', 'around.radius']) {
    assert.ok(problems.some((p) => p.includes(part)), `нет проблемы про «${part}»:\n${problems.join('\n')}`);
  }
});

test('существа: враги из combat.json и их модели', () => {
  const enemies = new Set(loadCombat().enemies.map((e: { id: string }) => e.id));
  for (const [id, s] of Object.entries(data.species)) {
    assert.ok(SPECIES[id], `${id}: нет формы в tools/models`);
    if (s.enemy) assert.ok(enemies.has(s.enemy), `${id}: врага ${s.enemy} нет в combat.json`);
  }
});

test('существа: стада стоят там, где описано в экологии', () => {
  const surf = (x: number, z: number) => area.surfaces[surfaceAt(t, x, z)].id;
  const pos = new Map(area.points.map((p) => [p.id, p.pos]));
  const clear = area.zones.filter((z) => z.clear || pp.clear.zones.includes(z.id));
  const counts: Record<string, number> = {};
  for (const c of places.creatures) {
    counts[c.species] = (counts[c.species] ?? 0) + 1;
    const rule = data.herds.find((h) => h.species === c.species)!;
    assert.equal(waterAt(t, c.x, c.z), null, `${c.species} в воде (${c.x.toFixed(0)}, ${c.z.toFixed(0)})`);
    assert.ok(slopeAt(t, c.x, c.z) <= rule.maxSlope, `${c.species} на круче`);
    assert.ok(!clear.some((z) => inZone([c.x, c.z], z)), `${c.species} в деревне или лагере`);
    for (const a of rule.avoid ?? []) {
      if ('point' in a) {
        const p = pos.get(a.point)!;
        assert.ok(Math.hypot(p[0] - c.x, p[1] - c.z) >= a.radius - rule.spread, `${c.species} ближе ${a.radius} м к ${a.point}`);
      }
    }
  }
  // Центр каждой группы — на своей поверхности.
  const herds = new Map<number, (typeof places.creatures)[number]>();
  for (const c of places.creatures) if (!herds.has(c.herd)) herds.set(c.herd, c);
  for (const c of herds.values()) {
    const rule = data.herds.find((h) => h.species === c.species)!;
    assert.ok(rule.surfaces.includes(surf(c.x, c.z)), `${c.species}: группа на ${surf(c.x, c.z)}`);
  }
  assert.ok((counts.deer ?? 0) >= 12, `росоленей мало: ${counts.deer}`);
  assert.ok((counts.mossback ?? 0) >= 4, `мохоспинов мало: ${counts.mossback}`);
  for (const h of data.herds) {
    const sizes = new Map<number, number>();
    for (const c of places.creatures) if (c.species === h.species) sizes.set(c.herd, (sizes.get(c.herd) ?? 0) + 1);
    for (const n of sizes.values()) assert.ok(n <= h.size[1], `${h.species}: в группе ${n}`);
  }
});

test('существа: рои мотыльков у мест руны, расстановка повторяется', () => {
  assert.ok(places.swarms.length >= 3, `роёв ${places.swarms.length}`);
  assert.ok(places.swarms.some((s) => s.at === 'shrine'), 'нет роя у святилища');
  for (const s of places.swarms) assert.ok(s.count >= data.swarms.count[0] && s.count <= data.swarms.count[1]);
  assert.deepEqual(placeCreatures(area, t, props, pp, data), places);
});

test('существа: модели в бюджете, скелет, веса и клипы', () => {
  const want: Record<string, string[]> = {
    deer: ['idle', 'graze', 'walk', 'run', 'alert', 'hurt', 'death', 'rest'],
    wolf: ['idle', 'walk', 'run', 'alert', 'attack', 'hurt', 'death', 'eat'],
    mossback: ['idle', 'walk', 'graze', 'hide', 'hurt', 'death'],
    bog_thing: ['idle', 'walk', 'attack', 'hurt', 'death'],
    moth: ['flap'],
  };
  for (const { id, species, budget, model } of built) {
    const tris = triangleCount(model);
    assert.ok(tris > 0 && tris <= budget, `${id}: ${tris} треугольников, бюджет ${budget}`);
    const names = (model.animations ?? []).map((a) => a.name);
    for (const n of want[species]) assert.ok(names.includes(n), `${id}: нет клипа ${n}`);
    const nb = model.bones!.length;
    for (const p of model.pieces) {
      if (!p.joints) continue;
      for (let v = 0; v < p.joints.length; v += 4) {
        const sum = p.weights![v] + p.weights![v + 1] + p.weights![v + 2] + p.weights![v + 3];
        assert.ok(Math.abs(sum - 1) < 1e-3, `${id}: сумма весов ${sum}`);
        for (let k = 0; k < 4; k++) assert.ok(p.joints[v + k] < nb);
      }
    }
    // glb: скелет, кожа и анимации на месте.
    const glb = toGlb(model);
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
    assert.equal(json.animations.length, model.animations!.length, `${id}: анимации в glb`);
    assert.ok(json.skins?.length, `${id}: нет кожи`);
    if (species !== 'moth') {
      const [lo, hi] = bounds(model);
      assert.ok(Math.abs(hi[1] - lo[1] - data.species[species].height) < 0.25 * data.species[species].height, `${id}: высота ${(hi[1] - lo[1]).toFixed(2)}`);
    }
  }
});

test('существа: в повторяющихся клипах ноги на земле, конец = начало', () => {
  for (const [id, make] of Object.entries(SPECIES)) {
    const sp = make(data.species[id].colors);
    for (const clip of sp.clips) {
      if (!clip.loop) continue;
      const a = clipPose(sp, clip, 0), b = clipPose(sp, clip, 1);
      for (const [bone, r] of Object.entries(a.rot)) {
        const q = b.rot[bone] ?? [0, 0, 0];
        for (let k = 0; k < 3; k++) assert.ok(Math.abs(r[k] - q[k]) < 1e-6, `${id}.${clip.name}: ${bone} в начале и в конце разный`);
      }
    }
  }
  // Подошвы в позе «шаг» не уходят под землю больше чем на 3 см.
  for (const { species, model } of built) {
    if (species === 'moth') continue;
    const sp = SPECIES[species](data.species[species].colors);
    for (const ph of [0, 0.25, 0.5, 0.75]) {
      const m = posed(model, sp, 'walk', ph);
      assert.ok(bounds(m)[0][1] > -0.03, `${species}.walk ${ph}: низ ${bounds(m)[0][1].toFixed(3)}`);
    }
  }
});

// Unity собирает префаб с одним скелетом на все уровни (Editor/CreatureBuilder.cs): дальние сетки садятся на кости ближнего.
test('существа: у всех уровней вида один и тот же скелет', (ctx) => {
  const dir = join(import.meta.dirname, '..', 'art', 'models');
  const header = (file: string) => {
    const b = readFileSync(file);
    return b.readUInt32LE(0) === 0x46546c67 ? JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) : null;
  };
  const skeleton = (g: any) =>
    g.skins[0].joints.map((i: number) => { const { name, translation, rotation, scale } = g.nodes[i]; return { name, translation, rotation, scale }; });
  for (const [id, s] of Object.entries(data.species)) {
    const files = s.lods.map((_, k) => join(dir, `${s.file}_lod${k}.glb`));
    if (!files.every(existsSync)) return ctx.skip('нет моделей: npm run models creatures');
    const levels = files.map(header);
    if (levels.includes(null)) return ctx.skip('модели не скачаны: git lfs pull');
    for (const g of levels.slice(1)) assert.deepEqual(skeleton(g), skeleton(levels[0]), `${id}: другой скелет у дальнего уровня`);
  }
});
