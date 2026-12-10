// Бой на бумаге: секунды игры → раунды. Своих чисел нет: всё считается из rules.json → pool,
// runes.json → forms → cooldown, combat.json (состояния, враги, герой) и paper.json → roundSeconds.

import type { FormRune, RuneBook } from '../../src/magic/index.ts';
import type { CombatData } from '../../src/world/combat.ts';
import type { EnemyKind } from '../../src/world/enemies.ts';
import type { StateDef } from '../../src/world/status.ts';

/** Энергия за раунд: если в прошлом раунде колдовал — запас рос не весь раунд (пауза regenDelay). */
export function energyPerRound(book: RuneBook, roundSeconds: number): { afterCast: number; rested: number; max: number } {
  const pool = book.rules.pool ?? { max: 100, regen: 0, regenDelay: 0 };
  return {
    afterCast: Math.round(pool.regen * Math.max(0, roundSeconds - pool.regenDelay)),
    rested: Math.round(pool.regen * roundSeconds),
    max: pool.max,
  };
}

/**
 * Сколько раундов подряд форма недоступна после каста. Раунды идут каждые roundSeconds:
 * форма снова готова в первом раунде, который начинается не раньше cooldown.
 */
export function cooldownRounds(form: FormRune, roundSeconds: number): number {
  const cd = form.cooldown ?? 0;
  if (cd <= 0) return 0;
  return Math.max(0, Math.ceil(cd / roundSeconds - 1e-9) - 1);
}

/** Сколько раундов держится состояние (хотя бы один). */
export function stateRounds(def: StateDef, roundSeconds: number): number {
  return Math.max(1, Math.ceil(def.seconds / roundSeconds - 1e-9));
}

/**
 * Что состояние значит на бумаге. Правило перевода одно на все состояния — по полям combat.json:
 * act=false — пропуск хода; move=0 — не уклониться и не дотянуться в ближнем бою; move<1 — не уклониться;
 * move>1 — уклон и заклинание в одном раунде; dps — урон в конце раунда; sight<1 — «Вперёд» мимо;
 * hidden<1 — «Враг» (автонаводка) его не находит; damage — множитель урона по нему.
 */
export function stateEffects(def: StateDef, roundSeconds: number): string[] {
  const out: string[] = [];
  if (def.act === false) out.push('пропускает ход: не колдует, не бьёт, не уклоняется');
  else if (def.move === 0) out.push('не может уклониться; враг ближнего боя не дотягивается до мага');
  else if (def.move !== undefined && def.move < 1) out.push('не может уклониться');
  if (def.move !== undefined && def.move > 1) out.push('может в одном раунде и уклониться, и колдовать');
  if (def.dps) out.push(`−${Math.round(def.dps * roundSeconds)} здоровья в конце раунда`);
  if (def.sight !== undefined && def.sight < 1) out.push('его заклинания с целью «Вперёд» летят мимо');
  if (def.hidden !== undefined && def.hidden < 1) out.push('заклинания с целью «Враг» не могут на него навестись');
  if (def.damage !== undefined && def.damage !== 1) out.push(`урон по нему ×${String(def.damage).replace('.', ',')}`);
  return out;
}

/** Урон врага ближнего боя за раунд: удар раз в (замах + перерыв) секунд. */
export function enemyDamagePerRound(kind: EnemyKind, roundSeconds: number): number {
  const a = kind.attack;
  if (!a) return 0;
  return Math.round((a.damage * roundSeconds) / (a.windup + a.cooldown));
}

/** Восстановление героя: после скольких раундов без урона и сколько за раунд. */
export function heroRegen(combat: CombatData, roundSeconds: number): { quietRounds: number; perRound: number } {
  return {
    quietRounds: Math.max(1, Math.ceil(combat.hero.regenDelay / roundSeconds - 1e-9)),
    perRound: Math.round(combat.hero.regen * roundSeconds),
  };
}
