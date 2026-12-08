// Оружие и зачарование: заклинание с целью «На оружие» ложится на клинок
// и срабатывает при каждом ударе. Клинок может иметь и свой эффект — метки (жар, холод, заряд).
// Правила те же, что у заклинаний: удар — это набор меток, реакции считаются по таблице реакций.

import { findReactions, tagName } from './spell.ts';
import type { CastResult, Enchant, RuneBook, StrikeResult, Weapon } from './types.ts';

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Превращает результат каста в зачарование оружия.
 * Пустое или сорвавшееся заклинание (нет визуала) ничего не накладывает — вернёт null.
 */
export function enchantFromCast(result: CastResult, weapon: Weapon | undefined, book: RuneBook): Enchant | null {
  if (!result.visual || result.empty) return null;
  const er = book.enchantRules;
  // Конфликт меток клинка и заклинания — по той же таблице, что конфликты внутри заклинания.
  // Считается только встреча клинка с заклинанием: одна метка от клинка, другая — от заклинания.
  const has = (tags: string[] | undefined, t: string) => tags?.includes(t) ?? false;
  const rule = book.conflicts.find(({ tags: [a, b] }) =>
    (has(weapon?.tags, a) && has(result.tags, b)) || (has(weapon?.tags, b) && has(result.tags, a)));
  const conflict = rule ? (book.backfires.get(rule.backfire) ?? null) : null;
  return {
    chain: result.chain,
    tags: result.tags,
    powerPerHit: round(result.powerPerTarget * er.powerShare * (conflict ? book.rules.backfirePowerMul : 1)),
    charges: er.charges,
    duration: er.duration,
    color: result.visual.color,
    // Клинок и заклинание встречаются сразу: проводящий клинок + жар → расплав.
    reactions: weapon ? findReactions(weapon.tags, result.tags, book) : [],
    conflict,
  };
}

/**
 * Один удар по цели с метками targetTags (поверхность + временные состояния).
 * Урон = урон оружия + прибавка зачарования + бонусы реакций.
 */
export function strike(weapon: Weapon, enchant: Enchant | null, targetTags: Iterable<string>, book: RuneBook): StrikeResult {
  const tags = [...new Set([...weapon.tags, ...(enchant?.tags ?? [])])];
  const reactions = findReactions(tags, targetTags, book);
  const bonus = reactions.reduce((s, r) => s + r.powerBonus, 0);
  const parts = [`${weapon.name} ${weapon.damage}`];
  if (enchant) parts.push(`зачарование +${enchant.powerPerHit}`);
  for (const r of reactions) parts.push(`${r.name} +${r.powerBonus}`);
  return {
    damage: round(weapon.damage + (enchant?.powerPerHit ?? 0) + bonus),
    tags,
    reactions,
    adds: [...new Set(reactions.flatMap((r) => r.adds))],
    parts,
  };
}

/** Описание собственного эффекта клинка для интерфейса. */
export function describeWeapon(weapon: Weapon, book: RuneBook): string {
  const own = weapon.tags.map((t) => tagName(t, book)).join(', ');
  return `урон ${weapon.damage} · удар ${weapon.swingTime} с · ${weapon.reach} м${own ? ` · эффект: ${own}` : ''}`;
}
