// Жизнь мирных существ: росолени пасутся стадом, настораживаются и убегают от героя и волков, ночью отдыхают;
// мохоспин бродит и прячется в панцирь; рои мотыльков разлетаются от героя и ночью светятся ярче.
// Замысел — docs/world/creature-behavior.md, числа — data/creatures.json → behavior. Без движка и без Node API:
// одно ядро на песочницу, тесты и Unity (C# — Runtime/Core/World/Fauna.cs, сверка — tools/golden-world.ts).
//
// Каждое существо — небольшой автомат:
//   idle / graze — стоит или пасётся pause с, потом идёт на новое место (вожак — у дома, остальные — к вожаку);
//   walk         — идёт шагом к выбранному месту;
//   return       — после испуга идёт шагом домой;
//   alert        — заметил героя: поднял голову и смотрит на него;
//   flee         — убегает от угрозы (герой, хищник, удар); испуг поднимает всё стадо рядом;
//   rest         — ночью лежит у дома (замечает хуже);
//   hide         — мохоспин в панцире: урон меньше;
//   dead         — пал; лежит corpse с, потом оживает у дома через respawn с, если героя нет рядом.
// Случайность — детерминированная (hash по номеру существа и счётчику бросков): тот же ход событий — тот же мир.
// Клип анимации, который сейчас нужен, — clipOf: песочница и Unity не решают сами, что играть.

import { hash } from './noise.ts';
import { addState, prune, statusOf } from './status.ts';
import type { StateDefs, States, Status } from './status.ts';

export interface AnimalBehavior {
  hp: number;
  tags: string[];
  speed: { walk: number; run: number };
  roam: number;
  pause: [number, number];
  graze: number;
  follow?: number;
  alarm?: number;
  notice?: number;
  flee?: number;
  fleeRunning?: number;
  fleePredator?: number;
  fleeFor?: [number, number];
  safe?: number;
  calm?: [number, number];
  rest?: { night: number; sense: number };
  hide?: { near: number; seconds: [number, number]; damage: number };
  hurt: number;
  loot: string;
  corpse: number;
  respawn: number;
  respawnFar: number;
}

export interface MothBehavior {
  scatter: number;
  spread: number;
  lift: number;
  flee: number;
  gather: number;
  glow: { day: number; night: number };
  wider: number;
}

export interface FaunaParams {
  wake: number;
  heroRun: number;
  day: { dawn: [number, number]; dusk: [number, number] };
  species: Record<string, AnimalBehavior>;
  moths: MothBehavior;
}

/** Где существо стоит изначально (src/world/creatures.ts → Creature): вид, место, поворот, стадо. */
export interface AnimalSpawn {
  species: string;
  x: number;
  z: number;
  rot: number;
  scale: number;
  herd: number;
}

/** Рой (src/world/creatures.ts → Swarm). */
export interface SwarmSpawn {
  x: number;
  z: number;
  y: number;
  count: number;
  radius: number;
  height: [number, number];
}

/** Правило шага: можно ли пройти и стоять (src/world/walk.ts → Walker, в Unity — своя земля). */
export interface FaunaGround {
  canStep(fx: number, fz: number, tx: number, tz: number): boolean;
}

export type AnimalMode = 'idle' | 'graze' | 'walk' | 'return' | 'alert' | 'flee' | 'rest' | 'hide' | 'dead';

export interface Animal {
  id: string;
  /** Номер в списке: от него — случайность этого существа. */
  index: number;
  species: string;
  b: AnimalBehavior;
  herd: number;
  /** Вожак стада — первый в стаде. */
  leader: Animal | null;
  home: { x: number; z: number };
  spawn: { x: number; z: number; rot: number };
  x: number;
  z: number;
  /** Куда смотрит: 0 — на юг (+z), как rot у расстановки; atan2(dx, dz). */
  yaw: number;
  scale: number;
  hp: number;
  maxHp: number;
  tags: string[];
  states: States;
  status: Status;
  mode: AnimalMode;
  /** Когда кончается текущее дело (пауза, бегство, панцирь). */
  until: number;
  /** Куда идёт или откуда бежит. */
  tx: number;
  tz: number;
  /** До этого времени играет клип ранения. */
  hurtUntil: number;
  deadAt: number;
  /** Сколько бросков сделано: следующий бросок — hash(index, rolls, seed). */
  rolls: number;
  /** Сколько раз пал (для добычи и оживления). */
  deaths: number;
  dotShown: number;
}

export type FaunaEvent =
  | { type: 'alert'; animal: Animal }
  | { type: 'flee'; animal: Animal; from: 'hero' | 'predator' | 'hurt' | 'herd' }
  | { type: 'hide'; animal: Animal }
  | { type: 'hurt'; animal: Animal; amount: number }
  | { type: 'dot'; animal: Animal; amount: number }
  | { type: 'die'; animal: Animal; by: 'hero' | 'predator' | 'world'; loot: string }
  | { type: 'respawn'; animal: Animal };

/** Что существа знают о мире на этом шаге. */
export interface FaunaView {
  hero: { x: number; z: number; alive: boolean; hidden: number };
  /** Хищники рядом (волки): от них бегут, как от героя. */
  predators: readonly { x: number; z: number }[];
  /** Час дня 0–24 (нет — полдень). */
  hour?: number;
}

/** Добыча для хищников (enemies.ts → hunt): живые и туши. */
export interface PreyView {
  id: string;
  species: string;
  x: number;
  z: number;
  dead: boolean;
}

/** Мотылёк роя: своя орбита (из seed) — песочница и Unity рисуют один и тот же рой. */
export interface MothOrbit {
  r: number;
  h: number;
  ph: number;
  sp: number;
  flap: number;
}

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Доля ночи 0…1 по часу: рассвет и закат — плавные переходы. */
export function nightness(hour: number, day: FaunaParams['day']): number {
  const h = ((hour % 24) + 24) % 24;
  const [d0, d1] = day.dusk;
  const [a0, a1] = day.dawn;
  if (h >= d0 && h < d1) return (h - d0) / (d1 - d0);
  if (h >= a0 && h < a1) return 1 - (h - a0) / (a1 - a0);
  return h >= d1 || h < a0 ? 1 : 0;
}

/** Орбиты мотыльков роя swarm (номер no в списке роёв): от seed, без состояния. */
export function mothOrbits(swarm: SwarmSpawn, no: number, seed: number): MothOrbit[] {
  const out: MothOrbit[] = [];
  for (let k = 0; k < swarm.count; k++) {
    const r = (j: number) => hash(no * 31 + k, j, seed + 404);
    out.push({
      r: swarm.radius * (0.35 + 0.65 * r(0)),
      h: swarm.height[0] + r(1) * (swarm.height[1] - swarm.height[0]),
      ph: r(2) * Math.PI * 2,
      sp: 0.3 + r(3) * 0.5,
      flap: r(4) * 10,
    });
  }
  return out;
}

/**
 * Где мотылёк в момент t: scatter 0…1 — насколько рой разлетелся от героя, wide — множитель радиуса (ночью шире).
 * out — куда записать (x, y над центром роя, z; yaw — поворот по ходу; flap 0…1 — ширина крыльев).
 */
export function mothAt(
  swarm: SwarmSpawn,
  o: MothOrbit,
  t: number,
  scatter: number,
  wide: number,
  m: MothBehavior,
  out: { x: number; y: number; z: number; yaw: number; flap: number },
) {
  const a = o.ph + t * o.sp;
  const r = o.r * wide * (1 + scatter * m.spread);
  out.x = swarm.x + Math.cos(a) * r;
  out.z = swarm.z + Math.sin(a) * r;
  out.y = swarm.y + o.h + Math.sin(t * 1.3 + o.ph) * 0.35 + scatter * m.lift;
  out.yaw = -a;
  out.flap = 0.25 + 0.75 * Math.abs(Math.cos(t * 11 + o.flap));
  return out;
}

/** Какой клип играть сейчас. */
export function clipOf(a: Animal, now: number): string {
  if (a.mode === 'dead') return 'death';
  if (now < a.hurtUntil) return 'hurt';
  switch (a.mode) {
    case 'flee':
      return 'run';
    case 'walk':
    case 'return':
      return 'walk';
    default:
      return a.mode;
  }
}

export function createFauna(spawns: readonly AnimalSpawn[], swarms: readonly SwarmSpawn[], p: FaunaParams, defs: StateDefs, ground: FaunaGround, seed: number) {
  const list: Animal[] = [];
  const leaders = new Map<number, Animal>();
  spawns.forEach((s, i) => {
    const b = p.species[s.species];
    if (!b) return; // вид без поведения (нет в behavior.species) — стоит как поставлен
    const a: Animal = {
      id: `${s.species}:${i}`,
      index: i,
      species: s.species,
      b,
      herd: s.herd,
      leader: null,
      home: { x: s.x, z: s.z },
      spawn: { x: s.x, z: s.z, rot: s.rot },
      x: s.x,
      z: s.z,
      yaw: s.rot,
      scale: s.scale,
      hp: b.hp,
      maxHp: b.hp,
      tags: b.tags,
      states: new Map(),
      status: statusOf(new Map(), 0, defs),
      mode: 'idle',
      until: 0,
      tx: s.x,
      tz: s.z,
      hurtUntil: -Infinity,
      deadAt: -Infinity,
      rolls: 0,
      deaths: 0,
      dotShown: 0,
    };
    const lead = leaders.get(s.herd);
    if (lead) {
      a.leader = lead;
      a.home = lead.home;
    } else leaders.set(s.herd, a);
    list.push(a);
  });
  const byId = new Map(list.map((a) => [a.id, a]));

  // Мотыльки: орбиты из seed, разлёт роя — состояние.
  const orbits = swarms.map((w, i) => mothOrbits(w, i, seed));
  const scatter = swarms.map(() => 0);

  /** Случайное 0..1 этого существа: каждый вызов — следующий бросок. */
  const roll = (a: Animal) => hash(a.index, a.rolls++, seed);
  const between = (a: Animal, r: [number, number]) => r[0] + roll(a) * (r[1] - r[0]);

  let night = 0;
  let heroWas: { x: number; z: number } | null = null;
  let heroSpeed = 0;

  /**
   * Шаг к (tx, tz) (away — прочь от этой точки) со скоростью speed. Прямо нельзя — в обход под углом ±45° и ±90°.
   * Возвращает, удалось ли сдвинуться.
   */
  function step(a: Animal, tx: number, tz: number, speed: number, dt: number, away = false) {
    let dx = tx - a.x;
    let dz = tz - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return !away;
    dx /= len;
    dz /= len;
    if (away) {
      dx = -dx;
      dz = -dz;
    }
    const stepLen = (away ? speed * dt : Math.min(len, speed * dt)) * a.status.move;
    if (stepLen <= 0) return true; // опутан — это не «упёрся»
    for (const turn of [0, 0.785, -0.785, 1.571, -1.571]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const sx = dx * c - dz * s;
      const sz = dx * s + dz * c;
      const nx = a.x + sx * stepLen;
      const nz = a.z + sz * stepLen;
      if (ground.canStep(a.x, a.z, nx, nz)) {
        a.x = nx;
        a.z = nz;
        a.yaw = Math.atan2(sx, sz);
        return true;
      }
    }
    return false;
  }

  const face = (a: Animal, x: number, z: number) => (a.yaw = Math.atan2(x - a.x, z - a.z));

  /** Остановка: пасётся или стоит pause с. */
  function pause(a: Animal, now: number) {
    a.mode = roll(a) < a.b.graze ? 'graze' : 'idle';
    a.until = now + between(a, a.b.pause);
  }

  /** Новое место прогулки: вожак — у дома, остальные — рядом с вожаком (если он жив). */
  function wander(a: Animal, now: number) {
    const lead = a.leader && a.leader.mode !== 'dead' ? a.leader : null;
    const cx = lead ? lead.x : a.home.x;
    const cz = lead ? lead.z : a.home.z;
    const r = lead ? (a.b.follow ?? a.b.roam) * 0.6 : a.b.roam;
    const ang = roll(a) * Math.PI * 2;
    const rr = r * (0.3 + 0.7 * roll(a));
    a.tx = cx + Math.sin(ang) * rr;
    a.tz = cz + Math.cos(ang) * rr;
    a.mode = 'walk';
    a.until = now + 20;
  }

  function startFlee(a: Animal, fx: number, fz: number, now: number, from: 'hero' | 'predator' | 'hurt' | 'herd', events: FaunaEvent[]) {
    if (!a.b.fleeFor) return;
    const was = a.mode === 'flee';
    a.mode = 'flee';
    a.tx = fx;
    a.tz = fz;
    if (!was) {
      a.until = now + between(a, a.b.fleeFor);
      events.push({ type: 'flee', animal: a, from });
    }
  }

  /** Испуг одного поднимает стадо в радиусе alarm: бегут от той же угрозы. */
  function alarmHerd(a: Animal, now: number, events: FaunaEvent[]) {
    const r = a.b.alarm ?? 0;
    if (r <= 0) return;
    for (const o of list) {
      if (o === a || o.herd !== a.herd || o.mode === 'dead' || o.mode === 'flee') continue;
      if (dist(o.x, o.z, a.x, a.z) > r) continue;
      startFlee(o, a.tx, a.tz, now, 'herd', events);
    }
  }

  function hide(a: Animal, now: number, events: FaunaEvent[]) {
    const h = a.b.hide!;
    const until = now + between(a, h.seconds);
    if (a.mode === 'hide') a.until = Math.max(a.until, until); // уже в панцире — сидит дольше
    else {
      events.push({ type: 'hide', animal: a });
      a.mode = 'hide';
      a.until = until;
    }
  }

  function die(a: Animal, now: number, by: 'hero' | 'predator' | 'world', events: FaunaEvent[]) {
    a.hp = 0;
    a.mode = 'dead';
    a.deadAt = now;
    a.deaths++;
    events.push({ type: 'die', animal: a, by, loot: a.b.loot });
  }

  function revive(a: Animal) {
    a.x = a.spawn.x;
    a.z = a.spawn.z;
    a.yaw = a.spawn.rot;
    a.hp = a.maxHp;
    a.states.clear();
    a.mode = 'idle';
    a.until = 0;
    a.hurtUntil = -Infinity;
    a.dotShown = 0;
  }

  /** Самая близкая угроза, от которой надо бежать (или null). */
  function threatFor(a: Animal, view: FaunaView, sense: number): { x: number; z: number; from: 'hero' | 'predator' } | null {
    const b = a.b;
    let best: { x: number; z: number; from: 'hero' | 'predator' } | null = null;
    let bd = Infinity;
    const h = view.hero;
    if (h.alive && (b.flee || b.fleeRunning)) {
      const d = dist(a.x, a.z, h.x, h.z) / Math.max(0.05, h.hidden);
      const r = Math.max(b.flee ?? 0, heroSpeed > p.heroRun ? (b.fleeRunning ?? 0) : 0) * sense;
      if (d < r) {
        best = { x: h.x, z: h.z, from: 'hero' };
        bd = d;
      }
    }
    if (b.fleePredator) {
      for (const q of view.predators) {
        const d = dist(a.x, a.z, q.x, q.z);
        if (d < b.fleePredator * sense && d < bd) {
          best = { x: q.x, z: q.z, from: 'predator' };
          bd = d;
        }
      }
    }
    return best;
  }

  function think(a: Animal, view: FaunaView, now: number, dt: number, events: FaunaEvent[]) {
    const b = a.b;
    const h = view.hero;
    const dHero = h.alive ? dist(a.x, a.z, h.x, h.z) / Math.max(0.05, h.hidden) : Infinity;
    const sense = (a.mode === 'rest' ? (b.rest?.sense ?? 1) : 1) * a.status.sight;

    // Мохоспин: герой прямо рядом — в панцирь.
    if (b.hide && dHero < b.hide.near && a.mode !== 'hide') hide(a, now, events);

    // Угроза: бежать (и поднять стадо) или, если уже бежит, бежать от неё дальше.
    const threat = threatFor(a, view, sense);
    if (threat && a.mode !== 'hide') {
      const was = a.mode === 'flee';
      startFlee(a, threat.x, threat.z, now, threat.from, events);
      if (!was) alarmHerd(a, now, events);
    } else if (b.notice && dHero < b.notice * sense && (a.mode === 'idle' || a.mode === 'graze' || a.mode === 'walk' || a.mode === 'return' || a.mode === 'rest')) {
      if (a.mode !== 'alert') events.push({ type: 'alert', animal: a });
      a.mode = 'alert';
      a.until = now + 2.5;
    }

    switch (a.mode) {
      case 'flee': {
        if (now >= a.until || dist(a.x, a.z, a.tx, a.tz) > (b.safe ?? Infinity)) {
          a.mode = 'idle';
          a.until = now + between(a, b.calm ?? b.pause);
          return;
        }
        step(a, a.tx, a.tz, b.speed.run, dt, true);
        return;
      }
      case 'alert':
        if (h.alive) face(a, h.x, h.z);
        if (now >= a.until) pause(a, now);
        return;
      case 'hide':
        if (now >= a.until && dHero >= (b.hide?.near ?? 0)) pause(a, now);
        return;
      case 'rest':
        if (!b.rest || night < b.rest.night) pause(a, now);
        return;
      case 'walk':
      case 'return': {
        const d = dist(a.x, a.z, a.tx, a.tz);
        if (d < 0.5 || now >= a.until) {
          pause(a, now);
          return;
        }
        if (!step(a, a.tx, a.tz, b.speed.walk, dt)) pause(a, now); // упёрся — постоит и выберет другое место
        return;
      }
      default: {
        // idle / graze
        if (now < a.until) return;
        const away = dist(a.x, a.z, a.home.x, a.home.z);
        if (away > b.roam * 1.5 && !a.leader) {
          // Вожак далеко от дома (после бегства) — стадо идёт домой.
          a.mode = 'return';
          a.tx = a.home.x;
          a.tz = a.home.z;
          a.until = now + 120;
          return;
        }
        const lead = a.leader && a.leader.mode !== 'dead' ? a.leader : null;
        if (lead && (lead.mode === 'return' || dist(a.x, a.z, lead.x, lead.z) > (b.follow ?? Infinity))) {
          // Отстал от вожака — к нему.
          a.mode = lead.mode === 'return' ? 'return' : 'walk';
          a.tx = lead.x;
          a.tz = lead.z;
          a.until = now + 30;
          return;
        }
        if (b.rest && night >= b.rest.night && away < b.roam * 1.5) {
          a.mode = 'rest';
          return;
        }
        if (roll(a) < 0.45) pause(a, now);
        else wander(a, now);
      }
    }
  }

  /** Существа одного стада не стоят друг в друге. */
  function separate() {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.mode === 'dead') continue;
      for (let j = i + 1; j < list.length && list[j].herd === a.herd; j++) {
        const o = list[j];
        if (o.mode === 'dead') continue;
        const want = 0.9 * (a.scale + o.scale);
        const d = dist(a.x, a.z, o.x, o.z);
        if (d >= want || d < 1e-6) continue;
        const push = (want - d) / 2;
        const ux = (o.x - a.x) / d;
        const uz = (o.z - a.z) / d;
        if (ground.canStep(a.x, a.z, a.x - ux * push, a.z - uz * push)) {
          a.x -= ux * push;
          a.z -= uz * push;
        }
        if (ground.canStep(o.x, o.z, o.x + ux * push, o.z + uz * push)) {
          o.x += ux * push;
          o.z += uz * push;
        }
      }
    }
  }

  function tick(now: number, dt: number, view: FaunaView, events: FaunaEvent[]) {
    const h = view.hero;
    for (const a of list) {
      const far = dist(a.x, a.z, h.x, h.z);
      if (a.mode === 'dead') {
        // Туша лежит corpse с; оживает у дома через respawn с, если героя нет рядом.
        if (now - a.deadAt >= a.b.respawn && dist(a.spawn.x, a.spawn.z, h.x, h.z) > a.b.respawnFar) {
          revive(a);
          events.push({ type: 'respawn', animal: a });
        }
        continue;
      }
      // Далеко от героя и спокойно — стоит (как спящий лагерь врагов).
      if (far > p.wake && a.mode !== 'flee' && !a.states.size) continue;
      prune(a.states, now);
      statusOf(a.states, now, defs, a.status);
      if (a.status.paused) {
        for (const [tag, until] of a.states) if (!defs[tag]?.paused) a.states.set(tag, until + dt);
        a.until += dt;
        continue;
      }
      if (a.status.dps > 0) {
        a.hp -= a.status.dps * dt;
        a.dotShown += a.status.dps * dt;
        if (a.dotShown >= 1) {
          const amount = Math.floor(a.dotShown);
          a.dotShown -= amount;
          events.push({ type: 'dot', animal: a, amount });
        }
        if (a.hp <= 0) {
          die(a, now, 'world', events);
          continue;
        }
        // Горит — бежит или прячется.
        if (a.b.hide && a.mode !== 'hide') hide(a, now, events);
        else if (a.mode !== 'flee' && a.b.fleeFor) {
          startFlee(a, a.x - Math.sin(a.yaw), a.z - Math.cos(a.yaw), now, 'hurt', events);
          alarmHerd(a, now, events);
        }
      }
      if (!a.status.act && a.mode !== 'flee') continue; // оглушён — стоит
      think(a, view, now, dt, events);
    }
    separate();
    // Мотыльки: герой у края роя — разлетаются, потом собираются.
    const m = p.moths;
    swarms.forEach((w, i) => {
      const near = h.alive && dist(h.x, h.z, w.x, w.z) < w.radius + m.scatter;
      scatter[i] += ((near ? 1 : 0) - scatter[i]) * Math.min(1, dt * (near ? m.flee : m.gather));
    });
  }

  const preyList: PreyView[] = [];

  return {
    list,
    swarms,
    orbits,
    /** Разлёт роёв 0…1 (по номеру роя). */
    scatter,

    /** Доля ночи 0…1 на последнем шаге. */
    get night() {
      return night;
    },

    /** Яркость мотыльков сейчас (день → ночь). */
    get glow() {
      return p.moths.glow.day + (p.moths.glow.night - p.moths.glow.day) * night;
    },

    /** Множитель радиуса роёв сейчас (ночью шире). */
    get wide() {
      return 1 + p.moths.wider * night;
    },

    /** Шаг мира существ. dt дробится на шаги не длиннее 0,1 с. */
    update(now: number, dt: number, view: FaunaView): FaunaEvent[] {
      const events: FaunaEvent[] = [];
      night = nightness(view.hour ?? 12, p.day);
      const h = view.hero;
      heroSpeed = heroWas && dt > 0 ? dist(heroWas.x, heroWas.z, h.x, h.z) / dt : 0;
      heroWas = { x: h.x, z: h.z };
      const steps = Math.max(1, Math.ceil(dt / 0.1 - 1e-9));
      const s = dt / steps;
      for (let i = 0; i < steps; i++) tick(now - dt + s * (i + 1), s, view, events);
      return events;
    },

    /**
     * Удар по существу: amount урона из точки (fx, fz). by — кто бьёт (для добычи и журнала).
     * Росолень убегает (и стадо с ним), мохоспин прячется в панцирь (в панцире урон × hide.damage).
     */
    hurt(a: Animal, amount: number, fx: number, fz: number, now: number, by: 'hero' | 'predator' = 'hero'): FaunaEvent[] {
      const events: FaunaEvent[] = [];
      if (a.mode === 'dead' || amount <= 0) return events;
      const shell = a.mode === 'hide' && a.b.hide ? a.b.hide.damage : 1;
      const taken = amount * a.status.damage * shell;
      a.hp -= taken;
      a.hurtUntil = now + a.b.hurt;
      events.push({ type: 'hurt', animal: a, amount: taken });
      if (a.hp <= 0) {
        die(a, now, by, events);
        return events;
      }
      if (a.b.hide) hide(a, now, events);
      else if (a.b.fleeFor) {
        const was = a.mode === 'flee';
        startFlee(a, fx, fz, now, 'hurt', events);
        if (!was) alarmHerd(a, now, events);
      }
      return events;
    },

    /** Состояние на существо (из реакции или действия заклинания). */
    addState(a: Animal, tag: string, now: number, seconds?: number) {
      addState(a.states, tag, now, defs, seconds);
      statusOf(a.states, now, defs, a.status);
    },

    byId(id: string) {
      return byId.get(id) ?? null;
    },

    /** Добыча для хищников: живые существа и туши (пока лежат). Список переиспользуется. */
    prey(now: number): readonly PreyView[] {
      preyList.length = 0;
      for (const a of list) {
        if (a.mode === 'dead' && now - a.deadAt > a.b.corpse) continue;
        preyList.push({ id: a.id, species: a.species, x: a.x, z: a.z, dead: a.mode === 'dead' });
      }
      return preyList;
    },

    /** Лежит ли туша (павший виден corpse с). */
    corpseShown(a: Animal, now: number) {
      return a.mode !== 'dead' || now - a.deadAt <= a.b.corpse;
    },

    reset() {
      for (const a of list) revive(a);
      scatter.fill(0);
      heroWas = null;
    },
  };
}

export type Fauna = ReturnType<typeof createFauna>;

/** Проверка data/creatures.json → behavior: виды, метки, числа, таблицы добычи. */
export function validateFauna(p: FaunaParams, species: Record<string, { enemy: string | null }>, knownTags: Set<string>, lootTables: Set<string>): string[] {
  const problems: string[] = [];
  const pos = (x: unknown) => typeof x === 'number' && x > 0;
  const range = (r: unknown) => Array.isArray(r) && r.length === 2 && r[0] >= 0 && r[1] >= r[0];
  if (!pos(p.wake)) problems.push('behavior.wake должен быть > 0');
  if (!range(p.day?.dawn) || !range(p.day?.dusk) || p.day.dawn[1] > p.day.dusk[0]) problems.push('behavior.day: dawn и dusk — [начало, конец], рассвет раньше заката');
  for (const [id, b] of Object.entries(p.species)) {
    const where = `behavior.species.${id}`;
    if (!species[id]) problems.push(`${where}: нет такого вида в species`);
    else if (species[id].enemy) problems.push(`${where}: враг — его поведение в combat.json`);
    for (const f of ['hp', 'roam', 'corpse', 'respawn'] as const) if (!pos(b[f])) problems.push(`${where}: ${f} должен быть > 0`);
    if (!pos(b.speed?.walk) || !pos(b.speed?.run)) problems.push(`${where}: speed.walk и speed.run > 0`);
    if (!range(b.pause)) problems.push(`${where}: pause — [от, до]`);
    if (!(b.graze >= 0 && b.graze <= 1)) problems.push(`${where}: graze — доля 0…1`);
    for (const t of b.tags) if (!knownTags.has(t)) problems.push(`${where}: неизвестная метка ${t}`);
    if (!lootTables.has(b.loot)) problems.push(`${where}: нет таблицы добычи ${b.loot} в loot.json`);
    if (b.fleeFor && !range(b.fleeFor)) problems.push(`${where}: fleeFor — [от, до]`);
    if (b.fleeFor && b.notice !== undefined && b.flee !== undefined && b.notice < b.flee) problems.push(`${where}: notice меньше flee — существо убежит, не заметив`);
    if (b.hide && !(b.hide.damage >= 0 && b.hide.damage <= 1)) problems.push(`${where}: hide.damage — доля 0…1`);
  }
  return problems;
}
