// Классы и рост (этапы К1–К2, vision §1, §17, §20): стиль из практики, талант, тело, общий уровень.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addBodyXp,
  bodyStats,
  createArmsMastery,
  createGrowthRules,
  defenseXp,
  heroStats,
  learnBoost,
  loadMagicKit,
  newGrowth,
  newMage,
  practice,
  recordStyle,
  styleFor,
  styleProfile,
} from '../src/spell/index.ts';
import { createDefense } from '../src/world/defense.ts';
import { loadWarrior } from '../src/world/load.ts';

const kit = loadMagicKit();
const g = kit.growth;
const w = loadWarrior();

test('К1: каждый вид оружия, заклинания и защита относятся ровно к одному стилю', () => {
  for (const k of kit.kinds) assert.ok(styleFor(g, { kind: k.id }), k.id);
  assert.equal(styleFor(g, { spell: true })!.id, 'mage');
  assert.ok(styleFor(g, { defense: true }));
  const bad = structuredClone(g);
  bad.styles.list[1].from.kinds = [];
  assert.throws(() => createGrowthRules(bad, kit.kinds.map((k) => k.id)), /sword/);
});

test('К1: стиль складывается из практики, свой стиль учит быстрее, старое забывается', () => {
  const s = newGrowth();
  assert.equal(styleProfile(s, g).ready, false);
  assert.equal(learnBoost(s, g, 'blade').mul, 1, 'пока стиль не сложился — множителей нет');
  for (let i = 0; i < 20; i++) recordStyle(s, g, 'blade', g.styles.points.strike);
  const p = styleProfile(s, g);
  assert.ok(p.ready);
  assert.equal(p.list[0].id, 'blade');
  assert.equal(p.title, 'Мечник');
  assert.equal(learnBoost(s, g, 'blade').mul, g.styles.own.mul, 'мечник учит меч быстрее');
  assert.equal(learnBoost(s, g, 'archer').mul, 1, 'чужой стиль — как обычно');
  // Перешёл на магию — стиль меняется сам.
  for (let i = 0; i < 60; i++) recordStyle(s, g, 'mage', g.styles.points.spell);
  assert.equal(styleProfile(s, g).list[0].id, 'mage');
  assert.ok(!styleProfile(s, g).list.find((x) => x.id === 'blade')!.own, 'меч забылся');
});

test('К1: учиться всему сразу медленнее', () => {
  const s = newGrowth();
  for (let i = 0; i < 10; i++) for (const id of ['mage', 'blade', 'archer', 'guard']) recordStyle(s, g, id, 1);
  const b = learnBoost(s, g, 'blade');
  assert.ok(b.mul < 1, `четыре стиля сразу: ×${b.mul}`);
  assert.match(b.text, /много стилей/);
});

test('К1–К2: стиль и талант доходят до мастерства заклинаний и оружия', () => {
  const s = newGrowth();
  for (let i = 0; i < 20; i++) recordStyle(s, g, 'mage', 1);
  const chain = 'FLAME:10-ORB-THROW-FORWARD';
  const a = newMage(kit.mastery);
  const b = newMage(kit.mastery);
  const plain = practice(a, chain, { place: 'мост', target: 'волк' }, kit.book, kit.mastery);
  const styled = practice(b, chain, { place: 'мост', target: 'волк', boost: learnBoost(s, g, 'mage') }, kit.book, kit.mastery);
  assert.ok(styled.gained > plain.gained, 'маг в своём стиле учит заклинание быстрее');
  assert.ok(styled.why.some((x) => x.includes('свой стиль')));
  // Талант (К2) ускоряет и оружие: опыт × талант.
  const m1 = createArmsMastery(kit.armsMastery);
  const m2 = createArmsMastery(kit.armsMastery);
  const hit = [{ target: 'enemy' as const, what: 'волк', move: 'slash' }];
  const r1 = m1.record('sword', hit);
  const r2 = m2.record('sword', hit, learnBoost(newGrowth(), g, 'blade', 1.5));
  assert.ok(Math.abs(r2.gained - r1.gained * 1.5) < 0.01);
});

test('К2: тело растёт от боя и защиты — выносливость больше; общий уровень — из мага и тела', () => {
  const s = newGrowth();
  assert.equal(bodyStats(s, g, w.stamina.max).stamina, w.stamina.max);
  assert.equal(defenseXp(g, 'hit'), 0, 'удар, который просто попал, не учит');
  assert.ok(defenseXp(g, 'parried') > defenseXp(g, 'blocked'), 'парирование учит больше блока');
  const r = addBodyXp(s, g, g.body.levelXp[2]);
  assert.ok(r.levelUp && r.level === 2);
  const st = bodyStats(s, g, w.stamina.max);
  assert.equal(st.stamina, w.stamina.max + 2 * g.body.stamina.perLevel);
  // Запас выносливости в защите растёт вместе с телом.
  const d = createDefense(w);
  d.setMax(st.stamina, 0);
  assert.equal(d.max, st.stamina);
  assert.equal(d.stamina(0), st.stamina, 'полный запас вырос на ту же величину');
  // Общий уровень — опыт мага + тела.
  assert.equal(heroStats(0, newGrowth(), g).level, 0);
  assert.ok(heroStats(g.hero.levelXp[3], s, g).level >= 3);
});
