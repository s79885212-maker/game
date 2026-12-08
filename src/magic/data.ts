// Загрузка таблиц рун с диска (только Node). В браузере используйте createRuneBook + fetch.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRuneBook, DATA_FILES } from './book.ts';
import type { RawTables } from './book.ts';
import type { RuneBook } from './types.ts';

export const DEFAULT_DATA_DIR = join(import.meta.dirname, '..', '..', 'data');

function readJson(dir: string, file: string): any {
  const path = join(dir, file);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Не удалось прочитать ${path}: ${(err as Error).message}`);
  }
}

export function loadRuneBook(dir: string = DEFAULT_DATA_DIR): RuneBook {
  const raw = Object.fromEntries(
    Object.entries(DATA_FILES).map(([key, file]) => [key, readJson(dir, file)]),
  ) as unknown as RawTables;
  return createRuneBook(raw);
}
