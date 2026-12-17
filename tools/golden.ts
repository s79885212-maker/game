// Golden-файлы магии: эталонные случаи TypeScript для сверки с C#-ядром (docs/engine/csharp-port.md).
//   npm run golden  → build/golden/spell.json, book.json, magic.json
//
// spell.json — первые числа генератора по seed (rng) и цепочки (из тестов, отчёта автопроверки, головоломок, врагов, каталога вымысла, перебора
// и случайные) × окружение × опции каста → разбор, выполнение по шагам, цена, сила, стабильность, сбой.
//   У каждого каста — scene: что заклинание делает в мире и на сцене (след, урон, призыв, зачарование, вид).
// book.json — испорченные данные → список ошибок проверки (createBlockBook).
// magic.json — оружие и приёмы, предметы и руки, истории (мастерство, рост, запас маны, знания), ошибки остальных данных.
// Детерминированно: ни времени, ни Math.random — тот же набор данных даёт тот же файл.
// Тесты C# (engine/dotnet/) читают эти файлы и сравнивают числа с допуском 1e-6, строки — точно.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { castSpell, conditionMul, createBlockBook, loadLearningRules, loadMagicKit, parseSpell, rng, runSpell, thingTags } from '../src/spell/index.ts';
import type { ConditionTarget, RawMagic } from '../src/spell/index.ts';
import { collectChains } from './golden/chains.ts';
import { envsFor, optionsFor, seedSweep } from './golden/options.ts';
import type { Penalty } from './golden/options.ts';
import { castJson, parsedJson, runJson } from './golden/serialize.ts';
import { bookCases } from './golden/book.ts';
import { SCENE_TARGETS, enemyJson, impactJson, sceneJson } from './golden/scene.ts';
import { armsGolden, gearGolden } from './golden/arms.ts';
import { armsStories, casterStory, fingerprints, growthStories, knowledgeStories, masteryStories } from './golden/stories.ts';
import { dataErrorCases } from './golden/data-errors.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'build', 'golden');
const readData = (file: string) => JSON.parse(readFileSync(join(ROOT, 'data', file), 'utf8'));
const readMagic = (file: string) => readData(`magic/${file}`);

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
      return { options, expect: castJson(c), conditions, scene: sceneJson(kit.toScene(c), kit) };
    });
    // Что видят головоломки и враги (враги колдуют без окружения).
    const impact = kit.impact(chain, { env });
    const inWorld = {
      thingTags: run.things.map((t) => thingTags(t, kit.world)),
      impact: typeof impact === 'string' ? impact : impactJson(impact),
      enemy: Object.keys(env).length ? undefined : enemyJson(kit.forEnemy(chain)),
    };
    return { chain, source, env, parse: parsedJson(run.spell), run: runJson(run), inWorld, casts };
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

// Остальные модули магии: оружие, предметы, всё, что копится со временем, и проверка их данных.
const combat = readData('combat.json');
const errors = dataErrorCases(
  {
    mastery: readMagic('mastery.json'),
    world: readMagic('world.json'),
    visual: readMagic('visual.json'),
    items: readMagic('items.json'),
    learning: readMagic('learning.json'),
    reactions: readData('reactions.json'),
    weapons: readData('weapons.json'),
    growth: readData('growth.json'),
  },
  kit,
  {
    tags: Object.keys(readData('tags.json').names),
    states: Object.keys(combat.states),
    points: readData('area.json').points.map((p: { id: string }) => p.id),
    enemies: combat.enemies.map((e: { id: string }) => e.id),
  },
);
const magic = {
  fingerprints: fingerprints(kit, chains.map((c) => c.chain)),
  arms: armsGolden(kit, readData('warrior.json').inner.strike),
  gear: gearGolden(kit),
  mastery: masteryStories(kit),
  armsMastery: armsStories(kit),
  growth: growthStories(kit),
  caster: casterStory(kit),
  knowledge: knowledgeStories(kit, loadLearningRules(book)),
  errors,
};

mkdirSync(OUT, { recursive: true });
const header = { generatedBy: 'tools/golden.ts', tolerance: 1e-6 };
writeFileSync(join(OUT, 'spell.json'), JSON.stringify({ ...header, rng: rngCases, sceneTargets: SCENE_TARGETS, cases }) + '\n');
writeFileSync(join(OUT, 'book.json'), JSON.stringify({ ...header, cases: books }, null, 1) + '\n');
writeFileSync(join(OUT, 'magic.json'), JSON.stringify({ ...header, ...magic }) + '\n');

const bad = books.filter((b) => b.error === null && b.name !== 'данные как есть').map((b) => b.name);
for (const e of errors) if ((e.error === null) !== (e.name === 'данные как есть')) bad.push(`${e.check}: ${e.name}`);
console.log(`build/golden/spell.json: цепочек ${chains.length}, случаев выполнения ${cases.length}, кастов ${castCount}`);
console.log(`build/golden/book.json: случаев ${books.length}`);
console.log(`build/golden/magic.json: оружия ${magic.arms.weapons.length}, случаев рук и предметов ${magic.gear.cases.length}, испорченных данных ${errors.length}`);
if (bad.length) console.log(`Внимание: проверка данных ответила не так, как ждали: ${bad.join('; ')}`);
