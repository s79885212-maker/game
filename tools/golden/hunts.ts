// Golden: охота волков (enemies.ts → hunt, feed) вместе с жизнью существ (fauna.ts) — через CombatTools.wild, как в песочнице.
// История: логово, стадо оленей, герой и вмешательства (ops). В файл идут входы (герой по шагам, ops) и ответы: события
// боя и существ на шагах, где они есть, и снимок волков и оленей раз в секунду мира. C# проигрывает то же (CombatGoldenTests.Hunt.cs).

import { createWorldMagic } from '../../src/world/effects.ts';
import { greedyReach, makeWalker } from '../../src/world/walk.ts';
import { searchPath } from '../../src/world/path.ts';
import { createCombat } from '../../src/world/combat.ts';
import { createFauna } from '../../src/world/fauna.ts';
import type { AnimalSpawn, FaunaEvent, FaunaParams } from '../../src/world/fauna.ts';
import { loadCreatures } from '../../src/world/load.ts';
import { createCaster } from '../../src/spell/index.ts';
import type { Valley } from './valley.ts';
import { r3, statesView } from './valley.ts';
import { enemySpell, eventView } from './fight-world.ts';

const CAMP = 'wolves';
const SEED = 5;

interface Plan {
  name: string;
  /** Стадо и герой — в стольких метрах от логова (по разные стороны). */
  herd: number;
  hero: number;
  seconds: number;
  dt?: number;
  hour?: number;
  /** Что меняем в combat.json → hunt волка. */
  hunt?: Record<string, unknown>;
  /** Оленей ставим туда, куда прямо не дойти: way — дорога в обход есть, none — нет никакой. */
  blocked?: 'way' | 'none';
  /** Когда началась охота: через after с — вмешаться (state — состояние на охотника, near — герой встаёт рядом, kill — волк пал). */
  meddle?: { after: number; do: 'state' | 'near' | 'kill'; tag?: string; seconds?: number; on?: 'windup' | 'feed' }[];
}

const PLANS: Plan[] = [
  { name: 'догнали, поели, ушли домой', herd: 140, hero: 60, seconds: 220 },
  { name: 'ночь и крупный шаг', herd: 120, hero: 60, seconds: 150, dt: 0.37, hour: 23, hunt: { every: [6, 12] } },
  { name: 'герой рядом важнее оленя', herd: 140, hero: 60, seconds: 80, meddle: [{ after: 4, do: 'near' }] },
  { name: 'герой у туши', herd: 140, hero: 60, seconds: 120, meddle: [{ after: 2, do: 'near', on: 'feed' }] },
  { name: 'оглушён на замахе, скован, подчинён', herd: 140, hero: 60, seconds: 130, meddle: [
    { after: 0.1, do: 'state', tag: 'stunned', on: 'windup' }, { after: 3, do: 'state', tag: 'rooted' },
    { after: 5, do: 'state', tag: 'timestopped' }, { after: 7, do: 'state', tag: 'charmed', seconds: 4 }] },
  { name: 'волк пал на охоте', herd: 140, hero: 60, seconds: 90, meddle: [{ after: 3, do: 'kill' }] },
  { name: 'поводок короткий', herd: 140, hero: 60, seconds: 60, hunt: { leash: 60 } },
  { name: 'добыча дальше range', herd: 140, hero: 60, seconds: 40, hunt: { range: 100, retry: 5 } },
  { name: 'дорога в обход', herd: 100, hero: 60, seconds: 110, blocked: 'way' },
  { name: 'до оленей не дойти', herd: 100, hero: 60, seconds: 60, hunt: { retry: 5 }, blocked: 'none' },
];

function huntStory(v: Valley, p: Plan) {
  const data = structuredClone(v.combat);
  const hunt = { every: [1, 2], ...p.hunt };
  Object.assign(data.enemies.find((e) => e.id === 'wolf')!.hunt!, hunt);
  const magic = createWorldMagic(v.area, v.terrain, v.props, v.pp, v.effects, v.kit.react);
  const walker = makeWalker(v.area, v.terrain, v.params, v.props, v.pp, magic);
  const den = v.area.points.find((q) => q.id === CAMP)!.pos;
  const hasWay = (x: number, z: number, r: number) => {
    const { detour, slack, maxCells } = data.ai.path;
    const s = searchPath((ax, az, bx, bz) => walker.canStep(ax, az, bx, bz), den[0], den[1], x, z, r * detour + slack, maxCells);
    s.advance(Infinity);
    return !!s.path;
  };
  const spot = (r0: number, from: number, open: boolean): [number, number, number] => {
    for (let r = r0; r < r0 + 200; r += 10) {
      for (let a = from; a < from + Math.PI * 2; a += 0.05) {
        const x = r3(den[0] + Math.cos(a) * r);
        const z = r3(den[1] + Math.sin(a) * r);
        if (walker.canStand(x, z) && walker.canStand(x + 3, z) && walker.canStand(x, z + 3) && greedyReach(walker, den[0], den[1], x, z) === open && (open || hasWay(x, z, r) === (p.blocked === 'way'))) return [x, z, a];
      }
    }
    throw new Error(`${p.name}: нет места в ${r0} м от логова`);
  };
  const [dx, dz, da] = spot(p.herd, 0, !p.blocked);
  let [hx, hz] = spot(p.hero, da + Math.PI * 0.8, true);
  const herd: AnimalSpawn[] = [[dx, dz, 1], [r3(dx + 3), dz, 0.9], [dx, r3(dz + 3), 0.8]].map(([x, z, scale]) => ({ species: 'deer', x, z, rot: 0, scale, herd: 0 }));
  // «Не дойти» — всему стаду, а не только вожаку.
  if (p.blocked) for (const a of herd) Object.assign(a, { x: dx, z: dz });
  const behavior = loadCreatures().behavior as FaunaParams;
  const fauna = createFauna(herd, [], behavior, data.states, walker, SEED);
  let fe: FaunaEvent[] = [];
  const combat = createCombat(v.area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: (chain) => enemySpell(v, chain),
    pool: () => createCaster(v.kit.pool()),
    react: v.kit.react,
    wild: {
      prey: (now) => fauna.prey(now),
      night: () => fauna.night,
      bite: (id, damage, fx, fz, now) => void fe.push(...fauna.hurt(fauna.byId(id)!, damage, fx, fz, now, 'predator')),
    },
  });
  const wolves = combat.enemies.list.filter((e) => e.id.startsWith(`${CAMP}:`));
  const dt = p.dt ?? 0.1;
  const hour = p.hour ?? 12;
  const start = [hx, hz];
  const ops: any[] = [];
  const log: any[] = [];
  const frames: any[] = [];
  const left = [...(p.meddle ?? [])];
  let since = NaN;
  const steps = Math.round(p.seconds / dt);
  const every = Math.max(1, Math.round(1 / dt));
  for (let i = 1; i <= steps; i++) {
    const now = i * dt;
    // Вмешательства — по порядку: отсчёт от начала охоты, а с on — ещё и когда охотник замахнулся или ест.
    const next = left[0];
    const hunter = wolves.find((e) => (next?.on ? (next.on === 'feed' ? e.mode === 'feed' : e.mode === 'windup' && e.action?.kind === 'bite') : e.mode === 'hunt' || e.mode === 'feed'));
    if (next && hunter && now - since >= next.after) {
      left.shift();
      const op: any = { i, do: next.do, enemy: hunter.id };
      if (next.do === 'near') {
        [hx, hz] = [r3(hunter.x + 3), r3(hunter.z)];
        Object.assign(op, { x: hx, z: hz });
      } else if (next.do === 'kill') hunter.hp = 0;
      else {
        op.tag = next.tag;
        if (next.seconds) op.seconds = next.seconds;
        combat.enemies.addState(hunter, next.tag!, now, next.seconds);
      }
      ops.push(op);
    }
    fe = [];
    const events = combat.update(now, dt, hx, hz, 0, -1).map(eventView);
    if (Number.isNaN(since) && events.some((e) => e.type === 'hunt')) since = now;
    const predators = wolves.filter((w) => w.mode !== 'dead');
    fe.push(...fauna.update(now, dt, { hero: { x: hx, z: hz, alive: combat.hero.alive, hidden: 1 }, predators, hour }));
    if (events.length || fe.length) log.push({ i, events, fauna: fe.map((e) => [e.type, e.animal.id, 'by' in e ? e.by : null]) });
    if (i % every === 0) {
      frames.push({
        i,
        wolves: wolves.map((e) => [e.id, e.x, e.z, e.yaw, e.hp, e.mode, e.prey, e.stuckFor, statesView(e.states), e.path ? [e.path.points.length, e.path.i] : null, !!e.search, e.blocked]),
        deer: fauna.list.map((a) => [a.id, a.x, a.z, a.hp, a.mode]),
        hunger: combat.enemies.camps.map((c) => (Number.isNaN(c.hunger) ? null : c.hunger)),
      });
    }
  }
  if (left.length) throw new Error(`${p.name}: до вмешательства «${left[0].do}» не дошло`);
  return { name: p.name, camp: CAMP, seed: SEED, dt, hour, steps, every, hunt, herd, hero: start, ops, log, frames };
}

export function huntStories(v: Valley) {
  return PLANS.map((p) => huntStory(v, p));
}
