// Разбор цепочки блоков в шаги-рецепт (vision §2).
//
// Запись: блоки через дефис, число через двоеточие — FLAME:20-ORB-HEAT-POWER:2-THROW-FORWARD.
//   у энергии число — сколько маны вложить (без числа — rules.mana.default);
//   у усилителя — уровень от −3 до +3 без нуля (без числа — +1).
//
// Правила (vision §2): энергия первая; дальше порядок свободный, ступени повторяются.
//   Объекты подряд — один шаг (вода + шар = водяной шар). Каждое явление — свой шаг: они идут по очереди,
//   и «охладить, потом бросить» ≠ «бросить, потом охладить». Явление действует на то, что перед ним;
//   если объекта перед ним нет — на саму энергию (FLAME-THROW: сгусток чистого жара).
//   Усилитель цепляется к ближайшему явлению слева, а если слева нет — к первому справа.
//   Модификатор — так же к объекту. Условия относятся ко всему заклинанию, стоят где угодно.
//
// Разбор не бросает исключений на ввод игрока: всё странное попадает в oddities, заклинание собирается
// из того, что узнано. Сколько странность стоит стабильности — решает этап М3.

import type { BlockBook, Oddity, ParsedSpell, PhenomenonStep, Placed, Step } from './types.ts';

export interface Token {
  /** Id блока в верхнем регистре. */
  id: string;
  /** Число после двоеточия, если есть. */
  amount?: number;
  /** Как записано — для сообщений. */
  raw: string;
}

/** Разбивает запись на блоки. Минус внутри «:-2» — знак числа, а не разделитель. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.toUpperCase().matchAll(/([^\s\-,>+:]+)(?::([+-]?\d+))?/g)) {
    out.push({ id: m[1], amount: m[2] === undefined ? undefined : Number(m[2]), raw: m[0] });
  }
  return out;
}

/** Запись блока одним видом: у энергии мана пишется всегда, у усилителя — если уровень не +1. */
export function formatPlaced(p: Placed): string {
  if (p.block.stage === 'energy') return `${p.block.id}:${p.amount}`;
  if (p.block.stage === 'amplifier' && p.amount !== undefined && p.amount !== 1) return `${p.block.id}:${p.amount}`;
  return p.block.id;
}

export function parseSpell(text: string, book: BlockBook): ParsedSpell {
  const { rules } = book;
  const oddities: Oddity[] = [];
  const odd = (o: Oddity) => oddities.push(o);

  // 1. Узнать блоки и проверить числа.
  const placed: Placed[] = [];
  tokenize(text).forEach((t, index) => {
    const block = book.byId.get(t.id);
    if (!block) {
      odd({ code: 'unknown_block', at: [index], text: `Блока «${t.raw}» нет`, fix: 'Проверьте написание или уберите его' });
      return;
    }
    const p: Placed = { block, index };
    if (block.stage === 'energy') {
      const want = t.amount ?? rules.mana.default;
      const mana = Math.min(rules.mana.max, Math.max(rules.mana.min, Math.round(want)));
      if (mana !== want) {
        odd({ code: 'bad_amount', at: [index], text: `Маны можно вложить от ${rules.mana.min} до ${rules.mana.max}, взято ${mana}` });
      }
      p.amount = mana;
    } else if (block.stage === 'amplifier') {
      const want = t.amount ?? 1;
      let level = Math.min(rules.levels.max, Math.max(rules.levels.min, Math.round(want)));
      if (level === 0) level = 1;
      if (level !== want) {
        odd({
          code: 'bad_amount',
          at: [index],
          text: `Уровень усилителя — от ${rules.levels.min} до +${rules.levels.max} без нуля, взято ${level > 0 ? '+' : ''}${level}`,
        });
      }
      p.amount = level;
    } else if (t.amount !== undefined) {
      odd({ code: 'amount_not_allowed', at: [index], text: `У блока «${block.name}» не бывает числа — оно не учтено`, fix: `Запишите просто ${block.id}` });
    }
    placed.push(p);
  });

  // 2. Энергия — первая (vision §2.1).
  const firstEnergy = placed.findIndex((p) => p.block.stage === 'energy');
  if (firstEnergy < 0) {
    odd({ code: 'no_energy', at: [], text: 'Нет энергии — заклинанию не из чего взяться', fix: 'Начните цепочку с энергии: FLAME, MOIST, GUST…' });
  } else if (firstEnergy > 0) {
    odd({
      code: 'energy_not_first',
      at: placed.slice(0, firstEnergy).map((p) => p.index),
      text: 'Энергия не первая: блоки до неё не на чем держать',
      fix: 'Поставьте энергию в начало',
    });
  }

  // 3. Собрать шаги.
  const steps: Step[] = [];
  const conditions: Placed[] = [];
  let pendingAmps: Placed[] = []; // усилители, у которых слева нет явления, — ждут явление справа
  let pendingMods: Placed[] = []; // то же для модификаторов и объектов
  let lastPhenomenon: PhenomenonStep | null = null;
  let prevStage: string | null = null;

  for (const p of placed) {
    const last = steps[steps.length - 1];
    switch (p.block.stage) {
      case 'energy':
        steps.push({ kind: 'energy', energy: p });
        break;
      case 'object':
        if (last?.kind === 'object' && (prevStage === 'object' || prevStage === 'modifier')) last.objects.push(p);
        else {
          steps.push({ kind: 'object', objects: [p], modifiers: pendingMods });
          pendingMods = [];
        }
        break;
      case 'modifier': {
        const obj = [...steps].reverse().find((s) => s.kind === 'object');
        if (obj && obj.kind === 'object') obj.modifiers.push(p);
        else pendingMods.push(p);
        break;
      }
      case 'phenomenon': {
        const step: PhenomenonStep = { kind: 'phenomenon', phenomenon: p, amplifiers: pendingAmps };
        pendingAmps = [];
        steps.push(step);
        lastPhenomenon = step;
        break;
      }
      case 'amplifier':
        if (lastPhenomenon) lastPhenomenon.amplifiers.push(p);
        else pendingAmps.push(p);
        break;
      case 'direction':
        steps.push({ kind: 'direction', direction: p });
        break;
      case 'condition':
        conditions.push(p);
        break;
    }
    prevStage = p.block.stage;
  }

  if (pendingAmps.length) {
    odd({
      code: 'amplifier_without_phenomenon',
      at: pendingAmps.map((p) => p.index),
      text: 'Усилителю нечего усиливать: в заклинании нет явления',
      fix: 'Добавьте явление (бросить, нагреть…) или уберите усилитель',
    });
  }
  if (pendingMods.length) {
    odd({
      code: 'modifier_without_object',
      at: pendingMods.map((p) => p.index),
      text: 'Модификатору нечего менять: в заклинании нет объекта',
      fix: 'Добавьте объект (вода, камень, шар…) или уберите модификатор',
    });
  }

  // 4. Явление до энергии действует на пустоту.
  const firstEnergyStep = steps.findIndex((s) => s.kind === 'energy');
  steps.forEach((s, i) => {
    if (s.kind === 'phenomenon' && (firstEnergyStep < 0 || i < firstEnergyStep)) {
      odd({
        code: 'nothing_to_act_on',
        at: [s.phenomenon.index],
        text: `«${s.phenomenon.block.name}» стоит до энергии — ему не на что действовать`,
        fix: 'Переставьте явление после энергии и объекта',
      });
    }
  });

  // 5. Пусто или без направления.
  const doesSomething = steps.some((s) => s.kind !== 'energy');
  if (firstEnergy >= 0 && !doesSomething) {
    odd({ code: 'empty', at: [], text: 'Только энергия: заклинание ничего не создаёт и ничего не делает', fix: 'Добавьте объект или явление' });
  }
  if (doesSomething && !steps.some((s) => s.kind === 'direction')) {
    odd({
      code: 'no_direction',
      at: [],
      text: 'Нет направления: заклинание сработает туда, куда смотрите',
      fix: 'Добавьте направление: SELF, FORWARD или CHOSEN',
    });
  }

  const mana = placed.reduce((s, p) => s + (p.block.stage === 'energy' ? p.amount ?? 0 : 0), 0);
  return { text, canonical: placed.map(formatPlaced).join('-'), placed, steps, conditions, mana, oddities };
}

/** Шаги словами — для терминала и подсказок: «Пламя (10 маны) → Шар → Бросить [Сила +2] → Вперёд». */
export function describeSteps(spell: ParsedSpell): string {
  const word = (p: Placed) => {
    const b = p.block;
    if (b.stage === 'amplifier') {
      const lvl = p.amount ?? 1;
      return `${lvl < 0 ? b.weakName : b.name} ${lvl > 0 ? '+' : ''}${lvl}`;
    }
    return b.name;
  };
  const parts = spell.steps.map((s) => {
    switch (s.kind) {
      case 'energy':
        return `${s.energy.block.name} (${s.energy.amount} маны)`;
      case 'object':
        return [...s.objects, ...s.modifiers].map(word).join(' + ');
      case 'phenomenon':
        return s.amplifiers.length ? `${word(s.phenomenon)} [${s.amplifiers.map(word).join(', ')}]` : word(s.phenomenon);
      case 'direction':
        return word(s.direction);
    }
  });
  const cond = spell.conditions.length ? `  | условие: ${spell.conditions.map(word).join(', ')}` : '';
  return parts.join(' → ') + cond;
}
