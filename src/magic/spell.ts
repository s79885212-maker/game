// Расчёт заклинания: бюджет энергии (2.3), метки и реакции (2.4), плохие заклинания (2.5),
// усилители со шкалой уровней, условия, время каста, параметры визуала из блоков
// (риск №2 плана: эффекты не рисуются под каждое заклинание) и объяснения для игрока:
// что именно мешает заклинанию и как это исправить.

import { parseChain } from './parser.ts';
import type {
  ActionRune,
  AmplifierEffect,
  AmplifierRune,
  Backfire,
  CastOptions,
  CastResult,
  ConditionOutcome,
  ConditionRune,
  EnergyRune,
  FormRune,
  Issue,
  IssueLevel,
  ObjectRune,
  ParsedChain,
  Reaction,
  Rune,
  RuneBook,
  TargetRune,
  TargetState,
} from './types.ts';

const round = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const product = (xs: number[]) => xs.reduce((p, x) => p * x, 1);
const num = (n: number) => String(round2(n)).replace('.', ',');
const quote = (names: string[]) => names.map((n) => `«${n}»`).join(', ');
const or = (names: string[]) =>
  names.length <= 1 ? quote(names) : `${quote(names.slice(0, -1))} или «${names[names.length - 1]}»`;

/** Человеческое название метки. */
export function tagName(tag: string, book: RuneBook): string {
  return book.tagNames[tag] ?? tag;
}

/** Цена одной руны с учётом мастерства. Мастерство снижает цену, но не до нуля. */
export function runeCost(rune: Rune, book: RuneBook, mastery: Record<string, number> = {}): number {
  const m = Math.min(1, Math.max(0, mastery[rune.id] ?? 0));
  return rune.cost * (1 - book.rules.masteryMaxDiscount * m);
}

/**
 * Параметры усилителя на уровне L. +L: множители в степени L, прибавки ×L, цена руны ×L.
 * −L: всё наоборот, руна бесплатна, а энергия всего заклинания дешевле.
 */
export function amplifierEffect(amp: AmplifierRune, level: number, book: RuneBook, mastery: Record<string, number> = {}): AmplifierEffect {
  const { weakenDiscountPerLevel } = book.rules;
  const pow = (m: number | undefined) => (m ?? 1) ** level;
  return {
    id: amp.id,
    name: level < 0 && amp.weakName ? amp.weakName : amp.name,
    level,
    powerMul: pow(amp.powerMul),
    targetsAdd: (amp.targetsAdd ?? 0) * level,
    castTimeMul: pow(amp.castTimeMul),
    costMul: pow(amp.costMul),
    runeCost: level > 0 ? runeCost(amp, book, mastery) * level : 0,
    discountMul: level < 0 ? (1 - weakenDiscountPerLevel) ** -level : 1,
    guardDelta: (amp.guard ?? 0) * level,
    backfire: level > 0 ? amp.backfire : undefined,
  };
}

/** Краткое описание действия усилителя на уровне — для подсказок. */
export function describeAmplifier(e: AmplifierEffect): string {
  const parts: string[] = [];
  if (e.powerMul !== 1) parts.push(`сила ×${num(e.powerMul)}`);
  if (e.targetsAdd) parts.push(`${e.targetsAdd > 0 ? '+' : '−'}${Math.abs(e.targetsAdd)} цел.`);
  if (e.castTimeMul !== 1) parts.push(`каст ×${num(e.castTimeMul)}`);
  if (e.costMul !== 1) parts.push(`энергия ×${num(e.costMul)}`);
  if (e.guardDelta) parts.push(e.guardDelta > 0 ? 'смягчает побочки' : 'побочки больнее');
  if (e.discountMul !== 1) parts.push(`всё заклинание дешевле ×${num(e.discountMul)}`);
  if (e.runeCost > 0) parts.push(`цена руны ${num(e.runeCost)}`);
  if (e.backfire) parts.push('обжигает руку');
  return parts.join(', ');
}

/** Реакции между двумя наборами меток (используется и для поверхностей мира). */
export function findReactions(tagsA: Iterable<string>, tagsB: Iterable<string>, book: RuneBook): Reaction[] {
  const a = new Set(tagsA);
  const b = new Set(tagsB);
  return book.reactions.filter((r) => (a.has(r.a) && b.has(r.b)) || (a.has(r.b) && b.has(r.a)));
}

/** Проверка условия заклинания по конкретной цели в мире. Без условия — всегда ×1. */
export function resolveCondition(condition: ConditionRune | null, target: TargetState, book?: RuneBook): ConditionOutcome {
  if (!condition) return { met: true, mul: 1, delay: 0, reason: '' };
  const name = (t: string) => (book ? tagName(t, book) : t);
  let met: boolean;
  let reason: string;
  switch (condition.kind) {
    case 'tag': {
      const tags = new Set(target.tags);
      const found = (condition.requires ?? []).filter((t) => tags.has(t));
      met = found.length > 0;
      reason = met
        ? `у цели есть: ${found.map(name).join(', ')}`
        : `у цели нет: ${(condition.requires ?? []).map(name).join(', ')}`;
      break;
    }
    case 'hp': {
      const pct = Math.round((target.hpRatio ?? 1) * 100);
      const limit = Math.round((condition.hpBelow ?? 0) * 100);
      met = pct < limit;
      reason = met ? `здоровье цели ${pct}% — ниже ${limit}%` : `здоровье цели ${pct}%, а нужно ниже ${limit}%`;
      break;
    }
    case 'delay':
      met = true;
      reason = `сработает через ${num(condition.delay ?? 0)} с`;
      break;
    default:
      met = false;
      reason = 'неизвестный вид условия';
  }
  return {
    met,
    mul: met ? condition.metMul : condition.missMul,
    delay: condition.kind === 'delay' ? (condition.delay ?? 0) : 0,
    reason,
  };
}

/** Как условие проверяется — для подсказки до каста. */
export function describeCondition(c: ConditionRune, book: RuneBook): string {
  const effect = `×${num(c.metMul)}, иначе ×${num(c.missMul)}`;
  if (c.kind === 'tag') return `сработает, если у цели есть ${(c.requires ?? []).map((t) => tagName(t, book)).join(' или ')}: ${effect}`;
  if (c.kind === 'hp') return `сработает, если здоровье цели ниже ${Math.round((c.hpBelow ?? 0) * 100)}%: ${effect}`;
  return `сработает через ${num(c.delay ?? 0)} с, сила ×${num(c.metMul)}`;
}

function castTimeOf(runes: Rune[], amps: AmplifierEffect[], book: RuneBook): number {
  const { baseCastTime, castTimePerRune } = book.rules;
  return round2((baseCastTime + castTimePerRune * runes.length) * product(amps.map((a) => a.castTimeMul)));
}

const LEVEL_ORDER: IssueLevel[] = ['error', 'backfire', 'empty', 'weak', 'tip'];

export function cast(input: string | ParsedChain, book: RuneBook, options: CastOptions = {}): CastResult {
  const parsed = typeof input === 'string' ? parseChain(input, book) : input;
  const { rules } = book;
  const mastery = options.mastery ?? {};
  const capacity = options.capacity ?? rules.capacity;
  const bf = (id: string) => book.backfires.get(id)!;

  if (!parsed.ok) {
    const cost = parsed.runes.reduce((s, r) => s + runeCost(r, book, mastery), 0) * rules.scatterCostMul;
    const scatter = bf('rune_scatter');
    return {
      chain: parsed.text,
      clean: false,
      empty: false,
      cost: round(cost),
      castTime: castTimeOf(parsed.runes, [], book),
      form: '',
      cooldown: 0,
      applies: [],
      powerPerTarget: 0,
      targets: 0,
      totalPower: 0,
      efficiency: 0,
      condition: null,
      amplifiers: [],
      issues: parsed.diagnostics.map((d) => ({
        level: 'error' as const,
        runes: d.runes ?? [],
        text: d.message,
        fix: d.fix,
        backfire: scatter.id,
      })),
      tags: [],
      reactions: [],
      backfires: [scatter],
      visual: null,
      diagnostics: parsed.diagnostics,
    };
  }

  const pick = <T extends Rune>(c: T['category']) => parsed.runes.filter((r) => r.category === c) as T[];
  const energy = pick<EnergyRune>('energy')[0];
  const object = pick<ObjectRune>('object')[0] as ObjectRune | undefined;
  const form = pick<FormRune>('form')[0] as FormRune | undefined;
  const actions = pick<ActionRune>('action');
  const condition = (pick<ConditionRune>('condition')[0] as ConditionRune | undefined) ?? null;
  const target = pick<TargetRune>('target')[0];
  const amps: AmplifierEffect[] = parsed.runes.flatMap((r, i) =>
    r.category === 'amplifier' ? [amplifierEffect(r, parsed.levels[i] ?? 1, book, mastery)] : [],
  );

  const issues: Issue[] = [];
  const issue = (i: Issue) => issues.push(i);

  // --- Ослабление даёт скидку, только если что-то отнимает у этого заклинания (решено 10 дек 2026):
  // силу, цели, скорость каста, дешевизну или защиту от побочек, когда побочки есть. Иначе руна «пустая»:
  // не действует и не экономит. «Дестабилизацию» решаем после действий — там видно, будут ли побочки.
  const plusTargets = (form?.targets ?? 1) * target.targetsMul + amps.reduce((s, a) => s + Math.max(0, a.targetsAdd), 0);
  const takesAway = (a: AmplifierEffect) =>
    a.powerMul < 1 || a.castTimeMul > 1 || a.costMul > 1 || (a.targetsAdd < 0 && plusTargets > 1);
  const idleWhy = new Map<number, string>();
  const makeIdle = (i: number, why: string) => {
    amps[i] = { ...amps[i], powerMul: 1, targetsAdd: 0, castTimeMul: 1, costMul: 1, discountMul: 1, guardDelta: 0, idle: true };
    idleWhy.set(i, why);
  };
  /** Ослабления, которые отнимают только защиту от побочек: решим после действий. */
  const guardOnly: number[] = [];
  amps.forEach((a, i) => {
    if (a.level >= 0 || takesAway(a)) return;
    if (a.guardDelta < 0) guardOnly.push(i);
    else makeIdle(i, a.targetsAdd < 0 ? 'цель и так одна' : 'ему нечего ослаблять');
  });

  // --- Энергия: повтор того же действия или усилителя дорожает геометрически.
  const seen = new Map<string, number>();
  let cost = 0;
  let ampIndex = 0;
  for (const r of parsed.runes) {
    let c = r.category === 'amplifier' ? amps[ampIndex++].runeCost : runeCost(r, book, mastery);
    if (r.category === 'action' || r.category === 'amplifier') {
      const k = seen.get(r.id) ?? 0;
      c *= rules.repeatCostMul ** k;
      seen.set(r.id, k + 1);
    }
    cost += c;
  }
  cost *= target.costMul * product(amps.map((a) => a.costMul * a.discountMul));
  cost = Math.max(1, cost);

  // --- Метки и реакции внутри заклинания.
  const tags = new Set<string>([...energy.tags, ...(object?.tags ?? []), ...actions.flatMap((a) => a.tags)]);
  const reactions = findReactions(tags, tags, book);

  // --- Побочные эффекты: «Стабилизация» смягчает штраф, «Дестабилизация» — наоборот.
  let backfireMul = Math.min(
    1,
    Math.max(rules.minBackfirePowerMul, rules.backfirePowerMul + amps.reduce((s, a) => s + a.guardDelta, 0)),
  );
  const backfires: Backfire[] = [];
  const pushBackfire = (b: Backfire) => {
    if (!backfires.some((x) => x.id === b.id)) backfires.push(b);
  };
  const stabilizer = book.amplifiers.find((a) => (a.guard ?? 0) > 0);
  const hasGuard = amps.some((a) => a.guardDelta > 0);

  // --- Действия: сродство усиливает, конфликт даёт побочный эффект.
  const ownTags = new Set([...energy.tags, ...(object?.tags ?? [])]);
  let actionPower = 0;
  let meaningfulActions = 0;
  let prevPower = 0;

  for (const action of actions) {
    let p: number;
    if (action.kind === 'special') {
      // «Эхо»: повторяет предыдущее действие с пониженной силой.
      if (prevPower <= 0) {
        pushBackfire(bf('empty_echo'));
        issue({
          level: 'backfire',
          runes: [action.id],
          text: `«${action.name}» повторяет предыдущее действие, но перед ним нет действия с силой`,
          fix: `Поставьте действие перед «${action.name}» или уберите его.`,
          backfire: 'empty_echo',
        });
        continue;
      }
      p = prevPower * rules.echoPowerMul;
    } else {
      p = action.power;
      const hasAffinity = action.affinity.some((t) => ownTags.has(t));
      if (hasAffinity) p *= rules.affinityMul;
      const conflict = action.conflicts.find((t) => energy.tags.includes(t));
      if (conflict) {
        p *= backfireMul;
        // Конкретный эффект — если пара «метка энергии + сродство действия» описана в таблице.
        const rule = book.conflicts.find(
          (c) => c.tags.includes(conflict) && c.tags.some((t) => t !== conflict && action.affinity.includes(t)),
        );
        const b = bf(rule?.backfire ?? 'dissonance');
        pushBackfire(b);
        const fitEnergies = book.energies.filter((e) => e.tags.some((t) => action.affinity.includes(t))).map((e) => e.name);
        const fitActions = book.actions
          .filter((a) => a.kind === action.kind && a.affinity.some((t) => energy.tags.includes(t)) && !a.conflicts.some((t) => energy.tags.includes(t)))
          .map((a) => a.name);
        const needs = action.affinity.length ? `работает на ${action.affinity.map((t) => tagName(t, book)).join(', ')}` : `не терпит ${tagName(conflict, book)}`;
        const fixes = [
          fitEnergies.length ? `замените энергию на ${or(fitEnergies)}` : '',
          fitActions.length ? `или действие на ${or(fitActions.slice(0, 2))}` : '',
          !hasGuard && stabilizer ? `или добавьте «${stabilizer.name}» — смягчит штраф` : '',
        ].filter(Boolean);
        issue({
          level: 'backfire',
          runes: [energy.id, action.id],
          text: `«${energy.name}» несёт ${tagName(conflict, book)}, а «${action.name}» ${needs}: стихии гасят друг друга — ${b.name.toLowerCase()}, сила ×${num(backfireMul)}`,
          fix: fixes.length ? `${fixes.join(' ')}.`.replace(/^./, (c) => c.toUpperCase()) : undefined,
          backfire: b.id,
        });
      } else if (!hasAffinity && action.affinity.length) {
        const fitEnergies = book.energies.filter((e) => e.tags.some((t) => action.affinity.includes(t))).map((e) => e.name);
        const fitObjects = book.objects.filter((o) => o.tags.some((t) => action.affinity.includes(t))).map((o) => o.name);
        const sources = [...fitEnergies.map((n) => `энергия «${n}»`), ...fitObjects.slice(0, 2).map((n) => `объект «${n}»`)];
        issue({
          level: 'weak',
          runes: [action.id],
          text: `«${action.name}» работает без бонуса — не хватает: ${action.affinity.map((t) => tagName(t, book)).join(" или ")}`,
          fix: sources.length ? `${sources.join(' или ').replace(/^./, (c) => c.toUpperCase())} даст силу ×${num(rules.affinityMul)}.` : undefined,
        });
      }
      if (action.emptyOn?.includes(target.side)) {
        p = 0;
        issue({
          level: 'empty',
          runes: [action.id, target.id],
          text: `«${action.name}» с целью «${target.name}» ничего не делает`,
          fix: 'Выберите другую цель.',
        });
      }
      if (action.kind === 'support' && target.side === 'enemy') {
        pushBackfire(bf('enemy_buffed'));
        issue({
          level: 'backfire',
          runes: [action.id, target.id],
          text: `«${action.name}» помогает цели, а цель — «${target.name}»: пользу получит противник`,
          fix: 'Для поддержки выберите «Союзник» или «На себя».',
          backfire: 'enemy_buffed',
        });
      }
      if (action.kind === 'harm' && target.side === 'self') {
        pushBackfire(bf('self_harm'));
        issue({
          level: 'backfire',
          runes: [action.id, target.id],
          text: `«${action.name}» вредит цели, а цель — вы сами`,
          fix: 'Выберите «Враг», «Область» или «Точка».',
          backfire: 'self_harm',
        });
      }
    }
    if (p > 0) meaningfulActions++;
    actionPower += p;
    prevPower = p;
  }

  for (const a of amps) {
    if (!a.backfire) continue;
    const b = bf(a.backfire);
    pushBackfire(b);
    const rune = book.byId.get(a.id) as AmplifierRune;
    issue({
      level: 'backfire',
      runes: [a.id],
      text: `«${a.name} +${a.level}» даёт столько силы, что ${b.name.toLowerCase()} неизбежна: ${b.text.toLowerCase()}`,
      fix: rune.weakName
        ? `Опустите шкалу ниже нуля — «${rune.weakName}» безопасна и экономит энергию, но слабее.`
        : 'Опустите шкалу ниже нуля.',
      backfire: b.id,
    });
  }

  // «Дестабилизация» без побочек ничего не отнимает: скидки нет. Истощение не в счёт — оно от цены,
  // а цена зависит от этой самой скидки.
  if (guardOnly.length && backfires.length === 0) {
    for (const i of guardOnly) {
      cost /= amps[i].discountMul;
      makeIdle(i, 'побочек у заклинания нет');
    }
    cost = Math.max(1, cost);
    backfireMul = Math.min(
      1,
      Math.max(rules.minBackfirePowerMul, rules.backfirePowerMul + amps.reduce((s, a) => s + a.guardDelta, 0)),
    );
  }
  for (const [i, why] of idleWhy) {
    const a = amps[i];
    issue({
      level: 'weak',
      runes: [a.id],
      text: `«${a.name} ${a.level}» ничего не отнимает у этого заклинания (${why}) — не действует и скидки не даёт`,
      fix: 'Уберите руну или ослабьте то, что заклинанию правда не нужно.',
    });
  }

  const reactionBonus = reactions.reduce((s, r) => s + r.powerBonus, 0);
  let powerPerTarget =
    meaningfulActions > 0
      ? (actionPower + (object?.power ?? 0) + reactionBonus) * (form?.powerMul ?? 1) * product(amps.map((a) => a.powerMul))
      : 0;

  if (cost > capacity) {
    pushBackfire(bf('exhaustion'));
    powerPerTarget *= backfireMul;
    const priciest = [...parsed.runes].sort((a, b) => b.cost - a.cost).slice(0, 2);
    const concentrate = book.amplifiers.find((a) => (a.costMul ?? 1) < 1);
    const hasPositiveAmp = amps.some((a) => a.level > 0);
    issue({
      level: 'backfire',
      runes: priciest.map((r) => r.id),
      text: `Заклинание стоит ${num(cost)} энергии, а запас ${capacity}: не хватает ${num(cost - capacity)} — истощение, сила ×${num(backfireMul)}`,
      fix: [
        `Уберите дорогие руны (${priciest.map((r) => `${r.name} ${r.cost}`).join(', ')})`,
        hasPositiveAmp ? 'опустите шкалу усилителя' : 'добавьте усилитель с ослаблением — он снижает затраты',
        concentrate ? `или возьмите «${concentrate.name}»` : '',
      ].filter(Boolean).join(', ') + '.',
      backfire: 'exhaustion',
    });
  }

  const targets = Math.max(1, (form?.targets ?? 1) * target.targetsMul + amps.reduce((s, a) => s + a.targetsAdd, 0));
  // Лучший случай: условие выполнено. Реальный множитель считает resolveCondition по цели в мире.
  const bestConditionMul = condition ? Math.max(condition.metMul, condition.missMul) : 1;
  const totalPower = powerPerTarget * targets * bestConditionMul;
  const empty = totalPower <= 0;

  if (empty && !issues.some((i) => i.level === 'empty' || i.backfire === 'empty_echo')) {
    issue({
      level: 'empty',
      runes: actions.map((a) => a.id),
      text: 'Ни одно действие не даёт силы — заклинание ничего не сделает',
      fix: 'Добавьте действие с силой: Поджог, Разряд, Толчок…',
    });
  }
  if (target.aim === 'weapon' && !empty) {
    const er = book.enchantRules;
    issue({
      level: 'tip',
      runes: [target.id],
      text: `Заклинание ляжет на оружие: ${er.charges} ударов (до ${er.duration} с), каждый удар +${round(powerPerTarget * er.powerShare)} и метки заклинания`,
    });
  }
  if (condition) {
    issue({
      level: 'tip',
      runes: [condition.id],
      text: `Условие «${condition.name}» ${describeCondition(condition, book)}`,
    });
  }

  issues.sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));

  return {
    chain: parsed.text,
    clean: backfires.length === 0 && !empty,
    empty,
    cost: round(cost),
    castTime: castTimeOf(parsed.runes, amps, book),
    form: form?.id ?? '',
    cooldown: form?.cooldown ?? 0,
    // Пустое заклинание ни на кого не действует — и путы с толчком тоже.
    applies: empty ? [] : actions.flatMap((a) => (a.applies ? [a.applies] : [])),
    powerPerTarget: round(powerPerTarget),
    targets,
    totalPower: round(totalPower),
    efficiency: cost > 0 ? round2(totalPower / cost) : 0,
    condition,
    amplifiers: amps,
    issues,
    tags: [...tags, ...reactions.flatMap((r) => r.adds)],
    reactions,
    backfires,
    visual: {
      color: energy.color,
      particles: energy.particles,
      geometry: form?.geometry ?? 'burst',
      motion: actions.map((a) => a.motion),
      scale: round(Math.min(3, Math.max(0.5, 0.5 + powerPerTarget / 20))),
      reactionFx: reactions.map((r) => r.fx),
      amplifiers: amps.map((a) => ({ id: a.id, level: a.level })),
    },
    diagnostics: [],
  };
}

