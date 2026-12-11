// Реакции по меткам и удар оружием (этап М9: перенесено из старого ядра src/magic/).
//
// Реакции — data/reactions.json: две метки встретились (жар + горючее) — реакция с прибавкой к урону
// и метками-состояниями на цели. Удар оружием — набор меток клинка (data/weapons.json), реагирует с целью
// по той же таблице. Зачарования клинка заклинанием пока нет: оно вернётся на этапе О3 (оружие + магия).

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
  /** Выносливость за удар (data/warrior.json — запас). */
  stamina: number;
  /** Доля урона спереди, которую держит блок этим оружием. */
  guard: number;
}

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
  }
  if (!list.length) problems.push('нет ни одного оружия');
  if (problems.length) throw new Error(`Ошибки в data/weapons.json:\n- ${problems.join('\n- ')}`);
  return list;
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
