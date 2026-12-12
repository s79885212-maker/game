// Герой в бою: здоровье, временные состояния, смерть и возрождение.
//
// Где стоит герой, решает движок (песочница двигает мага сама) — сюда передаётся только позиция.
// Здоровье возвращается само, если regenDelay секунд никто не ранил. Погиб — экран смерти на
// respawn.delay с, потом возрождение у последней посещённой «значимой» точки области: точки с kind из
// respawn.kinds (старт, NPC, ориентир), к которой герой подходил ближе respawn.radius м.
// Числа — data/combat.json → hero. Энергия и перезарядка — не здесь, а в ядре магии (caster.ts).

import type { Area, AreaPoint } from './area.ts';
import { addState, prune, statusOf } from './status.ts';
import type { StateDefs, Status } from './status.ts';

export interface HeroParams {
  hp: number;
  regen: number;
  regenDelay: number;
  tags: string[];
  respawn: { kinds: string[]; radius: number; delay: number };
}

export type HeroEvent =
  | { type: 'dot'; amount: number }
  | { type: 'die' }
  | { type: 'discover'; point: AreaPoint };

export function createHero(area: Area, params: HeroParams, defs: StateDefs, startId = 'start') {
  const safePoints = area.points.filter((p) => params.respawn.kinds.includes(p.kind));
  const start = area.points.find((p) => p.id === startId) ?? safePoints[0] ?? area.points[0];
  const hero = {
    hp: params.hp,
    maxHp: params.hp,
    tags: params.tags,
    states: new Map<string, number>(),
    status: statusOf(new Map(), 0, defs) as Status,
    alive: true,
    diedAt: -Infinity,
    hurtAt: -Infinity,
    /** Последняя посещённая значимая точка — здесь герой возродится. */
    safe: start,
    /** Накопленный урон от огня и т. п. — показывается целыми числами. */
    dotShown: 0,

    /** Удар по герою. Щит уменьшает урон. Возвращает, сколько здоровья снято. */
    hurt(amount: number, now: number) {
      if (!hero.alive || amount <= 0) return 0;
      const taken = Math.min(hero.hp, amount * hero.status.damage);
      hero.hp -= taken;
      hero.hurtAt = now;
      return taken;
    },

    heal(amount: number) {
      if (hero.alive) hero.hp = Math.min(hero.maxHp, hero.hp + amount);
    },

    addState(tag: string, now: number, seconds?: number) {
      if (!hero.alive) return;
      addState(hero.states, tag, now, defs, seconds);
      statusOf(hero.states, now, defs, hero.status);
    },

    /** Шаг: состояния, урон от огня под ногами, восстановление здоровья, значимые точки рядом. */
    update(now: number, dt: number, x: number, z: number, harmAt: (x: number, z: number) => { dps: number; adds?: string } | null) {
      const events: HeroEvent[] = [];
      if (!hero.alive) return events;
      prune(hero.states, now);
      const harm = harmAt(x, z);
      if (harm?.adds) addState(hero.states, harm.adds, now, defs);
      statusOf(hero.states, now, defs, hero.status);
      const dps = (hero.status.dps + (harm?.dps ?? 0)) * hero.status.damage;
      if (dps > 0) {
        hero.hp -= dps * dt;
        hero.hurtAt = now;
        hero.dotShown += dps * dt;
        if (hero.dotShown >= 1) {
          const amount = Math.floor(hero.dotShown);
          hero.dotShown -= amount;
          events.push({ type: 'dot', amount });
        }
      } else if (now - hero.hurtAt > params.regenDelay) {
        hero.hp = Math.min(hero.maxHp, hero.hp + params.regen * dt);
      }
      if (hero.hp <= 0) {
        hero.hp = 0;
        hero.alive = false;
        hero.diedAt = now;
        hero.states.clear();
        events.push({ type: 'die' });
        return events;
      }
      for (const p of safePoints) {
        if (p === hero.safe) continue;
        if (Math.hypot(p.pos[0] - x, p.pos[1] - z) < params.respawn.radius) {
          hero.safe = p;
          events.push({ type: 'discover', point: p });
        }
      }
      return events;
    },

    /** Сколько ещё показывать экран смерти (0 — можно возрождаться). */
    deathLeft(now: number) {
      return hero.alive ? 0 : Math.max(0, hero.diedAt + params.respawn.delay - now);
    },

    /** Возродить у последней значимой точки. Возвращает точку — движок ставит туда героя. */
    respawn() {
      hero.alive = true;
      hero.hp = hero.maxHp;
      hero.states.clear();
      hero.dotShown = 0;
      hero.hurtAt = -Infinity;
      return hero.safe;
    },

    /** Сброс сцены: живой, здоровый, точка возрождения — старт. */
    reset() {
      hero.respawn();
      hero.safe = start;
    },
  };
  return hero;
}

export type Hero = ReturnType<typeof createHero>;
