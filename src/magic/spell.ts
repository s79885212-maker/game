// Расчёт заклинания: бюджет энергии (2.3), метки и реакции (2.4), плохие заклинания (2.5),
// параметры визуала из блоков (риск №2 плана: эффекты не рисуются под каждое заклинание).

import { parseChain } from './parser.ts';
import type {
  ActionRune,
  Backfire,
  CastOptions,
  CastResult,
  EnergyRune,
  FormRune,
  ObjectRune,
  ParsedChain,
  Reaction,
  Rune,
  RuneBook,
  TargetRune,
} from './types.ts';

const round = (n: number) => Math.round(n * 10) / 10;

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
      powerPerTarget: 0,
      targets: 0,
      totalPower: 0,
      efficiency: 0,
      tags: [],
      reactions: [],
      backfires: [bf('rune_scatter')],
      visual: null,
      diagnostics: parsed.diagnostics,
    };
  }

  const energy = parsed.runes.find((r) => r.category === 'energy') as EnergyRune;
  const object = parsed.runes.find((r) => r.category === 'object') as ObjectRune | undefined;
  const form = parsed.runes.find((r) => r.category === 'form') as FormRune | undefined;
  const actions = parsed.runes.filter((r) => r.category === 'action') as ActionRune[];
  const target = parsed.runes.find((r) => r.category === 'target') as TargetRune;

  // --- Энергия: повтор того же действия дорожает геометрически.
  const seen = new Map<string, number>();
  let cost = 0;
  for (const r of parsed.runes) {
    let c = runeCost(r, book, mastery);
    if (r.category === 'action') {
      const k = seen.get(r.id) ?? 0;
      c *= rules.repeatCostMul ** k;
      seen.set(r.id, k + 1);
    }
    cost += c;
  }
  cost *= target.costMul;

  // --- Метки и реакции внутри заклинания.
  const tags = new Set<string>([...energy.tags, ...(object?.tags ?? []), ...actions.flatMap((a) => a.tags)]);
  const reactions = findReactions(tags, tags, book);

  // --- Действия: сродство усиливает, конфликт даёт побочный эффект.
  const backfires: Backfire[] = [];
  const pushBackfire = (b: Backfire) => {
    if (!backfires.some((x) => x.id === b.id)) backfires.push(b);
  };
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
        p *= rules.backfirePowerMul;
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

  const reactionBonus = reactions.reduce((s, r) => s + r.powerBonus, 0);
  let powerPerTarget =
    meaningfulActions > 0 ? (actionPower + (object?.power ?? 0) + reactionBonus) * (form?.powerMul ?? 1) : 0;

  if (cost > capacity) {
    pushBackfire(bf('exhaustion'));
    powerPerTarget *= rules.backfirePowerMul;
  }

  const targets = (form?.targets ?? 1) * target.targetsMul;
  const totalPower = powerPerTarget * targets;
  const empty = totalPower <= 0;

  return {
    chain: parsed.text,
    clean: backfires.length === 0 && !empty,
    empty,
    cost: round(cost),
    powerPerTarget: round(powerPerTarget),
    targets,
    totalPower: round(totalPower),
    efficiency: cost > 0 ? round((totalPower / cost) * 100) / 100 : 0,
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
    },
    diagnostics: [],
  };
}
