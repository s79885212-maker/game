// Классы и рост (этапы К1–К2, vision §1, §17, §20): стиль из практики, тело, общий уровень, талант.
//
// К1. Классов нет. Каждое действие, которое чему-то научило (заклинание с опытом, удар, который попал,
// защита, которая встретила удар), даёт очки своему стилю (мечник, маг, лучник…), а старые очки понемногу
// забываются (decay) — стиль следует за тем, чем герой пользуется сейчас. В своём стиле учишься быстрее
// (own), а если стилей много сразу — всему медленнее (spread).
// К2. Талант ускоряет любую учёбу: заклинания (mastery.ts уже умножает на талант), оружие и тело (learnBoost
// с talent). Тело — опыт воина: доля опыта оружия и защита; уровень тела даёт выносливость (bodyStats) и силу
// маны воина (defense.ts → innerPower). Общий уровень героя — из опыта мага и тела вместе (heroStats).
//
// Здесь только правила и простой JSON-стейт (кладётся в сохранение как есть). Числа — data/growth.json.
// Без Node API.

export interface StyleDef {
  id: string;
  name: string;
  /** Откуда очки: заклинания, удары видами оружия, защита. */
  from: { spell?: boolean; kinds?: string[]; defense?: boolean };
}

export interface GrowthRules {
  styles: {
    list: StyleDef[];
    points: { spell: number; strike: number; defense: number };
    decay: number;
    minPoints: number;
    own: { share: number; mul: number };
    spread: { share: number; free: number; mul: number };
  };
  body: {
    share: number;
    defense: Record<string, number>;
    levelXp: number[];
    stamina: { perLevel: number };
  };
  hero: { levelXp: number[] };
}

/** Что сохраняется: очки стилей и опыт тела. */
export interface GrowthState {
  styles: Record<string, number>;
  body: number;
}

/** Действие, которое учит: заклинание, удар видом оружия, защита. */
export type StyleAction = { spell: true } | { kind: string } | { defense: true };

export interface StyleShare {
  id: string;
  name: string;
  share: number;
  /** Свой стиль: учёба в нём быстрее. */
  own: boolean;
}

export interface Boost {
  mul: number;
  /** Почему столько — для журнала («свой стиль «Маг» ×1,3»); пусто — множителей нет. */
  text: string;
}

const num = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');

function rising(xs: unknown): boolean {
  return Array.isArray(xs) && xs.length >= 2 && xs[0] === 0 && xs.every((x, i) => typeof x === 'number' && (i === 0 || x > xs[i - 1]));
}

/** Проверяет growth.json; kinds — id видов оружия (weapons.json → kinds): каждый должен входить ровно в один стиль. */
export function createGrowthRules(raw: any, kinds: Iterable<string>): GrowthRules {
  const problems: string[] = [];
  const s = raw?.styles;
  const list: StyleDef[] = Array.isArray(s?.list) ? s.list : [];
  if (!list.length) problems.push('styles.list: нет стилей');
  const ids = new Set<string>();
  for (const st of list) {
    if (ids.has(st.id)) problems.push(`стиль ${st.id}: повтор id`);
    ids.add(st.id);
    if (typeof st.name !== 'string' || !st.name) problems.push(`стиль ${st.id}: нет name`);
  }
  const once = (what: string, count: number) => {
    if (count !== 1) problems.push(`${what}: должен входить ровно в один стиль (сейчас ${count})`);
  };
  once('заклинания (from.spell)', list.filter((x) => x.from?.spell).length);
  once('защита (from.defense)', list.filter((x) => x.from?.defense).length);
  const known = new Set(kinds);
  for (const k of known) once(`вид оружия ${k}`, list.filter((x) => x.from?.kinds?.includes(k)).length);
  for (const st of list) for (const k of st.from?.kinds ?? []) if (!known.has(k)) problems.push(`стиль ${st.id}: вида оружия «${k}» нет в weapons.json → kinds`);
  for (const k of ['spell', 'strike', 'defense']) if (!(s?.points?.[k] > 0)) problems.push(`styles.points.${k} > 0`);
  if (!(s?.decay > 0 && s.decay <= 1)) problems.push('styles.decay: от 0 до 1 (1 — ничего не забывается)');
  if (!(s?.minPoints >= 0)) problems.push('styles.minPoints ≥ 0');
  if (!(s?.own?.share > 0 && s.own.share <= 1) || !(s.own.mul >= 1)) problems.push('styles.own: share от 0 до 1, mul ≥ 1 (в своём стиле быстрее)');
  if (!(s?.spread?.share > 0 && s.spread.share <= 1) || !(Number.isInteger(s.spread.free) && s.spread.free >= 1) || !(s.spread.mul > 0 && s.spread.mul <= 1)) {
    problems.push('styles.spread: share от 0 до 1, free — целое ≥ 1, mul от 0 до 1 (всему сразу медленнее)');
  }
  const b = raw?.body;
  if (!(b?.share >= 0)) problems.push('body.share ≥ 0');
  for (const [k, v] of Object.entries(b?.defense ?? {})) if (!((v as number) >= 0)) problems.push(`body.defense.${k} ≥ 0`);
  if (!rising(b?.levelXp)) problems.push('body.levelXp: возрастающие числа, первое 0');
  if (!(b?.stamina?.perLevel >= 0)) problems.push('body.stamina.perLevel ≥ 0');
  if (!rising(raw?.hero?.levelXp)) problems.push('hero.levelXp: возрастающие числа, первое 0');
  if (problems.length) throw new Error(`Ошибки в data/growth.json:\n- ${problems.join('\n- ')}`);
  return raw as GrowthRules;
}

export function newGrowth(): GrowthState {
  return { styles: {}, body: 0 };
}

/** Чей это стиль: заклинание — мага, удар — по виду оружия, защита — стиля с from.defense. */
export function styleFor(rules: GrowthRules, action: StyleAction): StyleDef | null {
  return (
    rules.styles.list.find((st) =>
      'spell' in action ? st.from.spell : 'defense' in action ? st.from.defense : st.from.kinds?.includes(action.kind),
    ) ?? null
  );
}

const total = (state: GrowthState) => Object.values(state.styles).reduce((a, v) => a + v, 0);

/** Доли стилей по убыванию и как называется стиль героя. ready — стиль сложился (очков ≥ minPoints). */
export function styleProfile(state: GrowthState, rules: GrowthRules): { ready: boolean; list: StyleShare[]; title: string } {
  const sum = total(state);
  const ready = sum >= rules.styles.minPoints && sum > 0;
  const list = rules.styles.list
    .map((st) => {
      const share = sum > 0 ? (state.styles[st.id] ?? 0) / sum : 0;
      return { id: st.id, name: st.name, share: Math.round(share * 100) / 100, own: ready && share >= rules.styles.own.share };
    })
    .sort((a, b) => b.share - a.share);
  const own = list.filter((x) => x.own).map((x) => x.name);
  return { ready, list, title: !ready ? 'стиль не сложился' : own.length ? own.join(' · ') : 'всего понемногу' };
}

/**
 * Множитель учёбы в стиле style: свой стиль — own.mul; стилей с заметной долей больше spread.free —
 * spread.mul за каждый лишний; talent — талант (для заклинаний не передавать: mastery.ts учитывает его сам).
 */
export function learnBoost(state: GrowthState, rules: GrowthRules, style: string | null, talent = 1): Boost {
  const s = rules.styles;
  const parts: string[] = [];
  let mul = 1;
  const sum = total(state);
  if (sum >= s.minPoints && sum > 0) {
    const share = style ? (state.styles[style] ?? 0) / sum : 0;
    if (share >= s.own.share) {
      mul *= s.own.mul;
      parts.push(`свой стиль «${s.list.find((x) => x.id === style)?.name ?? style}» ×${num(s.own.mul)}`);
    }
    const active = s.list.filter((st) => (state.styles[st.id] ?? 0) / sum >= s.spread.share).length;
    const extra = Math.max(0, active - s.spread.free);
    if (extra) {
      const m = Math.pow(s.spread.mul, extra);
      mul *= m;
      parts.push(`много стилей сразу (${active}) ×${num(m)}`);
    }
  }
  if (talent !== 1) {
    mul *= talent;
    parts.push(`талант ×${num(talent)}`);
  }
  return { mul, text: parts.join(' · ') };
}

/** Записать действие, которое научило: все очки × decay, стилю — points. Звать только если опыт был. */
export function recordStyle(state: GrowthState, rules: GrowthRules, style: string, points: number): void {
  for (const k of Object.keys(state.styles)) state.styles[k] *= rules.styles.decay;
  state.styles[style] = (state.styles[style] ?? 0) + points;
}

/** Уровень по порогам. */
function levelOf(xp: number, thresholds: number[]): number {
  let level = 0;
  while (level + 1 < thresholds.length && xp >= thresholds[level + 1]) level++;
  return level;
}

/** Тело: уровень, опыт, сколько до следующего, запас выносливости (base — warrior.json → stamina.max). */
export function bodyStats(state: GrowthState, rules: GrowthRules, base: number) {
  const level = levelOf(state.body, rules.body.levelXp);
  return { level, xp: state.body, next: rules.body.levelXp[level + 1] ?? null, stamina: base + rules.body.stamina.perLevel * level };
}

/** Опыт телу (уже с талантом и стилем). Возвращает, вырос ли уровень. */
export function addBodyXp(state: GrowthState, rules: GrowthRules, xp: number): { gained: number; level: number; levelUp: boolean } {
  const before = levelOf(state.body, rules.body.levelXp);
  const gained = Math.max(0, Math.round(xp * 100) / 100);
  state.body += gained;
  const level = levelOf(state.body, rules.body.levelXp);
  return { gained, level, levelUp: level > before };
}

/** Опыт тела за удар врага, который встретила защита (исход из defense.ts), до таланта и стиля. */
export function defenseXp(rules: GrowthRules, outcome: string): number {
  return rules.body.defense[outcome] ?? 0;
}

/** Общий уровень героя: опыт мага (mastery.ts → MageState.xp) и тела вместе. */
export function heroStats(mageXp: number, state: GrowthState, rules: GrowthRules) {
  const xp = mageXp + state.body;
  const level = levelOf(xp, rules.hero.levelXp);
  return { level, xp, next: rules.hero.levelXp[level + 1] ?? null };
}
