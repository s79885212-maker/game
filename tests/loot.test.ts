// Добыча (src/world/loot.ts): бросок по таблице, предметы на земле, подбор в сумку, предел стопки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoot, keyHash, rollLoot, validateLoot } from '../src/world/loot.ts';
import { loadCombat, loadCreatures, loadLoot } from '../src/world/load.ts';

const d = loadLoot();
/** У кого должна быть таблица: все враги и все мирные с поведением. */
const owners = [...loadCombat().enemies.map((e) => e.id), ...Object.values(loadCreatures().behavior!.species).map((b) => b.loot)];

test('добыча: data/loot.json без ошибок, таблица есть у каждого врага и существа', () => {
  assert.deepEqual(validateLoot(d, owners), []);
});

test('добыча: проверка ловит ошибки', () => {
  const bad = structuredClone(d);
  bad.tables.deer.push({ item: 'gold_bar' });
  bad.tables.wolf[0].chance = 2;
  bad.tables.bandit[0].count = [0, 3];
  bad.items.coin.color = 'gold';
  delete bad.tables.mossback;
  const problems = validateLoot(bad, owners);
  for (const part of ['gold_bar', 'chance', 'count', 'coin', 'mossback']) {
    assert.ok(problems.some((q) => q.includes(part)), `нет проблемы про «${part}»:\n${problems.join('\n')}`);
  }
});

test('добыча: бросок детерминированный, одинаковый на любой машине', () => {
  assert.equal(keyHash(''), 0x811c9dc5 | 0);
  assert.equal(keyHash('deer:3'), keyHash('deer:3'));
  assert.notEqual(keyHash('deer:3'), keyHash('deer:4'));
  assert.deepEqual(rollLoot(d, 'deer', 'deer:3', 0), rollLoot(d, 'deer', 'deer:3', 0));
  assert.deepEqual(rollLoot(d, 'nothing', 'x', 0), []);
});

test('добыча: вероятности и количество — как в таблице', () => {
  const n = 2000;
  let antlers = 0;
  let venison = 0;
  for (let i = 0; i < n; i++) {
    const r = rollLoot(d, 'deer', `deer:${i}`, i % 3);
    assert.ok(r.some((x) => x.item === 'deer_hide'), 'шкура выпадает всегда');
    antlers += r.filter((x) => x.item === 'leaf_antler').length;
    const v = r.find((x) => x.item === 'venison')!;
    assert.ok(v.count >= 1 && v.count <= 2);
    venison += v.count;
  }
  const chance = d.tables.deer.find((x) => x.item === 'leaf_antler')!.chance!;
  assert.ok(Math.abs(antlers / n - chance) < 0.05, `рога ${antlers / n}, ждём ${chance}`);
  assert.ok(venison / n > 1.3 && venison / n < 1.7, `мясо в среднем ${venison / n}`);
});

test('добыча: падает рядом, подбирается рядом, лежит не дольше lasts', () => {
  const l = createLoot(d);
  const ev = l.drop('wolf', 'wolves:0', 0, 10, 10, 0);
  for (const e of ev) {
    assert.equal(e.type, 'drop');
    assert.ok(Math.hypot(e.drop.x - 10, e.drop.z - 10) <= d.scatter + 1e-9);
  }
  // Далеко — не подбирается; мёртвый герой не подбирает.
  assert.deepEqual(l.update(1, 30, 30, true), []);
  assert.deepEqual(l.update(1, 10, 10, false), []);
  if (ev.length) {
    const got = l.update(2, 10, 10, true);
    assert.equal(got.filter((e) => e.type === 'pickup').length, ev.length);
    assert.equal(l.drops.length, 0);
  }
  // Новая добыча лежит lasts с и исчезает.
  const more = l.drop('bandit', 'bandits:1', 0, 50, 50, 10);
  assert.ok(more.length >= 1, 'монеты у разбойника есть всегда');
  assert.deepEqual(l.update(10 + d.lasts - 1, 0, 0, true), []);
  const gone = l.update(10 + d.lasts, 0, 0, true);
  assert.equal(gone.length, more.length);
  assert.ok(gone.every((e) => e.type === 'expire'));
});

test('добыча: стопка не больше stack, лишнее остаётся лежать', () => {
  const small = { ...structuredClone(d), stack: 5 };
  const l = createLoot(small);
  l.bag.set('coin', 4);
  l.drops.push({ id: 1, item: 'coin', count: 3, x: 0, z: 0, until: 100 });
  const ev = l.update(1, 0, 0, true);
  assert.deepEqual(ev.map((e) => e.type), ['pickup']);
  assert.equal(l.bag.get('coin'), 5);
  assert.equal(l.drops[0].count, 2);
  assert.deepEqual(l.update(2, 0, 0, true).map((e) => e.type), ['full']);
  assert.equal(l.nameOf('coin'), d.items.coin.name);
});
