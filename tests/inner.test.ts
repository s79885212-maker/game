// Мана воина (этап О4, vision §19): без гримуара мана сама усиливает удар, эффекты оружия и тело.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { empowerMove, enchantMove, loadMagicKit } from '../src/spell/index.ts';
import type { Enchant } from '../src/spell/index.ts';
import { createDefense, innerBody, innerPower } from '../src/world/defense.ts';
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

test('О4: тело — выносливость растёт быстрее, физический урон меньше, но не до неуязвимости', () => {
  const boost = innerBody(w, innerPower(w, 3));
  assert.ok(boost.staminaRegen > 1 && boost.physical < 1);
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
  assert.ok(b.amount < a.amount && b.parts.some((p) => p.startsWith('мана тела')));
  // Заклинание без физических меток мана тела не держит.
  const magic = { ...hit, physical: false };
  assert.equal(fed.resolveHit(magic, 0, 0, 0, -1, null, 6).amount, 20);
  // Выключили — всё как было.
  fed.setBoost(null, 7);
  assert.equal(fed.boost.physical, 1);
});
