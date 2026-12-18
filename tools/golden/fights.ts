// Golden: бой целиком (combat.ts, enemies.ts, allies.ts) по шагам времени. История — герой ходит у лагеря и делает
// случайные вещи (касты, толчки, блок, призыв); в файл пишутся входы каждого шага и ответы: события, снимок мира.

import { createAllies, specFromFallen } from '../../src/world/allies.ts';
import type { AllySpec } from '../../src/world/allies.ts';
import type { Valley } from './valley.ts';
import { CHAINS, r3 } from './valley.ts';
import type { FightWorld } from './fight-world.ts';
import { act, allyEventView, enemySpell, fightWorld, playStep, snapshot } from './fight-world.ts';
import { dice } from './stories.ts';

const SUMMONS = ['TERRA:20-STONE-SUMMON-FORWARD', 'FLAME-SUMMON-FORWARD', 'MIND-DOUBLE-FORWARD'];

/** Как заклинания выглядят для ИИ врага (строка — почему нельзя). */
export function enemySpellCases(v: Valley) {
  const own = v.combat.enemies.flatMap((k) => (k.spells ?? []).map((s) => s.chain));
  return [...new Set([...CHAINS, ...SUMMONS, ...own, 'GUST-THING-HOLD-SELF', 'MIND-CHARM-CHOSEN', 'MOIST:10-ORB'])].map((chain) => {
    const s = enemySpell(v, chain);
    if (typeof s === 'string') return { chain, out: s };
    const { result, ...rest } = s;
    return { chain, out: { ...rest, cost: result.cost } };
  });
}

interface Plan {
  name: string;
  camp: string;
  seed: number;
  steps: number;
  dt: number;
  /** Как часто герой что-то делает. */
  busy: number;
  /** stand — стоит у лагеря, walk — бродит вокруг, run — дразнит и убегает, far — уходит, пока лагерь не оживёт. */
  move: 'stand' | 'walk' | 'run' | 'far';
  /** Действия, из которых выбирает; нет — все. */
  only?: string[];
}

const ALL = [
  'state', 'state', 'push', 'place', 'dispel', 'hurt', 'cast', 'cast', 'cast', 'summon', 'raise', 'clear', 'dodge', 'dodge',
  'blockUp', 'blockUp', 'blockDown', 'armor', 'boost', 'heroState',
];
/** Действия, которым нужен живой враг. */
const NEED_ENEMY = ['state', 'push', 'place', 'dispel', 'hurt', 'charm', 'stop', 'kill', 'shield'];

function plans(v: Valley): Plan[] {
  const out: Plan[] = [];
  v.combat.camps.forEach((c, i) => {
    out.push({ name: `${c.point}: стоит`, camp: c.point, seed: 900 + i, steps: 350, dt: 0.1, busy: 0, move: 'stand' });
    out.push({ name: `${c.point}: бродит и дерётся`, camp: c.point, seed: 920 + i, steps: 600, dt: 0.1, busy: 0.14, move: 'walk' });
    out.push({ name: `${c.point}: дразнит и убегает`, camp: c.point, seed: 940 + i, steps: 350, dt: 0.1, busy: 0.03, move: 'run' });
  });
  const walk = { dt: 0.1, move: 'walk' as const };
  out.push({ ...walk, name: 'стая: подчинение и остановка', camp: 'wolves', seed: 960, steps: 500, busy: 0.12, only: ['charm', 'stop', 'dispel', 'push'] });
  out.push({ ...walk, name: 'разбойники: призыв', camp: 'bandits', seed: 961, steps: 500, busy: 0.08, only: ['summon', 'raise', 'charm'] });
  out.push({ ...walk, name: 'маг: подчинение и призыв', camp: 'rune_mage', seed: 962, steps: 600, busy: 0.08, only: ['summon', 'charm', 'stop', 'heroState', 'dispel'] });
  out.push({ ...walk, name: 'болото: лёд и огонь', camp: 'bog_things', seed: 963, steps: 500, busy: 0.1, only: ['cast', 'cast', 'push', 'place'] });
  out.push({ ...walk, name: 'крупные шаги времени', camp: 'bandits', seed: 964, steps: 300, dt: 0.37, busy: 0.1 });
  out.push({ name: 'лагерь оживает', camp: 'wolves', seed: 965, steps: 520, dt: 0.5, busy: 0.3, move: 'far', only: ['kill'] });
  out.push({ ...walk, name: 'стая: подчинённый против щита', camp: 'wolves', seed: 966, steps: 400, busy: 0.2, only: ['charm', 'shield'] });
  return out;
}

function chooseOp(v: Valley, w: FightWorld, p: Plan, d: ReturnType<typeof dice>, x: number, z: number): any {
  const alive = w.combat.enemies.list.filter((e) => e.id.startsWith(`${p.camp}:`) && e.mode !== 'dead');
  const what = d.pick(p.only ?? ALL);
  const e = alive.length ? d.pick(alive) : null;
  const tags = Object.keys(v.combat.states);
  const px = r3(x + (d.rand() - 0.5) * 6);
  const pz = r3(z + (d.rand() - 0.5) * 6);
  if (!e && NEED_ENEMY.includes(what)) return undefined;
  switch (what) {
    case 'charm': return { do: 'state', enemy: e!.id, tag: 'charmed', seconds: r3(2 + d.rand() * 8) };
    case 'stop': return { do: 'state', enemy: e!.id, tag: 'timestopped' };
    case 'shield': return { do: 'state', enemy: e!.id, tag: tags.find((t) => (v.combat.states[t].damage ?? 1) < 1) };
    case 'kill': return { do: 'hurt', enemy: e!.id, amount: 60 };
    case 'state': return { do: what, enemy: e!.id, tag: d.pick(tags), ...(d.chance(0.3) ? { seconds: r3(d.rand() * 5) } : {}) };
    case 'push': return { do: what, enemy: e!.id, x, z, meters: d.pick([1, 3, 4.2, -3]) };
    case 'place': return { do: what, enemy: e!.id, x: px, z: pz };
    case 'dispel': return { do: what, enemy: e!.id };
    case 'hurt': return { do: what, enemy: e!.id, amount: r3(d.rand() * 35) };
    case 'cast': {
      const at = e && d.chance(0.7) ? [r3(e.x), r3(e.z)] : [px, pz];
      return { do: what, chain: d.pick(CHAINS), x: at[0], z: at[1], dx: r3(at[0] - x), dz: r3(at[1] - z) };
    }
    case 'summon': return { do: what, chain: d.pick(SUMMONS), x: px, z: pz };
    case 'raise': return { do: what, kind: d.pick(v.combat.enemies).id, raise: { seconds: r3(5 + d.rand() * 15), hpShare: 0.5, touchDamage: 4 }, x: px, z: pz };
    case 'armor': return { do: what, id: d.pick(v.warrior.armor.list).id };
    case 'boost': return { do: what, power: d.chance(0.5) ? null : 1.3 };
    case 'heroState': return { do: what, tag: d.pick(tags) };
    default: return { do: what };
  }
}

function fightStory(v: Valley, p: Plan) {
  const d = dice(p.seed);
  const w = fightWorld(v);
  const camp = v.area.points.find((q) => q.id === p.camp)!.pos;
  const a0 = d.rand() * Math.PI * 2;
  const far = p.move === 'run' ? 30 : 16;
  const back = [r3(camp[0] + Math.cos(a0) * far), r3(camp[1] + Math.sin(a0) * far)];
  let [x, z] = back;
  let heading = d.rand() * Math.PI * 2;
  const steps: any[] = [];
  for (let i = 1; i <= p.steps; i++) {
    const now = i * p.dt;
    const step: any = {};
    const hero = w.combat.hero;
    if (!hero.alive && hero.deathLeft(now) <= 0) {
      // Возродился и сразу вернулся к лагерю — чтобы история продолжалась.
      step.op = { do: 'respawn' };
      [x, z] = back;
    } else if (p.busy && d.chance(p.busy)) step.op = chooseOp(v, w, p, d, x, z);
    else if (i === p.steps - 40 && p.seed % 2) step.op = { do: 'reset' };
    if (step.op) step.out = act(v, w, step.op, now);
    // Движение героя: в файл идут готовые координаты, правило движения C# не нужно.
    if (p.move === 'walk') {
      if (d.chance(0.06)) heading = Math.atan2(camp[1] - z, camp[0] - x) + (d.rand() - 0.5) * 2.4;
      x = r3(x + Math.cos(heading) * 3.5 * p.dt);
      z = r3(z + Math.sin(heading) * 3.5 * p.dt);
    } else if (p.move === 'run') {
      const s = i < 60 ? 5 : -6.5;
      const k = Math.hypot(camp[0] - x, camp[1] - z) || 1;
      x = r3(x + ((camp[0] - x) / k) * s * p.dt);
      z = r3(z + ((camp[1] - z) / k) * s * p.dt);
    } else if (p.move === 'far' && i > 60) {
      x = r3(camp[0] + 75);
      z = r3(camp[1] + 10);
    }
    const foe = w.combat.enemies.list.find((e) => e.id.startsWith(`${p.camp}:`) && e.mode !== 'dead');
    step.hero = [x, z, foe ? r3(foe.x - x) : 0, foe ? r3(foe.z - z) : -1];
    Object.assign(step, playStep(w, now, p.dt, step.hero));
    if (i % 10 === 0 || step.op) step.world = snapshot(w, now, x, z);
    steps.push(step);
  }
  return { name: p.name, dt: p.dt, steps };
}

export const fightStories = (v: Valley) => plans(v).map((p) => fightStory(v, p));

/** Существа отдельно, без карты: цели бегают и гибнут, предел, вытеснение, раны, конец жизни. */
export function allyStories(v: Valley) {
  const raise = { seconds: 12, hpShare: 0.5, touchDamage: 4 };
  const spirits = v.combat.enemies.map((k) => ({ kind: k.id, spec: specFromFallen(k, raise, v.kit.world.summon) }));
  const specs = [...SUMMONS.map((c) => v.kit.cast(c).summon as AllySpec), ...spirits.map((s) => s.spec)];
  const stories = [1, 2, 4].map((limit, n) => {
    const d = dice(980 + n);
    const allies = createAllies(limit);
    const targets = Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, x: r3(d.rand() * 40 - 20), z: r3(d.rand() * 40 - 20), alive: true }));
    const hero = { x: 0, z: 0 };
    const steps = Array.from({ length: 500 }, (_, i) => {
      const now = (i + 1) * 0.1;
      const op: any = {};
      let out: any;
      if (i % 60 === 0 || d.chance(0.015)) {
        op.summon = d.int(specs.length);
        op.at = [r3(d.rand() * 6 - 3), r3(d.rand() * 6 - 3)];
        out = allies.summon(specs[op.summon], op.at[0], op.at[1], now).events.map(allyEventView);
      } else if (d.chance(0.05) && allies.list.length) {
        op.hurt = d.chance(0.1) ? 'ally:999' : d.pick(allies.list).id;
        op.amount = r3(d.rand() * 60 - 4);
        out = allies.hurt(op.hurt, op.amount);
      } else if (i === 430) {
        op.clear = true;
        out = allies.clear().map(allyEventView);
      }
      hero.x = r3(hero.x + (d.rand() - 0.5));
      hero.z = r3(hero.z + (d.rand() - 0.45));
      for (const t of targets) {
        t.x = r3(t.x + (d.rand() - 0.5) * 0.8);
        t.z = r3(t.z + (d.rand() - 0.45) * 0.8);
        if (d.chance(0.01)) t.alive = !t.alive;
      }
      const input = { hero: [hero.x, hero.z], targets: targets.map((t) => [t.x, t.z, t.alive]) };
      const events = allies.update(now, 0.1, hero, targets).map(allyEventView);
      return { op, out, ...input, events, list: allies.list.map((a) => [a.id, a.x, a.z, a.yaw, a.hp, a.mode, a.target?.id ?? null]) };
    });
    return { limit, steps };
  });
  return { raise, summons: SUMMONS, spirits, stories };
}
