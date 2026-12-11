// Выносливость и защита героя (этап О1, src/world/defense.ts): рывок, блок, парирование, броня — и в бою.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefense, validateWarrior } from '../src/world/defense.ts';
import type { IncomingHit } from '../src/world/defense.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { makeWalker } from '../src/world/walk.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom } from '../src/world/combat.ts';
import type { CombatEvent } from '../src/world/combat.ts';
import { loadArea, loadCombat, loadEffects, loadKnownTags, loadProps, loadTerrainParams, loadWarrior } from '../src/world/load.ts';
import { createCaster, loadMagicKit } from '../src/spell/index.ts';

const w = loadWarrior();
const data = loadCombat();
const kit = loadMagicKit();
const sword = kit.weapon('SWORD')!;
/** Удар спереди: герой в (0, 0) смотрит на −z, враг в (0, −2). */
const front = (amount: number, melee = true): IncomingHit => ({ amount, physical: true, melee, fromX: 0, fromZ: -2 });
const behind = (amount: number): IncomingHit => ({ amount, physical: true, melee: true, fromX: 0, fromZ: 2 });
const hit = (d: ReturnType<typeof createDefense>, h: IncomingHit, now: number, guard = sword) => d.resolveHit(h, 0, 0, 0, -1, guard, now);

test('О1: data/warrior.json без ошибок, у оружия есть цена удара и блок', () => {
  assert.deepEqual(validateWarrior(w, new Set(Object.keys(data.states)), new Set(loadKnownTags())), []);
  for (const wp of kit.weapons) assert.ok(wp.stamina > 0 && wp.guard > 0 && wp.guard <= 1, wp.id);
  const heavy = kit.weapon('GREATSWORD')!;
  assert.ok(heavy.stamina > sword.stamina && heavy.guard > sword.guard, 'двуручник дороже бьёт, но лучше держит блок');
  const bad = structuredClone(w);
  bad.parry.stun = 'нет_такого';
  bad.armor.list[0].physical = 1.5;
  assert.equal(validateWarrior(bad, new Set(Object.keys(data.states)), new Set(loadKnownTags())).length, 2);
});

test('О1: выносливость тратится на удары и рывки и растёт после паузы', () => {
  const d = createDefense(w);
  d.setArmor('none');
  let strikes = 0;
  while (d.spend(sword.stamina, 0).ok) strikes++;
  assert.equal(strikes, Math.floor(w.stamina.max / sword.stamina));
  assert.match(d.spend(sword.stamina, 0).why, /Нет сил/);
  assert.equal(d.stamina(w.stamina.regenDelay * 0.9), d.stamina(0), 'в паузу не растёт');
  assert.ok(d.stamina(w.stamina.regenDelay + 1) > d.stamina(0));
  assert.equal(d.stamina(100), w.stamina.max);
});

test('О1: рывок — неуязвимость на invuln с, не чаще cooldown', () => {
  const d = createDefense(w);
  assert.ok(d.dodge(10).ok);
  assert.equal(hit(d, front(20), 10 + w.dodge.invuln / 2).outcome, 'dodged');
  assert.equal(hit(d, front(20), 10 + w.dodge.invuln / 2).amount, 0);
  assert.equal(hit(d, front(20), 10 + w.dodge.invuln + 0.01).outcome, 'hit');
  assert.equal(d.dodge(10 + w.dodge.cooldown / 2).ok, false);
});

test('О1: блок держит спереди долю guard за выносливость, сзади — нет; кончилась — пробит', () => {
  const d = createDefense(w);
  d.setArmor('none');
  d.blockUp(0);
  const late = w.parry.window + 0.1; // позже окна парирования — обычный блок
  const b = hit(d, front(10), late);
  assert.equal(b.outcome, 'blocked');
  assert.ok(Math.abs(b.amount - 10 * (1 - sword.guard)) < 1e-9);
  assert.ok(Math.abs(b.stamina - 10 * sword.guard * w.block.perDamage) < 1e-9);
  assert.equal(hit(d, behind(10), late).outcome, 'hit', 'со спины блок не держит');
  assert.equal(hit(d, { ...front(10), physical: false }, late).outcome, 'hit', 'магию без физических меток не блокирует');
  assert.ok(d.moveMul() < 1, 'с поднятым блоком медленнее');
  // Держит, пока есть силы, — потом защита пробита.
  let r = b;
  for (let i = 0; i < 50 && r.outcome === 'blocked'; i++) r = hit(d, front(30), late + i * 0.01);
  assert.equal(r.outcome, 'broken');
  assert.equal(r.heroState, w.block.broken);
  assert.equal(Math.round(d.stamina(late + 0.5)), 0, 'пока держит блок, выносливость не растёт');
  d.blockDown(1);
  assert.ok(d.stamina(1 + w.stamina.regenDelay + 1) > 0);
});

test('О1: парирование — блок перед самым ударом: урона нет, нападающий оглушён; только ближний бой', () => {
  const d = createDefense(w);
  d.blockUp(5);
  const p = hit(d, front(15), 5 + w.parry.window / 2);
  assert.equal(p.outcome, 'parried');
  assert.equal(p.amount, 0);
  assert.equal(p.attackerState, w.parry.stun);
  const d2 = createDefense(w);
  d2.blockUp(5);
  assert.notEqual(hit(d2, front(15, false), 5 + w.parry.window / 2).outcome, 'parried', 'камень из заклинания не парировать');
});

test('О1: броня снижает физический урон, тяжёлая — сильнее, но медленнее и выносливость растёт хуже', () => {
  const amounts = w.armor.list.map((a) => {
    const d = createDefense(w);
    d.setArmor(a.id);
    return { a, got: hit(d, front(20), 0, null).amount, magic: hit(d, { ...front(20), physical: false }, 0, null).amount, move: d.moveMul() };
  });
  for (const x of amounts) assert.equal(x.magic, 20, `${x.a.id}: магию броня не снижает (это О3)`);
  const plate = amounts.find((x) => x.a.id === 'plate')!;
  const none = amounts.find((x) => x.a.id === 'none')!;
  assert.ok(plate.got < none.got && plate.move < none.move);
  const dn = createDefense(w);
  dn.setArmor('none');
  const dp = createDefense(w);
  dp.setArmor('plate');
  dn.spend(50, 0);
  dp.spend(50, 0);
  assert.ok(dp.stamina(2) < dn.stamina(2), 'в латах выносливость растёт медленнее');
  assert.equal(createDefense(w).armor.id, w.armor.default);
});

// ---------- в бою ----------
const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const t = generateTerrain(area, params);
const props = placeProps(area, t, pp);

function world(defense: ReturnType<typeof createDefense>) {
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
    defense,
    guard: () => sword,
  });
  return { walker, combat };
}

/** Волк бьёт героя, который стоит рядом лицом к нему; onWindup — что герой делает, увидев замах. */
function wolfFight(onWindup: (d: ReturnType<typeof createDefense>, T: number) => void, armor = 'none') {
  const defense = createDefense(w);
  defense.setArmor(armor);
  const { walker, combat } = world(defense);
  const wolf = combat.enemies.list.find((e) => e.id.startsWith('wolves:'))!;
  let at: [number, number] = [wolf.x + 1.2, wolf.z];
  for (let a = 0; a < 6.3 && !walker.canStand(...at); a += 0.3) at = [wolf.x + Math.cos(a) * 1.2, wolf.z + Math.sin(a) * 1.2];
  const hits: (CombatEvent & { type: 'heroHit' })[] = [];
  let reacted = false;
  for (let T = 0.1; T < 15 && hits.length < 1; T += 0.05) {
    if (!reacted && wolf.mode === 'windup' && wolf.actAt - T < 0.1) {
      onWindup(defense, T);
      reacted = true;
    }
    // Герой смотрит на волка.
    for (const ev of combat.update(T, 0.05, at[0], at[1], wolf.x - at[0], wolf.z - at[1])) if (ev.type === 'heroHit') hits.push(ev as never);
  }
  return { hit: hits[0], wolf, combat };
}

test('О1 в бою: увернулся от волка, парировал (волк оглушён), заблокировал, в латах — меньше урона', () => {
  const plain = wolfFight(() => {});
  assert.equal(plain.hit.defense, 'hit');
  const bite = plain.hit.amount;
  assert.ok(bite > 0);

  const dodged = wolfFight((d, T) => d.dodge(T));
  assert.equal(dodged.hit.defense, 'dodged');
  assert.equal(dodged.hit.amount, 0);

  const parried = wolfFight((d, T) => d.blockUp(T));
  assert.equal(parried.hit.defense, 'parried');
  assert.ok(parried.wolf.states.has(w.parry.stun), 'волк оглушён');

  const blocked = wolfFight((d, T) => d.blockUp(T - 1));
  assert.equal(blocked.hit.defense, 'blocked');
  assert.ok(blocked.hit.amount < bite && blocked.hit.stamina > 0);

  const plate = wolfFight(() => {}, 'plate');
  assert.ok(plate.hit.amount < bite, `латы: ${plate.hit.amount} < ${bite}`);
});
