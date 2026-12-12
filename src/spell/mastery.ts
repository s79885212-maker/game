// Мастерство заклинаний, ржавчина и общий уровень мага (этап М5, vision §1, §11, §12).
//
// Заклинание узнаётся по отпечатку — блоки по порядку с уровнями усилителей, но без маны:
// изменил блок — новое заклинание; вернул как было — тот же отпечаток, старый прогресс на месте.
// Опыт растёт от «правильной тренировки»: настоящая ситуация, новые места и цели, задача сложнее уровня,
// учитель или книга — а лучше всё сразу. Повтор одного и того же даёт всё меньше, а спам — ржавчину:
// опыт падает, но не ниже порога от лучшего, и потом возвращается быстрее, чем рос впервые.
// Пауза ничего не снижает: времени здесь нет вообще, только применения.
// Все числа — data/magic/mastery.json. Модуль без Node API (браузер, Unity-выгрузка — потом).

import { castSpell } from './cast.ts';
import type { CastOptions, SpellCast } from './cast.ts';
import { tokenize } from './parse.ts';
import type { BlockBook } from './types.ts';

export interface MasteryRules {
  levels: { xp: number[]; name: string[]; look: string[] };
  gain: {
    base: number;
    window: number;
    repeatMul: number;
    emptyMul: number;
    harderMul: number;
    easierMul: number;
    teacher: Record<string, number>;
    comboNeeds: number;
    comboMul: number;
  };
  rust: { spamAfter: number; perCast: number; floor: number; recoverMul: number };
  mage: {
    share: number;
    levelXp: number[];
    pool: { base: number; perLevel: number; regen: number; regenDelay: number };
    control: { base: number; perLevel: number; max: number };
  };
  talent: { min: number; max: number; default: number };
}

/** Как продвинулось одно заклинание. Лучший опыт (peak) нужен ржавчине: ниже floor × peak не падает. */
export interface SpellPractice {
  xp: number;
  peak: number;
  /** Последние случаи применения (место|цель) — для повторов и спама. */
  recent: string[];
  casts: number;
}

/** Всё, что маг знает о своей магии. Простой JSON — кладётся в сохранение как есть. */
export interface MageState {
  talent: number;
  xp: number;
  spells: Record<string, SpellPractice>;
}

/** Где и как применено заклинание. */
export interface PracticeCase {
  /** Место или ситуация: «мост», «болото», «манекен». */
  place: string;
  /** На что: «волк», «река», «себя». */
  target: string;
  /** Сложность задачи в уровнях мага. Выше уровня мага — учит больше, ниже — меньше. Нет — как уровень. */
  difficulty?: number;
  /** Учёба у мастера или по книге (ключ из mastery.json → gain.teacher). */
  teacher?: string;
  /** Пустота: колдует в воздух, без задачи — опыта нет. */
  empty?: boolean;
  /** Множитель учёбы от стиля героя (этап К1, growth.ts → learnBoost без таланта: талант здесь свой). */
  boost?: { mul: number; text: string };
}

export interface PracticeReport {
  fingerprint: string;
  gained: number;
  lost: number;
  xp: number;
  levelBefore: number;
  level: number;
  mastery: number;
  spam: boolean;
  /** Почему столько: по строке на каждый множитель — для журнала и отладки баланса. */
  why: string[];
  mage: { gained: number; levelBefore: number; level: number };
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Проверяет mastery.json и возвращает правила; ошибки — списком в одном исключении. */
export function createMasteryRules(raw: any): MasteryRules {
  const problems: string[] = [];
  const num = (path: string, ok: (v: number) => boolean, what: string) => {
    const v = path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), raw);
    if (typeof v !== 'number' || !ok(v)) problems.push(`mastery.json → ${path}: ${what}`);
  };
  const rising = (path: string, xs: unknown) => {
    if (!Array.isArray(xs) || xs.length < 2 || xs[0] !== 0 || xs.some((x, i) => typeof x !== 'number' || (i > 0 && x <= xs[i - 1]))) {
      problems.push(`mastery.json → ${path}: возрастающие числа, первое 0, не меньше двух`);
    }
  };
  rising('levels.xp', raw?.levels?.xp);
  for (const k of ['name', 'look']) {
    if (!Array.isArray(raw?.levels?.[k]) || raw.levels[k].length !== raw?.levels?.xp?.length) problems.push(`mastery.json → levels.${k}: по строке на каждый уровень`);
  }
  num('gain.base', (v) => v > 0, '> 0');
  num('gain.window', (v) => Number.isInteger(v) && v >= 1, 'целое ≥ 1');
  num('gain.repeatMul', (v) => v >= 0 && v < 1, 'от 0 до 1 (повтор учит меньше)');
  num('gain.emptyMul', (v) => v >= 0 && v < 1, 'от 0 до 1');
  num('gain.harderMul', (v) => v >= 1, '≥ 1');
  num('gain.easierMul', (v) => v > 0 && v <= 1, 'от 0 до 1');
  num('gain.comboNeeds', (v) => Number.isInteger(v) && v >= 1 && v <= 4, 'целое 1…4');
  num('gain.comboMul', (v) => v >= 1, '≥ 1');
  for (const [k, v] of Object.entries(raw?.gain?.teacher ?? {})) if (typeof v !== 'number' || v < 1) problems.push(`mastery.json → gain.teacher.${k}: ≥ 1`);
  num('rust.spamAfter', (v) => Number.isInteger(v) && v >= 1, 'целое ≥ 1');
  num('rust.perCast', (v) => v >= 0, '≥ 0');
  num('rust.floor', (v) => v > 0 && v <= 1, 'от 0 до 1 (не до нуля)');
  num('rust.recoverMul', (v) => v > 1, '> 1 (восстанавливается быстрее, чем рос)');
  if ((raw?.rust?.spamAfter ?? 0) > (raw?.gain?.window ?? 0)) problems.push('mastery.json → rust.spamAfter: не больше gain.window, иначе спам не заметить');
  num('mage.share', (v) => v >= 0, '≥ 0');
  rising('mage.levelXp', raw?.mage?.levelXp);
  num('mage.pool.base', (v) => v > 0, '> 0');
  num('mage.pool.perLevel', (v) => v >= 0, '≥ 0');
  num('mage.pool.regen', (v) => v > 0, '> 0');
  num('mage.pool.regenDelay', (v) => v >= 0, '≥ 0');
  num('mage.control.base', (v) => v >= 0 && v <= 1, 'от 0 до 1');
  num('mage.control.perLevel', (v) => v >= 0, '≥ 0');
  num('mage.control.max', (v) => v > 0 && v <= 1, 'от 0 до 1');
  num('talent.min', (v) => v > 0, '> 0');
  num('talent.max', (v) => v >= (raw?.talent?.min ?? 0), '≥ min');
  num('talent.default', (v) => v >= (raw?.talent?.min ?? 0) && v <= (raw?.talent?.max ?? 0), 'между min и max');
  if (problems.length) throw new Error(`Ошибки в data/magic/mastery.json:\n- ${problems.join('\n- ')}`);
  return raw as MasteryRules;
}

/** Отпечаток заклинания: блоки по порядку, уровни усилителей, без маны. «POWER» и «POWER:1» — одно и то же. */
export function fingerprint(chain: string, book: BlockBook): string {
  return tokenize(chain)
    .map((t) => {
      const b = book.byId.get(t.id);
      if (b?.stage === 'energy' || t.amount === undefined || t.amount === 1) return t.id;
      return `${t.id}:${t.amount}`;
    })
    .join('-');
}

export function newMage(rules: MasteryRules, talent = rules.talent.default): MageState {
  return { talent: Math.min(rules.talent.max, Math.max(rules.talent.min, talent)), xp: 0, spells: {} };
}

/** Уровень по порогам и доля пути до следующего. */
function levelOf(xp: number, thresholds: number[]): { level: number; frac: number } {
  let level = 0;
  while (level + 1 < thresholds.length && xp >= thresholds[level + 1]) level++;
  if (level + 1 >= thresholds.length) return { level, frac: 0 };
  return { level, frac: (xp - thresholds[level]) / (thresholds[level + 1] - thresholds[level]) };
}

/** Мастерство 0…1, уровень, его название и вид — для гримуара. */
export function spellMastery(state: MageState, chain: string, book: BlockBook, rules: MasteryRules) {
  const sp = state.spells[fingerprint(chain, book)];
  const xp = sp?.xp ?? 0;
  const { level, frac } = levelOf(xp, rules.levels.xp);
  const last = rules.levels.xp.length - 1;
  return { xp, peak: sp?.peak ?? 0, level, mastery: Math.min(1, (level + frac) / last), name: rules.levels.name[level], look: rules.levels.look[level] };
}

/** Общий уровень мага: запас маны и контроль растут с уровнем (vision §1). */
export function mageStats(state: MageState, rules: MasteryRules) {
  const { level } = levelOf(state.xp, rules.mage.levelXp);
  const m = rules.mage;
  return {
    level,
    xp: state.xp,
    talent: state.talent,
    next: m.levelXp[level + 1] ?? null,
    pool: m.pool.base + m.pool.perLevel * level,
    control: Math.min(m.control.max, m.control.base + m.control.perLevel * level),
  };
}

/** Одно применение заклинания: сколько опыта, не спам ли, вырос ли уровень. Меняет state. */
export function practice(state: MageState, chain: string, c: PracticeCase, book: BlockBook, rules: MasteryRules): PracticeReport {
  const fp = fingerprint(chain, book);
  const sp = (state.spells[fp] ??= { xp: 0, peak: 0, recent: [], casts: 0 });
  const g = rules.gain;
  const key = c.empty ? 'пустота' : `${c.place}|${c.target}`;
  const before = levelOf(sp.xp, rules.levels.xp).level;
  const mageBefore = mageStats(state, rules).level;
  const repeats = sp.recent.filter((k) => k === key).length;
  const why: string[] = [];
  let gained = 0;
  let lost = 0;
  let mageGain = 0;
  const spam = repeats >= rules.rust.spamAfter;

  if (spam) {
    // Ржавчина: бессмысленный повтор. Падает, но не ниже порога от лучшего.
    const floor = rules.rust.floor * sp.peak;
    lost = Math.max(0, Math.min(rules.rust.perCast, sp.xp - floor));
    sp.xp -= lost;
    why.push(`спам: то же самое уже ${repeats} из последних ${sp.recent.length} — ржавеет (не ниже ${Math.round(rules.rust.floor * 100)}% лучшего)`);
  } else {
    let raw = g.base;
    if (c.empty) {
      raw *= g.emptyMul;
      why.push(`пустота, а не настоящая ситуация ×${g.emptyMul}`);
    }
    if (repeats) {
      raw *= Math.pow(g.repeatMul, repeats);
      why.push(`такой же случай уже был ${repeats} раз ×${r1(Math.pow(g.repeatMul, repeats) * 100) / 100}`);
    }
    const level = mageBefore;
    let good = 0;
    if (!c.empty && !sp.recent.some((k) => k.split('|')[0] === c.place)) good++;
    if (!c.empty && !sp.recent.some((k) => k.split('|')[1] === c.target)) good++;
    if (c.difficulty !== undefined && c.difficulty > level) {
      raw *= g.harderMul;
      good++;
      why.push(`задача сложнее уровня ×${g.harderMul}`);
    } else if (c.difficulty !== undefined && c.difficulty < level) {
      raw *= g.easierMul;
      why.push(`задача проще уровня ×${g.easierMul}`);
    }
    if (c.teacher && g.teacher[c.teacher]) {
      raw *= g.teacher[c.teacher];
      good++;
      why.push(`учитель (${c.teacher}) ×${g.teacher[c.teacher]}`);
    }
    if (!c.empty && good >= g.comboNeeds) {
      raw *= g.comboMul;
      why.push(`всё сразу: ${good} хороших условия ×${g.comboMul}`);
    }
    if (c.boost && c.boost.mul !== 1) {
      raw *= c.boost.mul;
      why.push(c.boost.text || `стиль ×${r1(c.boost.mul * 100) / 100}`);
    }
    raw *= state.talent;
    if (state.talent !== 1) why.push(`талант ×${state.talent}`);

    // Восстановление после ржавчины быстрее: до лучшего опыта — ×recoverMul, дальше — как обычно.
    const gap = Math.max(0, sp.peak - sp.xp);
    const fast = Math.min(raw * rules.rust.recoverMul, gap);
    gained = fast + (raw - fast / rules.rust.recoverMul);
    if (fast) why.push(`возвращает потерянное ×${rules.rust.recoverMul}`);
    sp.xp += gained;
    mageGain = raw * rules.mage.share;
    state.xp += mageGain;
  }

  sp.peak = Math.max(sp.peak, sp.xp);
  sp.recent.push(key);
  if (sp.recent.length > g.window) sp.recent.shift();
  sp.casts++;
  const after = spellMastery(state, chain, book, rules);
  return {
    fingerprint: fp,
    gained: r1(gained),
    lost: r1(lost),
    xp: r1(sp.xp),
    levelBefore: before,
    level: after.level,
    mastery: Math.round(after.mastery * 100) / 100,
    spam,
    why,
    mage: { gained: r1(mageGain), levelBefore: mageBefore, level: mageStats(state, rules).level },
  };
}

/** Каст с мастерством этого заклинания и контролем мага — то, чем пользуется игра. */
export function castAsMage(chain: string, state: MageState, book: BlockBook, rules: MasteryRules, options: Omit<CastOptions, 'mastery' | 'control'> = {}): SpellCast {
  const stats = mageStats(state, rules);
  return castSpell(chain, book, { ...options, mastery: spellMastery(state, chain, book, rules).mastery, control: stats.control, level: stats.level });
}
