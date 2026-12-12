// Предметы мага и руки (этап О3, vision §22): посох, жезл, кольцо; одноручное и двуручное оружие.
//
// Что маг держит, решает, насколько ему легко колдовать:
//   - есть свободная рука или в руке предмет мага (посох, жезл) — колдует свободно;
//   - обе руки заняты оружием (двуручник, лук) — стабильность ниже (stability.json → penalties.hands);
//   - предметы мага повышают стабильность и контроль, хранят ману (запас больше) и дают склонность
//     к аспекту: заклинание этого аспекта сильнее.
// Посох — оружие и предмет сразу (weapons.json → focus). Предмет, который не влез в руки, не действует.
// Здесь только «что действует»; числа стабильности и силы считает cast.ts (CastOptions.gear).
// Данные — data/magic/items.json. Без Node API.

export type ItemKind = 'staff' | 'wand' | 'ring';

export interface MageItem {
  id: string;
  name: string;
  kind: ItemKind;
  /** Сколько рук занимает: посох 2, жезл 1, кольцо 0. */
  hands: number;
  /** Прибавка к стабильности. */
  stability: number;
  /** Прибавка к контролю мага. */
  control: number;
  /** Сколько маны хранит — прибавка к запасу. */
  mana: number;
  /** Аспект склонности (materials.json → aspects) или null. */
  aspect: string | null;
  /** Во сколько раз сильнее заклинание с энергией этого аспекта. */
  aspectPower: number;
  text: string;
}

export interface ItemRules {
  maxRings: number;
  items: MageItem[];
}

/** Что маг держит и что из этого действует — для каста (cast.ts) и запаса маны. */
export interface Gear {
  /** Чем заняты обе руки, если в них нет предмета мага (для разбивки стабильности). null — рука свободна. */
  busyHands: string | null;
  /** Предметы, которые действуют сейчас. */
  items: MageItem[];
  /** Предметы, которые надеты, но не действуют, и почему. */
  off: { item: MageItem; why: string }[];
  /** Сколько маны хранят действующие предметы. */
  mana: number;
}

/** Оружие в руках — сколько рук занимает и не предмет ли мага само (посох). */
export interface HeldWeapon {
  name: string;
  hands: number;
  focus?: string;
}

const KINDS: ItemKind[] = ['staff', 'wand', 'ring'];

/** Проверяет items.json: аспекты — из materials.json, посох у оружия (weapons.json → focus) — из списка. */
export function createItemRules(raw: any, aspects: Iterable<string>, weapons: { id: string; focus?: string }[] = []): ItemRules {
  const known = new Set(aspects);
  const problems: string[] = [];
  const items: MageItem[] = Array.isArray(raw?.items) ? raw.items : [];
  if (!(Number.isInteger(raw?.maxRings) && raw.maxRings >= 0)) problems.push('maxRings — целое ≥ 0');
  const ids = new Set<string>();
  for (const it of items) {
    const where = `предмет ${it.id}`;
    if (ids.has(it.id)) problems.push(`${where}: повтор id`);
    ids.add(it.id);
    if (!KINDS.includes(it.kind)) problems.push(`${where}: kind — одно из ${KINDS.join(', ')}`);
    if (![0, 1, 2].includes(it.hands)) problems.push(`${where}: hands — 0, 1 или 2`);
    if (it.kind === 'ring' && it.hands !== 0) problems.push(`${where}: кольцо не занимает рук (hands 0)`);
    if (it.kind !== 'ring' && it.hands === 0) problems.push(`${where}: посох и жезл держат в руке (hands 1 или 2)`);
    if (!(it.stability >= 0 && it.stability <= 0.3)) problems.push(`${where}: stability от 0 до 0,3`);
    if (!(it.control >= 0 && it.control <= 0.3)) problems.push(`${where}: control от 0 до 0,3`);
    if (!(it.mana >= 0)) problems.push(`${where}: mana ≥ 0`);
    if (it.aspect !== null && !known.has(it.aspect)) problems.push(`${where}: аспекта «${it.aspect}» нет в materials.json → aspects`);
    if (!(it.aspectPower >= 1)) problems.push(`${where}: aspectPower ≥ 1 (склонность не ослабляет)`);
    if (it.aspect === null && it.aspectPower !== 1) problems.push(`${where}: без аспекта aspectPower должен быть 1`);
  }
  for (const w of weapons) {
    if (!w.focus) continue;
    const it = items.find((x) => x.id === w.focus);
    if (!it) problems.push(`оружие ${w.id}: focus «${w.focus}» — нет такого предмета`);
    else if (it.kind === 'ring') problems.push(`оружие ${w.id}: focus — посох или жезл, не кольцо`);
  }
  if (problems.length) throw new Error(`Ошибки в data/magic/items.json:\n- ${problems.join('\n- ')}`);
  return { maxRings: raw.maxRings, items };
}

/**
 * Что действует при оружии weapon (null — руки пусты) и надетых предметах items (id).
 * Оружие-посох (focus) — предмет в руках. Предмет в руке, который не влез рядом с оружием, и кольца сверх
 * maxRings не действуют — они в off с объяснением.
 */
export function gearFor(rules: ItemRules, weapon: HeldWeapon | null, items: string[]): Gear {
  const on: MageItem[] = [];
  const off: { item: MageItem; why: string }[] = [];
  let free = 2 - (weapon?.hands ?? 0);
  let focusInHand = false;
  const focus = weapon?.focus ? rules.items.find((x) => x.id === weapon.focus) : undefined;
  if (focus) {
    on.push(focus);
    focusInHand = true;
  }
  let rings = 0;
  for (const id of new Set(items)) {
    const it = rules.items.find((x) => x.id === id);
    if (!it || it === focus) continue;
    if (it.kind === 'ring') {
      if (rings >= rules.maxRings) off.push({ item: it, why: `больше ${rules.maxRings} колец не надеть` });
      else {
        rings++;
        on.push(it);
      }
    } else if (it.hands <= free) {
      free -= it.hands;
      focusInHand = true;
      on.push(it);
    } else {
      off.push({ item: it, why: weapon ? `нужно рук: ${it.hands}, а ${weapon.name} занимает ${weapon.hands}` : `нужно рук: ${it.hands}, свободно ${free}` });
    }
  }
  return {
    busyHands: free <= 0 && !focusInHand && weapon ? weapon.name : null,
    items: on,
    off,
    mana: on.reduce((s, it) => s + it.mana, 0),
  };
}

/** Короткое описание предмета для подсказки. aspectName — имя аспекта по id. */
export function describeItem(it: MageItem, aspectName: (id: string) => string): string {
  const parts: string[] = [];
  if (it.stability) parts.push(`стабильность +${Math.round(it.stability * 100)}%`);
  if (it.control) parts.push(`контроль +${Math.round(it.control * 100)}%`);
  if (it.mana) parts.push(`мана +${it.mana}`);
  if (it.aspect && it.aspectPower !== 1) parts.push(`${aspectName(it.aspect)} ×${String(it.aspectPower).replace('.', ',')}`);
  if (it.hands) parts.push(it.hands === 2 ? 'в обе руки' : 'в одну руку');
  return parts.join(' · ');
}
