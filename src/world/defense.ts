// Выносливость и защита героя (этап О1, vision §20): «мана воина», рывок, блок, парирование, броня.
//
// Выносливость тратится на удары, рывок и удержание блока и растёт сама через regenDelay с после траты
// (как запас маны — лениво, по времени, без тика каждый кадр). Пока герой держит блок, она не растёт.
// Удар по герою проходит через resolveHit: рывок — неуязвим; блок спереди — держит долю урона оружием
// (guard) за выносливость, кончилась — защита пробита; блок, поднятый перед самым ударом, — парирование;
// броня снижает физический урон. Числа — data/warrior.json и weapons.json (stamina, guard).
// Броня реагирует на магию по свойствам (этап О3): её метки (armorTags) добавляются к меткам героя в combat.ts.
// Мана воина (этап О4) — усиление по кнопке: пока включено, мана тратится каждую секунду (innerDrain), а воин
// быстрее двигается, быстрее восстанавливает здоровье и выносливость, получает меньше физического урона (setBoost);
// выносливость растёт с уровнем тела (этап К2, setMax).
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
  /** Свойства брони ступенями −2…+2 (materials.json → props): из них метки, и броня реагирует на магию. */
  props?: Record<string, number>;
}

/** Мана воина (этап О4, warrior.json → inner): усиление по кнопке, сила от уровня тела, удар (src/spell/inner.ts) и тело. */
export interface InnerParams {
  power: { base: number; perLevel: number };
  /** Сколько маны в секунду тратит включённое усиление. */
  drain: number;
  strike: { mana: number; damage: number; effects: number };
  body: { move: number; hp: number; staminaRegen: number; physical: number; physicalFloor: number };
  /** Ярость — как усиление выглядит в песочнице (web/rage.js). */
  look: {
    color: string; core: string; embers: number; emberSize: number; rise: number;
    radius: number; height: number; aura: number; pulse: number; fade: number; maxGlow: number;
  };
}

/** Чем включённое усиление воина помогает телу. */
export interface BodyBoost {
  /** Множитель роста выносливости. */
  staminaRegen: number;
  /** Множитель физического урона. */
  physical: number;
  /** Множитель скорости. */
  move: number;
  /** Сколько здоровья в секунду возвращается сверх обычного (и в бою — без паузы). */
  hp: number;
}

export interface WarriorParams {
  stamina: { max: number; regen: number; regenDelay: number };
  dodge: { cost: number; distance: number; time: number; invuln: number; cooldown: number };
  block: { arc: number; perDamage: number; move: number; broken: string };
  parry: { window: number; cost: number; stun: string };
  physicalTags: string[];
  armor: { default: string; list: ArmorDef[] };
  inner: InnerParams;
  /** Вид удара оружием: взмах клинка и стрела (web/scene.js, Unity SlashView). */
  strikeLook: {
    slash: { from: number; to: number; height: number; tilt: number; time: number; opacity: number; segments: number; color: string };
    arrow: { height: number; time: number; opacity: number };
  };
  keys: { dodge: string; block: string; armor: string; inner: string; moves: string[] };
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

/**
 * Проверка data/warrior.json: числа и ссылки на состояния и метки. props — свойства веществ
 * (materials.json → props): нет — свойства брони не проверяются.
 */
export function validateWarrior(w: WarriorParams, states: Set<string>, tags: Set<string>, props?: Set<string>): string[] {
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
    for (const [k, v] of Object.entries(a.props ?? {})) {
      if (props && !props.has(k)) problems.push(`броня ${a.id}: свойства «${k}» нет в materials.json → props`);
      if (!(Number.isInteger(v) && v >= -2 && v <= 2)) problems.push(`броня ${a.id}: ${k} — ступень от −2 до 2`);
    }
  }
  const i = w.inner;
  if (!(i?.power?.base >= 0) || !(i.power.perLevel >= 0)) problems.push('inner.power: base и perLevel ≥ 0');
  if (!(i?.strike?.mana >= 0) || !(i.strike.damage >= 0) || !(i.strike.effects >= 0)) problems.push('inner.strike: mana, damage, effects ≥ 0');
  if (!(i?.drain > 0)) problems.push('inner.drain > 0 (усиление тратит ману каждую секунду)');
  if (!(i?.body?.move >= 0) || !(i.body.hp >= 0) || !(i.body.staminaRegen >= 0) || !(i.body.physical >= 0)) problems.push('inner.body: move, hp, staminaRegen, physical ≥ 0');
  if (!(i?.body?.physicalFloor > 0 && i.body.physicalFloor <= 1)) problems.push('inner.body.physicalFloor: от 0 до 1 (мана не делает неуязвимым)');
  if (typeof w.keys?.inner !== 'string') problems.push('keys.inner: клавиша маны воина');
  const l = i?.look;
  const hex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  if (!hex(l?.color) || !hex(l?.core)) problems.push('inner.look: color и core — цвета #rrggbb');
  if (!(Number.isInteger(l?.embers) && l.embers >= 0 && l.embers <= 300)) problems.push('inner.look.embers: целое от 0 до 300 (частицы каждый кадр)');
  for (const k of ['emberSize', 'rise', 'radius', 'height', 'pulse', 'fade', 'maxGlow'] as const) if (!(l?.[k] > 0)) problems.push(`inner.look.${k} > 0`);
  if (!(l?.aura >= 0 && l.aura <= 1)) problems.push('inner.look.aura: от 0 до 1');
  const sl = w.strikeLook?.slash;
  const ar = w.strikeLook?.arrow;
  if (!(sl?.from > 0 && sl.to > sl.from && sl.to <= 2)) problems.push('strikeLook.slash: 0 < from < to ≤ 2 (доли дальности)');
  for (const k of ['height', 'time'] as const) if (!(sl?.[k] > 0)) problems.push(`strikeLook.slash.${k} > 0`);
  if (!(sl?.tilt >= 0 && sl.tilt <= 1.5)) problems.push('strikeLook.slash.tilt: от 0 до 1,5 рад');
  if (!(sl?.opacity > 0 && sl.opacity <= 1)) problems.push('strikeLook.slash.opacity: от 0 до 1');
  if (!(Number.isInteger(sl?.segments) && sl.segments >= 3 && sl.segments <= 64)) problems.push('strikeLook.slash.segments: целое от 3 до 64');
  if (!hex(sl?.color)) problems.push('strikeLook.slash.color: цвет #rrggbb');
  if (!(ar?.height > 0) || !(ar?.time > 0)) problems.push('strikeLook.arrow: height и time > 0');
  if (!(ar?.opacity > 0 && ar.opacity <= 1)) problems.push('strikeLook.arrow.opacity: от 0 до 1');
  if (!ids.has(w.armor?.default)) problems.push(`armor.default: нет брони «${w.armor?.default}»`);
  return problems;
}

/** Физическое ли заклинание: есть метки вещества из physicalTags (камень бьёт, огонь — нет). */
export function isPhysical(tags: Iterable<string>, w: WarriorParams): boolean {
  for (const t of tags) if (w.physicalTags.includes(t)) return true;
  return false;
}

const num = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');

/** Сила маны воина: растёт с уровнем тела (growth.json → body). */
export function innerPower(w: WarriorParams, bodyLevel: number): number {
  return w.inner.power.base + w.inner.power.perLevel * Math.max(0, bodyLevel);
}

/** Чем включённое усиление воина силы power помогает телу. */
export function innerBody(w: WarriorParams, power: number): BodyBoost {
  const b = w.inner.body;
  return {
    staminaRegen: 1 + b.staminaRegen * power,
    physical: Math.max(b.physicalFloor, 1 - b.physical * power),
    move: 1 + b.move * power,
    hp: b.hp * power,
  };
}

/**
 * Усиление воина за dt секунд: включено и маны mana хватает — тратит drain × dt и держится; не хватает —
 * выключается само (on: false, why — почему). Время передаётся снаружи, как везде в бою.
 */
export function innerDrain(w: WarriorParams, on: boolean, mana: number, dt: number): { on: boolean; spend: number; why: string } {
  if (!on || dt <= 0) return { on, spend: 0, why: '' };
  const cost = w.inner.drain * dt;
  if (mana < cost) return { on: false, spend: 0, why: 'Мана кончилась — усиление воина погасло' };
  return { on: true, spend: cost, why: '' };
}

const NO_BOOST: BodyBoost = { staminaRegen: 1, physical: 1, move: 1, hp: 0 };

/**
 * Защита героя. tagsOf — метки по свойствам (src/spell/world.ts → propTags, этап О3): с ним броня
 * реагирует на магию (armorTags). Нет — у брони нет меток.
 */
export function createDefense(w: WarriorParams, opts: { tagsOf?: (props: Record<string, number>) => string[] } = {}) {
  let armor = w.armor.list.find((a) => a.id === w.armor.default)!;
  let max = w.stamina.max;
  let boost: BodyBoost = NO_BOOST;
  /** Метки брони считаются один раз на броню, а не на каждый удар. */
  const tagCache = new Map<string, string[]>();
  let stored = max;
  let lastSpend = -Infinity;
  let dodgeAt = -Infinity;
  /** Когда поднят блок; null — не держит. */
  let blockSince: number | null = null;
  /** Пока держит блок, выносливость не растёт: считаем её от момента, когда блок опустили. */
  const stamina = (now: number) => {
    const from = blockSince !== null ? now : lastSpend + w.stamina.regenDelay;
    const growing = Math.max(0, now - from);
    return Math.min(max, stored + growing * w.stamina.regen * armor.staminaRegen * boost.staminaRegen);
  };
  /** Скорость роста меняется (броня, усиление воина, запас): запомнить, сколько есть, и расти дальше от сейчас. */
  const rebase = (now: number) => {
    const growingFrom = lastSpend + w.stamina.regenDelay;
    stored = stamina(now);
    if (blockSince === null && now > growingFrom) lastSpend = now - w.stamina.regenDelay;
  };
  const take = (cost: number, now: number) => {
    stored = Math.max(0, stamina(now) - cost);
    lastSpend = now;
  };

  const defense = {
    get max() {
      return max;
    },
    get armor() {
      return armor;
    },
    /** Чем мана воина усиливает тело сейчас. */
    get boost() {
      return boost;
    },
    /** Метки брони по её свойствам (этап О3): реагируют с заклинаниями врагов вместе с метками героя. */
    armorTags(): string[] {
      if (!opts.tagsOf || !armor.props) return [];
      let t = tagCache.get(armor.id);
      if (!t) tagCache.set(armor.id, (t = opts.tagsOf(armor.props)));
      return t;
    },
    /** Усиление воина помогает телу (null — выключено). Меняет только при изменении. */
    setBoost(next: BodyBoost | null, now: number) {
      const b = next ?? NO_BOOST;
      if (b === boost) return;
      rebase(now);
      boost = b;
    },
    /** Новый запас выносливости (тело выросло, этап К2): выносливость растёт на ту же величину. */
    setMax(next: number, now: number) {
      if (next === max) return;
      rebase(now);
      stored = Math.max(0, Math.min(next, stored + (next - max)));
      max = next;
    },
    stamina,
    /** Физическое ли (метки из physicalTags): такое держат блок и броня. */
    isPhysical: (tags: Iterable<string>) => isPhysical(tags, w),
    /** Сменить броню (id из warrior.json → armor.list). */
    setArmor(id: string, now = 0) {
      rebase(now);
      armor = w.armor.list.find((a) => a.id === id) ?? armor;
      return armor;
    },
    /** Множитель скорости: броня, поднятый блок и усиление воина. */
    moveMul() {
      return armor.move * (blockSince !== null ? w.block.move : 1) * boost.move;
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
      stored = max;
      lastSpend = -Infinity;
      dodgeAt = -Infinity;
      blockSince = null;
    },
  };

  function physicalArmor(amount: number, parts: string[]) {
    if (amount <= 0) return amount;
    if (armor.physical < 1) {
      parts.push(`${armor.name} ×${num(armor.physical)}`);
      amount *= armor.physical;
    }
    if (boost.physical < 1) {
      parts.push(`усиление воина ×${num(boost.physical)}`);
      amount *= boost.physical;
    }
    return amount;
  }

  return defense;
}

export type Defense = ReturnType<typeof createDefense>;
