// Лист расчёта бумажного теста: как игрок считает цену и силу заклинания руками.
//
// Это правило записано здесь второй раз (первый — ядро, src/magic/spell.ts) нарочно: так же,
// по шагам, его печатает лист. tests/paper.test.ts сверяет этот счёт с ядром на тысячах цепочек —
// если ядро поменяли, тест упадёт, и станет видно, что печатный лист устарел.
// Упрощения бумаги: нет мастерства (руны по полной цене), у усилителя только +1 и −1.

import type {
  ActionRune,
  AmplifierRune,
  ConditionRune,
  EnergyRune,
  FormRune,
  ObjectRune,
  Rune,
  RuneBook,
  TargetRune,
} from '../../src/magic/index.ts';
import { findReactions, parseChain } from '../../src/magic/index.ts';

/** Одна строка шага: что учли и сколько это дало. */
export interface Line {
  what: string;
  value: number;
  note?: string;
  /** Как число входит в шаг: «×» множитель, «+» прибавка, без знака — первое число. */
  op?: '×' | '+' | '';
}

/** Разбор заклинания по шагам листа. */
export interface PaperCast {
  chain: string;
  /** Цепочка собрана верно (иначе — «Руны рассыпались»). */
  ok: boolean;
  /** Шаг 1: цены рун. */
  costRunes: Line[];
  /** Шаг 2: множители цены всего заклинания. */
  costMuls: Line[];
  cost: number;
  /** Шаг 3: действия. */
  actions: Line[];
  /** Шаг 4: объект и реакции внутри заклинания. */
  extras: Line[];
  /** Шаг 5: множители силы (форма, усилители, истощение). */
  powerMuls: Line[];
  perTarget: number;
  /** Шаг 6: число целей. */
  targets: number;
  targetLines: Line[];
  /** Шаг 7: условие — если выполнено и если нет (1 и 1 без условия). */
  condMet: number;
  condMiss: number;
  /** Шаг 8: время каста, с — кто в раунде срабатывает раньше. */
  castTime: number;
  castMuls: Line[];
  /** Побочные эффекты (id из backfires.json). */
  backfires: string[];
}

/** Множитель цены всего заклинания от усилителя на уровне level. */
export function spellCostMul(amp: AmplifierRune, level: number, book: RuneBook): number {
  const own = (amp.costMul ?? 1) ** level;
  const discount = level < 0 ? (1 - book.rules.weakenDiscountPerLevel) ** -level : 1;
  return own * discount;
}

/** Множитель силы от усилителя на уровне level. */
export function ampPowerMul(amp: AmplifierRune, level: number): number {
  return (amp.powerMul ?? 1) ** level;
}

/** Сила при конфликте стихий: 0,3, «Стабилизация» +0,4 за ступень (rules.json). */
export function conflictMul(amps: { rune: AmplifierRune; level: number }[], book: RuneBook): number {
  const { backfirePowerMul, minBackfirePowerMul } = book.rules;
  const guard = amps.reduce((s, a) => s + (a.rune.guard ?? 0) * a.level, 0);
  return Math.min(1, Math.max(minBackfirePowerMul, backfirePowerMul + guard));
}

export function paperCast(chain: string, book: RuneBook): PaperCast {
  const parsed = parseChain(chain, book);
  const { rules } = book;
  const out: PaperCast = {
    chain: parsed.text,
    ok: parsed.ok,
    costRunes: [],
    costMuls: [],
    cost: 0,
    actions: [],
    extras: [],
    powerMuls: [],
    perTarget: 0,
    targets: 0,
    targetLines: [],
    condMet: 1,
    condMiss: 1,
    castTime: 0,
    castMuls: [],
    backfires: [],
  };
  const backfire = (id: string) => {
    if (!out.backfires.includes(id)) out.backfires.push(id);
  };

  // Ошибка порядка: половина цены рун сгорает, заклинания нет.
  if (!parsed.ok) {
    const sum = parsed.runes.reduce((s, r) => s + r.cost, 0);
    out.costRunes = parsed.runes.map((r) => ({ what: r.name, value: r.cost }));
    out.costMuls = [{ what: 'Руны рассыпались', value: rules.scatterCostMul }];
    out.cost = sum * rules.scatterCostMul;
    out.castTime = rules.baseCastTime + rules.castTimePerRune * parsed.runes.length;
    backfire('rune_scatter');
    return out;
  }

  const of = <T extends Rune>(c: T['category']) => parsed.runes.filter((r) => r.category === c) as T[];
  const energy = of<EnergyRune>('energy')[0];
  const object = of<ObjectRune>('object')[0] as ObjectRune | undefined;
  const form = of<FormRune>('form')[0] as FormRune | undefined;
  const actions = of<ActionRune>('action');
  const condition = of<ConditionRune>('condition')[0] as ConditionRune | undefined;
  const target = of<TargetRune>('target')[0];
  const amps = parsed.runes.flatMap((r, i) =>
    r.category === 'amplifier' ? [{ rune: r as AmplifierRune, level: parsed.levels[i] ?? 1 }] : [],
  );
  const ampName = (a: { rune: AmplifierRune; level: number }) =>
    `${a.level < 0 && a.rune.weakName ? a.rune.weakName : a.rune.name} ${a.level > 0 ? '+' : '−'}${Math.abs(a.level)}`;

  // --- Шаг 1. Цены рун. Усилитель «−» бесплатен; повтор того же действия или усилителя дороже.
  const seen = new Map<string, number>();
  let ampIndex = 0;
  for (const r of parsed.runes) {
    let c = r.cost;
    let what = r.name;
    if (r.category === 'amplifier') {
      const a = amps[ampIndex++];
      c = a.level > 0 ? r.cost * a.level : 0;
      what = ampName(a);
    }
    let note: string | undefined = r.category === 'amplifier' && c === 0 ? 'ослабление бесплатно' : undefined;
    if (r.category === 'action' || r.category === 'amplifier') {
      const k = seen.get(r.id) ?? 0;
      if (k > 0 && c > 0) note = `повтор: ×${fmt(rules.repeatCostMul ** k)}`;
      c *= rules.repeatCostMul ** k;
      seen.set(r.id, k + 1);
    }
    out.costRunes.push({ what, value: c, note });
  }
  const sum = out.costRunes.reduce((s, l) => s + l.value, 0);

  // Ослабление, которое ничего не отнимает у заклинания, не действует и скидки не даёт (как в ядре):
  // «Сужение» при одной цели, «Дестабилизация», когда побочек нет (это видно после действий, шаг 3).
  const plusTargets = (form?.targets ?? 1) * target.targetsMul + amps.reduce((s, a) => s + Math.max(0, (a.rune.targetsAdd ?? 0) * a.level), 0);
  const takesAway = (a: { rune: AmplifierRune; level: number }) =>
    ampPowerMul(a.rune, a.level) < 1 ||
    (a.rune.castTimeMul ?? 1) ** a.level > 1 ||
    (a.rune.costMul ?? 1) ** a.level > 1 ||
    ((a.rune.targetsAdd ?? 0) * a.level < 0 && plusTargets > 1);
  const idle = new Set(amps.filter((a) => a.level < 0 && !takesAway(a) && !((a.rune.guard ?? 0) < 0 || (a.rune.guard ?? 0) > 0)));
  const guardOnly = amps.filter((a) => a.level < 0 && !takesAway(a) && (a.rune.guard ?? 0) !== 0);

  // --- Шаг 3. Действия.
  const own = new Set([...energy.tags, ...(object?.tags ?? [])]);
  const onConflictAll = conflictMul(amps, book);
  // Защиту от побочек «Дестабилизация» отнимает, только если побочки будут; штраф при конфликте — с ней.
  const onConflict = onConflictAll;
  let meaningful = 0;
  let prev = 0;
  for (const a of actions) {
    let p: number;
    let note = '';
    if (a.kind === 'special') {
      // «Эхо» повторяет предыдущее действие слабее.
      if (prev <= 0) {
        backfire('empty_echo');
        out.actions.push({ what: a.name, value: 0, note: 'нечего повторять' });
        continue;
      }
      p = prev * rules.echoPowerMul;
      note = `предыдущее ×${fmt(rules.echoPowerMul)}`;
    } else {
      p = a.power;
      if (a.affinity.some((t) => own.has(t))) {
        p *= rules.affinityMul;
        note = `сродство ×${fmt(rules.affinityMul)}`;
      }
      const conflict = a.conflicts.find((t) => energy.tags.includes(t));
      if (conflict) {
        p *= onConflict;
        note = join(note, `конфликт ×${fmt(onConflict)}`);
        const rule = book.conflicts.find(
          (c) => c.tags.includes(conflict) && c.tags.some((t) => t !== conflict && a.affinity.includes(t)),
        );
        backfire(rule?.backfire ?? 'dissonance');
      }
      if (a.emptyOn?.includes(target.side)) {
        p = 0;
        note = join(note, `с целью «${target.name}» не действует`);
      }
      if (a.kind === 'support' && target.side === 'enemy') backfire('enemy_buffed');
      if (a.kind === 'harm' && target.side === 'self') backfire('self_harm');
    }
    if (p > 0) meaningful++;
    prev = p;
    out.actions.push({ what: a.name, value: p, note: note || undefined });
  }
  for (const a of amps) if (a.level > 0 && a.rune.backfire) backfire(a.rune.backfire);
  if (out.backfires.length === 0) for (const a of guardOnly) idle.add(a);

  // --- Шаг 2 (считаем здесь: «Дестабилизации» нужно знать, есть ли побочки). Множители цены: цель и усилители.
  if (target.costMul !== 1) out.costMuls.push({ what: `цель «${target.name}»`, value: target.costMul });
  for (const a of amps) {
    if (idle.has(a)) {
      out.costMuls.push({ what: ampName(a), value: 1, note: 'ничего не отнимает — скидки нет' });
      continue;
    }
    const m = spellCostMul(a.rune, a.level, book);
    if (m !== 1) out.costMuls.push({ what: ampName(a), value: m });
  }
  out.cost = Math.max(1, sum * product(out.costMuls.map((l) => l.value)));
  const live = amps.filter((a) => !idle.has(a));
  const onExhaust = conflictMul(live, book);

  // --- Шаг 4. Объект и реакции внутри заклинания (метки энергии, объекта и действий между собой).
  if (object && object.power) out.extras.push({ what: `объект «${object.name}»`, value: object.power });
  const tags = new Set([...energy.tags, ...(object?.tags ?? []), ...actions.flatMap((a) => a.tags)]);
  for (const r of findReactions(tags, tags, book)) out.extras.push({ what: `реакция «${r.name}»`, value: r.powerBonus });

  // --- Шаг 5. Множители силы.
  if (form && form.powerMul !== 1) out.powerMuls.push({ what: `форма «${form.name}»`, value: form.powerMul });
  for (const a of live) {
    const m = ampPowerMul(a.rune, a.level);
    if (m !== 1) out.powerMuls.push({ what: ampName(a), value: m });
  }
  if (out.cost > rules.capacity) {
    out.powerMuls.push({ what: `истощение: цена больше ${rules.capacity}`, value: onExhaust });
    backfire('exhaustion');
  }
  const base = out.actions.reduce((s, l) => s + l.value, 0) + out.extras.reduce((s, l) => s + l.value, 0);
  out.perTarget = meaningful > 0 ? base * product(out.powerMuls.map((l) => l.value)) : 0;

  // --- Шаг 6. Цели.
  const formTargets = form?.targets ?? 1;
  out.targetLines.push({ what: form ? `форма «${form.name}»` : 'без формы', value: formTargets, op: '' });
  if (target.targetsMul !== 1) out.targetLines.push({ what: `цель «${target.name}»`, value: target.targetsMul, op: '×' });
  for (const a of live) {
    const add = (a.rune.targetsAdd ?? 0) * a.level;
    if (add) out.targetLines.push({ what: ampName(a), value: add, op: '+' });
  }
  const added = live.reduce((s, a) => s + (a.rune.targetsAdd ?? 0) * a.level, 0);
  out.targets = Math.max(1, formTargets * target.targetsMul + added);

  // --- Шаг 7. Условие.
  if (condition) {
    out.condMet = condition.metMul;
    out.condMiss = condition.missMul;
  }

  // --- Шаг 8. Время каста: основа + за каждую руну, × усилители.
  for (const a of live) {
    const m = (a.rune.castTimeMul ?? 1) ** a.level;
    if (m !== 1) out.castMuls.push({ what: ampName(a), value: m });
  }
  out.castTime = (rules.baseCastTime + rules.castTimePerRune * parsed.runes.length) * product(out.castMuls.map((l) => l.value));
  return out;
}

/** Лучший случай, как в ядре (`totalPower`): условие выполнено, если это выгоднее. */
export function paperTotal(p: PaperCast): number {
  return p.perTarget * p.targets * Math.max(p.condMet, p.condMiss);
}

function product(xs: number[]): number {
  return xs.reduce((a, b) => a * b, 1);
}

function join(a: string, b: string): string {
  return a ? `${a}, ${b}` : b;
}

/** Число для листа: до сотых, запятая. */
export function fmt(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',');
}
