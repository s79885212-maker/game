// Точка входа магии для браузера (песочница): всё, кроме чтения с диска.
// Данные — по HTTP из /data/magic/ (+ метки, реакции, оружие, бой и область из /data/).

export * from './types.ts';
export { createBlockBook, MAGIC_FILES, PROP_MIN, PROP_MAX } from './book.ts';
export { parseSpell, tokenize, formatPlaced, describeSteps } from './parse.ts';
export { runSpell, describeThing, propWord } from './run.ts';
export { castSpell, conditionMul, rng } from './cast.ts';
export { castAsMage, createMasteryRules, fingerprint, mageStats, newMage, practice, spellMastery } from './mastery.ts';
export { createMagicWorldRules, hitTarget, impactFromSpell, lifetime, thingTags } from './world.ts';
export { summonFromSpell } from './summon.ts';
export { charmFromSpell, dispelFromSpell, raiseFromSpell, timeStopFromSpell } from './world.ts';
export { enchantFromSpell, enchantMove } from './enchant.ts';
export { checkVisual, loadVisualRules, sceneCondition, sceneKinds, toSceneCast } from './scene.ts';
export { createReactions, createWeapons, describeWeapon, findReactions, strike } from './weapon.ts';
export { createKinds, useMove } from './weapon.ts';
export { createArmsMastery, validateArmsMastery } from './weapon-mastery.ts';
export { createItemRules, describeItem, gearFor } from './gear.ts';
export { empowerMove } from './inner.ts';
export { addBodyXp, bodyStats, createGrowthRules, defenseXp, heroStats, learnBoost, newGrowth, recordStyle, styleFor, styleProfile } from './growth.ts';
export { propTags } from './world.ts';
export { createCaster } from './caster.ts';
export { createMagicKit } from './kit.ts';
export { allKnowledge, createLearningRules, experiment, howToGet, newKnowledge, peek, readySpell, unknownBlocks, visit } from './learning.ts';

import { createBlockBook, MAGIC_FILES } from './book.ts';
import { createMasteryRules } from './mastery.ts';
import type { MasteryRules } from './mastery.ts';
import { createMagicWorldRules } from './world.ts';
import type { MagicWorldRules } from './world.ts';
import type { MagicVisualRules } from './scene.ts';
import type { BlockBook } from './types.ts';
import { createLearningRules } from './learning.ts';
import type { LearningRules } from './learning.ts';
import { createMagicKit } from './kit.ts';
import type { MagicKit } from './kit.ts';
import { loadVisualRules } from './scene.ts';

export interface MagicData {
  book: BlockBook;
  mastery: MasteryRules;
  world: MagicWorldRules;
  visual: MagicVisualRules;
  learning: LearningRules;
  /** Магия в мире: каст для сцены, реакции, оружие, запас маны. */
  kit: MagicKit;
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
  const [blocks, rules, materials, stability, mastery, world, visual, learning, tags, reactions, combat, area, weapons, items, growth] = await Promise.all([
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
    get('weapons.json'),
    get('magic/items.json'),
    get('growth.json'),
  ]);
  const book = createBlockBook({ blocks, rules, materials, stability });
  const parts = {
    book,
    mastery: createMasteryRules(mastery),
    world: createMagicWorldRules(world, book, {
      tags: Object.keys(tags.names),
      reactions: (reactions.reactions ?? reactions).map((r: { id: string }) => r.id),
      combatStates: Object.keys(combat.states),
    }),
    visual: loadVisualRules(visual, book),
  };
  return {
    ...parts,
    kit: createMagicKit(parts, { reactions, weapons, tags, states: Object.keys(combat.states), items, growth }),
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
