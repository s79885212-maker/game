// Сборка книги рун из сырых JSON-таблиц и проверка их целостности.
// Чистый модуль без Node API: работает и в Node, и в браузере.

import type {
  ActionRune,
  AmplifierRune,
  ConditionRune,
  Backfire,
  ConflictRule,
  EnergyRune,
  FormRune,
  ObjectRune,
  Reaction,
  Rune,
  RuneBook,
  Rules,
  TargetRune,
} from './types.ts';

/** Содержимое data/*.json как есть. */
export interface RawTables {
  runes: any;
  reactions: any;
  backfires: any;
  rules: any;
  tags?: any;
  weapons?: any;
}

export const DATA_FILES = {
  runes: 'runes.json',
  reactions: 'reactions.json',
  backfires: 'backfires.json',
  rules: 'rules.json',
  tags: 'tags.json',
  weapons: 'weapons.json',
} as const;

export function createRuneBook(raw: RawTables): RuneBook {
  const all: Rune[] = [];
  const byId = new Map<string, Rune>();
  const add = <T extends Rune>(list: any[], category: T['category']): T[] =>
    list.map((item) => {
      const rune = { ...item, category, code: all.length } as T;
      if (byId.has(rune.id)) throw new Error(`Руна ${rune.id} объявлена дважды`);
      all.push(rune);
      byId.set(rune.id, rune);
      return rune;
    });

  const book: RuneBook = {
    all,
    byId,
    energies: add<EnergyRune>(raw.runes.energies, 'energy'),
    objects: add<ObjectRune>(raw.runes.objects, 'object'),
    forms: add<FormRune>(raw.runes.forms, 'form'),
    actions: add<ActionRune>(raw.runes.actions, 'action'),
    targets: add<TargetRune>(raw.runes.targets, 'target'),
    // Новые слоты добавляются в конец, чтобы номера старых рун не сдвигались.
    amplifiers: add<AmplifierRune>(raw.runes.amplifiers ?? [], 'amplifier'),
    conditions: add<ConditionRune>(raw.runes.conditions ?? [], 'condition'),
    reactions: raw.reactions.reactions as Reaction[],
    backfires: new Map((raw.backfires.backfires as Backfire[]).map((b) => [b.id, b])),
    conflicts: raw.backfires.conflicts as ConflictRule[],
    rules: raw.rules as Rules,
    tagNames: raw.tags?.names ?? {},
    weapons: raw.weapons?.weapons ?? [],
    enchantRules: raw.weapons?.enchant ?? { charges: 0, duration: 0, powerShare: 0 },
  };
  // Цели, добавленные позже, — в конец общего списка (коды старых рун не сдвигаются), но в тот же слот.
  book.targets.push(...add<TargetRune>(raw.runes.moreTargets ?? [], 'target'));

  validate(book);
  return book;
}

function validate(book: RuneBook): void {
  const problems: string[] = [];
  const knownTags = new Set<string>();
  for (const r of book.all) {
    if ('tags' in r) r.tags.forEach((t) => knownTags.add(t));
    if (!(r.cost >= 0)) problems.push(`${r.id}: цена должна быть >= 0`);
  }
  for (const r of book.reactions) {
    for (const t of [r.a, r.b]) {
      if (!knownTags.has(t)) problems.push(`реакция ${r.id}: метка «${t}» не встречается ни у одной руны`);
    }
  }
  for (const c of book.conflicts) {
    if (!book.backfires.has(c.backfire)) problems.push(`конфликт ${c.tags.join('+')}: нет побочного эффекта ${c.backfire}`);
  }
  for (const a of book.amplifiers) {
    if (a.backfire && !book.backfires.has(a.backfire)) problems.push(`усилитель ${a.id}: нет побочного эффекта ${a.backfire}`);
    for (const k of ['powerMul', 'castTimeMul', 'costMul'] as const) {
      if (a[k] !== undefined && !(a[k]! > 0)) problems.push(`усилитель ${a.id}: ${k} должен быть > 0`);
    }
  }
  const { amplifierLevelMin: lo, amplifierLevelMax: hi } = book.rules;
  if (!(Number.isInteger(lo) && Number.isInteger(hi) && lo <= -1 && hi >= 1)) {
    problems.push('rules: шкала усилителей должна включать −1 и +1 (amplifierLevelMin ≤ −1, amplifierLevelMax ≥ 1)');
  }
  // Условие может требовать метку руны или метку, которую добавляет реакция (например, burning).
  const reachableTags = new Set([...knownTags, ...book.reactions.flatMap((r) => r.adds)]);
  for (const c of book.conditions) {
    if (!(c.metMul > 0) || !(c.missMul >= 0)) problems.push(`условие ${c.id}: нужны metMul > 0 и missMul >= 0`);
    if (c.kind === 'tag') {
      if (!c.requires?.length) problems.push(`условие ${c.id}: для kind=tag нужен список requires`);
      for (const t of c.requires ?? []) {
        if (!reachableTags.has(t)) problems.push(`условие ${c.id}: метка «${t}» недостижима`);
      }
    }
    if (c.kind === 'hp' && !(c.hpBelow! > 0 && c.hpBelow! <= 1)) problems.push(`условие ${c.id}: hpBelow должно быть в (0, 1]`);
    if (c.kind === 'delay' && !(c.delay! > 0)) problems.push(`условие ${c.id}: delay должно быть > 0`);
  }
  const aims = new Set(['auto', 'forward', 'weapon']);
  for (const t of book.targets) {
    if (t.aim !== undefined && !aims.has(t.aim)) problems.push(`цель ${t.id}: неизвестный aim «${t.aim}»`);
  }
  const weaponIds = new Set<string>();
  for (const w of book.weapons) {
    if (weaponIds.has(w.id)) problems.push(`оружие ${w.id} объявлено дважды`);
    weaponIds.add(w.id);
    for (const k of ['damage', 'swingTime', 'reach', 'arc', 'length'] as const) {
      if (!(w[k] > 0)) problems.push(`оружие ${w.id}: ${k} должно быть > 0`);
    }
    for (const t of w.tags) if (!book.tagNames[t] && !knownTags.has(t)) problems.push(`оружие ${w.id}: неизвестная метка «${t}»`);
  }
  const er = book.enchantRules;
  if (book.weapons.length && !(er.charges >= 1 && er.duration > 0 && er.powerShare >= 0)) {
    problems.push('weapons.enchant: нужны charges ≥ 1, duration > 0, powerShare ≥ 0');
  }
  for (const id of ['rune_scatter', 'dissonance', 'enemy_buffed', 'self_harm', 'exhaustion', 'empty_echo']) {
    if (!book.backfires.has(id)) problems.push(`нет обязательного побочного эффекта ${id}`);
  }
  if (problems.length) throw new Error(`Ошибки в data/*.json:\n- ${problems.join('\n- ')}`);
}
