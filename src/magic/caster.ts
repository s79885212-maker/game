// Маг в бою: запас энергии и перезарядка форм.
//
// Заклинание тратит из запаса столько, сколько стоит (CastResult.cost). Запас растёт сам, но только
// через regenDelay секунд после последнего каста — поэтому серия дорогих заклинаний быстро
// опустошает запас, а пауза его наполняет. Мощные формы (кольцо, аура, стена) ещё и
// перезаряжаются: пока идёт перезарядка, заклинания этой формы не кастуются.
// Числа — data/rules.json → pool и data/runes.json → forms → cooldown.
//
// Время передаётся снаружи (now, в секундах): так модуль не зависит от движка и легко тестируется.
// Запас считается «лениво» — по времени последнего каста, без тика каждый кадр.

import type { CastResult, PoolRules } from './types.ts';

/** Можно ли кастовать сейчас. Нельзя — why объясняет почему, wait — сколько секунд ждать. */
export interface CastCheck {
  ok: boolean;
  why: string;
  wait: number;
}

export interface Caster {
  /** Размер запаса (Infinity, если запаса в правилах нет). */
  readonly max: number;
  energy(now: number): number;
  /** Сколько секунд осталось до конца перезарядки формы (0 — готова). */
  cooldownLeft(form: string, now: number): number;
  /** Формы на перезарядке: сколько осталось и сколько всего — для полосок в интерфейсе. */
  cooldowns(now: number): { form: string; left: number; total: number }[];
  check(result: CastResult, now: number): CastCheck;
  /** Потратить энергию и запустить перезарядку формы. Проверку (check) делает вызывающий. */
  spend(result: CastResult, now: number): void;
  /** Полный запас, перезарядки сброшены (возрождение, сброс сцены). */
  reset(): void;
}

const num = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function createCaster(pool: PoolRules | undefined): Caster {
  const max = pool?.max ?? Infinity;
  let stored = max;
  let lastCast = -Infinity;
  /** Форма → момент, когда перезарядка закончится, и её длина. */
  const ready = new Map<string, { at: number; total: number }>();

  const energy = (now: number) => {
    if (!pool) return Infinity;
    const growing = Math.max(0, now - lastCast - pool.regenDelay);
    return Math.min(max, stored + growing * pool.regen);
  };
  const cooldownLeft = (form: string, now: number) => Math.max(0, (ready.get(form)?.at ?? 0) - now);

  return {
    max,
    energy,
    cooldownLeft,
    cooldowns(now) {
      const out = [];
      for (const [form, { at, total }] of ready) if (at > now) out.push({ form, left: at - now, total });
      return out;
    },
    check(result, now) {
      const cd = result.form ? cooldownLeft(result.form, now) : 0;
      if (cd > 0) return { ok: false, why: `Форма ещё перезаряжается: ${num(cd)} с`, wait: cd };
      if (!pool) return { ok: true, why: '', wait: 0 };
      const have = energy(now);
      if (have >= result.cost) return { ok: true, why: '', wait: 0 };
      // Ждать: остаток задержки перед ростом + сколько расти до цены.
      const delay = Math.max(0, lastCast + pool.regenDelay - now);
      const wait = delay + (result.cost - have) / pool.regen;
      if (result.cost > max) {
        return { ok: false, why: `Заклинание стоит ${num(result.cost)}, а весь запас — ${num(max)}`, wait: Infinity };
      }
      return { ok: false, why: `Не хватает энергии: ${num(have)} из ${num(result.cost)} — ещё ${num(wait)} с`, wait };
    },
    spend(result, now) {
      if (pool) {
        stored = Math.max(0, energy(now) - result.cost);
        lastCast = now;
      }
      if (result.form && result.cooldown > 0) ready.set(result.form, { at: now + result.cooldown, total: result.cooldown });
    },
    reset() {
      stored = max;
      lastCast = -Infinity;
      ready.clear();
    },
  };
}
