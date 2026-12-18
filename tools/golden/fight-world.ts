// Golden боя: мир одной истории, действие героя (act), шаг времени (playStep) и снимок мира.
// C# проигрывает те же входы (FightPlayer.cs) — порядок действий в шаге должен совпадать с act и playStep здесь.

import { createWorldMagic } from '../../src/world/effects.ts';
import type { WorldMagic } from '../../src/world/effects.ts';
import { makeWalker } from '../../src/world/walk.ts';
import { createCombat, enemySpellFrom } from '../../src/world/combat.ts';
import type { Combat, CombatEvent } from '../../src/world/combat.ts';
import { createAllies, specFromFallen } from '../../src/world/allies.ts';
import type { Allies, AllyEvent, AllySpec } from '../../src/world/allies.ts';
import { createDefense, innerBody } from '../../src/world/defense.ts';
import type { Defense } from '../../src/world/defense.ts';
import type { Enemy, EnemySpell } from '../../src/world/enemies.ts';
import { createCaster } from '../../src/spell/index.ts';
import type { Valley } from './valley.ts';
import { statesView } from './valley.ts';
import { groundView, reportView } from './ground.ts';

/** Чем герой держит блок во всех историях. */
const GUARD = 'SWORD';

export interface FightWorld {
  ground: WorldMagic;
  combat: Combat;
  allies: Allies;
  defense: Defense;
}

export function enemySpell(v: Valley, chain: string): EnemySpell | string {
  const e = v.kit.forEnemy(chain);
  return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
}

export function eventView(e: CombatEvent): any {
  if (!('enemy' in e)) return e.type === 'discover' ? { type: e.type, point: e.point.id } : e;
  const { enemy, ...rest } = e as any;
  const out: any = { ...rest, enemy: enemy.id };
  if (rest.spell) out.spell = rest.spell.chain;
  if (rest.victim) out.victim = rest.victim.id;
  // Что готовит — на конец шага (за длинный шаг замах мог уже закончиться).
  const a = e.type === 'windup' ? (enemy as Enemy).action : null;
  if (a) out.action = a.kind === 'spell' ? { ...a, spell: a.spell.chain } : a;
  return out;
}

export const allyEventView = (e: AllyEvent) => ({ ...e, ally: e.ally.id, ...('target' in e ? { target: e.target.id } : {}) });

export function fightWorld(v: Valley): FightWorld {
  const ground = createWorldMagic(v.area, v.terrain, v.props, v.pp, v.effects, v.kit.react);
  const walker = makeWalker(v.area, v.terrain, v.params, v.props, v.pp, ground);
  const defense = createDefense(v.warrior, { tagsOf: (p) => v.kit.propTags(p as any) });
  const weapon = v.kit.weapon(GUARD)!;
  const combat = createCombat(v.area, v.combat, walker, {
    tagsAt: ground.tagsAt,
    harmAt: (x, z) => ground.stateAt(x, z)?.harm ?? null,
    spell: (chain) => enemySpell(v, chain),
    pool: () => createCaster(v.kit.pool()),
    react: v.kit.react,
    defense,
    guard: () => weapon,
  });
  return { ground, combat, defense, allies: createAllies(v.kit.world.summon.limit, (ax, az, bx, bz) => walker.canStep(ax, az, bx, bz)) };
}

/** Что сделали до шага боя. Возвращает ответ (или ничего). */
export function act(v: Valley, w: FightWorld, op: any, now: number): any {
  const { combat, defense, allies, ground } = w;
  const e = op.enemy ? combat.enemies.list.find((x) => x.id === op.enemy)! : null;
  const summon = (spec: AllySpec) => allies.summon(spec, op.x, op.z, now).events.map(allyEventView);
  switch (op.do) {
    case 'state': return void combat.enemies.addState(e!, op.tag, now, op.seconds);
    case 'push': return void combat.enemies.push(e!, op.x, op.z, op.meters);
    case 'place': return void combat.enemies.place(e!, op.x, op.z);
    case 'dispel': return combat.enemies.dispel(e!, v.kit.world.dispel.states, now);
    case 'hurt':
      e!.hp -= op.amount;
      return combat.enemies.provoke(e!).map(eventView);
    case 'cast': return reportView(ground.cast(v.kit.impact(op.chain) as any, [op.x, op.z], [op.dx, op.dz], now));
    case 'summon': return summon(v.kit.cast(op.chain).summon as AllySpec);
    case 'raise': return summon(specFromFallen(v.combat.enemies.find((k) => k.id === op.kind)!, op.raise, v.kit.world.summon));
    case 'clear': return allies.clear().map(allyEventView);
    case 'dodge': return defense.dodge(now);
    case 'blockUp': return void defense.blockUp(now);
    case 'blockDown': return void defense.blockDown(now);
    case 'armor': return defense.setArmor(op.id, now).id;
    case 'boost': return void defense.setBoost(op.power === null ? null : innerBody(v.warrior, op.power), now);
    case 'heroState': return void combat.hero.addState(op.tag, now);
    case 'respawn': return combat.respawn().id;
    case 'reset': return void combat.reset();
    default: throw new Error(op.do);
  }
}

/** Шаг: земля → враги и герой → существа (удары существ и по существам считаются тут же, как в песочнице). */
export function playStep(w: FightWorld, now: number, dt: number, [x, z, fx, fz]: number[]) {
  w.ground.tick(now);
  const events = w.combat.update(now, dt, x, z, fx, fz, w.allies.decoys());
  const views = events.map(eventView);
  for (const e of events) {
    if ((e.type === 'attack' || e.type === 'cast') && e.hit && e.decoy) w.allies.hurt(e.decoy, e.type === 'attack' ? e.damage : e.spell.power);
  }
  const list = w.combat.enemies.list;
  const targets = list.filter((e) => e.surfaced && !e.status.turned).map((e) => ({ id: e.id, x: e.x, z: e.z, alive: e.mode !== 'dead' }));
  const ally = w.allies.update(now, dt, { x, z }, targets);
  for (const e of ally) {
    if (e.type !== 'strike' || !e.hit) continue;
    const foe = list.find((q) => q.id === e.target.id)!;
    foe.hp -= e.damage;
    w.combat.enemies.provoke(foe);
  }
  return { events: views, ally: ally.map(allyEventView) };
}

export function snapshot(w: FightWorld, now: number, x: number, z: number) {
  const h = w.combat.hero;
  const near = w.combat.enemies.list.filter((e) => e.mode !== 'idle' || e.states.size || Math.hypot(e.x - x, e.z - z) < 90);
  return {
    hero: [h.hp, h.alive, h.safe.id, statesView(h.states), w.defense.stamina(now)],
    enemies: near.map((e) => [e.id, e.x, e.z, e.yaw, e.hp, e.mode, e.surfaced, e.readyAt, e.stuckFor, statesView(e.states)]),
    camps: w.combat.enemies.camps.map((c) => (c.respawnAt === Infinity ? null : c.respawnAt)),
    allies: w.allies.list.map((a) => [a.id, a.spec.name, a.x, a.z, a.yaw, a.hp, a.mode, a.until, a.target?.id ?? null]),
    ground: groundView(w.ground),
  };
}
