// Общие функции для веб-песочницы: превращают src/magic/*.ts в браузерный JS
// встроенным в Node стриппером типов — без сборщиков и npm-зависимостей.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

export const ROOT = join(import.meta.dirname, '..');
export const CORE_DIR = join(ROOT, 'src', 'magic');
export const WEB_DIR = join(ROOT, 'web');
export const DATA_DIR = join(ROOT, 'data');

/** Модули ядра, которые нельзя отдавать в браузер (используют Node API). */
const NODE_ONLY = new Set(['data.ts', 'index.ts']);

export function coreModules(): string[] {
  return readdirSync(CORE_DIR).filter((f) => f.endsWith('.ts') && !NODE_ONLY.has(f));
}

/** Возвращает JS для /core/<name>.js или null, если такого модуля нет. */
export function compileCore(jsName: string): string | null {
  const tsName = jsName.replace(/\.js$/, '.ts');
  if (NODE_ONLY.has(tsName) || !/^[\w-]+\.ts$/.test(tsName)) return null;
  const path = join(CORE_DIR, tsName);
  if (!existsSync(path)) return null;
  const js = stripTypeScriptTypes(readFileSync(path, 'utf8'));
  return js.replace(/(from\s+['"]\.{1,2}\/[^'"]+)\.ts(['"])/g, '$1.js$2');
}

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
