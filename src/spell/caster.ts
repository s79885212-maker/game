// Маг в бою: запас маны (этап М9: перенесено из старого ядра src/magic/caster.ts).
//
// Заклинание тратит из запаса столько, сколько стоит (cost). Запас растёт сам, но только через regenDelay
// секунд после последнего каста — серия дорогих заклинаний быстро опустошает запас, пауза его наполняет.
// Размер запаса — от уровня мага (mastery.json → mage.pool, mageStats), рост — mage.pool.regen / regenDelay.
// Формы с перезарядкой (form + cooldown у результата) поддерживаются, хотя у новой магии их пока нет.
//
// Время передаётся снаружи (now, в секундах): модуль не зависит от движка. Запас считается «лениво» —
// по времени последнего каста, без тика каждый кадр.

/** Что нужно от заклинания: цена и (если есть) форма с перезарядкой. */
export interface CastCost {
  cost: number;
  form?: string | null;
  cooldown?: number;
}

export interface PoolRules {
  /** Размер запаса. */
  max: number;
  /** Сколько маны в секунду возвращается. */
  regen: number;
  /** Пауза после каста, пока запас не растёт, с. */
  regenDelay: number;
}

/** Можно ли кастовать сейчас. Нельзя — why объясняет почему, wait — сколько секунд ждать. */
export interface CastCheck {
  ok: boolean;
  why: string;
  wait: number;
}

export interface Caster {
  readonly max: number;
  energy(now: number): number;
  /** Сколько секунд осталось до конца перезарядки формы (0 — готова). */
  cooldownLeft(form: string, now: number): number;
  cooldowns(now: number): { form: string; left: number; total: number }[];
  check(result: CastCost, now: number): CastCheck;
  /** Потратить ману и запустить перезарядку формы. Проверку (check) делает вызывающий. */
  spend(result: CastCost, now: number): void;
  /** Новый размер запаса (маг вырос): запас растёт на ту же величину. */
  setMax(max: number, now: number): void;
  /** Полный запас, перезарядки сброшены (возрождение, сброс сцены). */
  reset(): void;
}

const num = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function createCaster(pool: PoolRules): Caster {
  let max = pool.max;
  let stored = max;
  let lastCast = -Infinity;
  /** Форма → момент, когда перезарядка закончится, и её длина. */
  const ready = new Map<string, { at: number; total: number }>();

  const energy = (now: number) => {
    const growing = Math.max(0, now - lastCast - pool.regenDelay);
    return Math.min(max, stored + growing * pool.regen);
  };
  const cooldownLeft = (form: string, now: number) => Math.max(0, (ready.get(form)?.at ?? 0) - now);

  return {
    get max() {
      return max;
    },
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
      const have = energy(now);
      if (have >= result.cost) return { ok: true, why: '', wait: 0 };
      if (result.cost > max) {
        return { ok: false, why: `Заклинание стоит ${num(result.cost)}, а весь запас — ${num(max)}`, wait: Infinity };
      }
      // Ждать: остаток паузы перед ростом + сколько расти до цены.
      const delay = Math.max(0, lastCast + pool.regenDelay - now);
      const wait = delay + (result.cost - have) / pool.regen;
      return { ok: false, why: `Не хватает маны: ${num(have)} из ${num(result.cost)} — ещё ${num(wait)} с`, wait };
    },
    spend(result, now) {
      stored = Math.max(0, energy(now) - result.cost);
      lastCast = now;
      if (result.form && (result.cooldown ?? 0) > 0) ready.set(result.form, { at: now + result.cooldown!, total: result.cooldown! });
    },
    setMax(next, now) {
      if (next === max) return;
      const have = energy(now);
      stored = Math.max(0, have + (next - max));
      lastCast = Math.min(lastCast, now - pool.regenDelay); // запас продолжает расти, как рос
      max = next;
    },
    reset() {
      stored = max;
      lastCast = -Infinity;
      ready.clear();
    },
  };
}
