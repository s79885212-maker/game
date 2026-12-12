// Призванные существа — союзники мага (явление «Призвать», src/spell/summon.ts). Без движка, как враги:
// песочница и тесты вызывают update каждый кадр и показывают события.
//
// Каждое существо — маленький автомат:
//   follow — держится рядом с магом (не дальше spec.follow), ждёт врага;
//   chase  — заметил цель (не дальше spec.sight от себя и spec.leash от мага): бежит к ней;
//   windup — замах: через spec.windup удар, если цель ещё рядом;
//   gone   — кончилась энергия (spec.lasts) или его убили.
// Цели даёт вызывающий: манекены полигона или враги долины — существу всё равно, кого бить.
// Урон, реакции меток и состояния цели считает вызывающий по событию strike (как удар мечом).
// Враги видят существ как приманку (enemies.ts → HeroView.decoys) и бьют их — тогда вызывающий зовёт hurt.

/** Что нужно существу — совместимо с Summon из src/spell/summon.ts. */
export interface AllySpec {
  name: string;
  tags: string[];
  applies: string[];
  hp: number;
  damage: number;
  speed: number;
  reach: number;
  windup: number;
  cooldown: number;
  sight: number;
  follow: number;
  leash: number;
  lasts: number;
  /** Иллюзия: не бьёт — только отвлекает (бежит к цели, враги бросаются на неё). */
  illusion?: boolean;
}

/** Вид павшего врага — то, из чего встаёт дух (combat.json → enemies). */
export interface FallenKind {
  name: string;
  hp: number;
  tags: string[];
  speed: number;
  sight: number;
  attack?: { damage: number; reach: number; windup: number; cooldown: number };
}

/**
 * Дух павшего (временное воскрешение, src/spell/world.ts → raiseFromSpell): здоровье — hpShare от полного,
 * удар — свой (у мага без удара — touchDamage), живёт seconds. follow и leash — как у призванных существ.
 */
export function specFromFallen(
  kind: FallenKind,
  raise: { seconds: number; hpShare: number; touchDamage: number },
  base: { reach: number; windup: number; cooldown: number; follow: number; leash: number },
): AllySpec {
  const a = kind.attack;
  return {
    name: `Дух: ${kind.name}`,
    tags: kind.tags,
    applies: [],
    hp: Math.max(1, Math.round(kind.hp * raise.hpShare)),
    damage: a?.damage ?? raise.touchDamage,
    speed: kind.speed,
    reach: a?.reach ?? base.reach,
    windup: a?.windup ?? base.windup,
    cooldown: a?.cooldown ?? base.cooldown,
    sight: kind.sight,
    follow: base.follow,
    leash: base.leash,
    lasts: raise.seconds,
  };
}

/** Цель для существа: id — чтобы вызывающий нашёл, кого ранить. */
export interface AllyTarget {
  id: string;
  x: number;
  z: number;
  alive: boolean;
}

export type AllyMode = 'follow' | 'chase' | 'windup' | 'gone';

export interface Ally {
  id: string;
  spec: AllySpec;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  mode: AllyMode;
  /** Когда призвано и когда исчезнет. */
  born: number;
  until: number;
  target: AllyTarget | null;
  actAt: number;
  readyAt: number;
}

export type AllyEvent =
  | { type: 'windup'; ally: Ally; target: AllyTarget }
  | { type: 'strike'; ally: Ally; target: AllyTarget; damage: number; hit: boolean }
  | { type: 'gone'; ally: Ally; why: 'time' | 'killed' | 'replaced' };

/** Можно ли шагнуть (правило шага walk.ts); нет — ходит свободно (полигон). */
export type StepFn = (ax: number, az: number, bx: number, bz: number) => boolean;

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** limit — сколько существ сразу (world.json → summon.limit): новое вытесняет самое старое. */
export function createAllies(limit: number, canStep: StepFn | null = null) {
  const list: Ally[] = [];
  let next = 1;

  /** Шаг к (tx, tz); прямо нельзя — в обход под углом ±45° и ±90°, как враги. */
  function stepToward(a: Ally, tx: number, tz: number, dt: number, stopAt: number) {
    let dx = tx - a.x;
    let dz = tz - a.z;
    const len = Math.hypot(dx, dz);
    if (len <= stopAt) return;
    dx /= len;
    dz /= len;
    const stepLen = Math.min(len - stopAt, a.spec.speed * dt);
    for (const turn of [0, 0.785, -0.785, 1.571, -1.571]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const sx = dx * c - dz * s;
      const sz = dx * s + dz * c;
      const nx = a.x + sx * stepLen;
      const nz = a.z + sz * stepLen;
      if (!canStep || canStep(a.x, a.z, nx, nz)) {
        a.x = nx;
        a.z = nz;
        a.yaw = Math.atan2(-sx, -sz);
        return;
      }
    }
  }

  const face = (a: Ally, x: number, z: number) => (a.yaw = Math.atan2(-(x - a.x), -(z - a.z)));

  /** Ближайшая живая цель, которую видно и до которой маг отпускает. */
  function pick(a: Ally, hero: { x: number; z: number }, targets: AllyTarget[]) {
    let best: AllyTarget | null = null;
    let bd = Infinity;
    for (const t of targets) {
      if (!t.alive) continue;
      const d = dist(a.x, a.z, t.x, t.z);
      if (d < a.spec.sight && d < bd && dist(hero.x, hero.z, t.x, t.z) < a.spec.leash) {
        best = t;
        bd = d;
      }
    }
    return best;
  }

  function think(a: Ally, hero: { x: number; z: number }, targets: AllyTarget[], now: number, dt: number, events: AllyEvent[]) {
    if (a.mode === 'windup') {
      if (now < a.actAt) return;
      const t = a.target!;
      const hit = t.alive && dist(a.x, a.z, t.x, t.z) <= a.spec.reach * 1.3;
      events.push({ type: 'strike', ally: a, target: t, damage: a.spec.damage, hit });
      a.readyAt = now + a.spec.cooldown;
      a.mode = 'chase';
      return;
    }
    // Цель обновляется каждый шаг: её позицию двигает вызывающий (враг бегает).
    const live = a.target && targets.find((t) => t.id === a.target!.id);
    a.target = live && live.alive && dist(hero.x, hero.z, live.x, live.z) < a.spec.leash ? live : pick(a, hero, targets);
    if (!a.target) {
      a.mode = 'follow';
      stepToward(a, hero.x, hero.z, dt, a.spec.follow);
      return;
    }
    a.mode = 'chase';
    const t = a.target;
    if (dist(a.x, a.z, t.x, t.z) > a.spec.reach) {
      stepToward(a, t.x, t.z, dt, a.spec.reach * 0.8);
      return;
    }
    face(a, t.x, t.z);
    if (now >= a.readyAt && a.spec.damage > 0 && !a.spec.illusion) {
      a.mode = 'windup';
      a.actAt = now + a.spec.windup;
      events.push({ type: 'windup', ally: a, target: t });
    }
  }

  function remove(a: Ally, why: 'time' | 'killed' | 'replaced', events: AllyEvent[]) {
    a.mode = 'gone';
    list.splice(list.indexOf(a), 1);
    events.push({ type: 'gone', ally: a, why });
  }

  return {
    list,

    /** Призвать существо в (x, z). Больше limit — самое старое исчезает (событие gone). */
    summon(spec: AllySpec, x: number, z: number, now: number): { ally: Ally; events: AllyEvent[] } {
      const events: AllyEvent[] = [];
      while (list.length >= limit) remove(list[0], 'replaced', events);
      const ally: Ally = { id: `ally:${next++}`, spec, x, z, yaw: 0, hp: spec.hp, maxHp: spec.hp, mode: 'follow', born: now, until: now + spec.lasts, target: null, actAt: 0, readyAt: now + 0.3 };
      list.push(ally);
      return { ally, events };
    },

    /** Шаг союзников. hero — где маг; targets — по кому можно бить. */
    update(now: number, dt: number, hero: { x: number; z: number }, targets: AllyTarget[]): AllyEvent[] {
      const events: AllyEvent[] = [];
      for (const a of [...list]) {
        if (now >= a.until) remove(a, 'time', events);
        else if (a.hp <= 0) remove(a, 'killed', events);
        else think(a, hero, targets, now, dt, events);
      }
      return events;
    },

    /** Существо ранили (враг ударил приманку). Возвращает, сколько урона прошло. */
    hurt(id: string, amount: number): number {
      const a = list.find((x) => x.id === id);
      if (!a || amount <= 0) return 0;
      const taken = Math.min(a.hp, amount);
      a.hp -= taken;
      return taken;
    },

    /** Приманки для врагов (enemies.ts → HeroView.decoys). */
    decoys(): readonly { id: string; x: number; z: number }[] {
      return list; // без копии: зовётся каждый кадр
    },

    /** Все исчезают (смерть мага, сброс сцены). */
    clear(): AllyEvent[] {
      const events: AllyEvent[] = [];
      while (list.length) remove(list[0], 'replaced', events);
      return events;
    },
  };
}

export type Allies = ReturnType<typeof createAllies>;
