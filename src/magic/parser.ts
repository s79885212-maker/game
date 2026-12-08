// Разбор текстовой записи заклинания (блок 2.2 плана).
// Формат для обмена: руны через дефис или пробел, например «FIRE-WOOD-BOLT-BURN-ENEMY».
// Порядок слотов: энергия → объект? → форма? → действия (1..maxActions) → цель.

import type { Category, Diagnostic, ParsedChain, Rune, RuneBook } from './types.ts';

export const SLOT_ORDER: Category[] = ['energy', 'object', 'form', 'action', 'target'];

const SLOT_NAMES: Record<Category, string> = {
  energy: 'энергия',
  object: 'объект',
  form: 'форма',
  action: 'действие',
  target: 'цель',
};

export function parseChain(text: string, book: RuneBook): ParsedChain {
  const tokens = text
    .toUpperCase()
    .split(/[\s\-,>+]+/)
    .filter(Boolean);
  const runes: Rune[] = [];
  const diagnostics: Diagnostic[] = [];

  if (tokens.length === 0) {
    diagnostics.push({ code: 'empty', message: 'Пустая цепочка' });
  }

  tokens.forEach((token, index) => {
    const rune = book.byId.get(token);
    if (!rune) {
      diagnostics.push({ code: 'unknown_rune', message: `Неизвестная руна «${token}»`, index });
      return;
    }
    runes.push(rune);
  });

  let lastRank = -1;
  runes.forEach((rune, index) => {
    const rank = SLOT_ORDER.indexOf(rune.category);
    if (rank < lastRank) {
      diagnostics.push({
        code: 'bad_order',
        message: `Руна ${rune.id} (${SLOT_NAMES[rune.category]}) стоит после слота «${SLOT_NAMES[SLOT_ORDER[lastRank]]}»`,
        index,
      });
    }
    lastRank = Math.max(lastRank, rank);
  });

  const count = (c: Category) => runes.filter((r) => r.category === c).length;
  const single = (c: Category, missing?: Diagnostic['code']) => {
    const n = count(c);
    if (n === 0 && missing) diagnostics.push({ code: missing, message: `Нет руны слота «${SLOT_NAMES[c]}»` });
    if (n > 1) diagnostics.push({ code: 'duplicate_slot', message: `Слот «${SLOT_NAMES[c]}» занят ${n} рунами, нужна одна` });
  };
  if (tokens.length > 0) {
    single('energy', 'missing_energy');
    single('object');
    single('form');
    single('target', 'missing_target');
    const actions = count('action');
    if (actions === 0) diagnostics.push({ code: 'missing_action', message: 'Нужно хотя бы одно действие' });
    if (actions > book.rules.maxActions) {
      diagnostics.push({ code: 'too_many_actions', message: `Действий ${actions}, максимум ${book.rules.maxActions}` });
    }
  }

  return { text, runes, codes: runes.map((r) => r.code), diagnostics, ok: diagnostics.length === 0 };
}

/** Каноническая запись цепочки для обмена рецептами. */
export function formatChain(runes: Rune[]): string {
  return runes.map((r) => r.id).join('-');
}
