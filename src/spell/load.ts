// Чтение data/magic/*.json с диска (только Node). В браузере — createBlockBook + fetch.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBlockBook, MAGIC_FILES } from './book.ts';
import type { BlockBook } from './types.ts';
import { createMasteryRules } from './mastery.ts';
import type { MasteryRules } from './mastery.ts';
import { createMagicWorldRules } from './world.ts';
import type { MagicWorldRules } from './world.ts';
import { createLearningRules } from './learning.ts';
import type { LearningRules } from './learning.ts';
import { createMagicKit } from './kit.ts';
import type { MagicKit } from './kit.ts';
import { loadVisualRules } from './scene.ts';

export const DEFAULT_MAGIC_DIR = join(import.meta.dirname, '..', '..', 'data', 'magic');

function readJson(dir: string, file: string): any {
  const path = join(dir, file);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Не удалось прочитать ${path}: ${(err as Error).message}`);
  }
}

export function loadBlockBook(dir: string = DEFAULT_MAGIC_DIR): BlockBook {
  return createBlockBook({
    blocks: readJson(dir, MAGIC_FILES.blocks),
    rules: readJson(dir, MAGIC_FILES.rules),
    materials: readJson(dir, MAGIC_FILES.materials),
    stability: readJson(dir, MAGIC_FILES.stability),
  });
}

/** Правила мастерства (data/magic/mastery.json). */
export function loadMasteryRules(dir: string = DEFAULT_MAGIC_DIR): MasteryRules {
  return createMasteryRules(readJson(dir, 'mastery.json'));
}

/** Как новая магия действует в мире (data/magic/world.json): проверяется по меткам, реакциям и состояниям боя. */
export function loadMagicWorldRules(book: BlockBook, dir: string = DEFAULT_MAGIC_DIR): MagicWorldRules {
  const data = join(dir, '..');
  const reactions = readJson(data, 'reactions.json');
  return createMagicWorldRules(readJson(dir, 'world.json'), book, {
    tags: Object.keys(readJson(data, 'tags.json').names),
    reactions: (reactions.reactions ?? reactions).map((r: { id: string }) => r.id),
    combatStates: Object.keys(readJson(data, 'combat.json').states),
  });
}

/** Получение блоков и готовые заклинания (data/magic/learning.json): точки — area.json, враги — combat.json. */
export function loadLearningRules(book: BlockBook, dir: string = DEFAULT_MAGIC_DIR): LearningRules {
  const data = join(dir, '..');
  return createLearningRules(readJson(dir, 'learning.json'), book, {
    points: readJson(data, 'area.json').points.map((p: { id: string }) => p.id),
    enemies: readJson(data, 'combat.json').enemies.map((e: { id: string }) => e.id),
  });
}

/** Вся новая магия для мира (головоломки, бой, проверки): ядро + перевод + реакции + оружие. */
export function loadMagicKit(dir: string = DEFAULT_MAGIC_DIR): MagicKit {
  const data = join(dir, '..');
  const book = loadBlockBook(dir);
  return createMagicKit(
    { book, world: loadMagicWorldRules(book, dir), visual: loadVisualRules(readJson(dir, 'visual.json'), book), mastery: loadMasteryRules(dir) },
    {
      reactions: readJson(data, 'reactions.json'),
      weapons: readJson(data, 'weapons.json'),
      tags: readJson(data, 'tags.json'),
      states: Object.keys(readJson(data, 'combat.json').states),
      items: readJson(dir, 'items.json'),
      growth: readJson(data, 'growth.json'),
    },
  );
}
