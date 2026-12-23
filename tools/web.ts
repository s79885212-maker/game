// Общие функции для веб-песочницы: превращают src/spell/*.ts и src/world/*.ts в браузерный JS
// встроенным в Node стриппером типов — без сборщиков и npm-зависимостей.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

export const ROOT = join(import.meta.dirname, '..');
export const WORLD_DIR = join(ROOT, 'src', 'world');
export const WEB_DIR = join(ROOT, 'web');
export const DATA_DIR = join(ROOT, 'data');
/** 3D-модели (art/models) — отдаются как /art/models/… для поля webModel в data/props.json. */
export const ART_DIR = join(ROOT, 'art');
/** Шейдеры пакета Unity: песочница читает оттуда общую математику (WaterMath.hlsl), URL — /shaders/…. */
export const SHADER_DIR = join(ROOT, 'engine', 'unity', 'com.fluxenweb.openfw', 'Shaders');
/** Какие из них нужны браузеру. */
export const SHARED_SHADERS = ['WaterMath.hlsl'];

/** Папки с TypeScript, которые отдаются в браузер: URL-префикс → папка и модули только для Node. */
export const BROWSER_SOURCES: Record<string, { dir: string; nodeOnly: Set<string> }> = {
  world: { dir: WORLD_DIR, nodeOnly: new Set(['load.ts']) },
  // Магия: блоки, рецепт, цена, мастерство, след в мире, реакции, оружие, запас маны.
  spell: { dir: join(ROOT, 'src', 'spell'), nodeOnly: new Set(['load.ts', 'index.ts']) },
};

/** Модули папки, которые можно отдать в браузер. */
export function browserModules(prefix: string): string[] {
  const src = BROWSER_SOURCES[prefix];
  return readdirSync(src.dir).filter((f) => f.endsWith('.ts') && !src.nodeOnly.has(f));
}

/** Возвращает JS для /<prefix>/<name>.js или null, если такого модуля нет. */
export function compileModule(prefix: string, jsName: string): string | null {
  const src = BROWSER_SOURCES[prefix];
  if (!src) return null;
  const tsName = jsName.replace(/\.js$/, '.ts');
  if (src.nodeOnly.has(tsName) || !/^[\w-]+\.ts$/.test(tsName)) return null;
  const path = join(src.dir, tsName);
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
  '.glb': 'model/gltf-binary',
  '.hlsl': 'text/plain; charset=utf-8',
};
