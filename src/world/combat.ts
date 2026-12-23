// Бой в долине: герой + враги + магия мира. Без движка — песочница и тесты вызывают update каждый
// кадр (или шаг) и показывают события.
//
// Здесь сходится то, что касается обоих: враг ударил или заколдовал героя — урон с учётом реакций
// заклинания с метками героя и его брони (как у манекенов; металл проводит ток и греется), состояния и толчки; место горит — жжёт и героя, и
// врагов; герой погиб — враги успокаиваются, герой возрождается у последней значимой точки.
// Заклинания героя по врагам считает песочница — тем же кодом, что по манекенам.
//
// Числа — data/combat.json, смысл состояний — combat.json → states, урон от места — effects.json → harm.

import type { Area } from './area.ts';
import type { Walker } from './walk.ts';
import { createEnemies } from './enemies.ts';
import type { AiParams, Camp, EnemyEvent, EnemyKind, EnemySpell, EnemyTools, HeroView } from './enemies.ts';
import { createHero } from './hero.ts';
import type { HeroEvent, HeroParams } from './hero.ts';
import type { StateDefs } from './status.ts';
import type { Defense, DefenseOutcome, Guard } from './defense.ts';

export interface CombatData {
  hero: HeroParams;
  states: StateDefs;
  ai: AiParams;
  enemies: EnemyKind[];
  camps: Camp[];
}

/** Реакция двух наборов меток (ядро магии: findReactions). */
export type ReactFn = (a: string[], b: string[]) => { id: string; name: string; powerBonus: number; adds: string[] }[];

export interface CombatTools extends EnemyTools {
  react: ReactFn;
  /**
   * Защита героя (этап О1, src/world/defense.ts): рывок, блок, парирование, броня. Нет — удары проходят как есть.
   * guard — чем сейчас держат блок (оружие в руке).
   */
  defense?: Defense;
  guard?: () => Guard | null;
  /**
   * Мирные существа (src/world/fauna.ts): добыча для охоты волков. prey — живые и туши, night — доля ночи,
   * bite — волк укусил существо (урон считает fauna.hurt). Нет — волки не охотятся.
   */
  wild?: {
    prey(now: number): NonNullable<HeroView['prey']>;
    night(): number;
    bite(prey: string, damage: number, fromX: number, fromZ: number, now: number): void;
  };
}

/** Герой получил удар — для картинки и журнала. */
export interface HeroHit {
  type: 'heroHit';
  amount: number;
  from: string;
  reactions: string[];
  states: string[];
  /** Толчок: на сколько метров и откуда. */
  push: number;
  fromX: number;
  fromZ: number;
  /** Что сделала защита: увернулся, заблокировал, парировал, защиту пробили (или просто попали). */
  defense: DefenseOutcome;
  /** Сколько выносливости ушло на защиту. */
  stamina: number;
  /** Что снизило урон — для подсказки. */
  parts: string[];
}

export type CombatEvent = EnemyEvent | HeroEvent | HeroHit;

/**
 * Заклинание врага из результата каста ядра. target — руна цели (side, aim), kinds — виды действий
 * (harm/support/control). Только цели «Враг», «Вперёд» и «На себя» — остальные проверяет validateCombat.
 */
export function enemySpellFrom(
  result: { chain: string; cost: number; form?: string | null; cooldown?: number; castTime: number; powerPerTarget: number; tags: string[]; applies: { state?: string; push?: number }[]; reactions: { adds: string[] }[] },
  target: { side: string; aim?: string },
  kinds: string[],
): EnemySpell {
  return {
    chain: result.chain,
    result,
    castTime: result.castTime,
    power: result.powerPerTarget,
    tags: result.tags,
    states: [...result.applies.flatMap((a) => (a.state ? [a.state] : [])), ...result.reactions.flatMap((r) => r.adds)],
    push: result.applies.reduce((s, a) => s + (a.push ?? 0), 0),
    aim: target.side === 'self' ? 'self' : target.aim === 'forward' ? 'forward' : 'enemy',
    support: kinds.length > 0 && kinds.every((k) => k === 'support'),
  };
}

export function createCombat(area: Area, data: CombatData, walker: Walker, tools: CombatTools) {
  const enemies = createEnemies(area, data.enemies, data.camps, data.ai, data.states, walker, tools);
  const hero = createHero(area, data.hero, data.states);
  const view = { x: 0, z: 0, alive: true, hidden: 1 };

  /** Куда смотрит герой (для блока спереди): ставит движок вместе с позицией. */
  const facing = { x: 0, z: -1 };

  function hitHero(events: CombatEvent[], e: EnemyEvent & { type: 'attack' | 'cast' }, now: number) {
    let amount: number;
    let reactions: string[] = [];
    let states: string[] = [];
    let push = 0;
    /** Что добавила броня (этап О3): реакции заклинания с её метками — для подсказки. */
    const armorParts: string[] = [];
    const support = e.type === 'cast' && e.spell.support;
    if (e.type === 'attack') amount = e.damage;
    else {
      // Заклинание реагирует с метками героя, его состояниями и бронёй — как заклинание героя с манекеном.
      const body = [...hero.tags, ...hero.states.keys()];
      const armorTags = tools.defense?.armorTags() ?? [];
      const found = tools.react(e.spell.tags, [...body, ...armorTags]);
      if (armorTags.length) {
        const own = new Set(tools.react(e.spell.tags, body).map((r) => r.id));
        for (const r of found) if (!own.has(r.id)) armorParts.push(`${tools.defense!.armor.name}: ${r.name} +${r.powerBonus}`);
      }
      amount = e.spell.power + found.reduce((s, r) => s + r.powerBonus, 0);
      reactions = found.map((r) => r.name);
      states = [...e.spell.states, ...found.flatMap((r) => r.adds)];
      push = e.spell.push;
      if (e.spell.support) amount = 0;
      // Антимагия (status.spells): чужое заклинание слабее или совсем не берёт — ни урона, ни состояний.
      amount *= hero.status.spells;
      if (hero.status.spells <= 0) {
        states = [];
        reactions = [];
        push = 0;
        armorParts.length = 0;
      }
    }
    // Защита: рывок — мимо; парирование, блок спереди и броня — меньше урона (src/world/defense.ts).
    let outcome: DefenseOutcome = 'hit';
    let stamina = 0;
    let parts: string[] = [];
    const d = tools.defense;
    if (d && !support) {
      const physical = e.type === 'attack' || d.isPhysical(e.spell.tags);
      const r = d.resolveHit({ amount, physical, melee: e.type === 'attack', fromX: e.enemy.x, fromZ: e.enemy.z }, view.x, view.z, facing.x, facing.z, tools.guard?.() ?? null, now);
      outcome = r.outcome;
      stamina = r.stamina;
      parts = r.outcome === 'dodged' ? r.parts : [...armorParts, ...r.parts];
      amount = r.amount;
      if (outcome === 'dodged') {
        // Увернулся — ни урона, ни состояний, ни толчка.
        states = [];
        reactions = [];
        push = 0;
      }
      if (r.heroState) states.push(r.heroState);
      if (r.attackerState) enemies.addState(e.enemy, r.attackerState, now);
    } else parts = armorParts;
    const taken = hero.hurt(amount, now);
    for (const s of states) hero.addState(s, now);
    events.push({ type: 'heroHit', amount: taken, from: e.enemy.type.name, reactions, states, push, fromX: e.enemy.x, fromZ: e.enemy.z, defense: outcome, stamina, parts });
  }

  /** Враг попал во врага: урон (с учётом щита цели), состояния заклинания, цель просыпается. */
  function hitEnemy(e: EnemyEvent & { type: 'attack' | 'cast' }, now: number) {
    const v = e.victim!;
    if (v.mode === 'dead') return;
    let amount = e.type === 'attack' ? e.damage : e.spell.support ? 0 : e.spell.power;
    if (e.type === 'cast') {
      const found = tools.react(e.spell.tags, [...v.tags, ...v.states.keys()]);
      amount = (amount + found.reduce((s, r) => s + r.powerBonus, 0)) * v.status.spells;
      if (v.status.spells > 0) for (const s of [...e.spell.states, ...found.flatMap((r) => r.adds)]) enemies.addState(v, s, now);
    }
    v.hp -= amount * v.status.damage;
    if (!v.status.turned) enemies.provoke(v);
  }

  return {
    hero,
    enemies,
    data,

    /**
     * Шаг боя. (x, z) — где сейчас герой (координаты области), (faceX, faceZ) — куда он смотрит (для блока).
     * Возвращает события по порядку.
     * dt дробится на шаги не длиннее 0,1 с, чтобы враги не перепрыгивали препятствия.
     */
    update(now: number, dt: number, x: number, z: number, faceX = facing.x, faceZ = facing.z, decoys?: readonly { id: string; x: number; z: number }[]): CombatEvent[] {
      facing.x = faceX;
      facing.z = faceZ;
      (view as HeroView).decoys = decoys;
      const events: CombatEvent[] = [];
      const steps = Math.max(1, Math.ceil(dt / 0.1));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const t = now - dt + h * (i + 1);
        const wasAlive = hero.alive;
        events.push(...hero.update(t, h, x, z, tools.harmAt));
        view.x = x;
        view.z = z;
        view.alive = hero.alive;
        view.hidden = hero.status.hidden;
        if (tools.wild) {
          (view as HeroView).prey = tools.wild.prey(t);
          (view as HeroView).night = tools.wild.night();
        }
        for (const e of enemies.update(t, h, view)) {
          events.push(e);
          if (e.type === 'bite' && e.hit) tools.wild?.bite(e.prey, e.damage, e.enemy.x, e.enemy.z, t);
          const atHero = e.type === 'attack' || (e.type === 'cast' && e.spell.aim !== 'self');
          // Враг ударил врага (подчинённый — своих или свои — подчинённого): урон и состояния сразу здесь.
          if (atHero && e.hit && e.victim) hitEnemy(e as EnemyEvent & { type: 'attack' | 'cast' }, t);
          // Удар по существу-приманке (e.decoy) показывает и считает вызывающий — у него союзники.
          else if (atHero && e.hit && !e.decoy) hitHero(events, e as EnemyEvent & { type: 'attack' | 'cast' }, t);
        }
        // Герой погиб (от огня под ногами или от удара) — враги успокаиваются и идут домой.
        if (wasAlive && !hero.alive) enemies.calmDown();
      }
      return events;
    },

    /** Возродить героя (после экрана смерти). Возвращает точку области, куда его поставить. */
    respawn() {
      tools.defense?.reset();
      return hero.respawn();
    },

    reset() {
      tools.defense?.reset();
      hero.reset();
      enemies.reset();
    },
  };
}

export type Combat = ReturnType<typeof createCombat>;

/** Проверка data/combat.json: ссылки на точки, виды, метки; числа в разумных пределах. */
export function validateCombat(data: CombatData, area: Area, knownTags: Set<string>): string[] {
  const problems: string[] = [];
  const pos = (x: unknown) => typeof x === 'number' && x > 0;
  if (!pos(data.hero?.hp)) problems.push('hero.hp должен быть > 0');
  for (const t of data.hero?.tags ?? []) if (!knownTags.has(t)) problems.push(`hero: неизвестная метка ${t}`);
  for (const k of data.hero?.respawn?.kinds ?? []) {
    if (!area.points.some((p) => p.kind === k)) problems.push(`hero.respawn.kinds: нет точек вида ${k}`);
  }
  for (const [tag, s] of Object.entries(data.states ?? {})) {
    if (!knownTags.has(tag)) problems.push(`states.${tag}: метки нет в tags.json`);
    if (!pos(s.seconds)) problems.push(`states.${tag}: seconds должен быть > 0`);
    if (s.move !== undefined && !(s.move >= 0)) problems.push(`states.${tag}: move ≥ 0`);
  }
  for (const f of ['after', 'every', 'repath', 'detour', 'slack', 'cells', 'maxCells'] as const) if (!pos(data.ai?.path?.[f])) problems.push(`ai.path.${f} должен быть > 0`);
  const ids = new Set<string>();
  for (const k of data.enemies ?? []) {
    const where = `враг ${k.id}`;
    if (ids.has(k.id)) problems.push(`${where}: id повторяется`);
    ids.add(k.id);
    for (const f of ['hp', 'speed', 'sight', 'leash'] as const) if (!pos(k[f])) problems.push(`${where}: ${f} должен быть > 0`);
    for (const t of [...k.tags, ...(k.habitat ?? [])]) if (!knownTags.has(t)) problems.push(`${where}: неизвестная метка ${t}`);
    if (!k.attack && !k.spells?.length) problems.push(`${where}: нет ни attack, ни spells — ему нечем драться`);
    if (k.attack) for (const f of ['damage', 'reach', 'cooldown'] as const) if (!pos(k.attack[f])) problems.push(`${where}: attack.${f} должен быть > 0`);
    if (!Array.isArray(k.parts) || !k.parts.length) problems.push(`${where}: нет фигур (parts)`);
    if (k.hunt) {
      for (const f of ['range', 'night', 'retry', 'bite', 'sprint', 'leash', 'feed'] as const) if (!pos(k.hunt[f])) problems.push(`${where}: hunt.${f} должен быть > 0`);
      if (!(k.hunt.every?.[0] > 0 && k.hunt.every[1] >= k.hunt.every[0])) problems.push(`${where}: hunt.every — [от > 0, до ≥ от]`);
      if (!k.hunt.prey?.length) problems.push(`${where}: hunt.prey — на кого охотится`);
      if (!k.attack) problems.push(`${where}: охотнику нужен attack (замах и перерыв укуса)`);
    }
  }
  for (const c of data.camps ?? []) {
    const p = area.points.find((x) => x.id === c.point);
    if (!p) problems.push(`лагерь ${c.point}: нет такой точки в area.json`);
    else if (p.kind !== 'enemy') problems.push(`лагерь ${c.point}: точка не вида enemy`);
    for (const u of c.units) if (!ids.has(u.kind)) problems.push(`лагерь ${c.point}: нет вида врага ${u.kind}`);
    if (!pos(c.respawn)) problems.push(`лагерь ${c.point}: respawn должен быть > 0`);
  }
  return problems;
}

/**
 * Проверка заклинаний врагов: каждое кастуется чисто (без побочек) и с целью, которую понимает ИИ.
 * check(chain) — ядро магии: null, если всё хорошо, иначе — что не так.
 */
export function validateEnemySpells(data: CombatData, check: (chain: string) => string | null): string[] {
  const problems: string[] = [];
  for (const k of data.enemies) {
    for (const s of k.spells ?? []) {
      const why = check(s.chain);
      if (why) problems.push(`враг ${k.id}: ${s.chain} — ${why}`);
    }
  }
  return problems;
}
