// Golden: состояния, выносливость и защита, здоровье героя (status.ts, defense.ts, hero.ts) — случайные истории.

import { createDefense, innerBody, innerDrain, innerPower, isPhysical } from '../../src/world/defense.ts';
import { createHero } from '../../src/world/hero.ts';
import { activeTags, addState, prune, statusOf } from '../../src/world/status.ts';
import type { States } from '../../src/world/status.ts';
import type { Valley } from './valley.ts';
import { r3, statesView } from './valley.ts';
import { dice } from './stories.ts';

export function statusStory(v: Valley) {
  const d = dice(801);
  const defs = v.combat.states;
  const tags = [...Object.keys(defs), 'нет такого'];
  const states: States = new Map();
  let now = 0;
  return Array.from({ length: 300 }, () => {
    now = r3(now + d.rand());
    const op: any = { now };
    const what = d.rand();
    if (what < 0.75) {
      op.add = d.pick(tags);
      if (d.chance(0.3)) op.seconds = r3(d.rand() * 6);
      addState(states, op.add, now, defs, op.seconds);
    } else if (what < 0.9) {
      op.prune = true;
      prune(states, now);
    }
    return { op, states: statesView(states), active: activeTags(states, now), status: statusOf(states, now, defs) };
  });
}

/** Мана воина: сила, тело, расход; физическое ли. */
export function innerCases(v: Valley) {
  const w = v.warrior;
  const drains: [boolean, number, number][] = [[true, 10, 0.1], [true, 0.1, 0.1], [true, 0.4, 0.1], [false, 10, 0.1], [true, 10, 0]];
  return {
    power: [-1, 0, 1, 3, 10].map((level) => ({ level, power: innerPower(w, level), body: innerBody(w, innerPower(w, level)) })),
    drain: drains.map(([on, mana, dt]) => ({ on, mana, dt, out: innerDrain(w, on, mana, dt) })),
    physical: [['solid'], ['hot', 'heavy'], ['hot'], []].map((tags) => ({ tags, out: isPhysical(tags, w) })),
  };
}

export function defenseStories(v: Valley) {
  const w = v.warrior;
  const armors = [...w.armor.list.map((a) => a.id), 'нет такой'];
  return Array.from({ length: 6 }, (_, n) => {
    const d = dice(820 + n);
    const defense = createDefense(w, n === 5 ? {} : { tagsOf: (p) => v.kit.propTags(p as any) });
    let now = 0;
    const steps = Array.from({ length: 250 }, () => {
      now = r3(now + d.pick([0, 0.05, 0.1, 0.2, 0.7, 2]));
      const op: any = { now };
      let out: any;
      const what = d.rand();
      if (what < 0.4) {
        op.do = 'hit';
        op.hit = { amount: r3(d.rand() * d.pick([8, 30, 120])), physical: d.chance(0.8), melee: d.chance(0.7), fromX: r3(d.rand() * 10 - 5), fromZ: r3(d.rand() * 10 - 5) };
        op.at = [r3(d.rand() * 2), r3(d.rand() * 2)];
        op.face = d.chance(0.1) ? [0, 0] : d.chance(0.6) ? [r3(op.hit.fromX - op.at[0]), r3(op.hit.fromZ - op.at[1])] : [r3(d.rand() - 0.5), r3(d.rand() - 0.5)];
        op.guard = d.chance(0.9) ? (({ name, guard }) => ({ name, guard }))(d.pick(v.kit.weapons)) : null;
        out = defense.resolveHit(op.hit, op.at[0], op.at[1], op.face[0], op.face[1], op.guard, now);
      } else if (what < 0.5) {
        op.do = 'dodge';
        out = defense.dodge(now);
      } else if (what < 0.62) {
        op.do = 'up';
        defense.blockUp(now);
      } else if (what < 0.7) {
        op.do = 'down';
        defense.blockDown(now);
      } else if (what < 0.8) {
        op.do = 'spend';
        op.cost = r3(d.rand() * 50);
        op.what = d.pick(['удар', 'приём']);
        out = defense.spend(op.cost, now, op.what);
      } else if (what < 0.87) {
        op.do = 'armor';
        op.id = d.pick(armors);
        out = defense.setArmor(op.id, now).id;
      } else if (what < 0.93) {
        op.do = 'boost';
        op.power = d.chance(0.4) ? null : d.pick([1, 1.45, 4]);
        defense.setBoost(op.power === null ? null : innerBody(w, op.power), now);
      } else if (what < 0.98) {
        op.do = 'max';
        op.max = d.pick([100, 115, 80, 160]);
        defense.setMax(op.max, now);
      } else {
        op.do = 'reset';
        defense.reset();
      }
      return {
        op, out,
        stamina: defense.stamina(now), later: defense.stamina(now + 1.5), max: defense.max, armor: defense.armor.id, armorTags: defense.armorTags(),
        move: defense.moveMul(), blocking: defense.blocking(), invulnerable: defense.invulnerable(now),
      };
    });
    return { tags: n !== 5, steps };
  });
}

export function heroStories(v: Valley) {
  const defs = v.combat.states;
  const tags = Object.keys(defs);
  const spots = v.area.points.filter((p) => p.kind !== 'enemy');
  return Array.from({ length: 4 }, (_, n) => {
    const d = dice(840 + n);
    const start = n === 3 ? 'нет такой' : 'start';
    const hero = createHero(v.area, v.combat.hero, defs, start);
    let now = 0;
    let [x, z] = d.pick(spots).pos;
    const steps = Array.from({ length: 350 }, () => {
      const op: any = {};
      let out: any;
      const what = d.rand();
      if (what < 0.7) {
        const dt = d.pick([0.05, 0.1, 0.1, 1, 8]);
        now = r3(now + dt);
        if (d.chance(0.15)) [x, z] = d.pick(spots).pos;
        x = r3(x + (d.rand() - 0.5) * 12);
        z = r3(z + (d.rand() - 0.5) * 12);
        Object.assign(op, { do: 'update', dt, x, z, harm: d.chance(0.25) ? d.pick([{ dps: 6, adds: 'burning' }, { dps: 0, adds: 'slippery' }, { dps: 5 }]) : null });
        out = hero.update(now, dt, x, z, () => op.harm).map((e) => (e.type === 'discover' ? { type: e.type, point: e.point.id } : e));
      } else if (what < 0.82) {
        op.do = 'hurt';
        op.amount = r3(d.rand() * 40 - 3);
        out = hero.hurt(op.amount, now);
      } else if (what < 0.86) {
        op.do = 'heal';
        op.amount = r3(d.rand() * 30);
        hero.heal(op.amount);
      } else if (what < 0.94) {
        op.do = 'state';
        op.tag = d.pick(tags);
        if (d.chance(0.3)) op.seconds = r3(d.rand() * 9);
        hero.addState(op.tag, now, op.seconds);
      } else if (what < 0.99) {
        op.do = 'respawn';
        out = hero.respawn().id;
      } else {
        op.do = 'reset';
        hero.reset();
      }
      op.now = now;
      return { op, out, hp: hero.hp, alive: hero.alive, safe: hero.safe.id, states: statesView(hero.states), status: { ...hero.status }, left: hero.deathLeft(now), dot: hero.dotShown };
    });
    return { start, steps };
  });
}
