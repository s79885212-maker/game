// Golden-файлы магии: эталонные случаи TypeScript для сверки с C#-ядром (docs/engine/csharp-port.md).
//   npm run golden  → build/golden/spell.json, build/golden/book.json
//
// spell.json — первые числа генератора по seed (rng) и цепочки (из тестов, отчёта автопроверки, головоломок, врагов, каталога вымысла, перебора
// и случайные) × окружение × опции каста → разбор, выполнение по шагам, цена, сила, стабильность, сбой.
// book.json — испорченные данные → список ошибок проверки (createBlockBook).
// Детерминированно: ни времени, ни Math.random — тот же набор данных даёт тот же файл.
// Тесты C# (engine/dotnet/) читают эти файлы и сравнивают числа с допуском 1e-6, строки — точно.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { castSpell, conditionMul, createBlockBook, loadMagicKit, parseSpell, rng, runSpell } from '../src/spell/index.ts';
import type { ConditionTarget, RawMagic } from '../src/spell/index.ts';
import { collectChains } from './golden/chains.ts';
import { envsFor, optionsFor, seedSweep } from './golden/options.ts';
import type { Penalty } from './golden/options.ts';
import { castJson, parsedJson, runJson } from './golden/serialize.ts';
import { bookCases } from './golden/book.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'build', 'golden');
const readMagic = (file: string) => JSON.parse(readFileSync(join(ROOT, 'data', 'magic', file), 'utf8'));

const kit = loadMagicKit();
const { book } = kit;
const penalty: Penalty = readMagic('learning.json').ready.penalty;

// Цели для условия-ставки: пусто, «осталась на месте», все свойства в крайних ступенях.
const allProps = (v: number) => Object.fromEntries(Object.keys(book.world.props).map((k) => [k, v]));
const targets: ConditionTarget[] = [{}, { stillThere: true }, { props: allProps(2) }, { props: allProps(-2), stillThere: false }];

const chains = collectChains(book);
const SWEEP = new Set(['MOIST-WATER-ORB-COOL-THROW-FORWARD', 'FLAME:60-ORB-HEAT-POWER:3-HEAT-COOL', 'GUST-THING-CHARGE-CHARGE-CHOSEN', 'FLAME-THROW-POWER:3-HEAT-HEAT-HEAT-HEAT', 'MOIST']);

let castCount = 0;
const cases = chains.flatMap(({ chain, source }, i) => {
  const parsed = parseSpell(chain, book);
  const energy = parsed.steps.find((s) => s.kind === 'energy');
  const aspect = energy && energy.kind === 'energy' && energy.energy.block.stage === 'energy' ? energy.energy.block.aspect : null;
  return envsFor(aspect, i).map((env) => {
    const run = runSpell(chain, book, env);
    const opts = [...optionsFor(i, env, kit, penalty), ...(SWEEP.has(chain) && !Object.keys(env).length ? seedSweep(40) : [])];
    const casts = opts.map((options) => {
      const c = castSpell(run, book, options);
      castCount++;
      const conditions = c.condition ? targets.map((target) => ({ target, mul: conditionMul(c, target) })) : undefined;
      return { options, expect: castJson(c), conditions };
    });
    return { chain, source, env, parse: parsedJson(run.spell), run: runJson(run), casts };
  });
});

// Книга с испорченными данными: что именно скажет проверка.
const raw: RawMagic = {
  blocks: readMagic('blocks.json'),
  rules: readMagic('rules.json'),
  materials: readMagic('materials.json'),
  stability: readMagic('stability.json'),
};
const books = bookCases(raw).map(({ name, raw: broken }) => {
  try {
    createBlockBook(broken);
    return { name, raw: broken, error: null };
  } catch (err) {
    return { name, raw: broken, error: (err as Error).message };
  }
});

// Генератор случайных чисел: первые значения по разным seed (в том числе отрицательный, дробный, больше 2^32).
const rngCases = [0, 1, 42, 2026, -1, 123.7, 2 ** 32 + 5, 285097].map((seed) => {
  const rand = rng(seed);
  return { seed, values: Array.from({ length: 8 }, () => rand()) };
});

mkdirSync(OUT, { recursive: true });
const header = { generatedBy: 'tools/golden.ts', tolerance: 1e-6 };
writeFileSync(join(OUT, 'spell.json'), JSON.stringify({ ...header, rng: rngCases, cases }) + '\n');
writeFileSync(join(OUT, 'book.json'), JSON.stringify({ ...header, cases: books }, null, 1) + '\n');

const bad = books.filter((b) => b.error === null && b.name !== 'данные как есть').map((b) => b.name);
console.log(`build/golden/spell.json: цепочек ${chains.length}, случаев выполнения ${cases.length}, кастов ${castCount}`);
console.log(`build/golden/book.json: случаев ${books.length}`);
if (bad.length) console.log(`Внимание: испорченные данные прошли проверку: ${bad.join('; ')}`);
