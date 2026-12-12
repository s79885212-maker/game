// Мастерство по виду оружия (этап О2, vision §21): все мечи вместе, все луки вместе.
//
// Опыт даёт попадание, и только оно: враг в бою — много, манекен на полигоне — меньше, объект — мало,
// удар по воздуху — ноль. Разные задачи ценнее: попадание по той же цели тем же приёмом, что уже было
// среди последних попаданий этим видом, даёт меньше опыта. Ржавчины нет — опыт только растёт.
// Уровень даёт урон, экономию выносливости и скорость удара. Талант и стиль героя (этапы К1–К2,
// growth.ts → learnBoost) умножают опыт. Числа — data/weapons.json → mastery.
// Без Node API: модуль работает и в браузере.

import type { ArmsBonus } from './weapon.ts';

export type HitTarget = 'enemy' | 'dummy' | 'object' | 'air';

export interface ArmsMasteryRules {
  xp: Record<HitTarget, number>;
  variety: { window: number; repeatMul: number; floor: number };
  /** Опыт для уровня 1, 2, … */
  levels: number[];
  perLevel: { damage: number; stamina: number; time: number };
}

/** Что сохраняется между заходами (localStorage в песочнице): опыт и недавние задачи по видам. */
export interface ArmsMasterySave {
  xp: Record<string, number>;
  recent: Record<string, string[]>;
}

export interface HitRecord {
  target: HitTarget;
  /** Какая цель: вид врага, имя манекена, объект. */
  what: string;
  /** Каким приёмом. */
  move: string;
}

/** Проверка data/weapons.json → mastery. */
export function validateArmsMastery(r: ArmsMasteryRules): string[] {
  const problems: string[] = [];
  for (const t of ['enemy', 'dummy', 'object', 'air'] as const) if (!(r.xp?.[t] >= 0)) problems.push(`mastery.xp.${t} ≥ 0`);
  if (r.xp && r.xp.air !== 0) problems.push('mastery.xp.air должен быть 0: удары по воздуху не учат (vision §21)');
  if (!(r.xp?.enemy > r.xp?.dummy)) problems.push('mastery.xp: враг должен давать больше опыта, чем манекен');
  if (!(r.variety?.window >= 1) || !(r.variety.repeatMul > 0 && r.variety.repeatMul <= 1) || !(r.variety.floor >= 0 && r.variety.floor <= 1)) {
    problems.push('mastery.variety: window ≥ 1, repeatMul и floor от 0 до 1');
  }
  const lv = r.levels ?? [];
  if (!lv.length || lv.some((x, i) => !(x > (lv[i - 1] ?? 0)))) problems.push('mastery.levels: по возрастанию, больше 0');
  const p = r.perLevel;
  if (!(p?.damage >= 0) || !(p.stamina >= 0 && p.stamina * lv.length < 1) || !(p.time >= 0 && p.time * lv.length < 1)) {
    problems.push('mastery.perLevel: damage ≥ 0; stamina и time ≥ 0 и на последнем уровне меньше 1');
  }
  return problems;
}

export function createArmsMastery(rules: ArmsMasteryRules, saved?: Partial<ArmsMasterySave> | null) {
  const xp: Record<string, number> = { ...(saved?.xp ?? {}) };
  const recent: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(saved?.recent ?? {})) recent[k] = [...v];

  const levelOf = (points: number) => rules.levels.filter((x) => points >= x).length;
  const m = {
    rules,
    xp: (kind: string) => xp[kind] ?? 0,
    level: (kind: string) => levelOf(xp[kind] ?? 0),
    /** Сколько опыта до следующего уровня (null — последний). */
    next(kind: string): number | null {
      const need = rules.levels[m.level(kind)];
      return need === undefined ? null : Math.max(0, need - m.xp(kind));
    },
    /** Бонусы уровня: урон ×, выносливость ×, время удара ×. */
    bonus(kind: string): ArmsBonus {
      const l = m.level(kind);
      return { damage: 1 + rules.perLevel.damage * l, stamina: 1 - rules.perLevel.stamina * l, time: 1 - rules.perLevel.time * l };
    },
    /**
     * Удар видом kind: попадания hits (пусто — по воздуху). Возвращает опыт и новый уровень, если вырос.
     * why — короткое объяснение для игрока (почему опыта мало или нет). boost — талант и стиль (К1–К2).
     */
    record(kind: string, hits: HitRecord[], boost?: { mul: number; text: string }): { gained: number; level: number; levelUp: boolean; why: string } {
      const before = m.level(kind);
      const list = (recent[kind] ??= []);
      let gained = 0;
      let repeats = 0;
      for (const h of hits) {
        const key = `${h.target}:${h.what}:${h.move}`;
        const seen = list.filter((x) => x === key).length;
        if (seen) repeats++;
        const mul = Math.max(rules.variety.floor, rules.variety.repeatMul ** seen);
        gained += rules.xp[h.target] * mul;
        list.push(key);
      }
      while (list.length > rules.variety.window) list.shift();
      if (boost) gained *= boost.mul;
      gained = Math.round(gained * 100) / 100;
      xp[kind] = (xp[kind] ?? 0) + gained;
      const level = m.level(kind);
      const why = !hits.length
        ? 'удар по воздуху не учит'
        : hits.every((h) => h.target === 'dummy' || h.target === 'object')
          ? 'полигон учит меньше, чем бой'
          : repeats
            ? 'одно и то же учит меньше — меняйте цели и приёмы'
            : '';
      return { gained, level, levelUp: level > before, why };
    },
    toJSON(): ArmsMasterySave {
      return { xp: { ...xp }, recent: Object.fromEntries(Object.entries(recent).map(([k, v]) => [k, [...v]])) };
    },
  };
  return m;
}

export type ArmsMastery = ReturnType<typeof createArmsMastery>;
