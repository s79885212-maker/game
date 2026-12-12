// Мана воина в ударе (этап О4, vision §19): без гримуара мана сама усиливает оружие.
//
// Каждый удар берёт немного маны из запаса (strike.mana) и становится сильнее:
//   урон оружия          × (1 + strike.damage × сила),
//   прибавки эффектов    × (1 + strike.effects × сила) — реакции меток клинка с целью и зачарование.
// Сила маны воина растёт с уровнем тела (innerPower в src/world/defense.ts, growth.json → body).
// Тело (выносливость, физический урон) усиливает defense.ts → setBoost. Числа — data/warrior.json → inner.
// Без Node API: работает и в браузере.

import type { MoveUse } from './weapon.ts';

/** Числа удара из warrior.json → inner.strike. */
export interface InnerStrike {
  mana: number;
  damage: number;
  effects: number;
}

export type EmpoweredMove = MoveUse & {
  /** Сколько маны стоит удар. */
  mana: number;
};

const round = (n: number) => Math.round(n * 10) / 10;
const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/**
 * Приём use, усиленный маной воина силы power. plain — урон того же приёма без зачарования
 * (weapon.move(...).damage): всё, что сверх него, — эффекты оружия, они растут на strike.effects.
 */
export function empowerMove(use: MoveUse, strike: InnerStrike, power: number, plain: number = use.damage): EmpoweredMove {
  const baseMul = 1 + strike.damage * power;
  const fxMul = 1 + strike.effects * power;
  return {
    ...use,
    mana: strike.mana,
    damage: round(plain * baseMul + Math.max(0, use.damage - plain) * fxMul),
    hit(tags) {
      const r = use.hit(tags);
      const effects = Math.max(0, r.damage - plain);
      return {
        ...r,
        damage: round(plain * baseMul + effects * fxMul),
        parts: [...r.parts, `мана воина: удар ×${num(baseMul)}${effects ? `, эффекты ×${num(fxMul)}` : ''}`],
      };
    },
  };
}
