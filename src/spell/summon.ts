// Призыв (явление «Призвать», vision §5): вещь, которую оживило заклинание, становится существом.
// Существо собирается из свойств вещества — ни одного существа «под заклинание»:
//   • здоровье — от силы явления, твёрдости и веса (каменный голем крепче огненного духа);
//   • удар — как бьёт брошенное (world.json → harm.per), метки и состояния цели — от вещества;
//   • скорость — от веса (тяжёлый медленнее), живёт — сколько держится созданное (lifetime).
// Числа — data/magic/world.json → summon. Ходит и дерётся существо в мире: src/world/allies.ts.
// Без Node API.

import type { SpellCast } from './cast.ts';
import type { BlockBook, Thing } from './types.ts';
import { hitTarget, lifetime, thingTags } from './world.ts';
import type { MagicWorldRules } from './world.ts';

export interface SummonRules {
  hp: { perPower: number; per: Record<string, number>; minMul: number };
  damage: { perPower: number };
  speed: { base: number; perWeight: number; min: number; max: number };
  reach: number;
  windup: number;
  cooldown: number;
  sight: number;
  follow: number;
  leash: number;
  limit: number;
  names: Record<string, string>;
  unnamed: string;
}

/** Существо, которое призвало заклинание. Совместимо с AllySpec из src/world/allies.ts. */
export interface Summon {
  name: string;
  material: string;
  /** Метки существа: реагируют с метками цели при ударе (огненный дух + сухое = возгорание). */
  tags: string[];
  /** Состояния, которые удар накладывает на цель (combat.json → states). */
  applies: string[];
  hp: number;
  damage: number;
  speed: number;
  reach: number;
  windup: number;
  cooldown: number;
  sight: number;
  follow: number;
  leash: number;
  /** Сколько секунд живёт. */
  lasts: number;
  /** Иллюзия (явление «Двойник»): приманка, сама не бьёт, первый удар её развеивает. */
  illusion?: boolean;
  /** Почему такое — для журнала. */
  why: string[];
}

const round = (x: number) => Math.round(x * 10) / 10;

/** Проверка world.json → summon (вызывает createMagicWorldRules). */
export function checkSummonRules(s: any, book: BlockBook): string[] {
  const problems: string[] = [];
  const pos = (v: unknown) => typeof v === 'number' && v > 0;
  if (!s) return ['summon: нужны правила призванного существа'];
  if (!pos(s.hp?.perPower)) problems.push('summon.hp.perPower: > 0');
  if (!(s.hp?.minMul > 0 && s.hp?.minMul <= 1)) problems.push('summon.hp.minMul: от 0 до 1');
  for (const p of Object.keys(s.hp?.per ?? {})) if (!(p in book.world.props)) problems.push(`summon.hp.per: нет свойства «${p}»`);
  if (!pos(s.damage?.perPower)) problems.push('summon.damage.perPower: > 0');
  if (!pos(s.speed?.base) || !pos(s.speed?.min) || !(s.speed?.max >= s.speed?.min)) problems.push('summon.speed: base, min > 0, max ≥ min');
  for (const k of ['reach', 'windup', 'cooldown', 'sight', 'follow', 'leash', 'limit']) if (!pos(s[k])) problems.push(`summon.${k}: > 0`);
  for (const m of Object.keys(s.names ?? {})) if (!book.world.materials.has(m)) problems.push(`summon.names: нет вещества «${m}»`);
  if (typeof s.unnamed !== 'string') problems.push('summon.unnamed: имя для вещества без своего имени');
  return problems;
}

/** Оживлённая вещь заклинания (последняя, если их несколько) или null. */
const animatedThing = (c: SpellCast): Thing | undefined =>
  c.run.things.filter((t) => t.material !== 'nothing' && t.states.includes('animated')).at(-1);

/** Двойник-иллюзия (world.json → illusion): приманка с одним ударом здоровья, не бьёт. */
function illusionFromSpell(c: SpellCast, book: BlockBook, w: MagicWorldRules): Summon | null {
  const t = c.run.things.filter((x) => x.states.includes('illusory')).at(-1);
  if (!t || c.fizzled || c.power <= 0) return null;
  const s = w.summon;
  const il = w.illusion;
  return {
    name: il.name, material: t.material ?? 'mana', tags: [], applies: [],
    hp: il.hp, damage: 0, speed: il.speed, reach: s.reach, windup: s.windup, cooldown: s.cooldown,
    sight: s.sight, follow: s.follow, leash: s.leash,
    lasts: Math.round(lifetime(c, book, w) * il.lifeMul * 10) / 10,
    illusion: true,
    why: ['иллюзия: враги бросаются на неё, первый удар развеивает'],
  };
}

/** Существо из заклинания или null — в заклинании нет «Призвать» (или нечего оживить, не хватило маны). */
export function summonFromSpell(c: SpellCast, book: BlockBook, w: MagicWorldRules): Summon | null {
  const t = animatedThing(c);
  if (!t) return illusionFromSpell(c, book, w);
  if (c.fizzled || c.power <= 0) return null;
  const s = w.summon;
  const ph = c.phenomena.filter((p) => p.id === 'SUMMON');
  const power = ph.length ? Math.max(...ph.map((p) => p.power)) : c.power;
  const props = t.origin === 'world' ? t.pending : t.props;
  let hpMul = 1;
  for (const [p, k] of Object.entries(s.hp.per)) hpMul += (props[p] ?? 0) * k;
  hpMul = Math.max(s.hp.minMul, hpMul);
  let dmgMul = 1;
  for (const [p, k] of Object.entries(w.harm.per)) dmgMul += Math.max(0, props[p] ?? 0) * k;
  const speed = Math.min(s.speed.max, Math.max(s.speed.min, s.speed.base + (props.weight ?? 0) * s.speed.perWeight));
  const matName = book.world.materials.get(t.material!)?.name ?? t.material!;
  return {
    name: s.names[t.material!] ?? s.unnamed.replace('{material}', matName),
    material: t.material!,
    tags: thingTags(t, w),
    applies: hitTarget(c, book, w).applies,
    hp: Math.max(1, Math.round(power * s.hp.perPower * hpMul)),
    damage: round(power * s.damage.perPower * dmgMul),
    speed: round(speed),
    reach: s.reach,
    windup: s.windup,
    cooldown: s.cooldown,
    sight: s.sight,
    follow: s.follow,
    leash: s.leash,
    lasts: lifetime(c, book, w),
    why: [`сила призыва ${round(power)}`, `${matName}: здоровье ×${round(hpMul)}, удар ×${round(dmgMul)}`],
  };
}
