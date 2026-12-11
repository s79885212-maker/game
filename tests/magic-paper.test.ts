// Бумажный тест новой магии (этап М4): лист расчёта совпадает с ядром, набор собирается.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { castSpell, loadBlockBook, parseSpell } from '../src/spell/index.ts';
import { paperSpell } from '../tools/magic-paper/calc.ts';
import type { MagicPaperParams } from '../tools/magic-paper/calc.ts';

const book = loadBlockBook();
const p = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'data', 'magic', 'paper.json'), 'utf8')) as MagicPaperParams;

/** Цепочки по правилам бумаги: одна энергия, мана из manaSteps, усилители ±1…±2, иногда беспорядок. */
function* chains(n: number): Generator<{ chain: string; near: string[]; absent: string[] }> {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const of = (stage: string) => book.blocks.filter((b) => b.stage === stage).map((b) => b.id);
  const aspects = Object.keys(book.world.aspects);
  for (let i = 0; i < n; i++) {
    const parts = [`${pick(of('energy'))}:${pick(p.manaSteps)}`];
    for (let k = Math.floor(rnd() * 3); k > 0; k--) parts.push(pick(of('object')));
    if (rnd() < 0.2) parts.push(pick(of('modifier')));
    for (let k = Math.floor(rnd() * 3); k > 0; k--) {
      parts.push(pick(of('phenomenon')));
      if (rnd() < 0.4) parts.push(`${pick(of('amplifier'))}:${pick([1, 2, -1, -2])}`);
    }
    if (rnd() < 0.8) parts.push(pick(of('direction')));
    if (rnd() < 0.3) parts.push(pick(of('condition')));
    if (rnd() < 0.05) parts.reverse();
    const env = rnd() < 0.5 ? { near: [pick(aspects)], absent: [] } : rnd() < 0.5 ? { near: [], absent: [pick(aspects)] } : { near: [], absent: [] };
    yield { chain: parts.join('-'), ...env };
  }
}

test('лист расчёта даёт те же цену, силу, силу явлений, стабильность и условие, что и ядро', () => {
  let n = 0;
  for (const c of [...p.examples, ...chains(5000)]) {
    const env = { near: c.near, absent: c.absent };
    const core = castSpell(c.chain, book, { env, control: p.control, mastery: 0 });
    const paper = paperSpell(c.chain, book, env, p.control);
    const at = `${c.chain} ${JSON.stringify(env)}: `;
    assert.ok(Math.abs(core.cost - paper.cost) < 0.06, `${at}цена ${core.cost} ≠ ${paper.cost}`);
    assert.ok(Math.abs(core.power - paper.power) < 0.11, `${at}сила ${core.power} ≠ ${paper.power}`);
    assert.equal(core.phenomena.length, paper.phenomena.length, `${at}явления`);
    core.phenomena.forEach((ph, i) => assert.ok(Math.abs(ph.power - paper.phenomena[i].value) < 0.21, `${at}${ph.name} ${ph.power} ≠ ${paper.phenomena[i].value}`));
    assert.equal(Math.round(core.stability * 100), paper.stability, `${at}стабильность`);
    assert.equal(core.condition?.metMul ?? 1, paper.condMet, `${at}условие`);
    assert.equal(core.condition?.missMul ?? 1, paper.condMiss, `${at}условие`);
    n++;
  }
  assert.ok(n > 5000);
});

test('примеры бумаги собраны по правилам бумаги', () => {
  for (const e of p.examples) {
    const s = parseSpell(e.chain, book);
    assert.equal(s.steps.filter((x) => x.kind === 'energy').length, 1, e.chain);
    assert.ok(p.manaSteps.includes(s.mana), `${e.chain}: мана ${s.mana} не из manaSteps`);
  }
});

test('набор собирается: paper.json без ошибок, все блоки на карточках', async () => {
  const { buildMagicPaper, validateMagicPaper } = await import('../tools/magic-paper/build.ts');
  const { loadArea } = await import('../src/world/load.ts');
  const w = { book, area: loadArea(), p };
  assert.deepEqual(validateMagicPaper(w), []);
  const out = buildMagicPaper(w, 'тест');
  for (const b of book.blocks) assert.ok(out.html.includes(`<div class="id">${b.id}</div>`), `нет карточки ${b.id}`);
  assert.ok(!/undefined|NaN/.test(out.html), 'в наборе undefined или NaN');
  const bad = { ...w, p: { ...p, manaSteps: [0], situations: [{ ...p.situations[0], point: 'нет_такой', there: ['нет'] }] } };
  const probs = validateMagicPaper(bad).join('\n');
  for (const s of ['manaSteps', 'нет_такой', 'нет вещества']) assert.ok(probs.includes(s), `не поймана ошибка: ${s}`);
});
