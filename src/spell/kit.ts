// Новая магия для мира: всё, что нужно головоломкам, бою и песочнице, в одном месте (этап М9).
//
// Связывает ядро (castSpell), перевод в мир (impactFromSpell, toSceneCast), реакции по меткам и оружие.
// Так проверка пешком (tools/walk.ts), тесты и песочница считают одно и то же одинаково.
// Без Node API: данные даёт вызывающий (load.ts — с диска, browser.ts — по HTTP).

import { castSpell } from './cast.ts';
import type { CastOptions, SpellCast } from './cast.ts';
import { sceneKinds, toSceneCast } from './scene.ts';
import type { MagicVisualRules, SceneCast } from './scene.ts';
import type { BlockBook } from './types.ts';
import type { MasteryRules } from './mastery.ts';
import { impactFromSpell } from './world.ts';
import type { MagicWorldRules, WorldImpact } from './world.ts';
import { createReactions, createWeapons, findReactions, strike } from './weapon.ts';
import type { StrikeResult, TagReaction, Weapon } from './weapon.ts';
import type { PoolRules } from './caster.ts';

export interface MagicKit {
  book: BlockBook;
  world: MagicWorldRules;
  visual: MagicVisualRules;
  mastery: MasteryRules;
  reactions: TagReaction[];
  weapons: Weapon[];
  /** Название метки для текстов (data/tags.json → names). */
  tagName(tag: string): string;
  /** Реакции двух наборов меток. */
  react(a: Iterable<string>, b: Iterable<string>): TagReaction[];
  reactionById(id: string): TagReaction | undefined;
  /** Заклинание целиком: ядро + перевод для сцены и мира. */
  cast(text: string, options?: CastOptions): SceneCast;
  /** Уже посчитанное заклинание (например, castAsMage — с мастерством мага) → для сцены и мира. */
  toScene(c: SpellCast): SceneCast;
  /** След заклинания в мире (головоломки); строка — почему ничего не попало в мир. */
  impact(text: string, options?: CastOptions): WorldImpact | string;
  /**
   * Заклинание врага-мага: результат для сцены, куда целится (side, aim) и что делает (kinds) —
   * всё, что берёт enemySpellFrom из src/world/combat.ts. Строка — почему врагу так колдовать нельзя
   * (странности в заклинании или оно ничего не делает в мире).
   */
  forEnemy(text: string): { result: SceneCast; target: { side: string; aim?: string }; kinds: string[] } | string;
  /** Оружие для мира: удар по меткам цели. */
  weapon(id: string): (Weapon & { hit(tags: string[]): StrikeResult }) | null;
  /** Запас маны мага уровня level (враги-маги — 0). */
  pool(level?: number): PoolRules;
}

export interface KitRaw {
  reactions: any;
  weapons: any;
  tags: any;
}

export function createMagicKit(
  parts: { book: BlockBook; world: MagicWorldRules; visual: MagicVisualRules; mastery: MasteryRules },
  raw: KitRaw,
): MagicKit {
  const names: Record<string, string> = raw.tags.names;
  const known = Object.keys(names);
  const reactions = createReactions(raw.reactions, known);
  const weapons = createWeapons(raw.weapons, known);
  const byId = new Map(reactions.map((r) => [r.id, r]));
  const reactionById = (id: string) => byId.get(id);
  const scene = (c: SpellCast) => toSceneCast(c, parts.book, parts.world, parts.visual, reactionById);
  return {
    ...parts,
    reactions,
    weapons,
    tagName: (t) => names[t] ?? t,
    react: (a, b) => findReactions(a, b, reactions),
    reactionById,
    cast: (text, options) => scene(castSpell(text, parts.book, options)),
    toScene: scene,
    impact(text, options) {
      const c = castSpell(text, parts.book, options);
      return impactFromSpell(c, parts.book, parts.world, reactionById) ?? `заклинание ничего не принесло в мир: ${c.run.oddities[0]?.text ?? 'пусто'}`;
    },
    forEnemy(text) {
      // Без броска на сбой: враг колдует своё, выученное заклинание.
      const sc = scene(castSpell(text, parts.book));
      if (sc.spell.run.oddities.length) return `странность: ${sc.spell.run.oddities[0].text}`;
      if (sc.empty) return 'ничего не делает в мире';
      // Запись — как в combat.json (а не каноническая): по ней враг выбирает заклинание и его подсматривают.
      return { result: { ...sc, chain: text }, target: { side: sc.aim.targetSide, aim: sc.aim.aim }, kinds: sceneKinds(sc) };
    },
    weapon(id) {
      const w = weapons.find((x) => x.id === id);
      return w ? { ...w, hit: (tags: string[]) => strike(w, tags, reactions) } : null;
    },
    pool(level = 0) {
      const p = parts.mastery.mage.pool;
      return { max: p.base + p.perLevel * level, regen: p.regen, regenDelay: p.regenDelay };
    },
  };
}
