// Новая магия в мире долины (этап М6, vision §4, §10): заклинание после выполнения — вещи со свойствами;
// здесь они становятся тем, что понимает мир (src/world/effects.ts, combat.ts):
//   • метки вещи (горячее, мокрое, тяжёлое…) — реагируют с метками места по data/reactions.json;
//   • что вещество само ставит на место (ледяная стена — лёд и на сухом, каменная — груда камней);
//   • форма следа, урон цели от свойств вещества (камень бьёт сильнее воды), состояния цели (ожог, путы);
//   • сколько живёт созданное — пока держится энергия, потом тает.
// Все числа — data/magic/world.json. Модуль без Node API; мир сюда не тянется — только его простые типы.

import type { SpellCast } from './cast.ts';
import type { BlockBook, Props, Thing } from './types.ts';
import { checkSummonRules } from './summon.ts';
import type { SummonRules } from './summon.ts';

export interface PropRule {
  prop: string;
  min?: number;
  max?: number;
}

export interface MagicWorldRules {
  tags: {
    props: (PropRule & { tag: string })[];
    states: Record<string, string[]>;
    motion: Record<string, string[]>;
    materials: Record<string, string[]>;
  };
  places: { list: { material: string; shape?: string; reaction: string }[] };
  geometry: { shapes: Record<string, string>; self: string; thrown: string; none: string };
  harm: { motions: string[]; per: Record<string, number>; states: Record<string, number> };
  applies: { list: (Partial<PropRule> & { material?: string; motion?: string; thingState?: string; state: string })[] };
  lifetime: { base: number; manaExp: number };
  /** Подчинение: какое состояние и до какого здоровья цели. */
  charm: { state: string; hpPerPower: number };
  /** Остановка времени: состояние, секунды от силы, радиус вокруг мага. */
  timeStop: { state: string; secondsPerPower: number; maxSeconds: number; radius: number };
  /** Двойник-иллюзия: подпись, здоровье, скорость, доля времени жизни. */
  illusion: { name: string; hp: number; speed: number; lifeMul: number };
  /** Антимагия: какие состояния магические, защита на себя. */
  dispel: { states: string[]; ward: string; wardSeconds: number };
  /** Временное воскрешение павшего. */
  raise: { radius: number; memory: number; hpShare: number; touchDamage: number; secondsPerPower: number; maxSeconds: number };
  /** Зачарование оружия (src/spell/enchant.ts). */
  enchant: { damagePerPower: number; durationMul: number };
  /** Призванное существо (src/spell/summon.ts). */
  summon: SummonRules;
}

/** Реакция мира — как в src/world/effects.ts (WorldReaction): тип повторён, чтобы ядро не зависело от мира. */
export interface Reaction {
  id: string;
  name: string;
  fx?: string;
}

/** След заклинания в мире — совместим с SpellImpact из src/world/effects.ts. */
export interface WorldImpact {
  tags: string[];
  reactions: Reaction[];
  geometry: string;
  /** Урон объектам с прочностью; 0 — ничего не бьёт. */
  power: number;
  /** Сколько секунд живёт то, что вещество само поставило на место. */
  lasts: number;
}

/** Что заклинание делает с целью, в которую попало (бой). */
export interface TargetHit {
  damage: number;
  /** Состояния из combat.json → states. */
  applies: string[];
  /** Почему столько урона — для журнала. */
  why: string[];
}

const fits = (r: Partial<PropRule>, props: Props) =>
  r.prop === undefined || ((r.min === undefined || (props[r.prop] ?? 0) >= r.min) && (r.max === undefined || (props[r.prop] ?? 0) <= r.max));

/** Проверяет world.json против книги блоков, известных меток, реакций и состояний боя. */
export function createMagicWorldRules(raw: any, book: BlockBook, known: { tags: Iterable<string>; reactions: Iterable<string>; combatStates: Iterable<string> }): MagicWorldRules {
  const problems: string[] = [];
  const tags = new Set(known.tags);
  const reactions = new Set(known.reactions);
  const cstates = new Set(known.combatStates);
  const props = book.world.props;
  const mats = book.world.materials;
  const tag = (t: string, where: string) => tags.has(t) || problems.push(`${where}: метки «${t}» нет в tags.json`);
  const prop = (p: string | undefined, where: string) => p === undefined || p in props || problems.push(`${where}: нет свойства «${p}»`);
  const mat = (m: string | undefined, where: string) => m === undefined || mats.has(m) || problems.push(`${where}: нет вещества «${m}»`);
  for (const r of raw?.tags?.props ?? []) {
    prop(r.prop, 'tags.props');
    tag(r.tag, 'tags.props');
  }
  for (const [s, ts] of Object.entries<string[]>(raw?.tags?.states ?? {})) {
    if (!(s in book.world.states)) problems.push(`tags.states: нет состояния вещи «${s}»`);
    ts.forEach((t) => tag(t, `tags.states.${s}`));
  }
  for (const [m, ts] of Object.entries<string[]>(raw?.tags?.motion ?? {})) ts.forEach((t) => tag(t, `tags.motion.${m}`));
  for (const [m, ts] of Object.entries<string[]>(raw?.tags?.materials ?? {})) {
    mat(m, 'tags.materials');
    ts.forEach((t) => tag(t, `tags.materials.${m}`));
  }
  for (const p of raw?.places?.list ?? []) {
    mat(p.material, 'places');
    if (!reactions.has(p.reaction)) problems.push(`places: реакции «${p.reaction}» нет в reactions.json`);
  }
  for (const a of raw?.applies?.list ?? []) {
    prop(a.prop, 'applies');
    mat(a.material, 'applies');
    if (!cstates.has(a.state)) problems.push(`applies: состояния «${a.state}» нет в combat.json → states`);
  }
  if (!Array.isArray(raw?.harm?.motions)) problems.push('harm.motions: список движений, которые бьют');
  for (const k of ['self', 'thrown', 'none']) if (typeof raw?.geometry?.[k] !== 'string') problems.push(`geometry.${k}: нужна форма следа`);
  if (!(raw?.lifetime?.base > 0)) problems.push('lifetime.base: > 0');
  if (!(raw?.lifetime?.manaExp > 0 && raw?.lifetime?.manaExp <= 1)) problems.push('lifetime.manaExp: от 0 до 1');
  problems.push(...checkSummonRules(raw?.summon, book));
  if (!cstates.has(raw?.charm?.state)) problems.push('charm.state: состояние из combat.json → states');
  if (!(raw?.charm?.hpPerPower > 0)) problems.push('charm.hpPerPower: > 0');
  if (!cstates.has(raw?.timeStop?.state)) problems.push('timeStop.state: состояние из combat.json → states');
  for (const k of ['secondsPerPower', 'maxSeconds', 'radius']) if (!(raw?.timeStop?.[k] > 0)) problems.push(`timeStop.${k}: > 0`);
  for (const k of ['hp', 'speed', 'lifeMul']) if (!(raw?.illusion?.[k] > 0)) problems.push(`illusion.${k}: > 0`);
  for (const s of [...(raw?.dispel?.states ?? []), raw?.dispel?.ward]) if (!cstates.has(s)) problems.push(`dispel: состояния «${s}» нет в combat.json → states`);
  if (!(raw?.dispel?.wardSeconds > 0)) problems.push('dispel.wardSeconds: > 0');
  for (const k of ['radius', 'memory', 'hpShare', 'touchDamage', 'secondsPerPower', 'maxSeconds']) if (!(raw?.raise?.[k] > 0)) problems.push(`raise.${k}: > 0`);
  for (const k of ['damagePerPower', 'durationMul']) if (!(raw?.enchant?.[k] > 0)) problems.push(`enchant.${k}: > 0`);
  if (problems.length) throw new Error(`Ошибки в data/magic/world.json:\n- ${problems.join('\n- ')}`);
  return raw as MagicWorldRules;
}

/**
 * Подчинение (явление «Подчинить»): какое состояние ставит и до какого здоровья цель не сопротивляется —
 * сила явления × charm.hpPerPower. null — в заклинании нет подчинения.
 */
export function charmFromSpell(c: SpellCast, w: MagicWorldRules): { state: string; maxHp: number } | null {
  if (c.fizzled || !c.run.things.some((t) => t.states.includes('charming'))) return null;
  const ps = c.phenomena.filter((p) => p.id === 'CHARM');
  const power = ps.length ? Math.max(...ps.map((p) => p.power)) : c.power;
  return { state: w.charm.state, maxHp: Math.round(power * w.charm.hpPerPower) };
}

/**
 * Остановка времени (явление «Остановить»): состояние, на сколько секунд (сила × secondsPerPower, не больше
 * maxSeconds) и радиус: на себя — все вокруг мага, иначе 0 — только цель. null — в заклинании нет остановки.
 */
export function timeStopFromSpell(c: SpellCast, w: MagicWorldRules): { state: string; seconds: number; radius: number } | null {
  const things = c.run.things.filter((t) => t.states.includes('stopping'));
  if (c.fizzled || !things.length) return null;
  const ps = c.phenomena.filter((p) => p.id === 'STOP');
  const power = ps.length ? Math.max(...ps.map((p) => p.power)) : c.power;
  const seconds = Math.round(Math.min(w.timeStop.maxSeconds, power * w.timeStop.secondsPerPower) * 10) / 10;
  return { state: w.timeStop.state, seconds, radius: things.some((t) => t.aim === 'self') ? w.timeStop.radius : 0 };
}

/** Сила явления id (самое сильное из таких) или сила всего заклинания. */
const powerOf = (c: SpellCast, id: string) => {
  const ps = c.phenomena.filter((p) => p.id === id);
  return ps.length ? Math.max(...ps.map((p) => p.power)) : c.power;
};

/**
 * Антимагия (явление «Развеять»): какие состояния снять; self — на себя (снять с мага и поставить ward).
 * null — в заклинании нет «Развеять».
 */
export function dispelFromSpell(c: SpellCast, w: MagicWorldRules): { states: string[]; self: boolean; ward: string; wardSeconds: number } | null {
  const things = c.run.things.filter((t) => t.states.includes('dispelling'));
  if (c.fizzled || !things.length) return null;
  return { states: w.dispel.states, self: things.some((t) => t.aim === 'self'), ward: w.dispel.ward, wardSeconds: w.dispel.wardSeconds };
}

/**
 * Временное воскрешение (явление «Воскресить»): на сколько секунд встаёт павший (сила × secondsPerPower, не больше
 * maxSeconds), как далеко от точки попадания искать и как давно он мог пасть. null — нет «Воскресить».
 */
export function raiseFromSpell(c: SpellCast, w: MagicWorldRules): { seconds: number; radius: number; memory: number; hpShare: number; touchDamage: number } | null {
  if (c.fizzled || !c.run.things.some((t) => t.states.includes('raising'))) return null;
  const r = w.raise;
  const seconds = Math.round(Math.min(r.maxSeconds, powerOf(c, 'RAISE') * r.secondsPerPower) * 10) / 10;
  return { seconds, radius: r.radius, memory: r.memory, hpShare: r.hpShare, touchDamage: r.touchDamage };
}

/**
 * Метки по одним свойствам (world.json → tags.props): так реагирует то, что не создано магией, но описано
 * свойствами, — например, броня (warrior.json → armor → props, этап О3): металл проводит ток и греется.
 */
export function propTags(props: Props, w: MagicWorldRules): string[] {
  return w.tags.props.filter((r) => fits(r, props)).map((r) => r.tag);
}

/** Метки одной вещи: свойства (у вещи мира — только сдвиги), состояния, движение, вещество. */
export function thingTags(t: Thing, w: MagicWorldRules): string[] {
  const props = t.origin === 'world' ? t.pending : t.props;
  const out = new Set<string>();
  for (const r of w.tags.props) if (fits(r, props)) out.add(r.tag);
  for (const s of t.states) for (const x of w.tags.states[s] ?? []) out.add(x);
  if (t.motion) for (const x of w.tags.motion[t.motion] ?? []) out.add(x);
  if (t.material) for (const x of w.tags.materials[t.material] ?? []) out.add(x);
  return [...out];
}

/** Вещи, которые дошли до места: созданное (кроме «ничего») и то, что взято из мира. */
const landed = (c: SpellCast) => c.run.things.filter((t) => t.material !== 'nothing');

/** Сила явления движения (бросить, притянуть) — ею бьёт вещь; нет движения — 0. */
function motionPower(c: SpellCast, book: BlockBook, w: MagicWorldRules): number {
  const ps = c.phenomena.filter((p) => {
    const b = book.byId.get(p.id);
    return b?.stage === 'phenomenon' && !!b.effect.motion && w.harm.motions.includes(b.effect.motion);
  });
  return ps.length ? Math.max(...ps.map((p) => p.power)) : 0;
}

/** Длительность (усилитель «Долго») — самый длинный из явлений. */
const durationMul = (c: SpellCast) => (c.phenomena.length ? Math.max(...c.phenomena.map((p) => p.duration)) : 1);

/** Сколько секунд живёт созданное. */
export function lifetime(c: SpellCast, book: BlockBook, w: MagicWorldRules): number {
  const mana = c.run.spell.mana || book.rules.mana.default;
  return Math.round(w.lifetime.base * Math.pow(mana / book.rules.mana.default, w.lifetime.manaExp) * durationMul(c) * 10) / 10;
}

/** Урон и состояния цели от вещи, которая в неё попала. */
export function hitTarget(c: SpellCast, book: BlockBook, w: MagicWorldRules): TargetHit {
  const why: string[] = [];
  const things = landed(c);
  const base = motionPower(c, book, w);
  let damage = 0;
  if (base > 0) {
    // Бьёт самая тяжёлая из летящих вещей.
    let best = 0;
    for (const t of things.filter((x) => x.motion && w.harm.motions.includes(x.motion))) {
      let mul = 1;
      for (const [p, k] of Object.entries(w.harm.per)) mul += Math.max(0, t.props[p] ?? 0) * k;
      let bonus = 0;
      for (const s of t.states) bonus += w.harm.states[s] ?? 0;
      const d = base * mul * (1 + bonus);
      if (d > best) {
        best = d;
        why.length = 0;
        why.push(`сила броска ${base}`, `свойства ×${Math.round(mul * 100) / 100}`);
        if (bonus) why.push(`${t.states.join(', ')} ×${1 + bonus}`);
      }
    }
    damage = Math.round(best * 10) / 10;
  }
  const applies = new Set<string>();
  for (const t of things) {
    const props = t.origin === 'world' ? t.pending : t.props;
    for (const a of w.applies.list) {
      if (a.prop !== undefined && !fits(a, props)) continue;
      if (a.material !== undefined && a.material !== t.material) continue;
      if (a.motion !== undefined && a.motion !== t.motion) continue;
      if (a.thingState !== undefined && !t.states.includes(a.thingState)) continue;
      applies.add(a.state);
    }
  }
  return { damage, applies: [...applies], why };
}

/**
 * След заклинания в мире. null — заклинание ничего не принесло в мир (не хватило маны, пусто).
 * reactionById — реакции мира по id (data/reactions.json): их даёт вызывающий.
 */
export function impactFromSpell(c: SpellCast, book: BlockBook, w: MagicWorldRules, reactionById: (id: string) => Reaction | undefined): WorldImpact | null {
  const things = landed(c);
  if (c.fizzled || !things.length || c.power <= 0) return null;
  const tags = new Set<string>();
  for (const t of things) thingTags(t, w).forEach((x) => tags.add(x));
  const reactions = new Map<string, Reaction>();
  for (const t of things) {
    for (const p of w.places.list) {
      if (p.material !== t.material || (p.shape && p.shape !== t.shape)) continue;
      const r = reactionById(p.reaction);
      if (r) reactions.set(r.id, r);
    }
  }
  const main = things[things.length - 1];
  const geometry =
    main.aim === 'self'
      ? w.geometry.self
      : (main.shape && w.geometry.shapes[main.shape]) || (main.motion === 'thrown' ? w.geometry.thrown : w.geometry.none);
  return { tags: [...tags], reactions: [...reactions.values()], geometry, power: hitTarget(c, book, w).damage, lasts: lifetime(c, book, w) };
}
