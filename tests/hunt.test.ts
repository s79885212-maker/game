// Охота волков на росоленей: ИИ врагов (src/world/enemies.ts, режимы hunt и feed) вместе с жизнью существ
// (src/world/fauna.ts) через CombatTools.wild — так же их связывает песочница и Unity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { greedyReach, makeWalker } from '../src/world/walk.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom, validateCombat } from '../src/world/combat.ts';
import type { CombatData, CombatEvent } from '../src/world/combat.ts';
import { createFauna } from '../src/world/fauna.ts';
import type { FaunaEvent } from '../src/world/fauna.ts';
import { loadArea, loadCombat, loadCreatures, loadEffects, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { createCaster, loadMagicKit } from '../src/spell/index.ts';

const kit = loadMagicKit();
const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const t = generateTerrain(area, params);
const props = placeProps(area, t, pp);
const behavior = loadCreatures().behavior!;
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

test('охота: оленей, до которых волку не дойти (обрыв, чаща), стая не ищет', () => {
  const w = world(140, 60, (d) => (d.enemies.find((e) => e.id === 'wolf')!.hunt!.range = 400));
  // Олень на месте, куда прямой дороги нет: ищем такую точку и ставим туда вожака стада.
  const lead = w.fauna.list[0];
  let found = false;
  for (let r = 100; r < 300 && !found; r += 10) {
    for (let a = 0; a < Math.PI * 2 && !found; a += 0.1) {
      const x = DEN[0] + Math.cos(a) * r;
      const z = DEN[1] + Math.sin(a) * r;
      const blocked = !greedyReach(w.walker, DEN[0], DEN[1], x, z);
      if (blocked && w.walker.canStand(x, z)) {
        for (const a2 of w.fauna.list) {
          a2.x = a2.home.x = x;
          a2.z = a2.home.z = z;
          a2.spawn.x = x;
          a2.spawn.z = z;
        }
        found = true;
      }
    }
  }
  assert.ok(found, 'у логова нет места, до которого не дойти');
  const ev = w.run(0, 30);
  assert.ok(!ev.some((e) => e.type === 'hunt'), `стая пошла на оленя у (${lead.x.toFixed(0)}, ${lead.z.toFixed(0)})`);
});

test('охота: оленей дальше range стая не ищет', () => {
  const w = world(140, 60, (d) => (d.enemies.find((e) => e.id === 'wolf')!.hunt!.range = 100));
  const ev = w.run(0, 40);
  assert.ok(!ev.some((e) => e.type === 'hunt'));
  assert.ok(w.wolves.every((e) => e.mode === 'idle'));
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
