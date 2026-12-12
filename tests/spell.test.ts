// Новая магия, этап М1: блоки и разбор цепочки в шаги (docs/magic/vision.md §2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { castSpell, conditionMul, createBlockBook, describeSteps, loadBlockBook, parseSpell, runSpell, tokenize } from '../src/spell/index.ts';
import type { ParsedSpell, SpellRun } from '../src/spell/index.ts';

const book = loadBlockBook();
const codes = (s: ParsedSpell) => s.oddities.map((o) => o.code);
const kinds = (s: ParsedSpell) => s.steps.map((x) => x.kind).join(' ');

test('данные: все ступени есть, номера блоков — по порядку файла', () => {
  for (const stage of ['energy', 'object', 'phenomenon', 'direction', 'amplifier', 'modifier', 'condition']) {
    assert.ok(book.blocks.some((b) => b.stage === stage), stage);
  }
  book.blocks.forEach((b, i) => assert.equal(b.code, i));
  assert.equal(book.byId.get('FLAME')!.code, 0);
});

test('данные: ошибки собираются списком', () => {
  assert.throws(
    () =>
      createBlockBook({
        blocks: { blocks: [{ id: 'X', name: 'Икс', stage: 'energy', cost: 1, text: 'т' }, { id: 'X', stage: 'magic' }] },
        rules: { mana: { default: 10, min: 1, max: 100 }, levels: { min: -3, max: 3 } },
        materials: { props: { temp: { name: 'Т', low: ['a', 'b'], high: ['c', 'd'] } }, materials: [{ id: 'nothing', name: 'Н', props: {}, responses: [] }] },
      }),
    (e: Error) => /нет source/.test(e.message) && /уже есть/.test(e.message) && /stage — одно из/.test(e.message),
  );
});

test('запись: минус внутри «:-2» — знак, а не разделитель', () => {
  assert.deepEqual(
    tokenize('flame:20-power:-2-throw').map((t) => [t.id, t.amount]),
    [['FLAME', 20], ['POWER', -2], ['THROW', undefined]],
  );
});

test('пример из замысла: влага → водяной шар → охладить → бросить → вперёд', () => {
  const s = parseSpell('MOIST:15-WATER-ORB-COOL-THROW-FORWARD', book);
  assert.deepEqual(codes(s), []);
  assert.equal(kinds(s), 'energy object phenomenon phenomenon direction');
  const obj = s.steps[1];
  assert.ok(obj.kind === 'object' && obj.objects.map((p) => p.block.id).join('+') === 'WATER+ORB', 'вода и шар — один шаг');
  assert.equal(s.mana, 15);
  assert.equal(describeSteps(s), 'Влага (15 маны) → Вода + Шар → Охладить → Бросить → Вперёд');
});

test('порядок явлений сохраняется: «охладить, бросить» ≠ «бросить, охладить»', () => {
  const a = parseSpell('MOIST-WATER-ORB-COOL-THROW-FORWARD', book);
  const b = parseSpell('MOIST-WATER-ORB-THROW-COOL-FORWARD', book);
  assert.notEqual(a.canonical, b.canonical);
  const order = (s: ParsedSpell) => s.steps.flatMap((x) => (x.kind === 'phenomenon' ? [x.phenomenon.block.id] : []));
  assert.deepEqual(order(a), ['COOL', 'THROW']);
  assert.deepEqual(order(b), ['THROW', 'COOL']);
});

test('ступени повторяются: объект → явление → объект → явление', () => {
  const s = parseSpell('MOIST-WATER-COOL-EARTH-COMPRESS-FORWARD', book);
  assert.deepEqual(codes(s), []);
  assert.equal(kinds(s), 'energy object phenomenon object phenomenon direction');
});

test('без объекта явление действует на саму энергию — это не странность', () => {
  const s = parseSpell('FLAME-THROW-FORWARD', book);
  assert.deepEqual(codes(s), []);
});

test('усилитель — к явлению слева, а если слева нет — к первому справа', () => {
  const s = parseSpell('FLAME-ORB-POWER:2-HEAT-THROW-WIDE:-1-FORWARD', book);
  const ph = s.steps.filter((x) => x.kind === 'phenomenon');
  assert.ok(ph[0].kind === 'phenomenon' && ph[0].amplifiers.map((p) => `${p.block.id}:${p.amount}`).join() === 'POWER:2');
  assert.ok(ph[1].kind === 'phenomenon' && ph[1].amplifiers.map((p) => `${p.block.id}:${p.amount}`).join() === 'WIDE:-1');
  assert.equal(describeSteps(s), 'Пламя (10 маны) → Шар → Нагреть [Сила +2] → Бросить [Узость -1] → Вперёд');
});

test('модификатор — к объекту', () => {
  const s = parseSpell('GUST-STONE-SHARP-THROW-FORWARD', book);
  assert.deepEqual(codes(s), []);
  const obj = s.steps[1];
  assert.ok(obj.kind === 'object' && obj.modifiers[0].block.id === 'SHARP');
});

test('условия — к заклинанию целиком, где бы ни стояли', () => {
  const s = parseSpell('IF_WET-FLAME-THROW-CHOSEN-DELAY', book);
  assert.deepEqual(s.conditions.map((p) => p.block.id), ['IF_WET', 'DELAY']);
  assert.ok(codes(s).includes('energy_not_first'), 'условие до энергии — тоже странно');
});

test('странное не ломает разбор: всё узнанное остаётся, проблемы — списком', () => {
  const s = parseSpell('THROW-FLAME:500-BANANA-POWER:0-WATER:3', book);
  assert.deepEqual(
    codes(s).sort(),
    ['amount_not_allowed', 'bad_amount', 'bad_amount', 'energy_not_first', 'no_direction', 'nothing_to_act_on', 'unknown_block'].sort(),
  );
  assert.equal(s.mana, 100, 'мана обрезана до максимума');
  assert.equal(s.canonical, 'THROW-FLAME:100-POWER-WATER');
});

test('без энергии и только энергия', () => {
  assert.ok(codes(parseSpell('WATER-THROW-FORWARD', book)).includes('no_energy'));
  assert.deepEqual(codes(parseSpell('GUST', book)), ['empty']);
  assert.deepEqual(codes(parseSpell('', book)), ['no_energy']);
});

test('усилитель и модификатор без пары', () => {
  assert.ok(codes(parseSpell('FLAME-ORB-POWER-FORWARD', book)).includes('amplifier_without_phenomenon'));
  assert.ok(codes(parseSpell('FLAME-SHARP-THROW-FORWARD', book)).includes('modifier_without_object'));
});

test('одна раскладка — один ключ: регистр, пробелы и мана по умолчанию не важны', () => {
  const a = parseSpell('flame orb throw forward', book);
  const b = parseSpell('FLAME:10-ORB-THROW-FORWARD', book);
  const c = parseSpell('FLAME:12-ORB-THROW-FORWARD', book);
  assert.equal(a.canonical, b.canonical);
  assert.notEqual(b.canonical, c.canonical);
  assert.equal(parseSpell('FLAME-ORB-POWER:1-THROW', book).canonical, parseSpell('FLAME-ORB-POWER-THROW', book).canonical);
});

// --- Этап М2: выполнение по шагам, свойства и ответы веществ ---

const run = (chain: string, env = {}) => runSpell(chain, book, env);
const final = (r: SpellRun, i = 0) => r.things[i];
const odd = (r: SpellRun) => r.oddities.map((o) => o.code);

test('ледяной шар: вода → охладить → лёд → бросить → летит вперёд', () => {
  const r = run('MOIST:15-WATER-ORB-COOL-THROW-FORWARD');
  const t = final(r);
  assert.equal(r.things.length, 1);
  assert.equal(t.material, 'ice');
  assert.equal(t.shape, 'orb');
  assert.equal(t.motion, 'thrown');
  assert.equal(t.aim, 'forward');
  assert.deepEqual(odd(r), []);
  const freeze = r.events.find((e) => /замёрзла/.test(e.text))!;
  assert.equal(freeze.inFlight, false, 'замёрзла до броска');
});

test('порядок шагов меняет результат: бросить, потом охладить — замерзает в полёте', () => {
  const r = run('MOIST:15-WATER-ORB-THROW-COOL-FORWARD');
  assert.equal(final(r).material, 'ice');
  const freeze = r.events.find((e) => /замёрзла/.test(e.text))!;
  assert.equal(freeze.inFlight, true);
  assert.match(freeze.text, /в полёте/);
});

test('аспект энергии добавляется созданному: пламя + вода = пар', () => {
  assert.equal(final(run('FLAME-WATER-ORB-THROW-FORWARD')).material, 'steam');
  assert.equal(final(run('MOIST-WATER-ORB-THROW-FORWARD')).material, 'water');
});

test('смешивание: вода + земля = грязь, а уплотнить — камень', () => {
  const r = run('MOIST-WATER-EARTH-WALL-FORWARD');
  assert.equal(final(r).material, 'mud');
  assert.equal(final(r).shape, 'wall');
  assert.equal(final(run('MOIST-WATER-EARTH-WALL-COMPRESS-FORWARD')).material, 'stone');
});

test('несмешиваемое остаётся рядом и помечается', () => {
  const r = run('GUST-STONE-WOOD-THROW-FORWARD');
  assert.deepEqual(r.things.map((t) => t.material), ['stone', 'wood']);
  assert.ok(odd(r).includes('unmixable'));
  assert.ok(r.things.every((t) => t.motion === 'thrown'), 'явление действует на всё, что перед ним');
});

test('без объекта явление действует на саму энергию', () => {
  const r = run('FLAME-THROW-CHOSEN');
  assert.equal(final(r).origin, 'energy');
  assert.equal(final(r).material, 'fire');
  assert.equal(final(r).aim, 'chosen');
  assert.equal(final(run('MOIST-THROW-FORWARD')).material, 'water');
});

test('усилитель «Сила» сдвигает свойство сильнее: огонь гаснет от одного охлаждения +2', () => {
  assert.equal(final(run('FLAME-ORB-COOL-FORWARD')).material, 'fire', 'обычное охлаждение: +2 → +1, ещё горит');
  assert.equal(final(run('FLAME-ORB-COOL-POWER:2-FORWARD')).material, 'nothing');
});

test('дерево горит от жара; нагреть уже раскалённое — странность «ничего не меняет»', () => {
  const r = run('FLAME-WOOD-ORB-HEAT-THROW-FORWARD');
  assert.ok(final(r).states.includes('burning'));
  assert.ok(odd(r).includes('no_effect'));
  const cold = run('MOIST-WOOD-HEAT-HEAT-FORWARD');
  assert.ok(final(cold).states.includes('burning'), 'обычное дерево загорается от двух нагревов');
});

test('то, что в мире: свойства копятся до каста по цели', () => {
  const r = run('FLAME-THING-HEAT-HEAT-CHOSEN');
  const t = final(r);
  assert.equal(t.origin, 'world');
  assert.equal(t.material, null);
  assert.deepEqual(t.pending, { temp: 2 });
});

test('модификатор добавляет состояние объекту', () => {
  assert.deepEqual(final(run('GUST-STONE-SHARP-THROW-FORWARD')).states, ['sharp']);
});

test('окружение: природная рядом с аспектом дешевле, без него дороже; чистая всегда сильнее, а рядом — ещё', () => {
  const e = book.rules.environment;
  assert.equal(run('MOIST-WATER-THROW', { near: ['water'] }).energy[0].costMul, e.naturalNearCostMul);
  assert.equal(run('MOIST-WATER-THROW', { absent: ['water'] }).energy[0].costMul, e.naturalAbsentCostMul);
  assert.equal(run('FLAME-THROW', { near: ['heat'] }).energy[0].powerMul, e.pureBasePowerMul * e.pureNearPowerMul);
  const plain = run('FLAME-THROW').energy[0];
  assert.equal(plain.costMul, 1);
  assert.equal(plain.powerMul, e.pureBasePowerMul);
  assert.equal(run('MOIST-WATER-THROW').energy[0].powerMul, 1);
});

test('вторая энергия начинает новую часть заклинания', () => {
  const r = run('FLAME-ORB-THROW-FORWARD-MOIST-WATER-WALL-SELF');
  assert.deepEqual(r.things.map((t) => `${t.material}:${t.aim}`), ['fire:forward', 'water:self']);
  assert.equal(r.energy.length, 2);
});

test('ничего не ломается на любой цепочке из блоков', () => {
  const ids = book.blocks.map((b) => b.id);
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const n = 1 + Math.floor(rnd() * 8);
    const chain = Array.from({ length: n }, () => ids[Math.floor(rnd() * ids.length)]).join('-');
    const r = runSpell(chain, book);
    for (const t of r.things) {
      for (const v of Object.values(t.props)) assert.ok(v >= -2 && v <= 2, `${chain}: свойство вне шкалы`);
    }
  }
});

// --- Этап М3: цена, сила, стабильность, сбой, условие-ставка ---

const cast = (chain: string, opts = {}) => castSpell(chain, book, opts);

test('цена = блоки + вложенная мана; чистая энергия создаёт вещество дороже', () => {
  const c = cast('MOIST:15-WATER-ORB-COOL-THROW-FORWARD');
  assert.equal(c.cost, 2 + 2 + 1 + 2 + 2 + 0 + 15);
  const pure = cast('FLAME:15-WATER-ORB-THROW-FORWARD');
  const natural = cast('MOIST:15-WATER-ORB-THROW-FORWARD');
  const stoneCost = (x: typeof pure) => x.costParts.find((p) => p.text.startsWith('Вода'))!.value;
  assert.equal(stoneCost(pure), 2 * book.rules.cost.pureCreateMul);
  assert.equal(stoneCost(natural), 2);
});

test('ничего не бесплатно: любое работающее заклинание стоит маны', () => {
  for (const chain of ['GUST:1-THROW-FORWARD', 'GUST:1-ORB-SELF', 'FLAME:1-THROW-POWER:-3-FORWARD']) {
    assert.ok(cast(chain).cost > 0, chain);
  }
});

test('больше маны — сильнее, но с отдачей; усилитель выгоднее, чем мана', () => {
  const p10 = cast('FLAME:10-THROW-FORWARD');
  const p20 = cast('FLAME:20-THROW-FORWARD');
  assert.ok(p20.power > p10.power && p20.power < p10.power * 2, 'вдвое больше маны — меньше чем вдвое сильнее');
  const amp = cast('FLAME:10-THROW-POWER-FORWARD');
  const perManaAmp = (amp.phenomena[0].power - p10.phenomena[0].power) / (amp.cost - p10.cost);
  const perManaMana = (p20.phenomena[0].power - p10.phenomena[0].power) / (p20.cost - p10.cost);
  assert.ok(perManaAmp > perManaMana, `усилитель ${perManaAmp} за ману против ${perManaMana}`);
  const both = cast('FLAME:20-THROW-POWER-FORWARD');
  assert.ok(both.phenomena[0].power > amp.phenomena[0].power && both.phenomena[0].power > p20.phenomena[0].power, 'самое сильное — усилитель + мана');
});

test('отрицательный усилитель: слабее, дешевле и стабильнее', () => {
  const plain = cast('FLAME-ORB-THROW-FORWARD');
  const weak = cast('FLAME-ORB-THROW-POWER:-2-FORWARD');
  assert.ok(weak.phenomena[0].power < plain.phenomena[0].power);
  assert.ok(weak.cost < plain.cost);
  assert.ok(weak.stability > plain.stability);
});

test('окружение меняет цену и силу', () => {
  assert.ok(cast('MOIST-WATER-THROW-FORWARD', { env: { near: ['water'] } }).cost < cast('MOIST-WATER-THROW-FORWARD').cost);
  assert.ok(cast('MOIST-WATER-THROW-FORWARD', { env: { absent: ['water'] } }).cost > cast('MOIST-WATER-THROW-FORWARD').cost);
  assert.ok(cast('FLAME-THROW-FORWARD', { env: { near: ['heat'] } }).power > cast('FLAME-THROW-FORWARD').power);
  assert.ok(cast('FLAME-THROW-FORWARD', { env: { absent: ['heat'] } }).stability < cast('FLAME-THROW-FORWARD').stability);
});

test('стабильность падает от длины, усилителей, маны, странностей; растёт с мастерством и контролем', () => {
  const base = cast('FLAME-ORB-THROW-FORWARD');
  assert.ok(cast('FLAME-ORB-HEAT-COOL-HEAT-THROW-FORWARD').stability < base.stability, 'много блоков');
  assert.ok(cast('FLAME-ORB-THROW-POWER:3-FORWARD').stability < base.stability, 'усилители');
  assert.ok(cast('FLAME:60-ORB-THROW-FORWARD').stability < base.stability, 'много маны');
  assert.ok(cast('ORB-FLAME-THROW-FORWARD').stability < base.stability, 'энергия не первая');
  assert.ok(cast('FLAME-ORB-THROW-FORWARD', { mastery: 1 }).stability > base.stability, 'мастерство');
  assert.ok(cast('FLAME-ORB-THROW-FORWARD', { control: 1 }).stability > base.stability, 'контроль мага');
  assert.ok(base.stabilityParts.length > 0, 'разбивка есть');
});

test('мастерство: сильнее и дешевле', () => {
  const a = cast('FLAME-ORB-THROW-FORWARD');
  const b = cast('FLAME-ORB-THROW-FORWARD', { mastery: 1 });
  assert.ok(b.power > a.power);
  assert.ok(b.cost < a.cost);
});

test('не хватает маны — не срабатывает, без броска', () => {
  const c = cast('FLAME:50-ORB-THROW-FORWARD', { available: 20, seed: 1 });
  assert.equal(c.fizzled, true);
  assert.equal(c.failure, null);
  assert.equal(cast('FLAME:5-THROW-FORWARD', { available: 100 }).fizzled, false);
});

test('сбой: тот же seed — тот же исход; частота ≈ шанс; вид собран из блоков заклинания', () => {
  const chain = 'FLAME:60-STONE-ORB-HEAT-POWER:3-THROW-WIDE:2-CHOSEN';
  assert.deepEqual(cast(chain, { seed: 42 }).failure, cast(chain, { seed: 42 }).failure);
  const chance = cast(chain).failChance;
  let fails = 0;
  for (let s = 0; s < 2000; s++) {
    const c = cast(chain, { seed: s });
    if (c.failure) {
      fails++;
      assert.ok(!/\{thing\}/.test(c.failure.text));
    }
  }
  assert.ok(Math.abs(fails / 2000 - chance) < 0.05, `сбоев ${fails / 2000}, шанс ${chance}`);
  // Без направления сбой «не туда» невозможен.
  for (let s = 0; s < 300; s++) assert.notEqual(cast('FLAME:60-ORB-HEAT-POWER:3-HEAT-COOL', { seed: s }).failure?.kind.id, 'misplaced');
});

test('условие — ставка: сработало сильнее, нет — слабее, но не ноль', () => {
  const c = cast('FLAME-THROW-CHOSEN-IF_WET');
  assert.ok(c.condition!.metMul > 1 && c.condition!.missMul > 0 && c.condition!.missMul < 1);
  assert.equal(conditionMul(c, { props: { moisture: 2 } }), c.condition!.metMul);
  assert.equal(conditionMul(c, { props: { moisture: 0 } }), c.condition!.missMul);
  const d = cast('FLAME-THROW-CHOSEN-DELAY');
  assert.ok(conditionMul(d, { stillThere: true }) > 1);
  assert.ok(conditionMul(d, { stillThere: false }) > 0);
  assert.equal(conditionMul(cast('FLAME-THROW-CHOSEN'), {}), 1);
});

test('пустое и без энергии: силы нет, сбоя нет', () => {
  for (const chain of ['GUST', 'WATER-THROW-FORWARD', '']) {
    const c = cast(chain, { seed: 1 });
    assert.equal(c.power, 0, chain);
    assert.equal(c.failure, null, chain);
  }
});

// --- М5: мастерство, ржавчина, уровень мага ---
import { castAsMage, createMasteryRules, fingerprint, loadMasteryRules, mageStats, newMage, practice, spellMastery } from '../src/spell/index.ts';

const mrules = loadMasteryRules();
const ICE = 'MOIST:10-WATER-ORB-COOL-THROW-FORWARD';
const PLACES = ['мост', 'болото', 'лес', 'луг', 'руины'];
const TARGETS = ['волк', 'река', 'разбойник'];
const vary = (i: number) => ({ place: PLACES[i % PLACES.length], target: TARGETS[i % TARGETS.length] });

test('М5: отпечаток — без маны, с уровнями усилителей; изменил блок — новое заклинание', () => {
  assert.equal(fingerprint('FLAME:10-ORB-THROW-POWER-CHOSEN', book), fingerprint('flame:40-orb-throw-power:1-chosen', book));
  assert.notEqual(fingerprint('FLAME-ORB-THROW-POWER-CHOSEN', book), fingerprint('FLAME-ORB-THROW-POWER:2-CHOSEN', book));
  assert.notEqual(fingerprint('FLAME-ORB-THROW-CHOSEN', book), fingerprint('FLAME-ORB-THROW-FORWARD', book));
  assert.notEqual(fingerprint('MOIST-WATER-COOL-THROW', book), fingerprint('MOIST-WATER-THROW-COOL', book), 'порядок — часть рецепта');
});

test('М5: вернул блок как было — старый прогресс на месте', () => {
  const st = newMage(mrules);
  for (let i = 0; i < 10; i++) practice(st, ICE, vary(i), book, mrules);
  const before = spellMastery(st, ICE, book, mrules).xp;
  practice(st, 'MOIST:10-WATER-ORB-HEAT-THROW-FORWARD', vary(0), book, mrules);
  assert.equal(spellMastery(st, 'MOIST:30-WATER-ORB-COOL-THROW-FORWARD', book, mrules).xp, before);
});

test('М5: правильная тренировка учит, пустота — нет, повтор — всё меньше', () => {
  const st = newMage(mrules);
  assert.equal(practice(st, ICE, { place: 'x', target: 'y', empty: true }, book, mrules).gained, 0);
  const a = newMage(mrules);
  const g = [0, 1, 2].map(() => practice(a, ICE, { place: 'двор', target: 'манекен' }, book, mrules).gained);
  assert.ok(g[0] > g[1] && g[1] > g[2]);
  const b = newMage(mrules);
  const harder = practice(b, ICE, { place: 'мост', target: 'река', difficulty: 5, teacher: 'master' }, book, mrules);
  const c = newMage(mrules);
  const plain = practice(c, ICE, { place: 'мост', target: 'река' }, book, mrules);
  assert.ok(harder.gained > plain.gained * 2, 'сложнее + учитель + новое = комбо');
});

test('М5: спам ржавит до порога, не до нуля; пауза не снижает; возвращается быстрее', () => {
  const st = newMage(mrules);
  for (let i = 0; i < 40; i++) practice(st, ICE, vary(i), book, mrules);
  const peak = spellMastery(st, ICE, book, mrules).xp;
  // «Пауза»: другие заклинания не трогают это.
  for (let i = 0; i < 30; i++) practice(st, 'GUST-STONE-WALL-FORWARD', vary(i), book, mrules);
  assert.equal(spellMastery(st, ICE, book, mrules).xp, peak);
  let spams = 0;
  for (let i = 0; i < 50; i++) if (practice(st, ICE, { place: 'двор', target: 'манекен' }, book, mrules).spam) spams++;
  assert.ok(spams > 30);
  const low = spellMastery(st, ICE, book, mrules).xp;
  assert.ok(low < peak && low >= peak * mrules.rust.floor - 1e-9, `${low} от ${peak}`);
  const r = practice(st, ICE, vary(3), book, mrules);
  const fresh = practice(newMage(mrules), ICE, vary(3), book, mrules);
  assert.ok(r.gained > fresh.gained * 1.5, 'после ржавчины растёт быстрее');
});

test('М5: мастерство и уровень мага меняют каст; талант ускоряет учёбу', () => {
  const slow = newMage(mrules, 0.5);
  const fast = newMage(mrules, 2);
  for (let i = 0; i < 30; i++) {
    practice(slow, ICE, vary(i), book, mrules);
    practice(fast, ICE, vary(i), book, mrules);
  }
  assert.ok(spellMastery(fast, ICE, book, mrules).mastery > spellMastery(slow, ICE, book, mrules).mastery);
  assert.ok(mageStats(fast, mrules).pool > mageStats(newMage(mrules), mrules).pool);
  const a = castAsMage(ICE, newMage(mrules), book, mrules);
  const b = castAsMage(ICE, fast, book, mrules);
  assert.ok(b.cost < a.cost && b.power > a.power && b.stability > a.stability && b.castTime < a.castTime);
  assert.equal(spellMastery(newMage(mrules), ICE, book, mrules).name, mrules.levels.name[0]);
});

test('М5: mastery.json проверяется', () => {
  assert.throws(() => createMasteryRules({ ...mrules, rust: { ...mrules.rust, floor: 0, recoverMul: 1 } }), /floor[\s\S]*recoverMul/);
  assert.throws(() => createMasteryRules({ ...mrules, levels: { ...mrules.levels, xp: [0, 50, 40] } }), /levels\.xp/);
});
