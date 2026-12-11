// Точка входа новой магии для браузера (песочница, этап М7): всё, кроме чтения с диска.
// Данные — по HTTP из /data/magic/ (+ метки, реакции и состояния боя из /data/ для проверки world.json).

export * from './types.ts';
export { createBlockBook, MAGIC_FILES, PROP_MIN, PROP_MAX } from './book.ts';
export { parseSpell, tokenize, formatPlaced, describeSteps } from './parse.ts';
export { runSpell, describeThing, propWord } from './run.ts';
export { castSpell, conditionMul, rng } from './cast.ts';
export { castAsMage, createMasteryRules, fingerprint, mageStats, newMage, practice, spellMastery } from './mastery.ts';
export { createMagicWorldRules, hitTarget, impactFromSpell, lifetime, thingTags } from './world.ts';
export { checkVisual, sceneCondition, sceneKinds, toSceneCast } from './scene.ts';
export { allKnowledge, createLearningRules, experiment, howToGet, newKnowledge, peek, readySpell, unknownBlocks, visit } from './learning.ts';

import { createBlockBook, MAGIC_FILES } from './book.ts';
import { createMasteryRules } from './mastery.ts';
import type { MasteryRules } from './mastery.ts';
import { createMagicWorldRules } from './world.ts';
import type { MagicWorldRules } from './world.ts';
import { checkVisual } from './scene.ts';
import type { MagicVisualRules } from './scene.ts';
import type { BlockBook } from './types.ts';
import { createLearningRules } from './learning.ts';
import type { LearningRules } from './learning.ts';

export interface MagicData {
  book: BlockBook;
  mastery: MasteryRules;
  world: MagicWorldRules;
  visual: MagicVisualRules;
  learning: LearningRules;
  /** Имена точек области и врагов — для подсказок «где взять блок». */
  names: { point: (id: string) => string; enemy: (id: string) => string };
}

/** Загружает и проверяет всё для новой магии. baseUrl — папка data (например, './data'). */
export async function fetchMagic(baseUrl: string): Promise<MagicData> {
  const base = baseUrl.replace(/\/$/, '');
  const get = async (path: string) => {
    const res = await fetch(`${base}/${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Не удалось загрузить ${path}: ${res.status}`);
    return res.json();
  };
  const [blocks, rules, materials, stability, mastery, world, visual, learning, tags, reactions, combat, area] = await Promise.all([
    get(`magic/${MAGIC_FILES.blocks}`),
    get(`magic/${MAGIC_FILES.rules}`),
    get(`magic/${MAGIC_FILES.materials}`),
    get(`magic/${MAGIC_FILES.stability}`),
    get('magic/mastery.json'),
    get('magic/world.json'),
    get('magic/visual.json'),
    get('magic/learning.json'),
    get('tags.json'),
    get('reactions.json'),
    get('combat.json'),
    get('area.json'),
  ]);
  const book = createBlockBook({ blocks, rules, materials, stability });
  const visualProblems = checkVisual(visual, book);
  if (visualProblems.length) throw new Error(`Ошибки в data/magic/visual.json:\n- ${visualProblems.join('\n- ')}`);
  return {
    book,
    mastery: createMasteryRules(mastery),
    world: createMagicWorldRules(world, book, {
      tags: Object.keys(tags.names),
      reactions: (reactions.reactions ?? reactions).map((r: { id: string }) => r.id),
      combatStates: Object.keys(combat.states),
    }),
    visual,
    learning: createLearningRules(learning, book, {
      points: area.points.map((p: { id: string }) => p.id),
      enemies: combat.enemies.map((e: { id: string }) => e.id),
    }),
    names: {
      point: (id: string) => area.points.find((p: { id: string; name: string }) => p.id === id)?.name ?? id,
      enemy: (id: string) => combat.enemies.find((e: { id: string; name: string }) => e.id === id)?.name ?? id,
    },
  };
}
