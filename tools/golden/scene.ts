// Заклинание в мире и на сцене → JSON для golden (src/spell/world.ts, summon.ts, enchant.ts, scene.ts).
// Тот же вид строит C# в тестах (engine/dotnet/OpenFW.Core.Tests/SceneView.cs) — поля менять вместе.

import { hitTarget, lifetime, sceneCondition, sceneKinds } from '../../src/spell/index.ts';
import type { MagicKit, SceneCast, WorldImpact } from '../../src/spell/index.ts';

/** Цели для условия-ставки на сцене: без меток и с разными метками. */
export const SCENE_TARGETS: string[][] = [[], ['wet'], ['hot', 'burning', 'flammable'], ['cold', 'solid', 'heavy', 'charged', 'conductive']];

/** След в мире: реакции — по id (сами они из reactions.json). */
export function impactJson(i: WorldImpact | null) {
  return i && { tags: i.tags, reactions: i.reactions.map((r) => r.id), geometry: i.geometry, power: i.power, lasts: i.lasts };
}

/** Всё, что получает сцена, кроме самого каста (он уже в golden рядом). */
export function sceneJson(s: SceneCast, kit: MagicKit) {
  return {
    chain: s.chain,
    cost: s.cost,
    castTime: s.castTime,
    totalPower: s.totalPower,
    powerPerTarget: s.powerPerTarget,
    targets: s.targets,
    empty: s.empty,
    clean: s.clean,
    tags: s.tags,
    reactions: s.reactions.map((r) => r.id),
    applies: s.applies.map((a) => a.state),
    condition: s.condition,
    backfires: s.backfires,
    visual: s.visual && { ...s.visual, amplifiers: s.visual.amplifiers.map((a) => a.level) },
    teleport: s.teleport,
    summon: s.summon,
    charm: s.charm,
    timeStop: s.timeStop,
    dispel: s.dispel,
    raise: s.raise,
    enchant: s.enchant,
    impact: impactJson(s.impact),
    aim: s.aim,
    kinds: sceneKinds(s),
    hit: hitTarget(s.spell, kit.book, kit.world),
    lifetime: lifetime(s.spell, kit.book, kit.world),
    conditions: s.condition ? SCENE_TARGETS.map((tags) => sceneCondition(s, kit.world, { tags })) : undefined,
  };
}

/** Заклинание врага-мага: строка (почему нельзя) или сцена, прицел и виды действий. */
export function enemyJson(e: ReturnType<MagicKit['forEnemy']>) {
  return typeof e === 'string' ? e : { chain: e.result.chain, target: e.target, kinds: e.kinds };
}
