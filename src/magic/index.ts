// Точка входа ядра для Node (тесты, инструменты).
export * from './types.ts';
export { createRuneBook, DATA_FILES } from './book.ts';
export { loadRuneBook, DEFAULT_DATA_DIR } from './data.ts';
export { parseChain, formatChain, SLOT_ORDER, SLOT_NAMES, REPEATABLE, REQUIRED } from './parser.ts';
export { cast, runeCost, findReactions, resolveCondition } from './spell.ts';
