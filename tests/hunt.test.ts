// Охота волков на росоленей: ИИ врагов (src/world/enemies.ts, режимы hunt и feed) вместе с жизнью существ
// (src/world/fauna.ts) через CombatTools.wild — так же их связывает песочница и Unity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { greedyReach, makeWalker } from '../src/world/walk.ts';
import { searchPath } from '../src/world/path.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom, validateCombat } from '../src/world/combat.ts';
import type { CombatData, CombatEvent } from '../src/world/combat.ts';
import { createFauna } from '../src/world/fauna.ts';
import { placeCreatures } from '../src/world/creatures.ts';
import type { FaunaEvent } from '../src/world/fauna.ts';
import { loadArea, loadCombat, loadCreatures, loadEffects, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { createCaster, loadMagicKit } from '../src/spell/index.ts';

const kit = loadMagicKit();
const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const t = generateTerrain(area, params);
const props = placeProps(area, t, pp);
const creatures = loadCreatures();
const behavior = creatures.behavior!;
const DEN = area.points.find((q) => q.id === 'wolves')!.pos;

const enemySpell = (chain: string) => {
  const e = kit.forEnemy(chain);
  return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
};

/** Голодные волки (охота почти сразу), олени в dist м от логова, герой — в hero м по другую сторону. */
function world(dist: number, hero: number, tweak?: (d: CombatData) => void) {
  const data = structuredClone(loadCombat());
  data.enemies.find((e) => e.id === 'wolf')!.hunt!.every = [1, 2];
  tweak?.(data);
  const magic = createWorldMagic(area, t, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const open = (x: number, z: number) => greedyReach(walker, DEN[0], DEN[1], x, z);
  const spot = (r: number, from: number) => {
    for (let a = from; a < from + Math.PI * 2; a += 0.05) {
      const x = DEN[0] + Math.cos(a) * r;
      const z = DEN[1] + Math.sin(a) * r;
      if (walker.canStand(x, z) && walker.canStand(x + 3, z) && walker.canStand(x, z + 3) && open(x, z)) return [x, z, a] as const;
    }
    throw new Error(`нет места в ${r} м от логова`);
  };
  const [dx, dz, da] = spot(dist, 0);
  const [hx, hz] = spot(hero, da + Math.PI * 0.8);
  const fauna = createFauna(
    [
      { species: 'deer', x: dx, z: dz, rot: 0, scale: 1, herd: 0 },
      { species: 'deer', x: dx + 3, z: dz, rot: 0, scale: 0.9, herd: 0 },
      { species: 'deer', x: dx, z: dz + 3, rot: 0, scale: 0.8, herd: 0 },
    ],
    [],
    behavior,
    data.states,
    walker,
    5,
  );
  const combat = createCombat(area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: enemySpell,
    pool: () => createCaster(kit.pool()),
    react: kit.react,
    wild: {
      prey: (now) => fauna.prey(now),
      night: () => fauna.night,
      bite: (id, damage, fx, fz, now) => {
        const a = fauna.byId(id);
        if (a) faunaEvents.push(...fauna.hurt(a, damage, fx, fz, now, 'predator'));
      },
    },
  });
  const faunaEvents: FaunaEvent[] = [];
  const wolves = combat.enemies.list.filter((e) => e.id.startsWith('wolves:'));
  /** Прогнать мир до to с: бой и существа шагами 0,1 с, герой стоит. */
  function run(from: number, to: number) {
    const events: CombatEvent[] = [];
    for (let T = from + 0.1; T <= to + 1e-9; T += 0.1) {
      events.push(...combat.update(T, 0.1, hx, hz));
      const predators = wolves.filter((w) => w.mode !== 'dead');
      faunaEvents.push(...fauna.update(T, 0.1, { hero: { x: hx, z: hz, alive: true, hidden: 1 }, predators, hour: 12 }));
    }
    return events;
  }
  return { combat, fauna, wolves, faunaEvents, run, walker, hero: [hx, hz] as const };
}

test('охота: данные волков проходят проверку, а без нападения охота — ошибка', () => {
  const data = loadCombat();
  assert.deepEqual(validateCombat(data, area, new Set(loadKnownTags())), []);
  const bad = structuredClone(data);
  const w = bad.enemies.find((e) => e.id === 'wolf')!;
  w.hunt!.sprint = 0;
  w.hunt!.prey = [];
  const problems = validateCombat(bad, area, new Set(loadKnownTags()));
  assert.ok(problems.some((q) => q.includes('sprint')), problems.join('\n'));
  assert.ok(problems.some((q) => q.includes('prey')), problems.join('\n'));
});

test('охота: голодная стая догоняет оленя, валит его и ест у туши, потом идёт домой', () => {
  const w = world(140, 60);
  const ev = w.run(0, 150);
  const types = new Set(ev.map((e) => e.type));
  assert.ok(types.has('hunt'), 'стая не вышла на охоту');
  assert.ok(ev.some((e) => e.type === 'bite' && e.hit), 'ни одного укуса');
  assert.ok(w.faunaEvents.some((e) => e.type === 'flee' && (e.from === 'predator' || e.from === 'hurt')), 'олени не бежали');
  const die = w.faunaEvents.find((e) => e.type === 'die');
  assert.ok(die && die.type === 'die' && die.by === 'predator', `олень не пал: ${[...types].join(' ')}`);
  assert.ok(types.has('feed'), 'волки не ели');
  // Насытились — домой; через время все снова у логова.
  w.run(150, 260);
  for (const e of w.wolves) assert.ok(Math.hypot(e.x - e.spawn.x, e.z - e.spawn.z) < 15 || e.mode === 'return', `${e.id} не вернулся: ${e.mode}`);
});

/** Место в 100–170 м от логова, куда прямо не дойти; way — есть ли туда дорога в обход. */
function hidden(w: ReturnType<typeof world>, way: boolean) {
  const ok = (fx: number, fz: number, tx: number, tz: number) => w.walker.canStep(fx, fz, tx, tz);
  for (let r = 100; r <= 170; r += 10) {
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      const x = DEN[0] + Math.cos(a) * r;
      const z = DEN[1] + Math.sin(a) * r;
      if (!w.walker.canStand(x, z) || greedyReach(w.walker, DEN[0], DEN[1], x, z)) continue;
      const { path: p } = loadCombat().ai;
      const s = searchPath(ok, DEN[0], DEN[1], x, z, r * p.detour + p.slack, p.maxCells);
      s.advance(Infinity);
      if (!!s.path === way) return [x, z] as const;
    }
  }
  throw new Error('у логова нет такого места');
}

function moveHerd(w: ReturnType<typeof world>, [x, z]: readonly [number, number]) {
  for (const a of w.fauna.list) {
    a.x = a.home.x = a.spawn.x = x;
    a.z = a.home.z = a.spawn.z = z;
  }
}

test('охота: до оленя прямо не дойти — стая находит дорогу в обход и догоняет', () => {
  const w = world(140, 60);
  moveHerd(w, hidden(w, true));
  const ev = w.run(0, 120);
  assert.ok(ev.some((e) => e.type === 'hunt'), 'стая не вышла на охоту');
  assert.ok(ev.some((e) => e.type === 'bite' && e.hit), 'не догнали');
});

test('охота: к оленю нет никакой дороги — стая остаётся дома', () => {
  const w = world(140, 60);
  moveHerd(w, hidden(w, false));
  assert.ok(!w.run(0, 40).some((e) => e.type === 'hunt'));
});

test('охота: оленей дальше range стая не ищет', () => {
  const w = world(140, 60, (d) => (d.enemies.find((e) => e.id === 'wolf')!.hunt!.range = 100));
  const ev = w.run(0, 40);
  assert.ok(!ev.some((e) => e.type === 'hunt'));
  assert.ok(w.wolves.every((e) => e.mode === 'idle'));
});

test('охота: в долине у каждого логова пасётся стадо, до которого стая дойдёт', () => {
  const data = loadCombat();
  const deer = placeCreatures(area, t, props, pp, creatures).creatures.filter((c) => c.species === 'deer');
  const magic = createWorldMagic(area, t, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const ok = (fx: number, fz: number, tx: number, tz: number) => walker.canStep(fx, fz, tx, tz);
  const { path: p } = data.ai;
  for (const camp of data.camps) {
    const hunt = camp.units.map((u) => data.enemies.find((e) => e.id === u.kind)!.hunt).find((h) => h);
    if (!hunt) continue;
    const [x, z] = area.points.find((q) => q.id === camp.point)!.pos;
    // Олень гуляет у дома (roam) — и тогда не дальше range: иначе стая то видит стадо, то нет.
    const near = deer.filter((c) => Math.hypot(c.x - x, c.z - z) + behavior.species.deer.roam <= hunt.range);
    assert.ok(near.length >= 2, `${camp.point}: рядом росоленей ${near.length}`);
    const reached = near.some((c) => {
      const s = searchPath(ok, x, z, c.x, c.z, Math.hypot(c.x - x, c.z - z) * p.detour + p.slack, p.maxCells);
      s.advance(Infinity);
      return !!s.path;
    });
    assert.ok(reached, `${camp.point}: до стада не дойти`);
  }
});

test('охота: герой рядом важнее оленя — волк бросает охоту и нападает', () => {
  const w = world(140, 60);
  let ev: CombatEvent[] = [];
  let T = 0;
  while (!ev.some((e) => e.type === 'hunt') && T < 30) {
    ev = w.run(T, T + 1);
    T += 1;
  }
  assert.ok(ev.some((e) => e.type === 'hunt'));
  // Ставим героя прямо за волком.
  const wolf = w.wolves.find((e) => e.mode === 'hunt')!;
  const after: CombatEvent[] = [];
  for (let k = 1; k <= 20; k++) after.push(...w.combat.update(T + k / 10, 0.1, wolf.x + 3, wolf.z));
  assert.ok(after.some((e) => e.type === 'notice'));
  assert.ok(w.wolves.every((e) => e.mode !== 'hunt' && e.mode !== 'feed'), w.wolves.map((e) => e.mode).join(' '));
});

test('охота: без мирных существ (wild нет) волки живут как раньше', () => {
  const data = loadCombat();
  const magic = createWorldMagic(area, t, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const c = createCombat(area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: () => null,
    spell: enemySpell,
    pool: () => createCaster(kit.pool()),
    react: kit.react,
  });
  const ev: CombatEvent[] = [];
  for (let T = 0.1; T <= 200; T += 0.1) ev.push(...c.update(T, 0.1, DEN[0] + 60, DEN[1]));
  assert.ok(!ev.some((e) => e.type === 'hunt'));
});
