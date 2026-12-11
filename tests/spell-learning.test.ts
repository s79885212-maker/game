// Получение блоков и готовые заклинания (этап М8, vision §13, §15).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  allKnowledge,
  castSpell,
  createLearningRules,
  experiment,
  howToGet,
  loadBlockBook,
  loadLearningRules,
  newKnowledge,
  peek,
  readySpell,
  unknownBlocks,
  visit,
} from '../src/spell/index.ts';
import { DATA_DIR, loadArea, loadCombat } from '../src/world/load.ts';

const book = loadBlockBook();
const rules = loadLearningRules(book);
const area = loadArea();

test('М8: learning.json проверяется — точки, враги, блоки, и у каждого блока есть источник', () => {
  const raw = JSON.parse(readFileSync(join(DATA_DIR, 'magic', 'learning.json'), 'utf8'));
  const known = { points: area.points.map((p) => p.id), enemies: loadCombat().enemies.map((e) => e.id) };
  assert.doesNotThrow(() => createLearningRules(raw, book, known));
  const bad = structuredClone(raw);
  bad.teach.list[0].point = 'нет_точки';
  bad.find.list = bad.find.list.filter((g: { blocks?: string[] }) => !g.blocks?.includes('WIDE'));
  bad.ready.penalty.powerMul = 1.5;
  assert.throws(() => createLearningRules(bad, book, known), /нет_точки[\s\S]*powerMul[\s\S]*WIDE: его нигде не получить/);
});

test('М8: старт — горстка блоков; учёба и находки — один раз', () => {
  const k = newKnowledge(rules);
  assert.ok(k.blocks.length < book.blocks.length / 2, 'с начала знает меньше половины');
  const first = visit(k, 'mentor', rules);
  assert.ok(first.blocks.includes('FLAME') && first.text.length === 1);
  assert.deepEqual(visit(k, 'mentor', rules).blocks, [], 'второй раз — ничего');
  assert.deepEqual(visit(k, 'start', rules).blocks, [], 'на точке без учёбы — ничего');
  assert.ok(visit(k, 'rune_shrine', rules).ready.includes('storm_ball'), 'награда — свиток');
});

test('М8: подсмотреть у врага-мага — после нескольких раз', () => {
  const k = newKnowledge(rules);
  const chain = 'GUST-THING-MEND-SELF';
  for (let i = 1; i < rules.peek.times; i++) assert.deepEqual(peek(k, 'rune_mage', chain, rules).blocks, []);
  assert.deepEqual(peek(k, 'rune_mage', chain, rules).blocks, ['MEND']);
  assert.deepEqual(peek(k, 'wolf', 'FLAME-ORB-THROW-CHOSEN', rules).blocks, [], 'волк не колдует');
});

test('М8: открыть самому опытами', () => {
  const k = newKnowledge(rules);
  const d = rules.discover.list.find((x) => x.block === 'COMPRESS')!;
  for (let i = 1; i < d.times; i++) experiment(k, { made: ['mud'], used: [], reactions: [] }, rules);
  assert.ok(!k.blocks.includes('COMPRESS'));
  const r = experiment(k, { made: ['mud'], used: [], reactions: [] }, rules);
  assert.deepEqual(r.blocks, ['COMPRESS']);
  assert.ok(experiment(newKnowledge(rules), { made: [], used: [], reactions: ['ignite'] }, rules).blocks.includes('HEAT'));
});

test('М8: своё — только из известных блоков; подсказка, где взять закрытый', () => {
  const k = newKnowledge(rules);
  assert.deepEqual(unknownBlocks(k, 'MOIST-WATER-ORB-COOL-THROW-FORWARD', book), []);
  assert.deepEqual(unknownBlocks(k, 'FLAME:20-WOOD-WALL-FORWARD', book), ['FLAME', 'WOOD', 'WALL']);
  const hint = howToGet('CHARGE', rules, (id) => area.points.find((p) => p.id === id)?.name ?? id, (id) => id);
  assert.ok(hint.some((h) => h.includes('Кузнец')) && hint.some((h) => h.includes('подсмотреть')));
  assert.equal(allKnowledge(rules, book).blocks.length, book.blocks.length);
});

test('М8: готовое заклинание слабее, дороже и нестабильнее своего; есть «на вырост»', () => {
  const k = newKnowledge(rules);
  for (const r of rules.ready.list) {
    const own = castSpell(r.chain, book);
    const ready = castSpell(r.chain, book, { penalty: rules.ready.penalty });
    assert.ok(ready.power < own.power && ready.cost > own.cost && ready.stability < own.stability, r.id);
    assert.deepEqual(ready.run.oddities.map((o) => o.code), [], `${r.id}: странности в готовом`);
  }
  assert.ok(readySpell(k, 'spark', rules), 'искра — с начала');
  assert.equal(readySpell(k, 'storm_ball', rules), null, 'грозовой шар — только наградой');
  assert.ok(unknownBlocks(k, readySpell(k, 'spark', rules)!.chain, book).length > 0, 'на старте есть готовое с незнакомыми блоками');
});

// Метроидвания: идём по квестам по порядку, учимся на каждой точке; головоломку квеста должно быть чем решить
// к этому шагу — своим заклинанием из известных блоков, оружием или пешком.
test('М8: головоломки квестов решаются тем, что можно знать к этому шагу', () => {
  const k = newKnowledge(rules);
  for (const q of area.quests) {
    for (const step of q.steps) {
      const pt = area.points.find((p) => p.id === step)!;
      if (pt.kind === 'puzzle') {
        const ways = (pt.solutions ?? []).filter((s) => (s.spell ? unknownBlocks(k, s.spell, book).length === 0 : !s.chain || !!s.weapon));
        assert.ok(ways.length > 0, `${q.id} → ${step}: к этому шагу нечем решить (знает: ${k.blocks.join(', ')})`);
      }
      visit(k, step, rules);
    }
  }
});
