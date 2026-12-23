// Жизнь мирных существ (src/world/fauna.ts): стадо, бегство, отдых ночью, панцирь, урон, смерть и оживление,
// мотыльки. Земля — простая: ровное поле с одним камнем, чтобы проверять поведение, а не рельеф.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipOf, createFauna, mothAt, mothOrbits, nightness, validateFauna } from '../src/world/fauna.ts';
import type { AnimalSpawn, FaunaEvent, FaunaParams, FaunaView, SwarmSpawn } from '../src/world/fauna.ts';
import { loadCombat, loadCreatures, loadKnownTags, loadLoot } from '../src/world/load.ts';

const creatures = loadCreatures();
const p = creatures.behavior as FaunaParams;
const defs = loadCombat().states;
const loot = loadLoot();

/** Камень: круг, в который нельзя ступить. */
const ROCK = { x: 30, z: 0, r: 3 };
const ground = {
  canStep(_fx: number, _fz: number, tx: number, tz: number) {
    return Math.hypot(tx - ROCK.x, tz - ROCK.z) > ROCK.r && Math.abs(tx) < 500 && Math.abs(tz) < 500;
  },
};

const SPAWNS: AnimalSpawn[] = [
  { species: 'deer', x: 0, z: 0, rot: 0, scale: 1, herd: 0 },
  { species: 'deer', x: 3, z: 1, rot: 1, scale: 0.9, herd: 0 },
  { species: 'deer', x: 1, z: 3, rot: 2, scale: 0.8, herd: 0 },
  { species: 'deer', x: 200, z: 0, rot: 0, scale: 1, herd: 1 },
  { species: 'mossback', x: -60, z: 0, rot: 0, scale: 1, herd: 2 },
];
const SWARMS: SwarmSpawn[] = [{ x: 0, z: -80, y: 0, count: 6, radius: 2, height: [0.6, 1.8] }];

const world = () => createFauna(SPAWNS, SWARMS, p, defs, ground, 77);
type World = ReturnType<typeof world>;

/** Прогнать мир от from до to шагами 0,1 с: герой в where(T), хищники — wolves(T), час — hour. */
function run(f: World, from: number, to: number, where: (T: number) => [number, number], opts: { wolves?: (T: number) => { x: number; z: number }[]; hour?: number } = {}) {
  const events: FaunaEvent[] = [];
  for (let T = from + 0.1; T <= to + 1e-9; T += 0.1) {
    const [x, z] = where(T);
    const view: FaunaView = { hero: { x, z, alive: true, hidden: 1 }, predators: opts.wolves?.(T) ?? [], hour: opts.hour ?? 12 };
    events.push(...f.update(T, 0.1, view));
  }
  return events;
}

const herd0 = (f: World) => f.list.filter((a) => a.herd === 0);
/** Герой в стороне: ближе wake (существа живут), но дальше, чем они замечают. */
const AWAY: [number, number] = [0, 100];

test('существа: behavior в creatures.json и loot.json без ошибок', () => {
  const known = new Set(loadKnownTags());
  assert.deepEqual(validateFauna(p, creatures.species, known, new Set(Object.keys(loot.tables))), []);
});

test('существа: проверка поведения ловит ошибки', () => {
  const bad = structuredClone(p);
  bad.species.wolf = structuredClone(bad.species.deer);
  bad.species.deer.tags.push('ufo');
  bad.species.deer.loot = 'nothing';
  bad.species.deer.graze = 2;
  bad.species.deer.notice = 3;
  bad.species.mossback.hide!.damage = 5;
  const problems = validateFauna(bad, creatures.species, new Set(loadKnownTags()), new Set(Object.keys(loot.tables)));
  for (const part of ['враг', 'ufo', 'nothing', 'graze', 'notice', 'hide.damage']) {
    assert.ok(problems.some((q) => q.includes(part)), `нет проблемы про «${part}»:\n${problems.join('\n')}`);
  }
});

test('существа: стадо пасётся и держится вместе, в камень не заходит', () => {
  const f = world();
  let moved = 0;
  let grazed = 0;
  for (let T = 0.1; T <= 400; T += 0.1) {
    f.update(T, 0.1, { hero: { x: AWAY[0], z: AWAY[1], alive: true, hidden: 1 }, predators: [], hour: 12 });
    const h = herd0(f);
    for (const a of f.list) assert.ok(Math.hypot(a.x - ROCK.x, a.z - ROCK.z) > ROCK.r - 1e-6, `${a.id} в камне`);
    for (const a of h) {
      assert.ok(Math.hypot(a.x - a.home.x, a.z - a.home.z) < p.species.deer.roam * 2 + p.species.deer.follow! * 2, `${a.id} ушёл от дома`);
      if (a.mode === 'graze') grazed++;
    }
    const spread = Math.max(...h.map((a) => Math.hypot(a.x - h[0].x, a.z - h[0].z)));
    assert.ok(spread < 25, `стадо растянулось на ${spread.toFixed(1)} м на ${T.toFixed(1)} с`);
    moved = Math.max(moved, Math.hypot(h[0].x, h[0].z));
  }
  assert.ok(moved > 2, 'вожак стоял на месте все 400 с');
  assert.ok(grazed > 0, 'никто не пасся');
});

test('существа: подошёл герой — олень настораживается, ближе — убегает, и стадо с ним', () => {
  const f = world();
  run(f, 0, 5, () => AWAY);
  // Медленно (шагом) подходим к вожаку с севера.
  const lead = herd0(f)[0];
  const sx = lead.x;
  const sz = lead.z + 30;
  const ev = run(f, 5, 20, (T) => [sx, sz - (T - 5) * 1.5]);
  const alert = ev.find((e) => e.type === 'alert');
  const flee = ev.find((e) => e.type === 'flee' && e.from === 'hero');
  assert.ok(alert, 'не насторожился');
  assert.ok(flee, 'не убежал');
  assert.ok(ev.indexOf(alert!) < ev.indexOf(flee!), 'убежал раньше, чем заметил');
  assert.ok(ev.some((e) => e.type === 'flee' && e.from === 'herd'), 'стадо не поднялось');
  const after = herd0(f);
  assert.ok(after.every((a) => a.mode === 'flee' || Math.hypot(a.x - sx, a.z - (sz - 22.5)) > 9), 'кто-то остался рядом с героем');
});

test('существа: бегущего героя олень боится дальше, чем идущего', () => {
  const f = world();
  run(f, 0, 2, () => AWAY);
  const lead = herd0(f)[0];
  const x0 = lead.x;
  const z0 = lead.z + 40;
  // Бежит 7 м/с: должен спугнуть дальше flee (9 м), ближе fleeRunning (14 м).
  let firstAt = Infinity;
  for (let T = 2.1; T <= 7; T += 0.1) {
    const hz = z0 - (T - 2) * 7;
    const ev = f.update(T, 0.1, { hero: { x: x0, z: hz, alive: true, hidden: 1 }, predators: [], hour: 12 });
    if (ev.some((e) => e.type === 'flee' && e.animal === lead)) {
      firstAt = Math.hypot(lead.x - x0, lead.z - hz);
      break;
    }
  }
  assert.ok(firstAt > p.species.deer.flee! && firstAt <= p.species.deer.fleeRunning! + 1, `убежал в ${firstAt} м`);
});

test('существа: от волка бегут, а потом возвращаются домой', () => {
  const f = world();
  run(f, 0, 2, () => AWAY);
  const lead = herd0(f)[0];
  const wolf = { x: lead.x + 18, z: lead.z };
  const ev = run(f, 2, 4, () => AWAY, { wolves: () => [wolf] });
  assert.ok(ev.some((e) => e.type === 'flee' && e.from === 'predator' && e.animal === lead), 'не убежал от волка');
  run(f, 4, 12, () => AWAY, { wolves: () => [wolf] });
  assert.ok(lead.x < wolf.x - 25, `убежал не туда: ${lead.x.toFixed(1)}`);
  // Волк ушёл — через пару минут стадо снова дома.
  run(f, 12, 200, () => AWAY);
  for (const a of herd0(f)) assert.ok(Math.hypot(a.x - a.home.x, a.z - a.home.z) < p.species.deer.roam * 1.5 + 8, `${a.id} не вернулся`);
});

test('существа: ночью олени лежат, днём нет', () => {
  const f = world();
  run(f, 0, 120, () => AWAY, { hour: 23 });
  assert.ok(herd0(f).every((a) => a.mode === 'rest'), herd0(f).map((a) => a.mode).join(' '));
  assert.equal(clipOf(herd0(f)[0], 120), 'rest');
  run(f, 120, 130, () => AWAY, { hour: 12 });
  assert.ok(herd0(f).every((a) => a.mode !== 'rest'));
  assert.equal(nightness(12, p.day), 0);
  assert.equal(nightness(1, p.day), 1);
  const dusk = nightness((p.day.dusk[0] + p.day.dusk[1]) / 2, p.day);
  assert.ok(dusk > 0.4 && dusk < 0.6);
});

test('существа: мохоспин прячется в панцирь — урон меньше', () => {
  const f = world();
  const m = f.list.find((a) => a.species === 'mossback')!;
  run(f, 0, 2, () => [m.x, m.z + 10]);
  assert.notEqual(m.mode, 'hide');
  const ev = run(f, 2, 3, () => [m.x, m.z + 2]);
  assert.ok(ev.some((e) => e.type === 'hide'));
  assert.equal(clipOf(m, 3), 'hide');
  f.hurt(m, 100, m.x, m.z + 2, 3);
  assert.ok(Math.abs(m.hp - (p.species.mossback.hp - 100 * p.species.mossback.hide!.damage)) < 1e-9);
  // Герой ушёл — вылезает.
  run(f, 3, 20, () => AWAY);
  assert.notEqual(m.mode, 'hide');
});

test('существа: удар — ранен и бежит; смерть — добыча, туша, оживление вдали от героя', () => {
  const f = world();
  run(f, 0, 1, () => AWAY);
  const a = herd0(f)[1];
  const hit = f.hurt(a, 10, a.x + 2, a.z, 1);
  assert.equal(hit[0].type, 'hurt');
  assert.ok(hit.some((e) => e.type === 'flee' && e.from === 'hurt'));
  assert.equal(clipOf(a, 1.1), 'hurt');
  const kill = f.hurt(a, 100, a.x + 2, a.z, 2);
  const die = kill.find((e) => e.type === 'die');
  assert.ok(die && die.type === 'die' && die.loot === 'deer' && die.by === 'hero');
  assert.equal(clipOf(a, 2), 'death');
  assert.deepEqual(f.hurt(a, 10, 0, 0, 3), [], 'по мёртвому не бьют');
  // Туша лежит corpse с, видна хищникам как мёртвая.
  assert.ok(f.prey(10).some((q) => q.id === a.id && q.dead));
  assert.ok(!f.prey(2 + p.species.deer.corpse + 1).some((q) => q.id === a.id));
  // Герой рядом — не оживает; ушёл — оживает у дома.
  run(f, 2, 2 + p.species.deer.respawn + 5, () => [a.spawn.x + 10, a.spawn.z]);
  assert.equal(a.mode, 'dead');
  const back = run(f, 2 + p.species.deer.respawn + 5, 2 + p.species.deer.respawn + 6, () => AWAY);
  assert.ok(back.some((e) => e.type === 'respawn' && e.animal === a));
  assert.equal(a.hp, a.maxHp);
  assert.equal(a.deaths, 1);
});

test('существа: горит — теряет здоровье и бежит', () => {
  const f = world();
  run(f, 0, 1, () => AWAY);
  const a = herd0(f)[0];
  f.addState(a, 'burning', 1);
  const ev = run(f, 1, 3, () => AWAY);
  assert.ok(ev.some((e) => e.type === 'dot' && e.animal === a));
  assert.ok(ev.some((e) => e.type === 'flee' && e.animal === a));
  assert.ok(a.hp < a.maxHp);
});

test('существа: далеко от героя стоят и не тратят время', () => {
  const f = world();
  const far = f.list.find((a) => a.herd === 1)!;
  run(f, 0, 100, () => [200 - p.wake - 50, 0]);
  assert.equal(far.x, 200);
  assert.equal(far.rolls, 0);
});

test('существа: один и тот же ход событий — один и тот же мир', () => {
  const a = world();
  const b = world();
  const path = (T: number): [number, number] => [Math.sin(T / 20) * 40, 60 - T / 5];
  run(a, 0, 300, path, { hour: 20 });
  run(b, 0, 300, path, { hour: 20 });
  assert.deepEqual(
    a.list.map((x) => [x.x, x.z, x.mode, x.rolls]),
    b.list.map((x) => [x.x, x.z, x.mode, x.rolls]),
  );
});

test('мотыльки: орбиты из seed, от героя разлетаются, ночью светятся ярче', () => {
  const f = world();
  assert.deepEqual(f.orbits[0], mothOrbits(SWARMS[0], 0, 77));
  run(f, 0, 3, () => [0, -80 + SWARMS[0].radius + 1]);
  assert.ok(f.scatter[0] > 0.5, `разлёт ${f.scatter[0]}`);
  run(f, 3, 15, () => AWAY);
  assert.ok(f.scatter[0] < 0.05);
  const out = { x: 0, y: 0, z: 0, yaw: 0, flap: 0 };
  const near = mothAt(SWARMS[0], f.orbits[0][0], 5, 0, 1, p.moths, { ...out });
  const wide = mothAt(SWARMS[0], f.orbits[0][0], 5, 1, 1, p.moths, { ...out });
  assert.ok(Math.hypot(wide.x, wide.z + 80) > Math.hypot(near.x, near.z + 80));
  assert.ok(wide.y > near.y);
  run(f, 15, 16, () => AWAY, { hour: 12 });
  const day = f.glow;
  run(f, 16, 17, () => AWAY, { hour: 0 });
  assert.ok(f.glow > day && f.wide > 1);
});
