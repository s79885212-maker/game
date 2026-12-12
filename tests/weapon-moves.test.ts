// Виды оружия, приёмы и мастерство по виду (этап О2, vision §20–21).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArmsMastery, createKinds, loadMagicKit, validateArmsMastery } from '../src/spell/index.ts';
import { loadCombat, loadWarrior } from '../src/world/load.ts';

const kit = loadMagicKit();
const states = Object.keys(loadCombat().states);
const warrior = loadWarrior();

test('О2: у каждого оружия есть вид, у вида — приёмы; для среза есть меч, двуручное, лук и щит', () => {
  for (const w of kit.weapons) assert.ok(kit.weapon(w.id)!.kindDef, w.id);
  const groups = new Set(kit.kinds.map((k) => k.group));
  for (const g of ['one_handed', 'two_handed', 'ranged', 'unarmed']) assert.ok(groups.has(g as never), g);
  for (const k of kit.kinds) {
    assert.ok(k.moves.length <= warrior.keys.moves.length, `${k.id}: на каждый приём есть клавиша`);
    assert.equal(k.moves[0].damageMul, 1, `${k.id}: первый приём — обычный удар`);
  }
  // Ошибка в приёме ловится при загрузке.
  const bad = structuredClone({ kinds: kit.kinds });
  bad.kinds[0].moves[1].state = 'нет_такого';
  assert.throws(() => createKinds(bad, states), /нет_такого/);
});

test('О2: приём считается от оружия: выпад дальше и сильнее, круговой — во все стороны, лук — стрела', () => {
  const sword = kit.weapon('SWORD')!;
  const slash = sword.move(0)!;
  const thrust = sword.move('thrust')!;
  const spin = sword.move('spin')!;
  assert.equal(slash.damage, sword.damage);
  assert.equal(slash.stamina, sword.stamina);
  assert.ok(thrust.damage > slash.damage && thrust.reach > slash.reach && thrust.arc < slash.arc);
  assert.equal(spin.arc, 360);
  assert.ok(spin.stamina > slash.stamina);
  const bow = kit.weapon('BOW')!.move(0)!;
  assert.ok(bow.ranged && bow.reach > 20);
  // Сокрушающий двуручником оглушает, удар щитом отбрасывает.
  const crush = kit.weapon('GREATSWORD')!.move('crush')!;
  assert.ok(crush.hit(['organic', 'living']).adds.includes('stunned'));
  assert.ok(kit.weapon('SHIELD')!.move('bash')!.push > 0);
  // Реакции клинка работают и в приёме: пламенный выпад поджигает горючее.
  const fire = kit.weapon('FLAME_BLADE')!.move('thrust')!.hit(['flammable']);
  assert.ok(fire.reactions.length > 0 && fire.damage > kit.weapon('FLAME_BLADE')!.move('thrust')!.damage);
  assert.equal(sword.move(9), null);
});

test('О2: мастерство — по виду (все мечи вместе), бой учит больше полигона, воздух не учит', () => {
  assert.deepEqual(validateArmsMastery(kit.armsMastery), []);
  const m = createArmsMastery(kit.armsMastery);
  assert.equal(m.record('sword', []).gained, 0);
  assert.match(m.record('sword', []).why, /воздух/);
  const dummy = m.record('sword', [{ target: 'dummy', what: 'Манекен', move: 'slash' }]).gained;
  const m2 = createArmsMastery(kit.armsMastery);
  const enemy = m2.record('sword', [{ target: 'enemy', what: 'wolf', move: 'slash' }]).gained;
  assert.ok(enemy > dummy);
  // Пламенный клинок и меч — один вид: опыт общий.
  assert.equal(kit.weapon('FLAME_BLADE')!.kind, kit.weapon('SWORD')!.kind);
  assert.equal(m.xp('greatsword'), 0);
});

test('О2: разные задачи учат больше, чем одно и то же; ржавчины нет', () => {
  const same = createArmsMastery(kit.armsMastery);
  const varied = createArmsMastery(kit.armsMastery);
  const foes = ['wolf', 'bandit', 'bog_thing', 'rune_mage'];
  const moves = ['slash', 'thrust', 'spin'];
  for (let i = 0; i < 12; i++) {
    same.record('sword', [{ target: 'enemy', what: 'wolf', move: 'slash' }]);
    varied.record('sword', [{ target: 'enemy', what: foes[i % 4], move: moves[i % 3] }]);
  }
  assert.ok(varied.xp('sword') > same.xp('sword') * 1.5, `${varied.xp('sword')} против ${same.xp('sword')}`);
  assert.match(same.record('sword', [{ target: 'enemy', what: 'wolf', move: 'slash' }]).why, /одно и то же/);
  // Сохранение и загрузка: опыт не теряется, уменьшиться ему неоткуда.
  const back = createArmsMastery(kit.armsMastery, JSON.parse(JSON.stringify(varied)));
  assert.equal(back.xp('sword'), varied.xp('sword'));
});

test('О2: уровень вида делает приёмы сильнее, дешевле и быстрее', () => {
  const m = createArmsMastery(kit.armsMastery, { xp: { sword: kit.armsMastery.levels[2] } });
  assert.equal(m.level('sword'), 3);
  const sword = kit.weapon('SWORD')!;
  const base = sword.move('thrust')!;
  const pro = sword.move('thrust', m.bonus('sword'))!;
  assert.ok(pro.damage > base.damage && pro.stamina < base.stamina && pro.time < base.time);
  const up = createArmsMastery(kit.armsMastery, { xp: { bow: kit.armsMastery.levels[0] - 1 } });
  assert.ok(up.record('bow', [{ target: 'enemy', what: 'wolf', move: 'shot' }]).levelUp);
});
