// Реакции по меткам и удар оружием (этап М9: перенесено из старого ядра src/magic/).
//
// Реакции — data/reactions.json: две метки встретились (жар + горючее) — реакция с прибавкой к урону
// и метками-состояниями на цели. Удар оружием — набор меток клинка (data/weapons.json), реагирует с целью
// по той же таблице. Зачарование клинка заклинанием — enchant.ts, мана воина в ударе — inner.ts.

/** Реакция двух меток (data/reactions.json). */
export interface TagReaction {
  id: string;
  name: string;
  a: string;
  b: string;
  powerBonus: number;
  fx: string;
  adds: string[];
}

export interface Weapon {
  id: string;
  name: string;
  damage: number;
  /** Длительность удара, с. */
  swingTime: number;
  /** Дальность удара, м. */
  reach: number;
  /** Ширина удара, градусы. */
  arc: number;
  /** Собственный эффект клинка: метки участвуют в реакциях с целью. */
  tags: string[];
  color: string;
  /** Цвет излучения клинка; null — не светится. */
  glow: string | null;
  /** Длина клинка (для модели), м. */
  length: number;
  /** 3D-модель внутри art/models без расширения; нет — фигура из кода (web/models.js). */
  mesh?: string;
  /** Выносливость за удар (data/warrior.json — запас). */
  stamina: number;
  /** Доля урона спереди, которую держит блок этим оружием. */
  guard: number;
  /** Вид оружия (weapons.json → kinds): приёмы и мастерство. */
  kind: string;
  /** Оружие само предмет мага (data/magic/items.json): пока в руках, предмет действует (посох). */
  focus?: string;
}

/** Готовый приём вида оружия (vision §20): не собирается, растёт мастерство владения. */
export interface Move {
  id: string;
  name: string;
  damageMul: number;
  staminaMul: number;
  timeMul: number;
  reachMul?: number;
  /** Ширина удара, градусы — заменяет ширину оружия. */
  arc?: number;
  /** Стрела в одну цель впереди. */
  ranged?: boolean;
  /** Отбросить цель на N м. */
  push?: number;
  /** Состояние цели (combat.json → states). */
  state?: string;
  text: string;
}

/** Вид оружия (vision §21): мечи, двуручные, луки, щиты. */
export interface WeaponKind {
  id: string;
  name: string;
  group: 'one_handed' | 'two_handed' | 'ranged' | 'unarmed';
  /** Сколько рук занимает: обе заняты и нет предмета мага — колдовать труднее (этап О3). */
  hands: 1 | 2;
  /** Как выглядит в песочнице: blade, bow, shield. */
  model: string;
  moves: Move[];
}

/** Приём конкретного оружия: числа уже посчитаны (с мастерством), hit — урон по меткам цели. */
export interface MoveUse {
  move: Move;
  name: string;
  damage: number;
  stamina: number;
  /** Длительность удара, с. */
  time: number;
  reach: number;
  arc: number;
  ranged: boolean;
  push: number;
  state?: string;
  hit(tags: string[]): StrikeResult;
}

/** Бонусы мастерства вида оружия (src/spell/weapon-mastery.ts): урон ×, выносливость ×, время ×. */
export interface ArmsBonus {
  damage: number;
  stamina: number;
  time: number;
}

const NO_BONUS: ArmsBonus = { damage: 1, stamina: 1, time: 1 };

export interface StrikeResult {
  damage: number;
  tags: string[];
  /** Реакции удара с целью (метки поверхности и состояния). */
  reactions: TagReaction[];
  /** Метки-состояния, которые удар оставляет на цели. */
  adds: string[];
  /** Из чего сложился урон — для подсказки игроку. */
  parts: string[];
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Проверяет reactions.json: метки должны быть в tags.json (или появляться из других реакций). */
export function createReactions(raw: any, knownTags: Iterable<string>): TagReaction[] {
  const list: TagReaction[] = raw?.reactions ?? raw;
  const tags = new Set(knownTags);
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const r of list) {
    if (ids.has(r.id)) problems.push(`реакция ${r.id}: повтор id`);
    ids.add(r.id);
    for (const t of [r.a, r.b, ...(r.adds ?? [])]) if (!tags.has(t)) problems.push(`реакция ${r.id}: метки «${t}» нет в tags.json`);
    if (!(r.powerBonus >= 0)) problems.push(`реакция ${r.id}: powerBonus ≥ 0`);
  }
  if (problems.length) throw new Error(`Ошибки в data/reactions.json:\n- ${problems.join('\n- ')}`);
  return list.map((r) => ({ ...r, adds: r.adds ?? [] }));
}

/** Проверяет weapons.json. */
export function createWeapons(raw: any, knownTags: Iterable<string>): Weapon[] {
  const list: Weapon[] = raw?.weapons ?? [];
  const tags = new Set(knownTags);
  const problems: string[] = [];
  for (const w of list) {
    if (!(w.damage >= 0 && w.swingTime > 0 && w.reach > 0 && w.arc > 0)) problems.push(`оружие ${w.id}: нужны damage ≥ 0, swingTime, reach, arc > 0`);
    for (const t of w.tags) if (!tags.has(t)) problems.push(`оружие ${w.id}: метки «${t}» нет в tags.json`);
    if (!(w.stamina >= 0)) problems.push(`оружие ${w.id}: stamina ≥ 0`);
    if (!(w.guard >= 0 && w.guard <= 1)) problems.push(`оружие ${w.id}: guard от 0 до 1`);
    if (!(raw?.kinds ?? []).some((k: WeaponKind) => k.id === w.kind)) problems.push(`оружие ${w.id}: нет вида «${w.kind}» в kinds`);
  }
  if (!list.length) problems.push('нет ни одного оружия');
  if (problems.length) throw new Error(`Ошибки в data/weapons.json:\n- ${problems.join('\n- ')}`);
  return list;
}

const GROUPS = ['one_handed', 'two_handed', 'ranged', 'unarmed'];

/** Проверяет виды оружия и их приёмы (weapons.json → kinds). states — id состояний из combat.json. */
export function createKinds(raw: any, states?: Iterable<string>): WeaponKind[] {
  const list: WeaponKind[] = raw?.kinds ?? [];
  const known = states ? new Set(states) : null;
  const problems: string[] = [];
  for (const k of list) {
    if (!GROUPS.includes(k.group)) problems.push(`вид ${k.id}: group — одно из ${GROUPS.join(', ')}`);
    if (k.hands !== 1 && k.hands !== 2) problems.push(`вид ${k.id}: hands — 1 или 2 (сколько рук занимает)`);
    if (!k.moves?.length) problems.push(`вид ${k.id}: нет приёмов`);
    const ids = new Set<string>();
    for (const m of k.moves ?? []) {
      if (ids.has(m.id)) problems.push(`вид ${k.id}: повтор приёма ${m.id}`);
      ids.add(m.id);
      for (const f of ['damageMul', 'staminaMul', 'timeMul'] as const) if (!(m[f] > 0)) problems.push(`приём ${k.id}.${m.id}: ${f} > 0`);
      if (m.reachMul !== undefined && !(m.reachMul > 0)) problems.push(`приём ${k.id}.${m.id}: reachMul > 0`);
      if (m.arc !== undefined && !(m.arc > 0 && m.arc <= 360)) problems.push(`приём ${k.id}.${m.id}: arc от 0 до 360`);
      if (m.push !== undefined && !(m.push > 0)) problems.push(`приём ${k.id}.${m.id}: push > 0`);
      if (m.state && known && !known.has(m.state)) problems.push(`приём ${k.id}.${m.id}: нет состояния «${m.state}» в combat.json`);
    }
  }
  if (problems.length) throw new Error(`Ошибки в data/weapons.json → kinds:\n- ${problems.join('\n- ')}`);
  return list;
}

/**
 * Приём move оружия weapon с бонусом мастерства: урон, выносливость, время, дальность — из оружия и
 * множителей приёма (weapons.json → kinds). Реакции меток клинка с целью — как у обычного удара.
 */
export function useMove(weapon: Weapon, move: Move, reactions: TagReaction[], bonus: ArmsBonus = NO_BONUS): MoveUse {
  const damage = round(weapon.damage * move.damageMul * bonus.damage);
  const scaled = { ...weapon, damage };
  return {
    move,
    name: move.name,
    damage,
    stamina: round(weapon.stamina * move.staminaMul * bonus.stamina),
    time: Math.round(weapon.swingTime * move.timeMul * bonus.time * 100) / 100,
    reach: round(weapon.reach * (move.reachMul ?? 1)),
    arc: move.arc ?? weapon.arc,
    ranged: !!move.ranged,
    push: move.push ?? 0,
    state: move.state,
    hit(tags) {
      const r = strike(scaled, tags, reactions);
      const parts = [`${weapon.name}: ${move.name} ${damage}`, ...r.parts.slice(1)];
      return { ...r, adds: move.state ? [...new Set([...r.adds, move.state])] : r.adds, parts };
    },
  };
}

/** Реакции между двумя наборами меток (в любую сторону). */
export function findReactions(tagsA: Iterable<string>, tagsB: Iterable<string>, reactions: TagReaction[]): TagReaction[] {
  const a = new Set(tagsA);
  const b = new Set(tagsB);
  return reactions.filter((r) => (a.has(r.a) && b.has(r.b)) || (a.has(r.b) && b.has(r.a)));
}

/** Один удар по цели с метками targetTags: урон оружия + прибавки реакций. */
export function strike(weapon: Weapon, targetTags: Iterable<string>, reactions: TagReaction[]): StrikeResult {
  const found = findReactions(weapon.tags, targetTags, reactions);
  const bonus = found.reduce((s, r) => s + r.powerBonus, 0);
  return {
    damage: round(weapon.damage + bonus),
    tags: [...weapon.tags],
    reactions: found,
    adds: [...new Set(found.flatMap((r) => r.adds))],
    parts: [`${weapon.name} ${weapon.damage}`, ...found.map((r) => `${r.name} +${r.powerBonus}`)],
  };
}

/** Описание клинка для интерфейса. */
export function describeWeapon(weapon: Weapon, tagName: (t: string) => string): string {
  const own = weapon.tags.map(tagName).join(', ');
  return `урон ${weapon.damage} · удар ${weapon.swingTime} с · ${weapon.reach} м · сил ${weapon.stamina} · блок ${Math.round(weapon.guard * 100)}%${own ? ` · эффект: ${own}` : ''}`;
}
