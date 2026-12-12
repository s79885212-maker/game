// Выносливость и защита героя (этап О1, vision §20): «мана воина», рывок, блок, парирование, броня.
//
// Выносливость тратится на удары, рывок и удержание блока и растёт сама через regenDelay с после траты
// (как запас маны — лениво, по времени, без тика каждый кадр). Пока герой держит блок, она не растёт.
// Удар по герою проходит через resolveHit: рывок — неуязвим; блок спереди — держит долю урона оружием
// (guard) за выносливость, кончилась — защита пробита; блок, поднятый перед самым ударом, — парирование;
// броня снижает физический урон. Числа — data/warrior.json и weapons.json (stamina, guard).
//
// Время и положение передаются снаружи — модуль не зависит от движка. Без Node API.

export interface ArmorDef {
  id: string;
  name: string;
  /** Множитель физического урона. */
  physical: number;
  /** Множитель скорости ходьбы. */
  move: number;
  /** Множитель роста выносливости. */
  staminaRegen: number;
}

export interface WarriorParams {
  stamina: { max: number; regen: number; regenDelay: number };
  dodge: { cost: number; distance: number; time: number; invuln: number; cooldown: number };
  block: { arc: number; perDamage: number; move: number; broken: string };
  parry: { window: number; cost: number; stun: string };
  physicalTags: string[];
  armor: { default: string; list: ArmorDef[] };
  keys: { dodge: string; block: string; armor: string; moves: string[] };
}

/** Чем держат блок: доля урона спереди (weapons.json → guard). */
export interface Guard {
  name: string;
  guard: number;
}

/** Удар по герою: сколько, физический ли, ближний ли, откуда. */
export interface IncomingHit {
  amount: number;
  /** Удар оружием или заклинание с физическими метками — его держат блок и броня. */
  physical: boolean;
  /** Ближний бой — его можно парировать. */
  melee: boolean;
  /** Откуда пришёл (координаты области) — блок держит только спереди. */
  fromX: number;
  fromZ: number;
}

export type DefenseOutcome = 'hit' | 'dodged' | 'blocked' | 'parried' | 'broken';

export interface HitResult {
  /** Сколько урона дошло до героя (до щита-состояния и смерти). */
  amount: number;
  outcome: DefenseOutcome;
  /** Сколько выносливости ушло на блок или парирование. */
  stamina: number;
  /** Состояние герою (защиту пробили) — id из combat.json → states. */
  heroState?: string;
  /** Состояние нападающему (парировали) — id из combat.json → states. */
  attackerState?: string;
  /** Что снизило урон — для подсказки игроку. */
  parts: string[];
}

/** Проверка data/warrior.json: числа и ссылки на состояния и метки. */
export function validateWarrior(w: WarriorParams, states: Set<string>, tags: Set<string>): string[] {
  const problems: string[] = [];
  const pos = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const share = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;
  if (!pos(w.stamina?.max) || !pos(w.stamina?.regen) || !(w.stamina?.regenDelay >= 0)) problems.push('stamina: нужны max, regen > 0 и regenDelay ≥ 0');
  for (const f of ['cost', 'distance', 'time', 'invuln'] as const) if (!pos(w.dodge?.[f])) problems.push(`dodge.${f} должен быть > 0`);
  if (!(w.dodge?.cooldown >= 0)) problems.push('dodge.cooldown ≥ 0');
  if (!(w.block?.arc > 0 && w.block.arc <= 360)) problems.push('block.arc: от 0 до 360');
  if (!pos(w.block?.perDamage)) problems.push('block.perDamage > 0');
  if (!share(w.block?.move)) problems.push('block.move: от 0 до 1');
  if (!pos(w.parry?.window) || !(w.parry?.cost >= 0)) problems.push('parry: window > 0, cost ≥ 0');
  for (const s of [w.block?.broken, w.parry?.stun]) if (!states.has(s)) problems.push(`состояния «${s}» нет в combat.json → states`);
  for (const t of w.physicalTags ?? []) if (!tags.has(t)) problems.push(`physicalTags: метки «${t}» нет в tags.json`);
  const ids = new Set<string>();
  for (const a of w.armor?.list ?? []) {
    ids.add(a.id);
    if (!(a.physical > 0 && a.physical <= 1)) problems.push(`броня ${a.id}: physical от 0 до 1 (броня не усиливает урон)`);
    if (!(a.move > 0 && a.move <= 1) || !(a.staminaRegen > 0 && a.staminaRegen <= 1)) problems.push(`броня ${a.id}: move и staminaRegen от 0 до 1`);
  }
  if (!ids.has(w.armor?.default)) problems.push(`armor.default: нет брони «${w.armor?.default}»`);
  return problems;
}

/** Физическое ли заклинание: есть метки вещества из physicalTags (камень бьёт, огонь — нет). */
export function isPhysical(tags: Iterable<string>, w: WarriorParams): boolean {
  for (const t of tags) if (w.physicalTags.includes(t)) return true;
  return false;
}

const num = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

export function createDefense(w: WarriorParams) {
  let armor = w.armor.list.find((a) => a.id === w.armor.default)!;
  let stored = w.stamina.max;
  let lastSpend = -Infinity;
  let dodgeAt = -Infinity;
  /** Когда поднят блок; null — не держит. */
  let blockSince: number | null = null;
  /** Пока держит блок, выносливость не растёт: считаем её от момента, когда блок опустили. */
  const stamina = (now: number) => {
    const from = blockSince !== null ? now : lastSpend + w.stamina.regenDelay;
    const growing = Math.max(0, now - from);
    return Math.min(w.stamina.max, stored + growing * w.stamina.regen * armor.staminaRegen);
  };
  const take = (cost: number, now: number) => {
    stored = Math.max(0, stamina(now) - cost);
    lastSpend = now;
  };

  const defense = {
    get max() {
      return w.stamina.max;
    },
    get armor() {
      return armor;
    },
    stamina,
    /** Физическое ли (метки из physicalTags): такое держат блок и броня. */
    isPhysical: (tags: Iterable<string>) => isPhysical(tags, w),
    /** Сменить броню (id из warrior.json → armor.list). */
    setArmor(id: string) {
      armor = w.armor.list.find((a) => a.id === id) ?? armor;
      return armor;
    },
    /** Множитель скорости: броня и поднятый блок. */
    moveMul() {
      return armor.move * (blockSince !== null ? w.block.move : 1);
    },
    /** Потратить выносливость (удар оружием). Не хватает — нельзя, why объясняет. */
    spend(cost: number, now: number, what = 'удар'): { ok: boolean; why: string } {
      const have = stamina(now);
      if (have < cost) return { ok: false, why: `Нет сил на ${what}: выносливость ${num(have)} из ${num(cost)}` };
      take(cost, now);
      return { ok: true, why: '' };
    },
    /** Рывок: тратит выносливость и даёт неуязвимость на invuln с. */
    dodge(now: number): { ok: boolean; why: string } {
      if (now - dodgeAt < w.dodge.cooldown) return { ok: false, why: 'Рывок ещё не готов' };
      const r = defense.spend(w.dodge.cost, now, 'рывок');
      if (r.ok) dodgeAt = now;
      return r;
    },
    invulnerable: (now: number) => now - dodgeAt < w.dodge.invuln,
    blocking: () => blockSince !== null,
    /** Поднять блок (держать клавишу). */
    blockUp(now: number) {
      if (blockSince !== null) return;
      stored = stamina(now);
      blockSince = now;
    },
    /** Опустить блок: выносливость начинает расти после regenDelay. */
    blockDown(now: number) {
      if (blockSince === null) return;
      stored = stamina(now);
      lastSpend = now;
      blockSince = null;
    },

    /**
     * Удар по герою, стоящему в (x, z) лицом по (faceX, faceZ). guard — чем держит блок (оружие в руке).
     * Порядок: рывок → парирование → блок → броня.
     */
    resolveHit(hit: IncomingHit, x: number, z: number, faceX: number, faceZ: number, guard: Guard | null, now: number): HitResult {
      const parts: string[] = [];
      if (defense.invulnerable(now)) return { amount: 0, outcome: 'dodged', stamina: 0, parts: ['рывок'] };
      let amount = hit.amount;
      let spent = 0;
      if (blockSince !== null && guard && hit.physical) {
        // Спереди ли удар: угол между взглядом и направлением на нападающего.
        const dx = hit.fromX - x;
        const dz = hit.fromZ - z;
        const d = Math.hypot(dx, dz) || 1;
        const f = Math.hypot(faceX, faceZ) || 1;
        const cos = (dx * faceX + dz * faceZ) / (d * f);
        const front = cos >= Math.cos(((w.block.arc / 2) * Math.PI) / 180);
        if (front) {
          if (hit.melee && now - blockSince! <= w.parry.window && stamina(now) >= w.parry.cost) {
            take(w.parry.cost, now);
            lastSpend = now;
            return { amount: 0, outcome: 'parried', stamina: w.parry.cost, attackerState: w.parry.stun, parts: ['парирование'] };
          }
          // Блок держит долю guard, каждая удержанная единица стоит perDamage выносливости.
          const want = amount * guard.guard;
          const have = stamina(now);
          const held = Math.min(want, have / w.block.perDamage);
          spent = held * w.block.perDamage;
          stored = have - spent;
          amount -= held;
          parts.push(`блок (${guard.name}) −${num(held)}`);
          if (held < want - 1e-9) {
            amount = physicalArmor(amount, parts);
            return { amount, outcome: 'broken', stamina: spent, heroState: w.block.broken, parts: [...parts, 'защита пробита'] };
          }
          amount = physicalArmor(amount, parts);
          return { amount, outcome: 'blocked', stamina: spent, parts };
        }
      }
      if (hit.physical) amount = physicalArmor(amount, parts);
      return { amount, outcome: 'hit', stamina: spent, parts };
    },

    /** Полный запас, блок опущен (возрождение, сброс сцены). */
    reset() {
      stored = w.stamina.max;
      lastSpend = -Infinity;
      dodgeAt = -Infinity;
      blockSince = null;
    },
  };

  function physicalArmor(amount: number, parts: string[]) {
    if (armor.physical >= 1 || amount <= 0) return amount;
    parts.push(`${armor.name} ×${num(armor.physical)}`);
    return amount * armor.physical;
  }

  return defense;
}

export type Defense = ReturnType<typeof createDefense>;
