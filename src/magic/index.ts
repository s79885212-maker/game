// Точка входа ядра для Node (тесты, инструменты).
export * from './types.ts';
export { createRuneBook, DATA_FILES } from './book.ts';
export { loadRuneBook, DEFAULT_DATA_DIR } from './data.ts';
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
