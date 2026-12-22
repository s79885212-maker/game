// Golden-файл жизни существ и добычи: эталон TypeScript для сверки с C#-ядром
// (Runtime/Core/World/Fauna.cs, Loot.cs, Status.cs; тест engine/dotnet/OpenFW.Core.Tests/LifeGoldenTests.cs).
//   npm run golden:life  → build/golden/life.json
//
// Что внутри:
//   script   — сценарий: ровная земля с камнем, стада, рой, путь героя, волк рядом, удары и горение;
//              C# читает его отсюда и проигрывает так же;
//   frames   — каждые 5 с: где каждое существо, куда смотрит, здоровье, дело, клип, сколько бросков;
//              разлёт роя, яркость, ночь, один мотылёк;
//   events   — все события существ и добычи по порядку;
//   bag      — что в сумке в конце;
//   rolls    — бросок добычи по каждой таблице для разных имён и номеров смерти;
//   checks   — проверка behavior и loot.json: как есть и испорченные копии → те же сообщения.
// Детерминированно: ни времени, ни Math.random — те же данные дают тот же файл.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clipOf, createFauna, mothAt, validateFauna } from '../src/world/fauna.ts';
import type { AnimalSpawn, FaunaParams, FaunaView, SwarmSpawn } from '../src/world/fauna.ts';
import { createLoot, rollLoot, validateLoot } from '../src/world/loot.ts';
import { loadCombat, loadCreatures, loadKnownTags, loadLoot } from '../src/world/load.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'build', 'golden');

const creatures = loadCreatures();
const p = creatures.behavior as FaunaParams;
const defs = loadCombat().states;
const lootData = loadLoot();

// ---------- сценарий (C# читает его из файла) ----------
const script = {
  seed: 77,
  dt: 0.5,
  end: 400,
  /** Камень: круг, в который нельзя ступить; поле — квадрат ±bound. */
  rock: { x: 30, z: 0, r: 3 },
  bound: 500,
  spawns: [
    { species: 'deer', x: 0, z: 0, rot: 0, scale: 1, herd: 0 },
    { species: 'deer', x: 3, z: 1, rot: 1, scale: 0.9, herd: 0 },
    { species: 'deer', x: 1, z: 3, rot: 2, scale: 0.8, herd: 0 },
    { species: 'deer', x: 60, z: 40, rot: 0.5, scale: 1, herd: 1 },
    { species: 'deer', x: 63, z: 42, rot: 0.2, scale: 0.85, herd: 1 },
    { species: 'mossback', x: -40, z: 20, rot: 0, scale: 1, herd: 2 },
  ] as AnimalSpawn[],
  swarms: [{ x: 10, z: -30, y: 1, count: 6, radius: 3, height: [1, 3] }] as SwarmSpawn[],
  /** Путь героя: [t, x, z] — между точками по прямой; час — hour[] ступенями [с какого t, час]. */
  hero: [
    [0, 0, 60],
    [20, 0, 60],
    [30, 0, 12],
    [55, 0, 12],
    [60, -38, 22],
    [75, -38, 22],
    [85, 10, -28],
    [95, 10, -28],
    [110, 0, 70],
    [125, 57, 37],
    [135, 57, 37],
    [150, -100, 60],
    [400, -100, 60],
  ] as [number, number, number][],
  hour: [
    [0, 12],
    [100, 21.5],
    [220, 9],
  ] as [number, number][],
  /** Волк рядом с from по to с в (x, z). */
  predators: [{ from: 40, to: 50, x: 60, z: 70 }],
  /** Удары и состояния: на первом шаге, где now ≥ t. */
  actions: [
    { t: 35, kind: 'hurt', id: 'deer:1', amount: 8, fx: 0, fz: 12, by: 'hero' },
    { t: 45, kind: 'hurt', id: 'deer:3', amount: 50, fx: 60, fz: 70, by: 'predator' },
    { t: 64, kind: 'hurt', id: 'mossback:5', amount: 40, fx: -38, fz: 22, by: 'hero' },
    { t: 66, kind: 'state', id: 'mossback:5', tag: 'burning' },
    { t: 70, kind: 'state', id: 'mossback:5', tag: 'timestopped' },
    { t: 92, kind: 'state', id: 'deer:2', tag: 'slowed' },
  ] as ({ t: number; kind: 'hurt'; id: string; amount: number; fx: number; fz: number; by: 'hero' | 'predator' } | { t: number; kind: 'state'; id: string; tag: string })[],
};

function heroAt(t: number): [number, number] {
  const h = script.hero;
  for (let i = 1; i < h.length; i++) {
    if (t <= h[i][0]) {
      const [t0, x0, z0] = h[i - 1];
      const [t1, x1, z1] = h[i];
      const k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
      return [x0 + (x1 - x0) * k, z0 + (z1 - z0) * k];
    }
  }
  const last = h[h.length - 1];
  return [last[1], last[2]];
}

function hourAt(t: number): number {
  let hour = 12;
  for (const [from, h] of script.hour) if (t >= from) hour = h;
  return hour;
}

const ground = {
  canStep(_fx: number, _fz: number, tx: number, tz: number) {
    const r = script.rock;
    return Math.hypot(tx - r.x, tz - r.z) > r.r && Math.abs(tx) < script.bound && Math.abs(tz) < script.bound;
  },
};

const fauna = createFauna(script.spawns, script.swarms, p, defs, ground, script.seed);
const loot = createLoot(lootData);
const events: Record<string, unknown>[] = [];
const frames: Record<string, unknown>[] = [];
const moth = { x: 0, y: 0, z: 0, yaw: 0, flap: 0 };
const done = new Set<number>();

const steps = Math.round(script.end / script.dt);
for (let k = 1; k <= steps; k++) {
  const now = k * script.dt;
  const [hx, hz] = heroAt(now);
  const view: FaunaView = {
    hero: { x: hx, z: hz, alive: true, hidden: 1 },
    predators: script.predators.filter((q) => now >= q.from && now < q.to).map((q) => ({ x: q.x, z: q.z })),
    hour: hourAt(now),
  };
  const fe = fauna.update(now, script.dt, view);
  script.actions.forEach((a, i) => {
    if (done.has(i) || now < a.t) return;
    done.add(i);
    const an = fauna.byId(a.id)!;
    if (a.kind === 'hurt') fe.push(...fauna.hurt(an, a.amount, a.fx, a.fz, now, a.by));
    else fauna.addState(an, a.tag, now);
  });
  for (const e of fe) {
    events.push({
      t: now,
      type: e.type,
      id: e.animal.id,
      from: 'from' in e ? e.from : null,
      by: 'by' in e ? e.by : null,
      amount: 'amount' in e ? e.amount : null,
      loot: 'loot' in e ? e.loot : null,
    });
    if (e.type === 'die') {
      for (const le of loot.drop(e.loot, e.animal.id, e.animal.deaths, e.animal.x, e.animal.z, now)) {
        events.push({ t: now, type: 'loot:drop', item: le.drop.item, count: le.drop.count, x: le.drop.x, z: le.drop.z, id: le.drop.id });
      }
    }
  }
  for (const le of loot.update(now, hx, hz, true)) {
    events.push({ t: now, type: `loot:${le.type}`, item: le.drop.item, count: le.drop.count, id: le.drop.id, taken: le.type === 'pickup' ? le.taken : null });
  }
  if (k % Math.round(5 / script.dt) === 0) {
    const w = script.swarms[0];
    mothAt(w, fauna.orbits[0][2], now, fauna.scatter[0], fauna.wide, p.moths, moth);
    frames.push({
      t: now,
      night: fauna.night,
      glow: fauna.glow,
      wide: fauna.wide,
      scatter: [...fauna.scatter],
      moth: { ...moth },
      prey: fauna.prey(now).length,
      animals: fauna.list.map((a) => ({
        id: a.id,
        x: a.x,
        z: a.z,
        yaw: a.yaw,
        hp: a.hp,
        mode: a.mode,
        until: a.until,
        clip: clipOf(a, now),
        rolls: a.rolls,
        deaths: a.deaths,
        states: [...a.states.keys()],
      })),
    });
  }
}

// ---------- броски добычи ----------
const rolls: Record<string, unknown>[] = [];
for (const table of Object.keys(lootData.tables)) {
  for (let i = 0; i < 12; i++) {
    const key = i % 3 === 0 ? `${table}:${i}` : i % 3 === 1 ? `Ёж-${i}·${table}` : `${i * 7919}`;
    for (let n = 1; n <= 3; n++) rolls.push({ table, key, n, out: rollLoot(lootData, table, key, n) });
  }
}

// ---------- проверки ----------
const known = new Set(loadKnownTags());
const tables = new Set(Object.keys(lootData.tables));
const species = creatures.species as Record<string, { enemy: string | null }>;
const badFauna = structuredClone(p);
badFauna.wake = 0;
badFauna.day.dawn = [8, 7];
badFauna.species.wolf = structuredClone(badFauna.species.deer);
badFauna.species.ghost = structuredClone(badFauna.species.mossback);
badFauna.species.deer.tags.push('ufo');
badFauna.species.deer.loot = 'nothing';
badFauna.species.deer.graze = 2;
badFauna.species.deer.notice = 3;
badFauna.species.deer.pause = [5, 1];
badFauna.species.mossback.hide!.damage = 3;
badFauna.species.mossback.speed.run = 0;
const badLoot = structuredClone(lootData);
badLoot.pickup = 0;
badLoot.items.venison.color = 'red';
badLoot.items.venison.name = '';
badLoot.tables.deer.push({ item: 'gold', chance: 2, count: [3, 1] });
const owners = [...Object.values(p.species).map((b) => b.loot), ...loadCombat().enemies.map((e) => e.id)];
const checks = {
  knownTags: [...known],
  owners,
  fauna: validateFauna(p, species, known, tables),
  faunaBad: { data: badFauna, problems: validateFauna(badFauna, species, known, tables) },
  loot: validateLoot(lootData, owners),
  lootBad: { data: badLoot, problems: validateLoot(badLoot, [...owners, 'dragon']) },
};

mkdirSync(OUT, { recursive: true });
const golden = { generatedBy: 'tools/golden-life.ts', script, frames, events, bag: Object.fromEntries(loot.bag), drops: loot.drops.length, rolls, checks };
writeFileSync(join(OUT, 'life.json'), JSON.stringify(golden) + '\n');
const types: Record<string, number> = {};
for (const e of events) types[e.type as string] = (types[e.type as string] ?? 0) + 1;
console.log(`build/golden/life.json: кадров ${frames.length}, событий ${events.length} (${Object.entries(types).map(([k, v]) => `${k} ${v}`).join(', ')}), бросков ${rolls.length}`);
console.log(`  сумка: ${JSON.stringify(Object.fromEntries(loot.bag))}; проверки: behavior ${checks.faunaBad.problems.length}, loot ${checks.lootBad.problems.length} сообщений`);
