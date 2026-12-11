// Точка входа новой магии для Node (тесты, инструменты). Старое ядро — src/magic/, живёт до этапа М9.
export * from './types.ts';
export { createBlockBook, MAGIC_FILES } from './book.ts';
export type { RawMagic } from './book.ts';
export { loadBlockBook, loadLearningRules, loadMagicWorldRules, loadMasteryRules, DEFAULT_MAGIC_DIR } from './load.ts';
export { castAsMage, createMasteryRules, fingerprint, mageStats, newMage, practice, spellMastery } from './mastery.ts';
export type { MageState, MasteryRules, PracticeCase, PracticeReport, SpellPractice } from './mastery.ts';
export { parseSpell, tokenize, formatPlaced, describeSteps } from './parse.ts';
export { runSpell, describeThing, propWord } from './run.ts';
export { PROP_MIN, PROP_MAX } from './book.ts';
export { castSpell, conditionMul, rng } from './cast.ts';
export type { CastOptions, ConditionTarget, Failure, Part, PhenomenonPower, SpellCast } from './cast.ts';
export type { Token } from './parse.ts';
export { createMagicWorldRules, hitTarget, impactFromSpell, lifetime, thingTags } from './world.ts';
export type { MagicWorldRules, Reaction, TargetHit, WorldImpact } from './world.ts';
export { checkVisual, sceneCondition, sceneKinds, toSceneCast } from './scene.ts';
export type { MagicVisualRules, SceneCast } from './scene.ts';
export { allKnowledge, createLearningRules, experiment, howToGet, newKnowledge, peek, readySpell, unknownBlocks, visit } from './learning.ts';
export type { CastFacts, KnowledgeState, Learned, LearningRules } from './learning.ts';
