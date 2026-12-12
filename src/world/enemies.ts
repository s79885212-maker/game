// Враги: лагеря на точках области и простой ИИ — без движка (как ходьба), чтобы им пользовались и
// песочница, и тесты, а потом его можно было повторить в Unity.
//
// Каждый враг — небольшой автомат:
//   idle    — стоит у дома (болотник прячется под водой), ждёт героя;
//   chase   — заметил героя: бежит к нему (маг держит дистанцию);
//   windup  — замах или каст: видно, что сейчас будет, — можно отойти или сбить (оглушить);
//   return  — бросил погоню (далеко от дома, герой пропал или упёрся в стену), идёт домой и лечится;
//   flee    — мало здоровья: бежит домой;
//   dead    — повержен; лагерь оживает через camp.respawn с, если героя нет рядом.
// Подчинённый (состояние с turned: true — явление «Подчинить») дерётся за героя: бьёт ближайшего
// неподчинённого врага, а без цели держится рядом с героем; остальные враги бьют его, если он ближе героя.
// Остановленный (состояние с paused: true — явление «Остановить») замирает целиком: не ходит, не бьёт,
// его замах, перерыв и другие состояния ждут (огонь на нём не жжёт, путы не кончаются).
// Числа — data/combat.json. Движение — по правилу шага героя (walk.ts): склоны, брод, стволы.
// Маг колдует той же магией, что герой: заклинание считает ядро (подставляет вызывающий — tools.spell).

import type { Area } from './area.ts';
import type { Walker } from './walk.ts';
import { addState, prune, statusOf } from './status.ts';
import type { StateDefs, States, Status } from './status.ts';

export interface Attack {
  damage: number;
  reach: number;
  /** Замах, с: в это время видно, что враг сейчас ударит. */
  windup: number;
  cooldown: number;
}

export interface EnemySpellDef {
  /** Заклинание новой магии (блоки src/spell/). */
  chain: string;
  /** hurt — только когда здоровья меньше половины (лечение). */
  when?: 'hurt';
}

export interface EnemyKind {
  id: string;
  name: string;
  hp: number;
  tags: string[];
  speed: number;
  sight: number;
  leash: number;
  flee?: number;
  attack?: Attack;
  spells?: EnemySpellDef[];
  range?: number;
  keep?: number;
  habitat?: string[];
  lurk?: boolean;
  parts: unknown[];
}

export interface Camp {
  point: string;
  spread: number;
  units: { kind: string; count: number }[];
  respawn: number;
  respawnFar: number;
}

export interface AiParams {
  wake: number;
  alert: number;
  giveUp: number;
  corpse: number;
  spellSpread: number;
}

/**
 * Заклинание врага, посчитанное ядром магии. result — сам результат каста (для картинки и для
 * запаса энергии), остальное — то, что нужно ИИ.
 */
export interface EnemySpell {
  chain: string;
  result: { cost: number; form?: string | null; cooldown?: number };
  castTime: number;
  power: number;
  tags: string[];
  /** Состояния и толчки на цель (applies у действий + метки из реакций заклинания). */
  states: string[];
  push: number;
  /** enemy — автонаводка (не увернуться), forward — по линии (можно уйти в сторону), self — на себя. */
  aim: 'enemy' | 'forward' | 'self';
  support: boolean;
}

/** Запас маны врага-мага — тот же, что у героя (src/spell/caster.ts). */
export interface SpellPool {
  check(result: EnemySpell['result'], now: number): { ok: boolean };
  spend(result: EnemySpell['result'], now: number): void;
  reset(): void;
}

export interface EnemyTools {
  /** Метки места с учётом магии (лёд снимает wet — болотник не пройдёт). */
  tagsAt(x: number, z: number): string[];
  /** Что место делает со стоящим на нём: огонь жжёт, ток оглушает. */
  harmAt(x: number, z: number): { dps: number; adds?: string } | null;
  /** Заклинание → то, что нужно ИИ (или строка-ошибка). */
  spell(chain: string): EnemySpell | string;
  pool(): SpellPool;
}

export type EnemyMode = 'idle' | 'chase' | 'windup' | 'return' | 'flee' | 'dead';

export interface Enemy {
  id: string;
  type: EnemyKind;
  camp: number;
  spawn: { x: number; z: number };
  x: number;
  z: number;
  /** Куда смотрит: модель смотрит в −z при yaw = 0, как маг в песочнице. */
  yaw: number;
  hp: number;
  maxHp: number;
  tags: string[];
  states: States;
  status: Status;
  mode: EnemyMode;
  /** Конец замаха или каста. */
  actAt: number;
  /** Раньше этого не атакует снова. */
  readyAt: number;
  /** Что готовит: удар или заклинание (цепочку видно над головой). */
  action: { kind: 'attack' } | { kind: 'spell'; spell: EnemySpell; dirX: number; dirZ: number; fromX: number; fromZ: number } | null;
  stuckFor: number;
  deadAt: number;
  /** Болотник вынырнул (или враг не прячется). */
  surfaced: boolean;
  spellTurn: number;
  pool: SpellPool | null;
  /** Накопленный урон от огня и т. п. — показывается целыми числами. */
  dotShown: number;
  /** Был ли подчинён на прошлом шаге — чтобы заметить переход (событие turned). */
  wasTurned: boolean;
}

/** Что произошло за шаг — песочница показывает, бой (combat.ts) считает урон герою. */
export type EnemyEvent =
  | { type: 'notice'; enemy: Enemy }
  | { type: 'windup'; enemy: Enemy }
  | { type: 'attack'; enemy: Enemy; hit: boolean; damage: number; decoy?: string; victim?: Enemy }
  | { type: 'cast'; enemy: Enemy; spell: EnemySpell; hit: boolean; toX: number; toZ: number; decoy?: string; victim?: Enemy }
  | { type: 'turned'; enemy: Enemy; on: boolean }
  | { type: 'interrupt'; enemy: Enemy }
  | { type: 'dot'; enemy: Enemy; amount: number }
  | { type: 'die'; enemy: Enemy }
  | { type: 'respawn'; camp: number };

/** Что враги знают о герое. */
export interface HeroView {
  x: number;
  z: number;
  alive: boolean;
  /** Множитель дальности, на которой героя видно (в пару — меньше). */
  hidden: number;
  /** Призванные существа героя (src/world/allies.ts): враг бьёт того, кто ближе, — героя или существо. */
  decoys?: readonly { id: string; x: number; z: number }[];
}

/** Кого враг сейчас бьёт: героя, существо-приманку (decoy) или другого врага (victim — подчинённый или тот, кого бьёт подчинённый). */
interface Target extends HeroView {
  decoy?: string;
  victim?: Enemy;
}

/** Держится рядом с героем подчинённый без цели, м. */
const TURNED_FOLLOW = 3;

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

export function createEnemies(area: Area, kinds: EnemyKind[], camps: Camp[], ai: AiParams, defs: StateDefs, walker: Walker, tools: EnemyTools) {
  const kindById = new Map(kinds.map((k) => [k.id, k]));
  const points = new Map(area.points.map((p) => [p.id, p]));
  const list: Enemy[] = [];
  /** Сколько сейчас подчинённых (без них враги не ищут, кого ещё бить). */
  let turnedCount = 0;
  const campState = camps.map((c) => {
    const [cx, cz] = points.get(c.point)!.pos;
    return { def: c, x: cx, z: cz, members: [] as Enemy[], respawnAt: Infinity };
  });

  const habitatOk = (k: EnemyKind, x: number, z: number) => !k.habitat || tools.tagsAt(x, z).some((t) => k.habitat!.includes(t));
  const standOk = (k: EnemyKind, x: number, z: number) => walker.canStand(x, z) && habitatOk(k, x, z);

  /** Ближайшее к (x, z) место, где враг может стоять: по спирали шагом 0,5 м, до 12 м. */
  function findSpot(k: EnemyKind, x: number, z: number) {
    if (standOk(k, x, z)) return { x, z };
    for (let r = 0.5; r <= 12; r += 0.5) {
      const n = Math.ceil((2 * Math.PI * r) / 0.5);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (standOk(k, px, pz)) return { x: px, z: pz };
      }
    }
    return { x, z };
  }

  campState.forEach((c, ci) => {
    const total = c.def.units.reduce((s, u) => s + u.count, 0);
    let i = 0;
    for (const u of c.def.units) {
      const k = kindById.get(u.kind)!;
      for (let j = 0; j < u.count; j++, i++) {
        const a = (i / Math.max(1, total)) * Math.PI * 2;
        const spot = findSpot(k, c.x + Math.cos(a) * c.def.spread, c.z + Math.sin(a) * c.def.spread);
        const e: Enemy = {
          id: `${c.def.point}:${i}`,
          type: k,
          camp: ci,
          spawn: spot,
          x: spot.x,
          z: spot.z,
          yaw: a,
          hp: k.hp,
          maxHp: k.hp,
          tags: k.tags,
          states: new Map(),
          status: statusOf(new Map(), 0, defs),
          mode: 'idle',
          actAt: 0,
          readyAt: 0,
          action: null,
          stuckFor: 0,
          deadAt: -Infinity,
          surfaced: !k.lurk,
          spellTurn: 0,
          pool: k.spells?.length ? tools.pool() : null,
          dotShown: 0,
          wasTurned: false,
        };
        list.push(e);
        c.members.push(e);
      }
    }
  });

  // Заклинания магов считаются один раз: цепочка из данных не меняется.
  const spellCache = new Map<string, EnemySpell>();
  const spellOf = (chain: string) => {
    if (!spellCache.has(chain)) {
      const s = tools.spell(chain);
      if (typeof s === 'string') throw new Error(`combat.json: заклинание врага ${chain}: ${s}`);
      spellCache.set(chain, s);
    }
    return spellCache.get(chain)!;
  };

  function revive(e: Enemy) {
    e.x = e.spawn.x;
    e.z = e.spawn.z;
    e.hp = e.maxHp;
    e.states.clear();
    e.mode = 'idle';
    e.action = null;
    e.stuckFor = 0;
    e.readyAt = 0;
    e.dotShown = 0;
    e.wasTurned = false;
    e.surfaced = !e.type.lurk;
    e.pool?.reset();
  }

  /**
   * Шаг к (tx, tz) со скоростью speed·dt. Прямо нельзя — пробуем в обход под углом ±45° и ±90°.
   * Возвращает, удалось ли сдвинуться.
   */
  function stepToward(e: Enemy, tx: number, tz: number, dt: number, away = false) {
    let dx = tx - e.x;
    let dz = tz - e.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return true;
    dx /= len;
    dz /= len;
    if (away) {
      dx = -dx;
      dz = -dz;
    }
    const stepLen = Math.min(len, e.type.speed * e.status.move * dt);
    if (stepLen <= 0) return true; // стоит в путах — это не «упёрся»
    for (const turn of [0, 0.785, -0.785, 1.571, -1.571]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const sx = dx * c - dz * s;
      const sz = dx * s + dz * c;
      const nx = e.x + sx * stepLen;
      const nz = e.z + sz * stepLen;
      if (walker.canStep(e.x, e.z, nx, nz) && habitatOk(e.type, nx, nz)) {
        e.x = nx;
        e.z = nz;
        e.yaw = Math.atan2(-sx, -sz);
        return true;
      }
    }
    return false;
  }

  const face = (e: Enemy, x: number, z: number) => (e.yaw = Math.atan2(-(x - e.x), -(z - e.z)));

  /** Следующее заклинание мага: лечение, если ранен; иначе по кругу из тех, на что хватает энергии. */
  function pickSpell(e: Enemy, now: number) {
    const spells = e.type.spells ?? [];
    const hurt = e.hp < e.maxHp / 2;
    if (hurt) {
      const heal = spells.find((s) => s.when === 'hurt');
      if (heal && e.pool!.check(spellOf(heal.chain).result, now).ok) return spellOf(heal.chain);
    }
    const attacks = spells.filter((s) => s.when !== 'hurt');
    for (let k = 0; k < attacks.length; k++) {
      const s = spellOf(attacks[(e.spellTurn + k) % attacks.length].chain);
      if (e.pool!.check(s.result, now).ok) {
        e.spellTurn = (e.spellTurn + k + 1) % attacks.length;
        return s;
      }
    }
    return null;
  }

  function alertCamp(e: Enemy, events: EnemyEvent[]) {
    for (const m of campState[e.camp].members) {
      if (m.mode !== 'idle' || dist(m.x, m.z, e.x, e.z) > ai.alert) continue;
      m.mode = 'chase';
      m.surfaced = true;
      events.push({ type: 'notice', enemy: m });
    }
  }

  /** Ближайший из героя и его существ; существо — только если враг его видит. Без существ — сам герой. */
  function targetFor(e: Enemy, hero: HeroView): Target {
    if (!hero.decoys?.length && !turnedCount) return hero;
    let best: Target = hero;
    let bd = hero.alive ? dist(e.x, e.z, hero.x, hero.z) / Math.max(0.05, hero.hidden) : Infinity;
    const sight = e.type.sight * e.status.sight;
    for (const d of hero.decoys ?? []) {
      const dd = dist(e.x, e.z, d.x, d.z);
      if (dd < bd && dd < sight) {
        best = { x: d.x, z: d.z, alive: true, hidden: 1, decoy: d.id };
        bd = dd;
      }
    }
    // Перешедший на сторону героя — тоже враг (свои его бьют).
    for (const o of list) {
      if (o === e || o.mode === 'dead' || !o.status.turned) continue;
      const dd = dist(e.x, e.z, o.x, o.z);
      if (dd < bd && dd < sight) {
        best = { x: o.x, z: o.z, alive: true, hidden: 1, victim: o };
        bd = dd;
      }
    }
    return best;
  }

  /** Цель подчинённого: ближайший видимый неподчинённый живой враг (любого лагеря) или null. */
  function victimFor(e: Enemy): Target | null {
    let best: Enemy | null = null;
    let bd = e.type.sight * e.status.sight;
    for (const o of list) {
      if (o === e || o.mode === 'dead' || o.status.turned || !o.surfaced) continue;
      const d = dist(e.x, e.z, o.x, o.z);
      if (d < bd) {
        best = o;
        bd = d;
      }
    }
    return best ? { x: best.x, z: best.z, alive: true, hidden: 1, victim: best } : null;
  }

  /** Шаг подчинённого: бьёт врага героя тем же ИИ погони, без цели — идёт за героем. */
  function thinkTurned(e: Enemy, hero: HeroView, now: number, dt: number, events: EnemyEvent[]) {
    e.surfaced = true;
    const t = victimFor(e);
    if (t) {
      if (e.mode !== 'windup') e.mode = 'chase';
      think(e, t, now, dt, events);
      return;
    }
    if (e.mode === 'windup') {
      e.action = null; // бить некого — замах впустую
    }
    e.mode = 'chase';
    if (dist(e.x, e.z, hero.x, hero.z) > TURNED_FOLLOW) stepToward(e, hero.x, hero.z, dt);
  }

  /** Конец замаха: удар или заклинание срабатывает. Попало ли — решает, где цель сейчас. */
  function release(e: Enemy, hero: Target, now: number, events: EnemyEvent[]) {
    const a = e.action!;
    e.action = null;
    e.mode = 'chase';
    if (a.kind === 'attack') {
      const atk = e.type.attack!;
      const hit = hero.alive && dist(e.x, e.z, hero.x, hero.z) <= atk.reach * 1.25;
      events.push({ type: 'attack', enemy: e, hit, damage: atk.damage, decoy: hero.decoy, victim: hero.victim });
      e.readyAt = now + atk.cooldown;
      return;
    }
    const s = a.spell;
    e.pool!.spend(s.result, now);
    e.readyAt = now + Math.max(0.8, s.result.cooldown);
    if (s.aim === 'self') {
      if (s.support) e.hp = Math.min(e.maxHp, e.hp + s.power);
      events.push({ type: 'cast', enemy: e, spell: s, hit: true, toX: e.x, toZ: e.z });
      return;
    }
    const range = e.type.range ?? 20;
    let hit = hero.alive;
    let toX = hero.x;
    let toZ = hero.z;
    if (s.aim === 'forward') {
      // По линии, заданной в начале каста: ушёл с неё — промах.
      const vx = hero.x - a.fromX;
      const vz = hero.z - a.fromZ;
      const along = vx * a.dirX + vz * a.dirZ;
      const side = Math.abs(vx * a.dirZ - vz * a.dirX);
      hit &&= along > 0 && along <= range && side <= ai.spellSpread;
      if (!hit) {
        toX = a.fromX + a.dirX * range;
        toZ = a.fromZ + a.dirZ * range;
      }
    } else {
      hit &&= dist(e.x, e.z, hero.x, hero.z) <= range * 1.2;
    }
    events.push({ type: 'cast', enemy: e, spell: s, hit, toX, toZ, decoy: hero.decoy, victim: hero.victim });
  }

  function think(e: Enemy, hero: Target, now: number, dt: number, events: EnemyEvent[]) {
    const k = e.type;
    const d = dist(e.x, e.z, hero.x, hero.z);
    const home = dist(e.x, e.z, e.spawn.x, e.spawn.z);

    if (e.mode === 'windup') {
      if (!e.status.act) {
        // Оглушили или сбили с ног во время замаха — удар сорвался.
        e.action = null;
        e.mode = 'chase';
        e.readyAt = now + 0.5;
        events.push({ type: 'interrupt', enemy: e });
      } else if (now >= e.actAt) release(e, hero, now, events);
      return;
    }

    if (e.mode === 'idle') {
      if (k.lurk) e.surfaced = hero.alive && d < k.sight * hero.hidden;
      if (hero.alive && d < k.sight * e.status.sight * hero.hidden) {
        e.mode = 'chase';
        e.surfaced = true;
        events.push({ type: 'notice', enemy: e });
        alertCamp(e, events);
      }
      return;
    }

    if (e.mode === 'chase' && !e.status.turned) {
      if (!hero.alive || home > k.leash || d > k.leash * 1.5) e.mode = 'return';
      else if (k.flee && e.hp < e.maxHp * k.flee) e.mode = 'flee';
    }

    if (e.mode === 'return' || e.mode === 'flee') {
      if (home < 0.6) {
        e.mode = 'idle';
        e.hp = e.maxHp; // дома зализывает раны
        e.stuckFor = 0;
        e.surfaced = !k.lurk;
        return;
      }
      if (stepToward(e, e.spawn.x, e.spawn.z, dt)) e.stuckFor = 0;
      else if ((e.stuckFor += dt) > ai.giveUp * 3) {
        // Застрял по дороге домой (например, лёд растаял и путь закрыт) — просто возвращается.
        e.x = e.spawn.x;
        e.z = e.spawn.z;
      }
      return;
    }

    // chase
    const canAct = e.status.act && now >= e.readyAt;
    if (k.spells?.length) {
      const range = k.range ?? 20;
      if (canAct && d <= range) {
        const s = pickSpell(e, now);
        if (s) {
          face(e, hero.x, hero.z);
          e.mode = 'windup';
          e.actAt = now + s.castTime;
          e.action = { kind: 'spell', spell: s, dirX: (hero.x - e.x) / (d || 1), dirZ: (hero.z - e.z) / (d || 1), fromX: e.x, fromZ: e.z };
          events.push({ type: 'windup', enemy: e });
          return;
        }
      }
      const keep = k.keep ?? range / 2;
      if (d < keep * 0.8) stepToward(e, hero.x, hero.z, dt, true);
      else if (d > range * 0.85) stepToward(e, hero.x, hero.z, dt);
      else face(e, hero.x, hero.z);
      return;
    }
    const atk = k.attack;
    if (atk && d <= atk.reach) {
      face(e, hero.x, hero.z);
      if (canAct) {
        e.mode = 'windup';
        e.actAt = now + atk.windup;
        e.action = { kind: 'attack' };
        events.push({ type: 'windup', enemy: e });
      }
      return;
    }
    if (stepToward(e, hero.x, hero.z, dt)) e.stuckFor = 0;
    else if ((e.stuckFor += dt) > ai.giveUp && !e.status.turned) e.mode = 'return';
  }

  /** Враги не стоят друг в друге: близкие расталкиваются (только свои, в лагере 1–3 врага). */
  function separate(members: Enemy[]) {
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i];
        const b = members[j];
        if (a.mode === 'dead' || b.mode === 'dead') continue;
        const d = dist(a.x, a.z, b.x, b.z);
        if (d >= 1.1 || d < 1e-6) continue;
        const push = (1.1 - d) / 2;
        const ux = (b.x - a.x) / d;
        const uz = (b.z - a.z) / d;
        if (walker.canStep(a.x, a.z, a.x - ux * push, a.z - uz * push) && habitatOk(a.type, a.x - ux * push, a.z - uz * push)) {
          a.x -= ux * push;
          a.z -= uz * push;
        }
        if (walker.canStep(b.x, b.z, b.x + ux * push, b.z + uz * push) && habitatOk(b.type, b.x + ux * push, b.z + uz * push)) {
          b.x += ux * push;
          b.z += uz * push;
        }
      }
    }
  }

  return {
    list,
    camps: campState,

    /** Шаг мира врагов. dt — секунды с прошлого шага (не больше 0,1 — иначе дробите). */
    update(now: number, dt: number, hero: HeroView): EnemyEvent[] {
      const events: EnemyEvent[] = [];
      turnedCount = 0;
      for (const e of list) if (e.mode !== 'dead' && e.status.turned) turnedCount++;
      campState.forEach((c, ci) => {
        const far = dist(c.x, c.z, hero.x, hero.z);
        if (c.respawnAt <= now) {
          if (far > c.def.respawnFar) {
            c.members.forEach(revive);
            c.respawnAt = Infinity;
            events.push({ type: 'respawn', camp: ci });
          } else c.respawnAt = now + 5; // герой рядом — подождём
        }
        // Далеко от героя и все дома — лагерь спит (подчинённого рядом с героем это не касается).
        if (far > ai.wake && c.members.every((m) => m.mode === 'idle' || m.mode === 'dead')) return;
        for (const e of c.members) {
          if (e.mode === 'dead') continue;
          prune(e.states, now);
          statusOf(e.states, now, defs, e.status);
          if (e.wasTurned !== e.status.turned) {
            e.wasTurned = e.status.turned;
            // Перешёл на сторону героя или очнулся: замах сбрасывается, очнувшийся бросается на героя.
            e.action = null;
            e.mode = 'chase';
            events.push({ type: 'turned', enemy: e, on: e.status.turned });
          }
          if (e.status.paused) {
            for (const [tag, until] of e.states) if (!defs[tag]?.paused) e.states.set(tag, until + dt);
            e.actAt += dt;
            e.readyAt += dt;
            continue;
          }
          // Урон от состояний (горит) и от места (стоит в огне).
          const harm = tools.harmAt(e.x, e.z);
          if (harm?.adds) addState(e.states, harm.adds, now, defs);
          const dps = e.status.dps + (harm?.dps ?? 0);
          if (dps > 0) {
            e.hp -= dps * dt;
            e.dotShown += dps * dt;
            if (e.dotShown >= 1) {
              const amount = Math.floor(e.dotShown);
              e.dotShown -= amount;
              events.push({ type: 'dot', enemy: e, amount });
            }
            if (e.mode === 'idle') e.mode = 'chase'; // огонь будит
          }
          if (e.hp <= 0) {
            e.hp = 0;
            e.mode = 'dead';
            e.action = null;
            e.deadAt = now;
            events.push({ type: 'die', enemy: e });
            if (c.members.every((m) => m.mode === 'dead')) c.respawnAt = now + c.def.respawn;
            continue;
          }
          if (e.status.turned) thinkTurned(e, hero, now, dt, events);
          else think(e, targetFor(e, hero), now, dt, events);
        }
        separate(c.members);
      });
      return events;
    },

    /** Героя ранили этого врага — он и соседи в погоне, даже если героя не видели. */
    provoke(e: Enemy) {
      if (e.mode !== 'idle') return [];
      const events: EnemyEvent[] = [];
      e.mode = 'chase';
      e.surfaced = true;
      events.push({ type: 'notice', enemy: e });
      alertCamp(e, events);
      return events;
    },

    /** Состояние на врага (из реакции или действия заклинания). */
    addState(e: Enemy, tag: string, now: number, seconds?: number) {
      addState(e.states, tag, now, defs, seconds);
      statusOf(e.states, now, defs, e.status);
    },

    /**
     * Антимагия (явление «Развеять»): снять магические состояния и сорвать заклинание, которое враг готовит.
     * Возвращает, что снято и сорвано ли.
     */
    dispel(e: Enemy, states: string[], now: number): { removed: string[]; interrupted: boolean } {
      const removed = states.filter((s) => e.states.delete(s));
      const interrupted = e.action?.kind === 'spell';
      if (interrupted) {
        e.action = null;
        e.mode = 'chase';
        e.readyAt = now + 0.8;
      }
      statusOf(e.states, now, defs, e.status);
      return { removed, interrupted };
    },

    /** Толчок: на meters от точки (fx, fz) (минус — к ней), полуметровыми шагами, пока можно. */
    push(e: Enemy, fx: number, fz: number, meters: number) {
      let dx = e.x - fx;
      let dz = e.z - fz;
      const len = Math.hypot(dx, dz) || 1;
      dx = (dx / len) * Math.sign(meters);
      dz = (dz / len) * Math.sign(meters);
      const steps = Math.min(Math.round(Math.abs(meters) / 0.5), meters < 0 ? Math.floor((len - 1) / 0.5) : Infinity);
      for (let i = 0; i < steps; i++) {
        const nx = e.x + dx * 0.5;
        const nz = e.z + dz * 0.5;
        if (!walker.canStep(e.x, e.z, nx, nz) || !habitatOk(e.type, nx, nz)) break;
        e.x = nx;
        e.z = nz;
      }
    },

    /** Поставить врага в точку (обмен местами), если там можно стоять. */
    place(e: Enemy, x: number, z: number) {
      if (standOk(e.type, x, z)) {
        e.x = x;
        e.z = z;
      }
    },

    /** Герой погиб: все живые враги возвращаются домой здоровыми. */
    calmDown() {
      for (const e of list) if (e.mode !== 'dead') revive(e);
    },

    /** Сброс сцены: все живы и дома. */
    reset() {
      for (const e of list) revive(e);
      for (const c of campState) c.respawnAt = Infinity;
    },
  };
}

export type Enemies = ReturnType<typeof createEnemies>;
