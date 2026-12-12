// Остановить время (явление «Остановить»): длительность и радиус в ядре (timeStopFromSpell), остановленный
// враг замирает целиком (enemies.ts: paused) — не ходит, не бьёт, его огонь и замах ждут.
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
const ts = kit.world.timeStop;

test('остановка: на себя — радиус вокруг мага, на цель — одна; дольше от силы, не больше maxSeconds; Время сильнее', () => {
  const self = kit.cast('TIME-STOP-SELF').timeStop!;
  const one = kit.cast('TIME-STOP-CHOSEN').timeStop!;
  assert.equal(self.radius, ts.radius);
  assert.equal(one.radius, 0);
  assert.equal(data.states[self.state].paused, true);
  assert.ok(self.seconds > kit.cast('PURE-STOP-SELF').timeStop!.seconds, 'Время — склонность к остановке');
  assert.equal(kit.cast('TIME:40-STOP-SELF').timeStop!.seconds, ts.maxSeconds);
  assert.equal(kit.cast('FLAME-ORB-THROW-CHOSEN').timeStop, null);
});

test('в бою: остановленный волк замер — не ходит и не кусает, огонь на нём ждёт; потом снова в бою', () => {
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
  const w = wolves[0];
  let hero: [number, number] = [w.spawn.x + 1.5, w.spawn.z];
  for (let a = 0; a < 6.3 && !walker.canStand(...hero); a += 0.3) hero = [w.spawn.x + Math.cos(a) * 1.5, w.spawn.z + Math.sin(a) * 1.5];
  // Волки заметили героя; все остановлены на 4 с, один ещё и горит.
  let T = 0;
  const step = () => combat.update((T += 0.05), 0.05, hero[0], hero[1]);
  for (let i = 0; i < 4; i++) step();
  for (const x of wolves) combat.enemies.addState(x, ts.state, T, 4);
  combat.enemies.addState(w, 'burning', T);
  const burnUntil = w.states.get('burning')!;
  const at = wolves.map((x) => [x.x, x.z]);
  const hp = w.hp;
  const during: CombatEvent[] = [];
  while (T < 3.9) during.push(...step());
  assert.equal(during.filter((e) => e.type === 'heroHit').length, 0, 'никто не кусает');
  assert.deepEqual(wolves.map((x) => [x.x, x.z]), at, 'никто не сдвинулся');
  assert.equal(w.hp, hp, 'огонь не жжёт, пока время стоит');
  assert.ok(w.states.get('burning')! > burnUntil + 3, 'огонь ждёт');
  const after: CombatEvent[] = [];
  while (T < 10) after.push(...step());
  assert.ok(after.some((e) => e.type === 'heroHit'), 'время пошло — волки снова кусают');
  assert.ok(w.hp < hp, 'огонь снова жжёт');
});
