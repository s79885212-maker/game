// Лист расчёта новой магии на бумаге: как игрок считает цену, силу и стабильность руками.
//
// Правило записано здесь второй раз (первый — ядро src/spell/cast.ts) нарочно: так же, по шагам,
// его печатает лист. tests/magic-paper.test.ts сверяет этот счёт с ядром на тысячах цепочек —
// поменяли ядро или числа в data/magic, а лист нет — тест упадёт.
//
// Упрощения бумаги: одна энергия в заклинании, мана — только из paper.json → manaSteps (для них есть
// таблица силы), мастерства нет (все заклинания новые), контроль мага — один на всех (paper.json → control).
// Что получилось (вещества, странности) игрок прослеживает сам по таблице веществ; лист берёт это из ядра.

import { runSpell } from '../../src/spell/index.ts';
import type { BlockBook, SpellRun } from '../../src/spell/index.ts';

export interface MagicPaperParams {
  manaSteps: number[];
  control: number;
  composeMinutes: number;
  copies: Record<string, number>;
  colors: Record<string, string>;
  examples: { chain: string; near: string[]; absent: string[] }[];
  situations: {
    title: string;
    point: string;
    near: string[];
    absent: string[];
    there: string[];
    goal: string;
    ideas: string[];
  }[];
  survey: { kind: 'scale' | 'open'; text: string }[];
}

/** Строка шага: что учли и сколько это дало. */
export interface Line {
  what: string;
  value: number;
}

export interface PaperSpell {
  chain: string;
  run: SpellRun;
  /** Шаг 1: цены блоков (с ×1,5 за вещество из чистой энергии, усилитель × уровень). */
  blocks: Line[];
  blockSum: number;
  /** Шаг 1: вложенная мана. */
  mana: number;
  /** Шаг 2: множители цены (окружение, ослабление). */
  costMuls: Line[];
  cost: number;
  /** Шаг 3: сила из таблицы маны и окружение. */
  basePower: number;
  powerMuls: Line[];
  power: number;
  /** Шаг 4: сила каждого явления (усилитель «Сила»). */
  phenomena: Line[];
  /** Шаг 5: штрафы стабильности в процентах (минус — бонус). */
  penalties: Line[];
  /** Стабильность, %. */
  stability: number;
  /** Шаг 6: на d10 сбой, если выпало больше этого числа (0 — всегда сбой, 10 — никогда). */
  d10: number;
  /** Шаг 7: условие — если сработало и если нет. */
  condMet: number;
  condMiss: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
/** Число в тексте строки — с запятой, как на листе. */
const t = (x: number) => String(r2(x)).replace(".", ",");

/** Сила для вложенной маны — печатается таблицей: base × (мана / default) ^ manaExp. */
export function manaPower(book: BlockBook, mana: number): number {
  const p = book.rules.power;
  return Math.round(p.base * Math.pow(mana / book.rules.mana.default, p.manaExp) * 10) / 10;
}

/** Множитель уровня усилителя: 1 + perLevel × L, не меньше floor. */
const levelMul = (per: number, floor: number, lvl: number) => Math.max(floor, 1 + per * lvl);

export function paperSpell(chain: string, book: BlockBook, env: { near?: string[]; absent?: string[] }, control: number): PaperSpell {
  const run = runSpell(chain, book, env);
  const { spell } = run;
  const { rules } = book;
  const pen = book.stability.penalties;

  // Шаг 1. Цены блоков.
  const blocks: Line[] = [];
  let source: string | null = null;
  let minus = 0;
  let plus = 0;
  for (const p of spell.placed) {
    const b = p.block;
    if (b.stage === 'energy') source = b.source;
    // Блоки до энергии ядро всё равно считает по цене; вещество «из ничего» — только после чистой энергии.
    if (b.stage === 'amplifier') {
      const l = p.amount ?? 1;
      // Усилитель без явления ни к чему не прикреплён — его цена не считается, как в ядре.
      const attached = spell.steps.some((s) => s.kind === 'phenomenon' && s.amplifiers.includes(p));
      if (!attached) continue;
      if (l > 0) {
        plus += l;
        blocks.push({ what: `${b.name} +${l}: ${b.cost} × ${l}`, value: b.cost * l });
      } else {
        minus += -l;
        blocks.push({ what: `${b.weakName} ${l}: бесплатно`, value: 0 });
      }
      continue;
    }
    if (b.stage === 'modifier') {
      const attached = spell.steps.some((s) => s.kind === 'object' && s.modifiers.includes(p));
      if (!attached) continue;
    }
    const created = b.stage === 'object' && b.kind === 'material' && source === 'pure';
    blocks.push({
      what: created ? `${b.name} — из ничего: ${t(b.cost)} × ${t(rules.cost.pureCreateMul)}` : b.name,
      value: b.cost * (created ? rules.cost.pureCreateMul : 1),
    });
  }
  const blockSum = blocks.reduce((s, l) => s + l.value, 0);

  // Шаг 2. Множители цены.
  const costMuls: Line[] = [];
  const e = run.energy[0];
  if (e && e.costMul !== 1) costMuls.push({ what: e.costMul < 1 ? 'природная, аспект рядом' : 'природная, аспекта нет вокруг', value: e.costMul });
  const weaken = Math.min(rules.cost.maxDiscount, minus * rules.cost.weakenDiscountPerLevel);
  if (weaken) costMuls.push({ what: `ослабление −${minus} ступ.: −${Math.round(weaken * 100)}%`, value: r2(1 - weaken) });
  const cost = costMuls.reduce((c, l) => c * l.value, blockSum + spell.mana);

  // Шаг 3. Сила.
  const dead = run.oddities.some((o) => o.code === 'no_energy' || o.code === 'empty');
  const basePower = dead || !spell.mana ? 0 : manaPower(book, spell.mana);
  const powerMuls: Line[] = [];
  if (!dead && e && e.powerMul !== 1) powerMuls.push({ what: e.powerMul > rules.environment.pureBasePowerMul ? 'чистая, аспект рядом' : 'чистая энергия', value: e.powerMul });
  const power = powerMuls.reduce((p, l) => p * l.value, basePower);

  // Шаг 4. Явления.
  const phenomena: Line[] = [];
  let aspect: string | null = null;
  for (const s of spell.steps) {
    if (s.kind === 'energy' && s.energy.block.stage === 'energy') aspect = s.energy.block.aspect;
    if (s.kind !== 'phenomenon') continue;
    const lvl = s.amplifiers.reduce((a, p) => a + (p.block.stage === 'amplifier' && p.block.affects === 'power' ? (p.amount ?? 1) : 0), 0);
    // Склонность аспекта: явление «своего» аспекта сильнее (пространство → переместить).
    const aff = aspect && book.world.aspects[aspect]?.affinity?.includes(s.phenomenon.block.id) ? rules.power.affinityMul : 1;
    const m = levelMul(rules.power.perLevel, rules.power.weakFloor, lvl) * aff;
    const what = [s.phenomenon.block.name, lvl ? `сила × ${t(levelMul(rules.power.perLevel, rules.power.weakFloor, lvl))}` : '', aff !== 1 ? `склонность × ${t(aff)}` : ''].filter(Boolean).join(': ');
    phenomena.push({ what, value: Math.round(power * m * 10) / 10 });
  }

  // Шаг 5. Стабильность, в процентах.
  const penalties: Line[] = [];
  const add = (what: string, frac: number) => {
    if (frac) penalties.push({ what, value: Math.round(frac * 100) });
  };
  add(`блоков ${spell.placed.length}, свободно ${pen.freeBlocks}: по ${Math.round(pen.perBlock * 100)}% за лишний`, Math.max(0, spell.placed.length - pen.freeBlocks) * pen.perBlock);
  add(`усилители +${plus} ступ.`, plus * pen.perPositiveLevel);
  add(`ослабление −${minus} ступ.`, minus * pen.perNegativeLevel);
  add('новое заклинание', pen.unmastered);
  add('контроль мага', pen.weakMage * (1 - control));
  // Высшие блоки: на бумаге маг — новичок (уровень 0), штраф за все недостающие уровни.
  if (spell.placed.some((p) => p.block.high)) add(`высший блок: уровень 0 < ${pen.high.minLevel}`, pen.high.minLevel * pen.high.perLevelBelow);
  if (e && e.block.source === 'pure' && env.absent?.includes(e.block.aspect)) add('чистая энергия, аспекта нет', pen.pureAbsent);
  if (spell.mana > rules.mana.default) add(`мана ${spell.mana} > ${rules.mana.default}`, ((spell.mana - rules.mana.default) / rules.mana.default) * pen.perExtraManaStep);
  const world = run.things.filter((t) => t.origin === 'world').reduce((s, t) => s + Object.values(t.pending).reduce((a, v) => a + Math.abs(v), 0), 0);
  add(`на то, что в мире: ${world} ступ.`, world * pen.perWorldPhenomenon);
  for (const o of run.oddities) add(o.text, pen.oddities[o.code] ?? 0);
  const stability = Math.max(0, Math.min(100, 100 - penalties.reduce((s, l) => s + l.value, 0)));

  // Шаг 7. Условие.
  let condMet = 1;
  let condMiss = 1;
  for (const c of spell.conditions) {
    if (c.block.stage !== 'condition') continue;
    condMet *= c.block.metMul;
    condMiss *= c.block.missMul;
  }

  return {
    chain,
    run,
    blocks,
    blockSum,
    mana: spell.mana,
    costMuls,
    cost: Math.round(cost * 10) / 10,
    basePower,
    powerMuls,
    power: Math.round(power * 10) / 10,
    phenomena,
    penalties,
    stability,
    d10: Math.round(stability / 10),
    condMet: r2(condMet),
    condMiss: r2(condMiss),
  };
}
