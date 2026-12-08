// Расчёт заклинания: бюджет энергии (2.3), метки и реакции (2.4), плохие заклинания (2.5),
// усилители и условия, время каста, параметры визуала из блоков
// (риск №2 плана: эффекты не рисуются под каждое заклинание).

import { parseChain } from './parser.ts';
import type {
  ActionRune,
  AmplifierRune,
  Backfire,
  CastOptions,
  CastResult,
  ConditionOutcome,
  ConditionRune,
  EnergyRune,
  FormRune,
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

/** Цена одной руны с учётом мастерства. Мастерство снижает цену, но не до нуля. */
export function runeCost(rune: Rune, book: RuneBook, mastery: Record<string, number> = {}): number {
  const m = Math.min(1, Math.max(0, mastery[rune.id] ?? 0));
  return rune.cost * (1 - book.rules.masteryMaxDiscount * m);
}

/** Реакции между двумя наборами меток (используется и для поверхностей мира). */
export function findReactions(tagsA: Iterable<string>, tagsB: Iterable<string>, book: RuneBook): Reaction[] {
  const a = new Set(tagsA);
  const b = new Set(tagsB);
  return book.reactions.filter((r) => (a.has(r.a) && b.has(r.b)) || (a.has(r.b) && b.has(r.a)));
}

/** Проверка условия заклинания по конкретной цели в мире. Без условия — всегда ×1. */
export function resolveCondition(condition: ConditionRune | null, target: TargetState): ConditionOutcome {
  if (!condition) return { met: true, mul: 1, delay: 0 };
  let met: boolean;
  switch (condition.kind) {
    case 'tag': {
      const tags = new Set(target.tags);
      met = (condition.requires ?? []).some((t) => tags.has(t));
      break;
    }
    case 'hp':
      met = (target.hpRatio ?? 1) < (condition.hpBelow ?? 0);
      break;
    case 'delay':
      met = true;
      break;
    default:
      met = false;
  }
  return {
    met,
    mul: met ? condition.metMul : condition.missMul,
    delay: condition.kind === 'delay' ? (condition.delay ?? 0) : 0,
  };
}

function castTimeOf(runes: Rune[], amplifiers: AmplifierRune[], book: RuneBook): number {
  const { baseCastTime, castTimePerRune } = book.rules;
  return round2((baseCastTime + castTimePerRune * runes.length) * product(amplifiers.map((a) => a.castTimeMul ?? 1)));
}

export function cast(input: string | ParsedChain, book: RuneBook, options: CastOptions = {}): CastResult {
  const parsed = typeof input === 'string' ? parseChain(input, book) : input;
  const { rules } = book;
  const mastery = options.mastery ?? {};
  const capacity = options.capacity ?? rules.capacity;
  const bf = (id: string) => book.backfires.get(id)!;

  if (!parsed.ok) {
    const cost = parsed.runes.reduce((s, r) => s + runeCost(r, book, mastery), 0) * rules.scatterCostMul;
    return {
      chain: parsed.text,
      clean: false,
      empty: false,
      cost: round(cost),
      castTime: castTimeOf(parsed.runes, [], book),
      powerPerTarget: 0,
      targets: 0,
      totalPower: 0,
      efficiency: 0,
      condition: null,
      tags: [],
      reactions: [],
      backfires: [bf('rune_scatter')],
      visual: null,
      diagnostics: parsed.diagnostics,
    };
  }

  const pick = <T extends Rune>(c: T['category']) => parsed.runes.filter((r) => r.category === c) as T[];
  const energy = pick<EnergyRune>('energy')[0];
  const object = pick<ObjectRune>('object')[0] as ObjectRune | undefined;
  const form = pick<FormRune>('form')[0] as FormRune | undefined;
  const amplifiers = pick<AmplifierRune>('amplifier');
  const actions = pick<ActionRune>('action');
  const condition = (pick<ConditionRune>('condition')[0] as ConditionRune | undefined) ?? null;
  const target = pick<TargetRune>('target')[0];

  // --- Энергия: повтор того же действия или усилителя дорожает геометрически.
  const seen = new Map<string, number>();
  let cost = 0;
  for (const r of parsed.runes) {
    let c = runeCost(r, book, mastery);
    if (r.category === 'action' || r.category === 'amplifier') {
      const k = seen.get(r.id) ?? 0;
      c *= rules.repeatCostMul ** k;
      seen.set(r.id, k + 1);
    }
    cost += c;
  }
  cost *= target.costMul * product(amplifiers.map((a) => a.costMul ?? 1));

  // --- Метки и реакции внутри заклинания.
  const tags = new Set<string>([...energy.tags, ...(object?.tags ?? []), ...actions.flatMap((a) => a.tags)]);
  const reactions = findReactions(tags, tags, book);

  // --- Побочные эффекты: «Стабилизация» смягчает штраф к силе.
  const guarded = amplifiers.some((a) => a.guard);
  const backfireMul = guarded ? rules.guardedBackfirePowerMul : rules.backfirePowerMul;
  const backfires: Backfire[] = [];
  const pushBackfire = (b: Backfire) => {
    if (!backfires.some((x) => x.id === b.id)) backfires.push(b);
  };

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
        continue;
      }
      p = prevPower * rules.echoPowerMul;
    } else {
      p = action.power;
      if (action.affinity.some((t) => ownTags.has(t))) p *= rules.affinityMul;
      const conflict = action.conflicts.find((t) => energy.tags.includes(t));
      if (conflict) {
        p *= backfireMul;
        // Конкретный эффект — если пара «метка энергии + сродство действия» описана в таблице.
        const rule = book.conflicts.find(
          (c) => c.tags.includes(conflict) && c.tags.some((t) => t !== conflict && action.affinity.includes(t)),
        );
        pushBackfire(bf(rule?.backfire ?? 'dissonance'));
      }
      if (action.emptyOn?.includes(target.side)) p = 0;
      if (action.kind === 'support' && target.side === 'enemy') pushBackfire(bf('enemy_buffed'));
      if (action.kind === 'harm' && target.side === 'self') pushBackfire(bf('self_harm'));
    }
    if (p > 0) meaningfulActions++;
    actionPower += p;
    prevPower = p;
  }

  for (const a of amplifiers) if (a.backfire) pushBackfire(bf(a.backfire));

  const reactionBonus = reactions.reduce((s, r) => s + r.powerBonus, 0);
  let powerPerTarget =
    meaningfulActions > 0
      ? (actionPower + (object?.power ?? 0) + reactionBonus) * (form?.powerMul ?? 1) * product(amplifiers.map((a) => a.powerMul ?? 1))
      : 0;

  if (cost > capacity) {
    pushBackfire(bf('exhaustion'));
    powerPerTarget *= backfireMul;
  }

  const targets = (form?.targets ?? 1) * target.targetsMul + amplifiers.reduce((s, a) => s + (a.targetsAdd ?? 0), 0);
  // Лучший случай: условие выполнено. Реальный множитель считает resolveCondition по цели в мире.
  const bestConditionMul = condition ? Math.max(condition.metMul, condition.missMul) : 1;
  const totalPower = powerPerTarget * targets * bestConditionMul;
  const empty = totalPower <= 0;

  return {
    chain: parsed.text,
    clean: backfires.length === 0 && !empty,
    empty,
    cost: round(cost),
    castTime: castTimeOf(parsed.runes, amplifiers, book),
    powerPerTarget: round(powerPerTarget),
    targets,
    totalPower: round(totalPower),
    efficiency: cost > 0 ? round2(totalPower / cost) : 0,
    condition,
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
      amplifiers: amplifiers.map((a) => a.id),
    },
    diagnostics: [],
  };
}
