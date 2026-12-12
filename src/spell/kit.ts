// Новая магия для мира: всё, что нужно головоломкам, бою и песочнице, в одном месте (этап М9).
//
// Связывает ядро (castSpell), перевод в мир (impactFromSpell, toSceneCast), реакции по меткам и оружие,
// предметы мага и руки (gear.ts, этап О3), стиль и рост героя (growth.ts, этапы К1–К2).
// Так проверка пешком (tools/walk.ts), тесты и песочница считают одно и то же одинаково.
// Без Node API: данные даёт вызывающий (load.ts — с диска, browser.ts — по HTTP).

import { castSpell } from './cast.ts';
import type { CastOptions, SpellCast } from './cast.ts';
import { sceneKinds, toSceneCast } from './scene.ts';
import type { MagicVisualRules, SceneCast } from './scene.ts';
import type { BlockBook } from './types.ts';
import type { MasteryRules } from './mastery.ts';
import { impactFromSpell, propTags } from './world.ts';
import type { MagicWorldRules, WorldImpact } from './world.ts';
import { createKinds, createReactions, createWeapons, findReactions, strike, useMove } from './weapon.ts';
import type { ArmsBonus, MoveUse, StrikeResult, TagReaction, Weapon, WeaponKind } from './weapon.ts';
import { validateArmsMastery } from './weapon-mastery.ts';
import type { ArmsMasteryRules } from './weapon-mastery.ts';
import type { PoolRules } from './caster.ts';
import { createItemRules, gearFor } from './gear.ts';
import type { Gear, ItemRules } from './gear.ts';
import { createGrowthRules } from './growth.ts';
import type { GrowthRules } from './growth.ts';

export interface MagicKit {
  book: BlockBook;
  world: MagicWorldRules;
  visual: MagicVisualRules;
  mastery: MasteryRules;
  reactions: TagReaction[];
  weapons: Weapon[];
  /** Виды оружия и их приёмы (weapons.json → kinds). */
  kinds: WeaponKind[];
  /** Правила мастерства оружия (weapons.json → mastery) — для createArmsMastery. */
  armsMastery: ArmsMasteryRules;
  /** Предметы мага (data/magic/items.json, этап О3). */
  items: ItemRules;
  /** Стиль, тело, общий уровень (data/growth.json, этапы К1–К2). */
  growth: GrowthRules;
  /**
   * Что действует при оружии weaponId (null — руки пусты) и надетых предметах: занятые руки, предметы,
   * мана предметов. Результат — в CastOptions.gear и в запас маны (pool).
   */
  gear(weaponId: string | null, items: string[]): Gear;
  /** Метки по свойствам ступенями (броня — warrior.json → armor → props). */
  propTags(props: Record<string, number>): string[];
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
  weapon(id: string): KitWeapon | null;
  /** Запас маны мага уровня level (враги-маги — 0); extra — мана предметов (Gear.mana). */
  pool(level?: number, extra?: number): PoolRules;
}

/** Оружие для мира: обычный удар hit, вид оружия, приём по номеру или id с бонусом мастерства. */
export type KitWeapon = Weapon & {
  hit(tags: string[]): StrikeResult;
  kindDef: WeaponKind;
  /** Как выглядит в песочнице (вид оружия → model). */
  model: string;
  move(which: number | string, bonus?: ArmsBonus): MoveUse | null;
};

export interface KitRaw {
  reactions: any;
  weapons: any;
  tags: any;
  /** id состояний combat.json → states — проверить state у приёмов. */
  states?: string[];
  /** data/magic/items.json. */
  items: any;
  /** data/growth.json. */
  growth: any;
}

export function createMagicKit(
  parts: { book: BlockBook; world: MagicWorldRules; visual: MagicVisualRules; mastery: MasteryRules },
  raw: KitRaw,
): MagicKit {
  const names: Record<string, string> = raw.tags.names;
  const known = Object.keys(names);
  const reactions = createReactions(raw.reactions, known);
  const weapons = createWeapons(raw.weapons, known);
  const kinds = createKinds(raw.weapons, raw.states);
  const armsMastery: ArmsMasteryRules = raw.weapons.mastery;
  const armsProblems = validateArmsMastery(armsMastery);
  if (armsProblems.length) throw new Error(`Ошибки в data/weapons.json → mastery:\n- ${armsProblems.join('\n- ')}`);
  const items = createItemRules(raw.items, Object.keys(parts.book.world.aspects), weapons);
  const growth = createGrowthRules(raw.growth, kinds.map((k) => k.id));
  const byId = new Map(reactions.map((r) => [r.id, r]));
  const reactionById = (id: string) => byId.get(id);
  const scene = (c: SpellCast) => toSceneCast(c, parts.book, parts.world, parts.visual, reactionById);
  return {
    ...parts,
    reactions,
    weapons,
    kinds,
    armsMastery,
    items,
    growth,
    gear(weaponId, list) {
      const w = weaponId ? weapons.find((x) => x.id === weaponId) : undefined;
      const k = w ? kinds.find((x) => x.id === w.kind) : undefined;
      return gearFor(items, w && k ? { name: w.name, hands: k.hands, focus: w.focus } : null, list);
    },
    propTags: (props) => propTags(props, parts.world),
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
      if (!w) return null;
      const kindDef = kinds.find((k) => k.id === w.kind)!;
      return {
        ...w,
        kindDef,
        model: kindDef.model,
        hit: (tags: string[]) => strike(w, tags, reactions),
        move(which, bonus) {
          const m = typeof which === 'number' ? kindDef.moves[which] : kindDef.moves.find((x) => x.id === which);
          return m ? useMove(w, m, reactions, bonus) : null;
        },
      };
    },
    pool(level = 0, extra = 0) {
      const p = parts.mastery.mage.pool;
      return { max: p.base + p.perLevel * level + extra, regen: p.regen, regenDelay: p.regenDelay };
    },
  };
}
