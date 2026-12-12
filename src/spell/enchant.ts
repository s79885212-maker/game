// Зачарование оружия (направление «На оружие», этап О3, vision §21): заклинание ложится на клинок.
// Метки вещества (горячее, заряженное, ледяное) реагируют с целью при каждом ударе, состояния вещества
// (ожог, замедление) ложатся на цель, удар сильнее на сила × damagePerPower — слабее, чем само заклинание.
// Держится lifetime × durationMul с. Числа — data/magic/world.json → enchant. Без Node API.

import type { SpellCast } from './cast.ts';
import type { BlockBook } from './types.ts';
import { hitTarget, lifetime, thingTags } from './world.ts';
import type { MagicWorldRules } from './world.ts';
import { findReactions } from './weapon.ts';
import type { MoveUse, TagReaction } from './weapon.ts';

export interface Enchant {
  /** Что легло на клинок — для подписи («Огонь»). */
  name: string;
  /** Метки клинка от вещества: реагируют с целью. */
  tags: string[];
  /** Состояния, которые удар ставит цели (combat.json → states). */
  applies: string[];
  /** Прибавка к урону удара. */
  bonus: number;
  /** Сколько секунд держится. */
  seconds: number;
}

/** Зачарование из заклинания с направлением «На оружие» или null. */
export function enchantFromSpell(c: SpellCast, book: BlockBook, w: MagicWorldRules): Enchant | null {
  const things = c.run.things.filter((t) => t.aim === 'weapon' && t.material !== 'nothing');
  if (c.fizzled || c.power <= 0 || !things.length) return null;
  const tags = new Set<string>();
  for (const t of things) thingTags(t, w).forEach((x) => tags.add(x));
  const main = things[things.length - 1];
  return {
    name: book.world.materials.get(main.material!)?.name ?? main.material ?? '',
    tags: [...tags],
    applies: hitTarget(c, book, w).applies,
    bonus: Math.round(c.power * w.enchant.damagePerPower * 10) / 10,
    seconds: Math.round(lifetime(c, book, w) * w.enchant.durationMul * 10) / 10,
  };
}

/** Приём оружия с зачарованием: метки зачарования реагируют с целью, урон и состояния добавляются. */
export function enchantMove(use: MoveUse, e: Enchant, reactions: TagReaction[]): MoveUse {
  return {
    ...use,
    damage: Math.round((use.damage + e.bonus) * 10) / 10,
    hit(tags) {
      const r = use.hit(tags);
      const known = new Set(r.reactions.map((x) => x.id));
      const extra = findReactions(e.tags, tags, reactions).filter((x) => !known.has(x.id));
      const bonus = extra.reduce((s, x) => s + x.powerBonus, 0);
      return {
        damage: Math.round((r.damage + e.bonus + bonus) * 10) / 10,
        tags: [...new Set([...r.tags, ...e.tags])],
        reactions: [...r.reactions, ...extra],
        adds: [...new Set([...r.adds, ...extra.flatMap((x) => x.adds), ...e.applies])],
        parts: [...r.parts, `зачарование «${e.name}» +${e.bonus}`, ...extra.map((x) => `${x.name} +${x.powerBonus}`)],
      };
    },
  };
}
