// Мана воина (этап О4, vision §19): усиление по кнопке — тратит ману каждую секунду, пока горит: воин быстрее,
// лечится, выносливость растёт быстрее, физический урон меньше, удары и эффекты оружия сильнее.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { empowerMove, enchantMove, loadMagicKit } from '../src/spell/index.ts';
import type { Enchant } from '../src/spell/index.ts';
import { createDefense, innerBody, innerDrain, innerPower } from '../src/world/defense.ts';
import { loadWarrior } from '../src/world/load.ts';

const kit = loadMagicKit();
const w = loadWarrior();
const strike = w.inner.strike;

test('О4: сила маны воина растёт с уровнем тела', () => {
  assert.equal(innerPower(w, 0), w.inner.power.base);
  assert.ok(innerPower(w, 4) > innerPower(w, 1));
});

test('О4: удар с маной сильнее и стоит маны; эффекты оружия растут сильнее самого удара', () => {
  const sword = kit.weapon('SWORD')!.move(0)!;
  const strong = empowerMove(sword, strike, 1);
  assert.equal(strong.mana, strike.mana);
  assert.ok(strong.damage > sword.damage);
  assert.equal(strong.hit(['organic']).damage, strong.damage, 'без реакций — только урон оружия');
  // Пламенный клинок по горючему: реакция (эффект оружия) растёт на strike.effects, а не на strike.damage.
  const flame = kit.weapon('FLAME_BLADE')!.move(0)!;
  const plain = flame.hit(['flammable']);
  const boosted = empowerMove(flame, strike, 1).hit(['flammable']);
  const fx = plain.damage - flame.damage;
  assert.ok(fx > 0);
  const want = flame.damage * (1 + strike.damage) + fx * (1 + strike.effects);
  assert.ok(Math.abs(boosted.damage - want) < 0.11, `${boosted.damage} ≈ ${want}`);
  assert.ok(boosted.parts.some((p) => p.startsWith('мана воина')));
  // Зачарование — тоже эффект оружия: растёт вместе с реакциями.
  const e: Enchant = { name: 'Огонь', tags: ['hot'], applies: [], bonus: 4, seconds: 10 };
  const enchanted = enchantMove(sword, e, kit.reactions);
  const both = empowerMove(enchanted, strike, 1, sword.damage);
  assert.ok(Math.abs(both.damage - (sword.damage * (1 + strike.damage) + 4 * (1 + strike.effects))) < 0.11);
});

test('О4: усиление по кнопке тратит ману каждую секунду и гаснет, когда она кончилась', () => {
  assert.deepEqual(innerDrain(w, false, 40, 1), { on: false, spend: 0, why: '' }, 'выключено — маны не тратит');
  const r = innerDrain(w, true, 40, 0.5);
  assert.equal(r.on, true);
  assert.equal(r.spend, w.inner.drain * 0.5);
  const empty = innerDrain(w, true, 0.1, 0.5);
  assert.equal(empty.on, false);
  assert.match(empty.why, /кончилась/);
  // Сколько секунд горит полный запас мага 0 уровня — не мгновение и не вечность.
  const seconds = kit.pool(0).max / w.inner.drain;
  assert.ok(seconds >= 5 && seconds <= 30, `полный запас — ${seconds} с усиления`);
});

test('О4: тело — быстрее, лечится, выносливость растёт быстрее, физический урон меньше, но не до неуязвимости', () => {
  const boost = innerBody(w, innerPower(w, 3));
  assert.ok(boost.staminaRegen > 1 && boost.physical < 1 && boost.move > 1 && boost.hp > 0);
  const walker = createDefense(w);
  const before = walker.moveMul();
  walker.setBoost(boost, 0);
  assert.ok(walker.moveMul() > before, 'усиление — быстрее');
  assert.ok(innerBody(w, 1000).physical >= w.inner.body.physicalFloor, 'есть нижний предел');
  const calm = createDefense(w);
  const fed = createDefense(w);
  calm.setArmor('none');
  fed.setArmor('none');
  fed.setBoost(boost, 0);
  calm.spend(60, 0);
  fed.spend(60, 0);
  assert.ok(fed.stamina(1.5) > calm.stamina(1.5), 'мана тела — выносливость растёт быстрее');
  const hit = { amount: 20, physical: true, melee: true, fromX: 0, fromZ: -2 };
  const a = calm.resolveHit(hit, 0, 0, 0, -1, null, 5);
  const b = fed.resolveHit(hit, 0, 0, 0, -1, null, 5);
  assert.ok(b.amount < a.amount && b.parts.some((p) => p.startsWith('усиление воина')));
  // Заклинание без физических меток мана тела не держит.
  const magic = { ...hit, physical: false };
  assert.equal(fed.resolveHit(magic, 0, 0, 0, -1, null, 6).amount, 20);
  // Выключили — всё как было.
  fed.setBoost(null, 7);
  assert.equal(fed.boost.physical, 1);
});
