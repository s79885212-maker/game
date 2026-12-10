// Точка входа ядра для браузера: всё, кроме загрузки с диска.

export * from './types.ts';
export { createRuneBook, DATA_FILES } from './book.ts';
export { parseChain, formatChain, formatToken, tokenize, SLOT_ORDER, SLOT_NAMES, REPEATABLE, REQUIRED } from './parser.ts';
export {
  cast,
  runeCost,
  findReactions,
  resolveCondition,
  amplifierEffect,
  describeAmplifier,
  describeCondition,
  tagName,
} from './spell.ts';
export { enchantFromCast, strike, describeWeapon } from './weapon.ts';
export { createCaster } from './caster.ts';
export type { Caster, CastCheck } from './caster.ts';

import { createRuneBook, DATA_FILES } from './book.ts';
import type { RawTables } from './book.ts';
import type { RuneBook } from './types.ts';

/** Загружает таблицы по HTTP (например, из /data/). */
export async function fetchRuneBook(baseUrl: string): Promise<RuneBook> {
  const entries = await Promise.all(
    Object.entries(DATA_FILES).map(async ([key, file]) => {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/${file}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Не удалось загрузить ${file}: ${res.status}`);
      return [key, await res.json()];
    }),
  );
  return createRuneBook(Object.fromEntries(entries) as unknown as RawTables);
}
