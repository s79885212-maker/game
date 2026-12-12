// Подчинить врага (явление «Подчинить»): сила подчинения в ядре (charmFromSpell), подчинённый враг дерётся
// за героя (enemies.ts → thinkTurned), свои бьют его, по окончании он снова враг.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { makeWalker } from '../src/world/walk.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom } from '../src/world/combat.ts';
import type { CombatEvent } from '../src/world/combat.ts';
import { loadArea, loadCombat, loadEffects, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { createCaster, loadMagicKit } from '../src/spell/index.ts';

const kit = loadMagicKit();
const data = loadCombat();

test('подчинение: ставит состояние «на стороне героя» до здоровья цели сила × hpPerPower; Разум сильнее', () => {
  const mind = kit.cast('MIND-CHARM-CHOSEN');
  assert.equal(mind.charm?.state, kit.world.charm.state);
  assert.equal(data.states[mind.charm!.state].turned, true);
  assert.ok(mind.applies.some((a) => a.state === mind.charm!.state));
  const raw = kit.cast('PURE-CHARM-CHOSEN');
  assert.ok(mind.charm!.maxHp > raw.charm!.maxHp, `${mind.charm!.maxHp} > ${raw.charm!.maxHp}`);
  assert.ok(kit.cast('MIND:20-CHARM-CHOSEN').charm!.maxHp > mind.charm!.maxHp, 'больше маны — берёт сильнее');
  assert.equal(kit.cast('FLAME-ORB-THROW-CHOSEN').charm, null);
});

test('в бою: подчинённый волк бьёт своих, свои — его, героя не трогает; потом очнулся', () => {
  const area = loadArea();
  const params = loadTerrainParams();
  const pp = loadProps();
  const t = generateTerrain(area, params);
  const props = placeProps(area, t, pp);
  const magic = createWorldMagic(area, t, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const combat = createCombat(area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: (chain) => {
      const e = kit.forEnemy(chain);
      return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
    },
    pool: () => createCaster(kit.pool()),
    react: kit.react,
  });
  const wolves = combat.enemies.list.filter((e) => e.id.startsWith('wolves:'));
  const [a] = wolves;
  // Герой у лагеря (волки видят его), волк a подчинён.
  let hero: [number, number] = [a.spawn.x + 6, a.spawn.z];
  for (let r = 6; !walker.canStand(...hero) && r < 12; r += 0.5) hero = [a.spawn.x + r, a.spawn.z + 1];
  combat.enemies.addState(a, 'charmed', 0);
  const ev: CombatEvent[] = [];
  for (let T = 0.05; T < 8; T += 0.05) ev.push(...combat.update(T, 0.05, hero[0], hero[1]));
  const byA = ev.filter((e) => e.type === 'attack' && e.enemy === a && e.hit);
  const atA = ev.filter((e) => e.type === 'attack' && e.enemy !== a && e.hit && e.victim === a);
  assert.ok(byA.length > 0 && byA.every((e) => e.type === 'attack' && e.victim && e.victim !== a), 'a бьёт своих');
  assert.ok(atA.length > 0, 'свои бьют a');
  assert.ok(wolves.slice(1).some((w) => w.hp < w.maxHp), 'волки ранены подчинённым');
  assert.ok(ev.some((e) => e.type === 'turned' && e.enemy === a && e.on));
  // Состояние кончилось (combat.json → states.charmed.seconds) — снова враг.
  const off: CombatEvent[] = [];
  for (let T = 8; T < data.states.charmed.seconds + 1; T += 0.05) off.push(...combat.update(T, 0.05, hero[0], hero[1]));
  assert.ok(off.some((e) => e.type === 'turned' && e.enemy === a && !e.on) || a.mode === 'dead', 'очнулся (или пал в драке)');
});
