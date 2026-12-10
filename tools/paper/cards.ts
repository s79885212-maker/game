// Карточки рун и врагов 63×88 мм. Всё, что на карточке, — из runes.json, combat.json, tags.json;
// раунды — из rounds.ts. Усилитель — карточка с двумя половинами: повернул на 180° — получил «−1».

import type {
  ActionRune,
  AmplifierRune,
  ConditionRune,
  EnergyRune,
  FormRune,
  ObjectRune,
  Rune,
  RuneBook,
  TargetRune,
} from '../../src/magic/index.ts';
import { cast, tagName } from '../../src/magic/index.ts';
import type { CombatData } from '../../src/world/combat.ts';
import type { EnemyKind } from '../../src/world/enemies.ts';
import { esc, num } from './html.ts';
import { ampPowerMul, spellCostMul } from './calc.ts';
import { cooldownRounds, enemyDamagePerRound, stateEffects, stateRounds } from './rounds.ts';

export interface PaperParams {
  roundSeconds: number;
  composeMinutes: number;
  copies: Record<string, number>;
  colors: Record<string, string>;
  examples: string[];
  situations: { point: string; surfaces: string[]; goal: string }[];
  duel: { surfaces: string[]; rounds: number };
  weapon: string;
  survey: { kind: 'scale' | 'open'; text: string }[];
}

export const CATEGORY_NAMES: Record<string, string> = {
  energy: 'Энергия',
  object: 'Объект',
  form: 'Форма',
  amplifier: 'Усилитель',
  action: 'Действие',
  condition: 'Условие',
  target: 'Цель',
};

const KIND_NAMES: Record<string, string> = { harm: 'вред', control: 'контроль', support: 'поддержка', special: 'особое' };

/** Метки как плашки с человеческими названиями. */
export function tagChips(tags: string[], book: RuneBook): string {
  return tags.map((t) => `<span class="tag">${esc(tagName(t, book))}</span>`).join('');
}

/** Что состояние делает на бумаге — коротко, для карточки действия. */
export function stateText(state: string, book: RuneBook, combat: CombatData, roundSeconds: number): string {
  const def = combat.states[state];
  const name = tagName(state, book);
  if (!def) return name;
  const n = stateRounds(def, roundSeconds);
  return `${name} на ${n} ${plural(n, 'раунд', 'раунда', 'раундов')}: ${stateEffects(def, roundSeconds).join('; ')}`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Тёмный текст на светлой полосе (мороз, гроза), белый — на тёмной. */
export function inkOn(color: string): string {
  const n = parseInt(color.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#1d1d1f' : '#fff';
}

function shell(r: Rune, color: string, body: string, cost: string = String(r.cost)): string {
  return `<div class="card" style="--c:${color};--ink:${inkOn(color)}"><div class="in">
<div class="top"><div class="cat">${CATEGORY_NAMES[r.category]}</div><div class="name">${esc(r.name)}</div>
<div class="id">${esc(r.id)}</div><div class="cost">${cost}</div></div>
<div class="body">${body}</div></div></div>`;
}

function runeBody(r: Rune, book: RuneBook, combat: CombatData, p: PaperParams): string {
  const R = p.roundSeconds;
  switch (r.category) {
    case 'energy': {
      const e = r as EnergyRune;
      // Энергия — главный источник реакций: подсказка, с чем её метки встречаются.
      const hints = book.reactions
        .filter((x) => e.tags.includes(x.a) || e.tags.includes(x.b))
        .map((x) => `<div>+ ${esc(tagName(e.tags.includes(x.a) ? x.b : x.a, book))} → ${esc(x.name)} +${x.powerBonus}</div>`);
      return `<div class="row"><b>Метки:</b> ${tagChips(e.tags, book)}</div>
<div class="row"><b>Реагирует с:</b>${hints.join('')}</div>
<div class="foot">Обязательна, всегда первая в цепочке.</div>`;
    }
    case 'object': {
      const o = r as ObjectRune;
      return `<div class="big">Сила +${num(o.power)}</div><div class="row"><b>Метки:</b> ${tagChips(o.tags, book)}</div>
<div class="foot">Необязателен. Один на заклинание.</div>`;
    }
    case 'form': {
      const f = r as FormRune;
      const cd = cooldownRounds(f, R);
      return `<div class="big">Сила ×${num(f.powerMul)}</div><div class="row"><b>Целей:</b> ${f.targets}</div>
<div class="row"><b>Перезарядка:</b> ${cd ? `пропусти ${cd} ${plural(cd, 'раунд', 'раунда', 'раундов')}` : 'нет'}${f.cooldown ? ` <span class="muted">(${num(f.cooldown)} с)</span>` : ''}</div>
<div class="foot">Необязательна. Без формы: сила ×1, одна цель.</div>`;
    }
    case 'action': {
      const a = r as ActionRune;
      const rows: string[] = [];
      if (a.kind === 'special') rows.push(`<div class="big">Повтор</div><div class="row">Повторяет предыдущее действие: его сила ×${num(book.rules.echoPowerMul)}. Без действия перед ним — побочка.</div>`);
      else rows.push(`<div class="big">Сила ${num(a.power)} <span class="muted small">· ${KIND_NAMES[a.kind] ?? a.kind}</span></div>`);
      if (a.affinity.length) rows.push(`<div class="row"><b>Сродство ×${num(book.rules.affinityMul)}:</b> ${tagChips(a.affinity, book)} <span class="muted">— у энергии или объекта</span></div>`);
      if (a.conflicts.length) rows.push(`<div class="row"><b>Не терпит</b> ${tagChips(a.conflicts, book)} <span class="muted">у энергии — побочка, сила ×${num(book.rules.backfirePowerMul)}</span></div>`);
      if (a.tags.length) rows.push(`<div class="row"><b>Добавляет метку:</b> ${tagChips(a.tags, book)}</div>`);
      if (a.applies?.state) rows.push(`<div class="row"><b>Цель:</b> ${esc(stateText(a.applies.state, book, combat, R))}</div>`);
      if (a.applies?.push) rows.push(`<div class="row"><b>Цель:</b> ${a.applies.push > 0 ? `отброшена на ${num(a.applies.push)} м — враг ближнего боя в этом раунде не бьёт` : `притянута на ${num(-a.applies.push)} м к магу`}</div>`);
      if (a.emptyOn?.length) rows.push(`<div class="row muted">С целью ${a.emptyOn.map((s) => `«${targetName(s, book)}»`).join(', ')} не действует.</div>`);
      if (a.kind === 'support') rows.push('<div class="foot">Помогает цели. На врага — побочка «Не тот адресат».</div>');
      else if (a.kind === 'harm') rows.push('<div class="foot">Вредит цели. На себя — побочка «Сам себе враг».</div>');
      else rows.push(`<div class="foot">От 1 до ${book.rules.maxActions} действий; повтор — цена ×${num(book.rules.repeatCostMul)}.</div>`);
      return rows.join('');
    }
    case 'target': {
      const t = r as TargetRune;
      const rows: string[] = [];
      const side: Record<string, string> = { self: 'на себя', ally: 'союзник', enemy: 'враг', any: 'кто угодно' };
      rows.push(`<div class="row"><b>Кто:</b> ${side[t.side] ?? t.side}</div>`);
      if (t.costMul !== 1) rows.push(`<div class="row"><b>Цена заклинания</b> ×${num(t.costMul)}</div>`);
      if (t.targetsMul !== 1) rows.push(`<div class="row"><b>Целей</b> ×${num(t.targetsMul)}</div>`);
      if (t.aim === 'auto') rows.push('<div class="row">Наводится сама: попадает, даже если цель уклоняется.</div>');
      if (t.aim === 'forward') rows.push('<div class="row">Летит прямо: по цели, которая в этом раунде уклоняется, — промах.</div>');
      if (t.aim === 'weapon') {
        const er = book.enchantRules;
        rows.push(`<div class="row">Ложится на оружие: ${er.charges} ударов (до ${Math.ceil(er.duration / R)} раундов), каждый удар + сила заклинания ×${num(er.powerShare)} и его метки.</div>`);
      }
      rows.push('<div class="foot">Обязательна, всегда последняя.</div>');
      return rows.join('');
    }
    case 'condition': {
      const c = r as ConditionRune;
      let when = '';
      if (c.kind === 'tag') when = `у цели есть ${tagChips(c.requires ?? [], book)}`;
      if (c.kind === 'hp') when = `здоровье цели ниже ${Math.round((c.hpBelow ?? 0) * 100)}%`;
      if (c.kind === 'delay') {
        const late = (c.delay ?? 0) >= R ? ' — в следующем раунде' : '';
        return `<div class="row">Срабатывает на ${num(c.delay ?? 0)} с позже${late}</div><div class="big">×${num(c.metMul)}</div>
<div class="foot">Необязательно. Одно, перед целью.</div>`;
      }
      return `<div class="row"><b>Если</b> ${when}</div><div class="big">×${num(c.metMul)}</div>
<div class="row">иначе ×${num(c.missMul)}</div><div class="foot">Необязательно. Одно, перед целью.</div>`;
    }
    default:
      return '';
  }
}

function targetName(side: string, book: RuneBook): string {
  return book.targets.find((t) => t.side === side)?.name ?? side;
}

/** Половина карточки усилителя на уровне +1 или −1. */
function ampHalf(a: AmplifierRune, level: 1 | -1, book: RuneBook, color: string): string {
  const rows: string[] = [];
  const pm = ampPowerMul(a, level);
  if (pm !== 1) rows.push(`<div class="row"><b>Сила</b> ×${num(pm)}</div>`);
  if (a.targetsAdd) rows.push(`<div class="row"><b>Целей</b> ${level > 0 ? '+' : '−'}${Math.abs(a.targetsAdd)}</div>`);
  const cm = spellCostMul(a, level, book);
  if (cm !== 1) rows.push(`<div class="row"><b>Цена заклинания</b> ×${num(cm)}</div>`);
  if (a.castTimeMul) rows.push(`<div class="row"><b>Время каста</b> ×${num(a.castTimeMul ** level)}</div>`);
  if (a.guard) rows.push(`<div class="row">${level > 0 ? `Конфликт стихий мягче: сила ×${num(book.rules.backfirePowerMul + a.guard)}` : `Конфликт стихий больнее: сила ×${num(Math.max(book.rules.minBackfirePowerMul, book.rules.backfirePowerMul - a.guard))}`}</div>`);
  if (level > 0 && a.backfire) rows.push(`<div class="row">Всегда побочка: «${esc(book.backfires.get(a.backfire)?.name ?? a.backfire)}»</div>`);
  const name = level > 0 ? a.name : (a.weakName ?? a.name);
  const cost = level > 0 ? String(a.cost) : '0';
  return `<div class="half"><div class="top"><div class="cat">Усилитель ${level > 0 ? '+1' : '−1'}</div><div class="name">${esc(name)}</div>
<div class="id">${esc(a.id)}${level < 0 ? ':-1' : ''}</div><div class="cost">${cost}</div></div><div class="body">${rows.join('')}</div></div>`;
}

/** Все карточки рун с копиями, по видам. */
export function runeCards(book: RuneBook, combat: CombatData, p: PaperParams): string[] {
  const cards: string[] = [];
  for (const r of book.all) {
    const color = r.category === 'energy' ? (r as EnergyRune).color : (p.colors[r.category] ?? '#666');
    const html =
      r.category === 'amplifier'
        ? `<div class="card amp" style="--c:${color};--ink:${inkOn(color)}"><div class="in">${ampHalf(r as AmplifierRune, 1, book, color)}${ampHalf(r as AmplifierRune, -1, book, color)}</div></div>`
        : shell(r, color, runeBody(r, book, combat, p));
    for (let i = 0; i < (p.copies[r.category] ?? 1); i++) cards.push(html);
  }
  return cards;
}

/** Карточка врага для ведущего: здоровье с клетками, метки, удар за раунд, особенности. */
export function enemyCard(k: EnemyKind, book: RuneBook, combat: CombatData, p: PaperParams): string {
  const R = p.roundSeconds;
  const rows: string[] = [`<div class="row"><b>Метки:</b> ${tagChips(k.tags, book)}</div>`];
  if (k.attack) rows.push(`<div class="row"><b>Удар:</b> −${enemyDamagePerRound(k, R)} за раунд, в момент ${num(k.attack.windup)} с</div>`);
  for (const line of enemyNotes(k, book, combat, R)) rows.push(`<div class="row">${line}</div>`);
  const hp = Array.from({ length: Math.ceil(k.hp / 5) }, (_, i) => `<i>${(i + 1) * 5}</i>`).join('');
  return `<div class="card enemy" style="--c:#3a3a40"><div class="in">
<div class="top"><div class="cat">Враг</div><div class="name">${esc(k.name)}</div><div class="id">${esc(k.id)}</div>
<div class="cost">${k.hp}<small></small></div></div>
<div class="body">${rows.join('')}<div class="hp small">Здоровье (зачёркивай по 5):<div class="track">${hp}</div></div></div></div></div>`;
}

/** Особенности врага словами — из полей вида (flee, lurk, habitat, spells). */
export function enemyNotes(k: EnemyKind, book: RuneBook, combat: CombatData, R: number): string[] {
  const out: string[] = [];
  if (k.flee) out.push(`Убегает, когда здоровья ≤ ${Math.round(k.hp * k.flee)}.`);
  if (k.lurk) out.push('Прячется под водой: в первом раунде его не видно, по нему не попасть.');
  if (k.habitat?.length) out.push(`Ходит только по месту с меткой ${tagChips(k.habitat, book)}. Если оно замёрзло — вмёрз: не бьёт, пока лёд.`);
  if (k.spells?.length) {
    const atk = k.spells.filter((s) => s.when !== 'hurt');
    out.push(`Колдует по кругу, раз в раунд, цепочку видно всем: ${atk.map((s) => `<span class="chain">${esc(s.chain)}</span> (сила ${num(cast(s.chain, book).powerPerTarget)}, ${num(cast(s.chain, book).castTime)} с)`).join(', ')}.`);
    for (const s of k.spells.filter((s) => s.when === 'hurt')) out.push(`Здоровья меньше половины — вместо атаки <span class="chain">${esc(s.chain)}</span> (+${num(cast(s.chain, book).powerPerTarget)}).`);
  }
  return out;
}
