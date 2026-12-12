// Призыв существ (явление «Призвать»): существо из свойств вещества (src/spell/summon.ts), союзник в мире
// (src/world/allies.ts), враги бьют его как приманку (enemies.ts → decoys).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAllies } from '../src/world/allies.ts';
import type { AllyEvent, AllySpec } from '../src/world/allies.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { makeWalker } from '../src/world/walk.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom } from '../src/world/combat.ts';
import { loadArea, loadCombat, loadEffects, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { createCaster, loadMagicKit, sceneKinds } from '../src/spell/index.ts';

const kit = loadMagicKit();
const golem = kit.cast('TERRA-STONE-SUMMON-FORWARD');
const spirit = kit.cast('FLAME-SUMMON-FORWARD');

test('призыв: существо из свойств вещества — камень крепкий и медленный, огонь хрупкий, быстрый и жжёт', () => {
  const g = golem.summon!;
  const f = spirit.summon!;
  assert.equal(g.name, 'Каменный голем');
  assert.equal(f.name, 'Огненный дух');
  assert.ok(g.hp > f.hp * 2, `${g.hp} > 2×${f.hp}`);
  assert.ok(g.speed < f.speed);
  assert.ok(g.damage > f.damage, 'камень бьёт сильнее огня');
  assert.ok(f.applies.includes('burning') && f.tags.includes('hot'));
  assert.ok(g.lasts > 0);
  assert.deepEqual(sceneKinds(golem), ['summon']);
  assert.equal(golem.empty, false);
  assert.equal(kit.cast('FLAME-ORB-THROW-CHOSEN').summon, null, 'без «Призвать» существа нет');
  // Больше маны — сильнее и дольше живёт.
  const big = kit.cast('TERRA:20-STONE-SUMMON-FORWARD').summon!;
  assert.ok(big.hp > g.hp && big.lasts > g.lasts);
});

const spec = (s: Partial<AllySpec> = {}): AllySpec => ({ ...golem.summon!, ...s });

test('союзник: держится у мага, замечает цель, подходит и бьёт; исчезает, когда кончилась энергия', () => {
  const allies = createAllies(3);
  const { ally } = allies.summon(spec({ lasts: 30 }), 0, 0, 0);
  const target = { id: 'dummy', x: 8, z: 0, alive: true };
  const strikes: AllyEvent[] = [];
  for (let T = 0.05; T < 10; T += 0.05) strikes.push(...allies.update(T, 0.05, { x: 0, z: 0 }, [target]).filter((e) => e.type === 'strike'));
  assert.ok(strikes.length >= 2, `ударов: ${strikes.length}`);
  assert.ok(strikes.every((e) => e.type === 'strike' && e.hit && e.damage === ally.spec.damage));
  assert.ok(Math.hypot(ally.x - 8, ally.z) <= ally.spec.reach);
  // Цели нет — возвращается к магу.
  target.alive = false;
  for (let T = 10; T < 20; T += 0.05) allies.update(T, 0.05, { x: -6, z: 0 }, [target]);
  assert.ok(Math.hypot(ally.x + 6, ally.z) <= ally.spec.follow + 0.01, 'вернулся к магу');
  const gone = allies.update(31, 0.05, { x: 0, z: 0 }, []);
  assert.deepEqual(gone.map((e) => e.type === 'gone' && e.why), ['time']);
  assert.equal(allies.list.length, 0);
});

test('союзник: не уходит за врагом дальше leash от мага; больше limit — самый старый исчезает; убитый уходит', () => {
  const allies = createAllies(2);
  const a = allies.summon(spec(), 0, 0, 0).ally;
  const far = { id: 'far', x: 5, z: 0, alive: true };
  // Враг рядом с существом, но далеко от мага — не трогает.
  allies.update(0.5, 0.05, { x: -30, z: 0 }, [far]);
  assert.equal(a.target, null);
  allies.summon(spec(), 0, 0, 0);
  const third = allies.summon(spec(), 0, 0, 0);
  assert.deepEqual(third.events.map((e) => e.type === 'gone' && e.why), ['replaced']);
  assert.equal(allies.list.length, 2);
  assert.ok(!allies.list.includes(a));
  const b = allies.list[0];
  assert.equal(allies.hurt(b.id, 1e6), b.maxHp);
  assert.deepEqual(allies.update(1, 0.05, { x: 0, z: 0 }, []).map((e) => e.type === 'gone' && e.why), ['killed']);
});

test('в бою: волк бросает мага и бьёт голема, который ближе (существо — приманка)', () => {
  const area = loadArea();
  const params = loadTerrainParams();
  const pp = loadProps();
  const t = generateTerrain(area, params);
  const props = placeProps(area, t, pp);
  const magic = createWorldMagic(area, t, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const combat = createCombat(area, loadCombat(), walker, {
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: (chain) => {
      const e = kit.forEnemy(chain);
      return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
    },
    pool: () => createCaster(kit.pool()),
    react: kit.react,
  });
  const wolf = combat.enemies.list.find((e) => e.id.startsWith('wolves:'))!;
  // Маг в 8 м (волк его видит), голем — вплотную к волку.
  const free = (r: number): [number, number] => {
    for (let a = 0; a < 6.3; a += 0.2) {
      const p: [number, number] = [wolf.x + Math.cos(a) * r, wolf.z + Math.sin(a) * r];
      if (walker.canStand(...p)) return p;
    }
    throw new Error('нет места');
  };
  const hero = free(8);
  const allies = createAllies(3, (ax, az, bx, bz) => walker.canStep(ax, az, bx, bz));
  const g = allies.summon(spec({ lasts: 60 }), ...free(1.2), 0).ally;
  let decoyHits = 0;
  let heroHits = 0;
  for (let T = 0.1; T < 10; T += 0.05) {
    for (const ev of combat.update(T, 0.05, hero[0], hero[1], 0, -1, allies.decoys())) {
      if (ev.type === 'attack' && ev.hit && ev.decoy) decoyHits += allies.hurt(ev.decoy, ev.damage) > 0 ? 1 : 0;
      if (ev.type === 'heroHit') heroHits++;
    }
    for (const ev of allies.update(T, 0.05, { x: hero[0], z: hero[1] }, [{ id: wolf.id, x: wolf.x, z: wolf.z, alive: wolf.mode !== 'dead' }])) {
      if (ev.type === 'strike' && ev.hit) wolf.hp -= ev.damage;
    }
  }
  assert.ok(decoyHits > 0, 'волк бил голема');
  assert.ok(g.hp < g.maxHp);
  assert.equal(heroHits, 0, 'мага, пока голем рядом, волк не трогал');
});
