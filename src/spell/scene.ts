// Новая магия → то, что умеет показывать сцена песочницы (web/scene.js писалась под старое ядро и ждёт
// CastResult: visual, tags, reactions, powerPerTarget, applies, castTime…). Здесь — только перевод:
// числа считает ядро (cast.ts), след в мире — world.ts, вид — data/magic/visual.json.
// Сцена при этом не знает, какая магия: сменится сцена (Unity) — перевод останется тем же правилом.
// Без Node API.

import type { SpellCast } from './cast.ts';
import type { BlockBook } from './types.ts';
import { charmFromSpell, dispelFromSpell, hitTarget, impactFromSpell, raiseFromSpell, timeStopFromSpell } from './world.ts';
import { enchantFromSpell } from './enchant.ts';
import type { Enchant } from './enchant.ts';
import { summonFromSpell } from './summon.ts';
import type { Summon } from './summon.ts';
import type { MagicWorldRules, Reaction, WorldImpact } from './world.ts';

export interface MagicVisualRules {
  aspectColor: Record<string, string>;
  materialColor: Record<string, string>;
  geometry: Record<string, string>;
  motion: Record<string, string>;
  failure: Record<string, string>;
  unstableFrom: number;
  slots: { keys: string[]; radialKey: string; grimoire?: string };
}

/** Проверка visual.json против книги блоков и сбоев. */
/** Проверенные правила вида (visual.json): ошибка — исключение со списком проблем. */
export function loadVisualRules(raw: any, book: BlockBook): MagicVisualRules {
  const problems = checkVisual(raw, book);
  if (problems.length) throw new Error(`Ошибки в data/magic/visual.json:\n- ${problems.join('\n- ')}`);
  return raw as MagicVisualRules;
}

export function checkVisual(v: MagicVisualRules, book: BlockBook): string[] {
  const problems: string[] = [];
  for (const a of Object.keys(book.world.aspects)) if (!v.aspectColor?.[a]) problems.push(`visual.json → aspectColor: нет цвета аспекта «${a}»`);
  for (const id of Object.keys(v.motion ?? {})) if (!id.startsWith('_') && !book.byId.has(id)) problems.push(`visual.json → motion: нет блока «${id}»`);
  for (const f of book.stability.failures) if (!v.failure?.[f.id]) problems.push(`visual.json → failure: нет анимации сбоя «${f.id}»`);
  if (!(v.unstableFrom > 0 && v.unstableFrom <= 1)) problems.push('visual.json → unstableFrom: от 0 до 1');
  if (!v.slots?.keys?.length) problems.push('visual.json → slots.keys: нужны клавиши');
  return problems;
}

/** Куда летит: по направлению заклинания (CHOSEN — выбранная цель, FORWARD — по взгляду, SELF — на себя). */
export type SceneAim = { targetSide: 'enemy' | 'self' | 'any'; aim: 'forward' | 'enemy' | 'weapon' | undefined };

export interface SceneCast {
  /** Цепочка как записана ядром — для журнала и HUD. */
  chain: string;
  cost: number;
  castTime: number;
  totalPower: number;
  powerPerTarget: number;
  targets: number;
  empty: boolean;
  clean: boolean;
  tags: string[];
  /** Реакции внутри заклинания — сцене нужны fx и adds (метки цели); у новой магии они идут через impact. */
  reactions: (Reaction & { adds: string[] })[];
  applies: { state: string }[];
  condition: { id: string; name: string; kind: string } | null;
  /** Сбой: id анимации сбоя сцены. */
  backfires: { id: string; name: string }[];
  /** null — ничего не вышло (не хватило маны): сцена показывает рассыпавшиеся руны. */
  visual: { color: string; geometry: string; scale: number; motion: string[]; amplifiers: { level: number }[]; unstable: number } | null;
  /** Переместить мага (явление «Переместить»): сцена переносит мага в точку попадания. */
  teleport: boolean;
  /** Призванное существо (явление «Призвать»): сцена ставит его в точку попадания, оно дерётся за мага. */
  summon: Summon | null;
  /** Подчинение: state ставится цели, только если её здоровье ≤ maxHp (иначе сопротивляется). */
  charm: { state: string; maxHp: number } | null;
  /** Остановка времени: state на seconds; radius > 0 — на себя, замирают все вокруг мага. */
  timeStop: { state: string; seconds: number; radius: number } | null;
  /** Антимагия: снять states с цели (на себя — с мага и поставить ward). */
  dispel: { states: string[]; self: boolean; ward: string; wardSeconds: number } | null;
  /** Временное воскрешение: поднять павшего у точки попадания на seconds. */
  raise: { seconds: number; radius: number; memory: number; hpShare: number; touchDamage: number } | null;
  /** Зачарование оружия (направление «На оружие»). */
  enchant: Enchant | null;
  /** Готовый след для мира долины — valley.js берёт его вместо старого impactFromCast. */
  impact: WorldImpact | null;
  form: null;
  cooldown: 0;
  aim: SceneAim;
  /** Что считало ядро — гримуару и журналу. */
  spell: SpellCast;
}

export function toSceneCast(c: SpellCast, book: BlockBook, w: MagicWorldRules, v: MagicVisualRules, reactionById: (id: string) => Reaction | undefined): SceneCast {
  const impact = impactFromSpell(c, book, w, reactionById);
  const hit = hitTarget(c, book, w);
  const things = c.run.things.filter((t) => t.material !== 'nothing');
  const main = things[things.length - 1];
  const energy = c.run.energy[0];
  const color = (main?.material && v.materialColor[main.material]) || (energy ? v.aspectColor[energy.block.aspect] : undefined) || '#ffffff';
  const motion = c.phenomena.map((p) => v.motion[p.id]).filter((m): m is string => !!m);
  const amplifiers = c.run.spell.steps.flatMap((s) => (s.kind === 'phenomenon' ? s.amplifiers.map((a) => ({ level: a.amount ?? 1 })) : []));
  const dir = c.run.spell.steps.find((s) => s.kind === 'direction');
  const aimId = dir && dir.kind === 'direction' && dir.direction.block.stage === 'direction' ? dir.direction.block.aim : null;
  const aim: SceneAim =
    aimId === 'weapon' ? { targetSide: 'self', aim: 'weapon' } : aimId === 'self' ? { targetSide: 'self', aim: undefined } : aimId === 'chosen' ? { targetSide: 'enemy', aim: 'enemy' } : { targetSide: 'any', aim: 'forward' };
  const healing = things.some((t) => t.states.includes('mending'));
  const cond = c.condition?.blocks[0];
  return {
    chain: c.run.spell.canonical,
    cost: c.cost,
    castTime: c.castTime,
    totalPower: c.power,
    // Лечит — силой заклинания; бьёт — уроном от вещества (камень сильнее воды); иначе — ничего.
    powerPerTarget: healing ? c.power : hit.damage,
    targets: 1,
    empty: !impact,
    clean: c.run.oddities.length === 0,
    tags: impact?.tags ?? [],
    reactions: (impact?.reactions ?? []).map((r) => ({ ...r, adds: [] })),
    applies: hit.applies.map((state) => ({ state })),
    condition: cond ? { id: cond.id, name: cond.name, kind: cond.kind } : null,
    backfires: c.failure ? [{ id: v.failure[c.failure.kind.id] ?? 'rune_scatter', name: c.failure.kind.name }] : [],
    visual: impact
      ? { color, geometry: v.geometry[impact.geometry] ?? v.geometry.default ?? 'sphere', scale: c.phenomena.length ? Math.max(...c.phenomena.map((p) => p.size)) : 1, motion, amplifiers, unstable: Math.max(0, (v.unstableFrom - c.stability) / v.unstableFrom) }
      : null,
    impact,
    teleport: things.some((t) => t.motion === 'blinked'),
    summon: summonFromSpell(c, book, w),
    charm: charmFromSpell(c, w),
    timeStop: timeStopFromSpell(c, w),
    dispel: dispelFromSpell(c, w),
    raise: raiseFromSpell(c, w),
    enchant: enchantFromSpell(c, book, w),
    form: null,
    cooldown: 0,
    aim,
    spell: c,
  };
}

/** Какие «виды действий» у заклинания — для сцены (лечит союзника, бьёт врага, сковывает). */
export function sceneKinds(s: SceneCast): string[] {
  // Призыв — своё действие: существо само выбирает, кого бить. Зачарование, воскрешение, антимагия на себя — тоже.
  if (s.summon) return ['summon'];
  if (s.enchant) return ['enchant'];
  if (s.raise) return ['raise'];
  if (s.dispel) return s.dispel.self ? ['support'] : ['control'];
  if (s.spell.run.things.some((t) => t.states.includes('mending'))) return ['support'];
  // Ускорить, защитить, обмануть на себя — тоже поддержка (враг-маг кастует это на себя).
  if (s.aim.targetSide === 'self' && s.spell.run.things.some((t) => ['quickened', 'warded', 'veiled'].some((x) => t.states.includes(x)))) return ['support'];
  const out: string[] = [];
  if (s.powerPerTarget > 0) out.push('harm');
  if (s.applies.length) out.push('control');
  return out;
}

/**
 * Условие-ставка по цели сцены (метки манекена или врага): то же правило, что conditionMul ядра,
 * только свойства цели известны как метки мира — требование «мокрое ≥ 1» = есть метка, которую
 * world.json даёт за мокрое ≥ 1. Отсрочка всегда срабатывает, но через delay секунд.
 */
export function sceneCondition(s: SceneCast, w: MagicWorldRules, target: { tags: string[] }): { met: boolean; mul: number; delay: number; reason: string } {
  const blocks = s.spell.condition?.blocks ?? [];
  let met = true;
  let mul = 1;
  let delay = 0;
  const why: string[] = [];
  for (const b of blocks) {
    let ok = true;
    if (b.delay) delay = Math.max(delay, b.delay);
    for (const [prop, need] of Object.entries(b.requires ?? {})) {
      const tags = w.tags.props
        .filter((r) => r.prop === prop && (need.min === undefined || (r.min !== undefined && r.min >= need.min)) && (need.max === undefined || (r.max !== undefined && r.max <= need.max)))
        .map((r) => r.tag);
      if (!tags.some((t) => target.tags.includes(t))) {
        ok = false;
        why.push(`нет «${tags.join('/') || prop}»`);
      }
    }
    met &&= ok;
    mul *= ok ? b.metMul : b.missMul;
  }
  return { met, mul: Math.round(mul * 100) / 100, delay, reason: why.join(', ') || 'сработало' };
}
