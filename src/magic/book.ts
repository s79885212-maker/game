// Сборка книги рун из сырых JSON-таблиц и проверка их целостности.
// Чистый модуль без Node API: работает и в Node, и в браузере.

import type {
  ActionRune,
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
}

export const DATA_FILES = {
  runes: 'runes.json',
  reactions: 'reactions.json',
  backfires: 'backfires.json',
  rules: 'rules.json',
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
    reactions: raw.reactions.reactions as Reaction[],
    backfires: new Map((raw.backfires.backfires as Backfire[]).map((b) => [b.id, b])),
    conflicts: raw.backfires.conflicts as ConflictRule[],
    rules: raw.rules as Rules,
  };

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
  for (const id of ['rune_scatter', 'dissonance', 'enemy_buffed', 'self_harm', 'exhaustion', 'empty_echo']) {
    if (!book.backfires.has(id)) problems.push(`нет обязательного побочного эффекта ${id}`);
  }
  if (problems.length) throw new Error(`Ошибки в data/*.json:\n- ${problems.join('\n- ')}`);
}
