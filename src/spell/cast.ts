// Цена, сила, стабильность и сбой заклинания (этап М3, vision §3, §7, §8, §9).
//
// Поверх выполнения по шагам (run.ts) считается:
//   цена  = (цена блоков + вложенная мана) × окружение × (1 − скидки);
//   сила  = base × (мана / default) ^ manaExp × окружение × мастерство — больше маны сильнее, но с отдачей,
//           а усилитель «Сила» на явлении выгоднее, чем просто мана;
//   стабильность = 1 − сумма штрафов (много блоков, усилители, новое заклинание, слабый маг, окружение,
//           сильное влияние на мир, странности порядка и состава); шанс сбоя = 1 − стабильность;
//   сбой  — вид выбирается по весу среди подходящих этому заклинанию и описывается его же вещами;
//   условие — ставка: сработало — сильнее, нет — слабее, но не ноль;
//   снаряжение (этап О3, gear.ts) — обе руки заняты оружием: стабильность ниже; предметы мага: стабильность
//           и контроль выше, заклинание их аспекта сильнее.
// Каждое слагаемое попадает в разбивку (parts) — её показывают гримуар и бумажный лист расчёта.
// Все числа — data/magic/rules.json и stability.json. Случайность — только через seed: тот же seed → тот же исход.

import { runSpell } from './run.ts';
import type { BlockBook, CastEnv, ConditionBlock, FailureKind, ParsedSpell, Placed, Props, SpellRun, Thing } from './types.ts';
import type { Gear } from './gear.ts';

export interface CastOptions {
  env?: CastEnv;
  /** Мастерство этого заклинания 0…1 (этап М5). По умолчанию 0 — новое заклинание. */
  mastery?: number;
  /** Контроль мага 0…1 (общий уровень, талант). По умолчанию 0,5. */
  control?: number;
  /** Сколько маны у мага сейчас: не хватает — заклинание не срабатывает (vision §8). Нет — не проверять. */
  available?: number;
  /** Seed броска на сбой. Нет — броска нет, только шанс (для гримуара и бумажного теста). */
  seed?: number;
  /**
   * Штраф «не своего» заклинания (этап М8, vision §15): готовое из свитка или награды слабее собранного самим.
   * Числа — data/magic/learning.json → ready.penalty; text — для разбивки.
   */
  penalty?: { powerMul: number; costMul: number; stability: number; text: string };
  /** Уровень мага: высшие блоки ниже penalties.high.minLevel — штраф стабильности. Нет — 0 (новичок). */
  level?: number;
  /** Что маг держит (этап О3, gearFor из gear.ts): занятые руки и предметы мага. Нет — руки свободны, предметов нет. */
  gear?: Pick<Gear, 'busyHands' | 'items'>;
}

/** Слагаемое расчёта — для разбивки «откуда это число». */
export interface Part {
  text: string;
  value: number;
}

/** Что заклинание делает каждым явлением: с какой силой, каким размером и как долго (множители). */
export interface PhenomenonPower {
  at: number;
  id: string;
  name: string;
  power: number;
  size: number;
  duration: number;
}

export interface Failure {
  kind: FailureKind;
  text: string;
}

export interface SpellCast {
  run: SpellRun;
  cost: number;
  costParts: Part[];
  power: number;
  powerParts: Part[];
  phenomena: PhenomenonPower[];
  /** Условия заклинания: множитель силы, если все сработали, и если ни одно. */
  condition: { blocks: ConditionBlock[]; metMul: number; missMul: number } | null;
  stability: number;
  /** Что снижает (и повышает) стабильность. value > 0 — снижает. */
  stabilityParts: Part[];
  /** Время каста, с: длина рецепта, мастерство ускоряет. */
  castTime: number;
  failChance: number;
  /** Не хватило маны — ничего не произошло. */
  fizzled: boolean;
  /** Сбой, если был бросок и он не удался. */
  failure: Failure | null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Детерминированный генератор (mulberry32): тот же seed — та же последовательность. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Уровни усилителей нужного вида на явлении. */
function levels(amps: Placed[], affects: string): number {
  return amps.reduce((s, a) => s + (a.block.stage === 'amplifier' && a.block.affects === affects ? (a.amount ?? 1) : 0), 0);
}

export function castSpell(input: string | ParsedSpell | SpellRun, book: BlockBook, options: CastOptions = {}): SpellCast {
  const run: SpellRun = typeof input === 'object' && 'events' in input ? input : runSpell(input, book, options.env ?? {});
  const { spell } = run;
  const { rules } = book;
  const pen = book.stability.penalties;
  const mastery = Math.min(1, Math.max(0, options.mastery ?? 0));
  const gear = options.gear;
  // Предметы мага прибавляют контроль (точность) к контролю самого мага.
  const gearControl = gear ? gear.items.reduce((s, it) => s + it.control, 0) : 0;
  const control = Math.min(1, Math.max(0, (options.control ?? 0.5) + gearControl));
  const codes = new Set(run.oddities.map((o) => o.code));

  // --- Цена (vision §8) ---
  const costParts: Part[] = [];
  let structure = 0;
  let source: 'pure' | 'natural' | null = null;
  let weakenSteps = 0;
  const addCost = (text: string, value: number) => {
    if (value) costParts.push({ text, value: r1(value) });
    structure += value;
  };
  for (const step of spell.steps) {
    if (step.kind === 'energy') {
      source = step.energy.block.stage === 'energy' ? step.energy.block.source : null;
      addCost(step.energy.block.name, step.energy.block.cost);
    } else if (step.kind === 'object') {
      for (const p of [...step.objects, ...step.modifiers]) {
        const created = p.block.stage === 'object' && p.block.kind === 'material' && source === 'pure';
        addCost(created ? `${p.block.name} — из ничего ×${rules.cost.pureCreateMul}` : p.block.name, p.block.cost * (created ? rules.cost.pureCreateMul : 1));
      }
    } else if (step.kind === 'phenomenon') {
      addCost(step.phenomenon.block.name, step.phenomenon.block.cost);
      for (const a of step.amplifiers) {
        const lvl = a.amount ?? 1;
        if (lvl > 0) addCost(`${a.block.name} +${lvl}`, a.block.cost * lvl);
        else weakenSteps += -lvl;
      }
    } else addCost(step.direction.block.name, step.direction.block.cost);
  }
  for (const c of spell.conditions) addCost(c.block.name, c.block.cost);
  if (spell.mana) costParts.push({ text: 'вложенная мана', value: spell.mana });

  const manaW = run.energy.reduce((s, e) => s + e.mana, 0);
  const avg = (key: 'costMul' | 'powerMul') => (manaW ? run.energy.reduce((s, e) => s + e[key] * e.mana, 0) / manaW : 1);
  const envCost = avg('costMul');
  const weaken = Math.min(rules.cost.maxDiscount, weakenSteps * rules.cost.weakenDiscountPerLevel);
  const masteryCost = rules.mastery.costDiscount * mastery;
  let cost = (structure + spell.mana) * envCost * (1 - weaken) * (1 - masteryCost);
  const penalty = options.penalty;
  if (penalty && penalty.costMul !== 1) {
    cost *= penalty.costMul;
    costParts.push({ text: `${penalty.text} ×${r2(penalty.costMul)}`, value: 0 });
  }
  if (envCost !== 1) costParts.push({ text: `окружение ×${r2(envCost)}`, value: 0 });
  if (weaken) costParts.push({ text: `ослабление: −${Math.round(weaken * 100)}%`, value: 0 });
  if (masteryCost) costParts.push({ text: `мастерство: −${Math.round(masteryCost * 100)}%`, value: 0 });

  // --- Сила (vision §3) ---
  const dead = codes.has('no_energy') || codes.has('empty');
  const powerParts: Part[] = [];
  let power = 0;
  if (!dead && spell.mana > 0) {
    const fromMana = rules.power.base * Math.pow(spell.mana / rules.mana.default, rules.power.manaExp);
    powerParts.push({ text: `${spell.mana} маны`, value: r1(fromMana) });
    power = fromMana;
    const envPower = avg('powerMul');
    if (envPower !== 1) {
      power *= envPower;
      // Чистая энергия всегда немного сильнее; рядом со своим аспектом — ещё (vision §3).
      const pure = run.energy.some((e) => e.block.source === 'pure');
      powerParts.push({ text: `${pure ? 'чистая энергия' : 'окружение'} ×${r2(envPower)}`, value: r1(power) });
    }
    if (penalty && penalty.powerMul !== 1) {
      power *= penalty.powerMul;
      powerParts.push({ text: `${penalty.text} ×${r2(penalty.powerMul)}`, value: r1(power) });
    }
    if (mastery) {
      power *= 1 + rules.mastery.powerBonus * mastery;
      powerParts.push({ text: `мастерство ×${r2(1 + rules.mastery.powerBonus * mastery)}`, value: r1(power) });
    }
    // Склонность предмета мага к аспекту: энергия заклинания этого аспекта — сильнее (vision §22).
    for (const it of gear?.items ?? []) {
      if (!it.aspect || it.aspectPower === 1 || !run.energy.some((e) => e.block.aspect === it.aspect)) continue;
      power *= it.aspectPower;
      powerParts.push({ text: `${it.name}: склонность к аспекту «${book.world.aspects[it.aspect]?.name ?? it.aspect}» ×${r2(it.aspectPower)}`, value: r1(power) });
    }
  }
  const mul = (lvl: number, per: number, floor: number) => Math.max(floor, 1 + per * lvl);
  // Склонность аспекта (materials.json → aspects → affinity): пространство усиливает «Переместить» и т. п.
  // Аспект — у последней энергии перед явлением.
  let aspect: string | null = null;
  const phenomena: PhenomenonPower[] = spell.steps.flatMap((s) => {
    if (s.kind === 'energy' && s.energy.block.stage === 'energy') aspect = s.energy.block.aspect;
    if (s.kind !== 'phenomenon') return [];
    const affinity = aspect && book.world.aspects[aspect]?.affinity?.includes(s.phenomenon.block.id) ? rules.power.affinityMul : 1;
    return [
      {
        at: s.phenomenon.index,
        id: s.phenomenon.block.id,
        name: s.phenomenon.block.name,
        power: r1(power * affinity * mul(levels(s.amplifiers, 'power'), rules.power.perLevel, rules.power.weakFloor)),
        size: r2(mul(levels(s.amplifiers, 'size'), rules.scale.perLevel, rules.scale.floor)),
        duration: r2(mul(levels(s.amplifiers, 'duration'), rules.scale.perLevel, rules.scale.floor)),
      },
    ];
  });

  // --- Условие-ставка (vision §7) ---
  const conds = spell.conditions.map((p) => p.block).filter((b): b is ConditionBlock => b.stage === 'condition');
  const condition = conds.length
    ? { blocks: conds, metMul: r2(conds.reduce((m, c) => m * c.metMul, 1)), missMul: r2(conds.reduce((m, c) => m * c.missMul, 1)) }
    : null;

  // --- Стабильность (vision §9) ---
  const stabilityParts: Part[] = [];
  const addPen = (text: string, value: number) => {
    if (value) stabilityParts.push({ text, value: r2(value) });
  };
  const extraBlocks = Math.max(0, spell.placed.length - pen.freeBlocks);
  addPen(`много блоков: ${spell.placed.length} (свободно ${pen.freeBlocks})`, extraBlocks * pen.perBlock);
  let plus = 0;
  let minus = 0;
  for (const s of spell.steps) {
    if (s.kind !== 'phenomenon') continue;
    for (const a of s.amplifiers) {
      const l = a.amount ?? 1;
      if (l > 0) plus += l;
      else minus += -l;
    }
  }
  addPen(`усилители: +${plus} ступ.`, plus * pen.perPositiveLevel);
  addPen(`ослабление: −${minus} ступ. стабилизирует`, minus * pen.perNegativeLevel);
  addPen('новое заклинание (мало мастерства)', pen.unmastered * (1 - mastery));
  addPen(gearControl ? `контроль мага (предметы +${Math.round(gearControl * 100)}%)` : 'контроль мага', pen.weakMage * (1 - control));
  // Руки (vision §22): одноручное — свободно, обе руки заняты оружием без предмета мага — труднее.
  if (gear?.busyHands) addPen(`руки заняты: ${gear.busyHands}`, pen.hands.busy);
  for (const it of gear?.items ?? []) addPen(it.name, -it.stability);
  if (penalty) addPen(penalty.text, penalty.stability);
  // Высшие блоки (Остановить, Воскресить) слабому магу даются тяжело.
  const high = spell.placed.filter((p) => p.block.high);
  const below = Math.max(0, pen.high.minLevel - (options.level ?? 0));
  if (high.length && below) addPen(`высший блок ${high.map((p) => p.block.name).join(', ')}: уровень мага ниже ${pen.high.minLevel}`, below * pen.high.perLevelBelow);
  for (const e of run.energy) {
    if (e.block.source === 'pure' && options.env?.absent?.includes(e.block.aspect)) {
      addPen(`${e.block.name}: аспекта вокруг нет`, pen.pureAbsent);
    }
  }
  if (spell.mana > rules.mana.default) {
    addPen(`много маны: ${spell.mana}`, ((spell.mana - rules.mana.default) / rules.mana.default) * pen.perExtraManaStep);
  }
  const worldShift = run.things
    .filter((t) => t.origin === 'world')
    .reduce((s, t) => s + Object.values(t.pending).reduce((a, v) => a + Math.abs(v), 0), 0);
  addPen('сильное влияние на мир', worldShift * pen.perWorldPhenomenon);
  for (const o of run.oddities) addPen(o.text, pen.oddities[o.code] ?? 0);
  const stability = r2(Math.min(1, Math.max(0, 1 - stabilityParts.reduce((s, p) => s + p.value, 0))));
  const failChance = r2(1 - stability);
  const castTime = r2((rules.castTime.base + rules.castTime.perBlock * spell.placed.length) * (1 - rules.mastery.speedBonus * mastery));

  // --- Хватает ли маны и бросок на сбой ---
  const fizzled = options.available !== undefined && cost > options.available;
  let failure: Failure | null = null;
  if (!fizzled && !dead && options.seed !== undefined) {
    const rand = rng(options.seed);
    if (rand() < failChance) failure = pickFailure(book, run, rand);
  }
  if (failure) {
    power *= failure.kind.powerMul;
    for (const p of phenomena) p.power = r1(p.power * failure.kind.powerMul);
    if (failure.kind.costMul) cost *= failure.kind.costMul;
  }

  return {
    run,
    cost: r1(cost),
    costParts,
    power: r1(power),
    powerParts,
    phenomena,
    condition,
    stability,
    stabilityParts,
    castTime,
    failChance,
    fizzled,
    failure,
  };
}

/** Сбой собирается из того, что в заклинании есть (vision §9): бьёт его же вещью, уходит по его же направлению. */
function pickFailure(book: BlockBook, run: SpellRun, rand: () => number): Failure {
  const has: Record<string, boolean> = {
    thing: run.things.length > 0,
    direction: run.spell.steps.some((s) => s.kind === 'direction'),
    created: run.things.some((t) => t.origin !== 'world' && t.material !== 'nothing'),
  };
  const fit = book.stability.failures.filter((f) => f.needs.every((n) => has[n]));
  const total = fit.reduce((s, f) => s + f.weight, 0);
  let roll = rand() * total;
  const kind = fit.find((f) => (roll -= f.weight) < 0) ?? fit[fit.length - 1];
  const thing = run.things[run.things.length - 1];
  return { kind, text: kind.text.replace('{thing}', thing ? shortThing(book, thing) : 'Заклинание').replace('{spell}', run.spell.canonical) };
}

function shortThing(book: BlockBook, t: Thing): string {
  if (t.material === null) return 'То, что в мире';
  const name = book.world.materials.get(t.material)?.name ?? t.material;
  const shape = t.shape ? book.blocks.find((b) => b.stage === 'object' && b.shape === t.shape)?.name.toLowerCase() : null;
  return shape ? `${name}-${shape}` : name;
}

/** Цель в момент срабатывания: её свойства и ушла ли она с места (для отсрочки). */
export interface ConditionTarget {
  props?: Props;
  stillThere?: boolean;
}

/** Множитель условий по настоящей цели: каждое условие — либо metMul, либо missMul (никогда не 0). */
export function conditionMul(cast: SpellCast, target: ConditionTarget): number {
  if (!cast.condition) return 1;
  let m = 1;
  for (const c of cast.condition.blocks) {
    let met = false;
    if (c.requires) {
      met = Object.entries(c.requires).every(([k, lim]) => {
        const v = target.props?.[k] ?? 0;
        return (lim.min === undefined || v >= lim.min) && (lim.max === undefined || v <= lim.max);
      });
    } else if (c.delay !== undefined) met = target.stillThere ?? false;
    m *= met ? c.metMul : c.missMul;
  }
  return r2(m);
}
