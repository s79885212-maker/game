// Бумажный тест: лист расчёта совпадает с ядром, раунды считаются из данных, набор собирается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cast, loadRuneBook } from '../src/magic/index.ts';
import { DATA_DIR, loadArea, loadCombat, loadEffects, loadProps } from '../src/world/load.ts';
import { paperCast, paperTotal } from '../tools/paper/calc.ts';
import { cooldownRounds, energyPerRound, enemyDamagePerRound, stateEffects, stateRounds } from '../tools/paper/rounds.ts';
import { buildPaper, validatePaper } from '../tools/paper/build.ts';
import type { PaperParams } from '../tools/paper/cards.ts';

const book = loadRuneBook();
const p = JSON.parse(readFileSync(join(DATA_DIR, 'paper.json'), 'utf8')) as PaperParams;
const world = () => ({ book, combat: loadCombat(), area: loadArea(), props: loadProps(), effects: loadEffects(), p });

/** Детерминированный генератор цепочек: и правильные, и с ошибками порядка; усилители ±1. */
function* chains(n: number): Generator<string> {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  for (let i = 0; i < n; i++) {
    const parts = [pick(book.energies).id];
    if (rnd() < 0.6) parts.push(pick(book.objects).id);
    if (rnd() < 0.7) parts.push(pick(book.forms).id);
    for (let k = Math.floor(rnd() * 3); k > 0; k--) parts.push(pick(book.amplifiers).id + (rnd() < 0.5 ? ':-1' : ''));
    for (let k = 1 + Math.floor(rnd() * 3); k > 0; k--) parts.push(pick(book.actions).id);
    if (rnd() < 0.4) parts.push(pick(book.conditions).id);
    parts.push(pick(book.targets).id);
    if (rnd() < 0.05) parts.reverse();
    yield parts.join('-');
  }
}

test('лист расчёта даёт те же цену, силу, цели, время каста и побочки, что и ядро', () => {
  let checked = 0;
  for (const chain of [...p.examples, ...chains(5000)]) {
    const core = cast(chain, book);
    const paper = paperCast(chain, book);
    const where = `${chain}: `;
    assert.ok(Math.abs(core.cost - paper.cost) < 0.06, `${where}цена ${core.cost} ≠ ${paper.cost}`);
    assert.ok(Math.abs(core.totalPower - paperTotal(paper)) < 0.06, `${where}сила ${core.totalPower} ≠ ${paperTotal(paper)}`);
    assert.equal(core.targets, paper.ok ? paper.targets : 0, `${where}цели`);
    assert.ok(Math.abs(core.castTime - paper.castTime) < 0.006, `${where}время каста ${core.castTime} ≠ ${paper.castTime}`);
    assert.deepEqual(core.backfires.map((b) => b.id).sort(), [...paper.backfires].sort(), `${where}побочки`);
    checked++;
  }
  assert.ok(checked > 5000);
});

test('раунды: энергия, перезарядка и состояния считаются из данных', () => {
  const R = p.roundSeconds;
  const pool = book.rules.pool!;
  const en = energyPerRound(book, R);
  assert.equal(en.rested, Math.round(pool.regen * R));
  assert.ok(en.afterCast <= en.rested && en.afterCast >= 0);
  // Без перезарядки — 0 раундов; перезарядка не длиннее раунда — тоже 0; длиннее — хотя бы 1.
  for (const f of book.forms) {
    const n = cooldownRounds(f, R);
    const cd = f.cooldown ?? 0;
    if (cd <= R) assert.equal(n, 0, f.id);
    else assert.ok(n >= 1 && (n + 1) * R >= cd && n * R < cd, `${f.id}: ${n}`);
  }
  const { states, enemies } = loadCombat();
  for (const [id, def] of Object.entries(states)) {
    assert.ok(stateRounds(def, R) >= 1, id);
    assert.ok(stateEffects(def, R).length > 0, `состояние ${id} ничего не значит на бумаге`);
  }
  for (const k of enemies) if (k.attack) assert.ok(enemyDamagePerRound(k, R) > 0, k.id);
});

test('paper.json ссылается только на то, что есть в данных', () => {
  assert.deepEqual(validatePaper(world()), []);
  const broken = { ...world(), p: { ...p, situations: [{ point: 'nowhere', surfaces: ['lava'], goal: '' }], examples: ['AMPLIFY-FIRE'], weapon: 'BOW' } };
  const problems = validatePaper(broken);
  assert.ok(problems.some((x) => x.includes('nowhere')));
  assert.ok(problems.some((x) => x.includes('lava')));
  assert.ok(problems.some((x) => x.includes('AMPLIFY-FIRE')));
  assert.ok(problems.some((x) => x.includes('BOW')));
});

test('набор собирается: все руны на карточках, все ситуации и враги на месте', () => {
  const out = buildPaper(world(), 'сегодня');
  const expected = book.all.reduce((s, r) => s + (p.copies[r.category] ?? 1), 0);
  assert.equal(out.runeCards, expected);
  for (const r of book.all) assert.ok(out.html.includes(`<div class="id">${r.id}`), `нет карточки ${r.id}`);
  const area = loadArea();
  for (const s of p.situations) assert.ok(out.html.includes(area.points.find((x) => x.id === s.point)!.name), s.point);
  // Решения головоломок из area.json — в ключе ведущего, с числами ядра.
  for (const s of p.situations) {
    for (const sol of area.points.find((x) => x.id === s.point)!.solutions ?? []) {
      if (sol.chain) assert.ok(out.html.includes(cast(sol.chain, book).chain), sol.chain);
    }
  }
  assert.ok(out.enemyCards > 0);
  assert.ok(!out.html.includes('undefined') && !out.html.includes('NaN'), 'в тексте undefined или NaN');
});
