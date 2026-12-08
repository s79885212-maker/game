// Разбор текстовой записи заклинания (блок 2.2 плана).
// Формат для обмена: руны через дефис или пробел, например «FIRE-WOOD-BOLT-AMPLIFY:2-BURN-IF_WET-ENEMY».
// Порядок слотов: энергия → объект? → форма? → усилители (0..maxAmplifiers) → действия (1..maxActions)
// → условие? → цель. Уровень усилителя пишется через двоеточие: AMPLIFY:2, AMPLIFY:-1 (без уровня = +1).

import type { Category, Diagnostic, ParsedChain, Rune, RuneBook } from './types.ts';

export const SLOT_ORDER: Category[] = ['energy', 'object', 'form', 'amplifier', 'action', 'condition', 'target'];

export const SLOT_NAMES: Record<Category, string> = {
  energy: 'энергия',
  object: 'объект',
  form: 'форма',
  amplifier: 'усилитель',
  action: 'действие',
  condition: 'условие',
  target: 'цель',
};

/** Слоты, в которые можно положить несколько рун подряд. */
export const REPEATABLE: ReadonlySet<Category> = new Set(['amplifier', 'action']);
/** Слоты, которые нельзя пропустить. */
export const REQUIRED: ReadonlySet<Category> = new Set(['energy', 'action', 'target']);

const ORDER_TEXT = 'Порядок: энергия → объект → форма → усилители → действия → условие → цель.';

export interface Token {
  /** Id руны в верхнем регистре. */
  id: string;
  /** Уровень, если указан через двоеточие. */
  level?: number;
  /** Как записано (для сообщений). */
  raw: string;
}

/** Разбивает запись на токены. Дефис внутри «:-2» — знак уровня, а не разделитель. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.toUpperCase().matchAll(/([^\s\-,>+:]+)(?::([+-]?\d+))?/g)) {
    out.push({ id: m[1], level: m[2] === undefined ? undefined : Number(m[2]), raw: m[0] });
  }
  return out;
}

/** Обратная операция: запись токена с уровнем (уровень +1 не пишется). */
export function formatToken(id: string, level?: number): string {
  return level === undefined || level === 1 ? id : `${id}:${level}`;
}

export function parseChain(text: string, book: RuneBook): ParsedChain {
  const tokens = tokenize(text);
  const runes: Rune[] = [];
  const levels: (number | undefined)[] = [];
  const diagnostics: Diagnostic[] = [];
  const { amplifierLevelMin: lo, amplifierLevelMax: hi } = book.rules;

  if (tokens.length === 0) {
    diagnostics.push({ code: 'empty', message: 'Пустая цепочка', fix: 'Начните с руны энергии: Огонь, Мороз, Гроза, Жизнь или Пустота.' });
  }

  tokens.forEach((token, index) => {
    const rune = book.byId.get(token.id);
    if (!rune) {
      diagnostics.push({
        code: 'unknown_rune',
        message: `Руны «${token.raw}» не существует`,
        index,
        fix: 'Проверьте написание или выберите руну из списка.',
      });
      return;
    }
    let level: number | undefined;
    if (rune.category === 'amplifier') {
      level = token.level ?? 1;
      if (level === 0 || level < lo || level > hi || !Number.isInteger(level)) {
        diagnostics.push({
          code: 'bad_level',
          message: `У «${rune.name}» уровень ${level}, а шкала — от ${lo} до +${hi} без нуля`,
          index,
          runes: [rune.id],
          fix: `Поставьте уровень от ${lo} до +${hi}: плюс усиливает, минус ослабляет и экономит энергию.`,
        });
      }
    } else if (token.level !== undefined) {
      diagnostics.push({
        code: 'bad_level',
        message: `Уровень есть только у усилителей, а «${rune.name}» — ${SLOT_NAMES[rune.category]}`,
        index,
        runes: [rune.id],
        fix: `Уберите «:${token.level}» после ${rune.id}.`,
      });
    }
    runes.push(rune);
    levels.push(level);
  });

  let lastRank = -1;
  let lastRune: Rune | undefined;
  runes.forEach((rune, index) => {
    const rank = SLOT_ORDER.indexOf(rune.category);
    if (rank < lastRank && lastRune) {
      diagnostics.push({
        code: 'bad_order',
        message: `«${rune.name}» (${SLOT_NAMES[rune.category]}) стоит после «${lastRune.name}» (${SLOT_NAMES[lastRune.category]})`,
        index,
        runes: [rune.id, lastRune.id],
        fix: `Переставьте «${rune.name}» раньше. ${ORDER_TEXT}`,
      });
    }
    if (rank >= lastRank) {
      lastRank = rank;
      lastRune = rune;
    }
  });

  const of = (c: Category) => runes.filter((r) => r.category === c);
  const single = (c: Category, missing?: Diagnostic['code'], fix?: string) => {
    const list = of(c);
    if (list.length === 0 && missing) diagnostics.push({ code: missing, message: `Нет руны слота «${SLOT_NAMES[c]}»`, fix });
    if (list.length > 1) {
      diagnostics.push({
        code: 'duplicate_slot',
        message: `В слоте «${SLOT_NAMES[c]}» ${list.length} руны: ${list.map((r) => r.name).join(', ')} — нужна одна`,
        runes: list.map((r) => r.id),
        fix: 'Оставьте одну из них.',
      });
    }
  };
  if (tokens.length > 0) {
    single('energy', 'missing_energy', 'Начните цепочку с руны энергии: она даёт стихию и цвет.');
    single('object');
    single('form');
    single('condition');
    single('target', 'missing_target', 'Закончите цепочку целью: Враг, Союзник, На себя, Область или Точка.');
    const actions = of('action');
    if (actions.length === 0) {
      diagnostics.push({ code: 'missing_action', message: 'Нет ни одного действия', fix: 'Добавьте действие перед целью: оно решает, что заклинание делает.' });
    }
    if (actions.length > book.rules.maxActions) {
      diagnostics.push({
        code: 'too_many_actions',
        message: `Действий ${actions.length}, а помещается ${book.rules.maxActions}`,
        runes: actions.slice(book.rules.maxActions).map((r) => r.id),
        fix: `Уберите ${actions.length - book.rules.maxActions} лишних.`,
      });
    }
    const amps = of('amplifier');
    if (amps.length > book.rules.maxAmplifiers) {
      diagnostics.push({
        code: 'too_many_amplifiers',
        message: `Усилителей ${amps.length}, а помещается ${book.rules.maxAmplifiers}`,
        runes: amps.slice(book.rules.maxAmplifiers).map((r) => r.id),
        fix: `Уберите ${amps.length - book.rules.maxAmplifiers} лишних или поднимите уровень у оставшихся.`,
      });
    }
  }

  return { text, runes, levels, codes: runes.map((r) => r.code), diagnostics, ok: diagnostics.length === 0 };
}

/** Каноническая запись цепочки для обмена рецептами. */
export function formatChain(runes: Rune[], levels: (number | undefined)[] = []): string {
  return runes.map((r, i) => formatToken(r.id, levels[i])).join('-');
}
