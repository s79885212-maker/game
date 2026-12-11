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

import { createBlockBook, MAGIC_FILES } from './book.ts';
import { createMasteryRules } from './mastery.ts';
import type { MasteryRules } from './mastery.ts';
import { createMagicWorldRules } from './world.ts';
import type { MagicWorldRules } from './world.ts';
import { checkVisual } from './scene.ts';
import type { MagicVisualRules } from './scene.ts';
import type { BlockBook } from './types.ts';

export interface MagicData {
  book: BlockBook;
  mastery: MasteryRules;
  world: MagicWorldRules;
  visual: MagicVisualRules;
}

/** Загружает и проверяет всё для новой магии. baseUrl — папка data (например, './data'). */
export async function fetchMagic(baseUrl: string): Promise<MagicData> {
  const base = baseUrl.replace(/\/$/, '');
  const get = async (path: string) => {
    const res = await fetch(`${base}/${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Не удалось загрузить ${path}: ${res.status}`);
    return res.json();
  };
  const [blocks, rules, materials, stability, mastery, world, visual, tags, reactions, combat] = await Promise.all([
    get(`magic/${MAGIC_FILES.blocks}`),
    get(`magic/${MAGIC_FILES.rules}`),
    get(`magic/${MAGIC_FILES.materials}`),
    get(`magic/${MAGIC_FILES.stability}`),
    get('magic/mastery.json'),
    get('magic/world.json'),
    get('magic/visual.json'),
    get('tags.json'),
    get('reactions.json'),
    get('combat.json'),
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
  };
}
