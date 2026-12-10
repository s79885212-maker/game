// Страницы бумажного теста: правила, лист расчёта, таблицы, сценарий, ключ ведущего, протокол, анкета.
// Каждая функция возвращает одну или несколько страниц A4 (html.ts → page). Текст правил — здесь,
// числа — из data/*.json (через RuneBook, combat.json, area.json, effects.json, paper.json).

import type { CastResult, RuneBook } from '../../src/magic/index.ts';
import { cast, findReactions, SLOT_ORDER, tagName } from '../../src/magic/index.ts';
import type { Area, AreaPoint } from '../../src/world/area.ts';
import type { CombatData } from '../../src/world/combat.ts';
import type { EffectsParams } from '../../src/world/effects.ts';
import type { PropsParams } from '../../src/world/props.ts';
import { esc, num, page, table } from './html.ts';
import { type Line, type PaperCast, paperCast } from './calc.ts';
import { CATEGORY_NAMES, enemyCard, enemyNotes, type PaperParams, plural, stateText, tagChips } from './cards.ts';
import { cooldownRounds, energyPerRound, enemyDamagePerRound, heroRegen, stateEffects, stateRounds } from './rounds.ts';

export interface PaperWorld {
  book: RuneBook;
  combat: CombatData;
  area: Area;
  props: PropsParams;
  effects: EffectsParams;
  p: PaperParams;
}

/** Ситуация сценария, собранная из paper.json + area.json + combat.json + props.json. */
export interface Situation {
  point: AreaPoint;
  goal: string;
  /** Поверхности, на которых стоят цели. */
  surfaces: { id: string; name: string; tags: string[] }[];
  /** Объект на точке (мост, дверь…) с метками. */
  model: { name: string; tags: string[] } | null;
  /** Враги лагеря на точке. */
  enemies: { kind: CombatData['enemies'][number]; count: number }[];
}

export function situations(w: PaperWorld): Situation[] {
  return w.p.situations.map((s) => {
    const point = w.area.points.find((p) => p.id === s.point);
    if (!point) throw new Error(`paper.json: нет точки «${s.point}» в area.json`);
    const surfaces = s.surfaces.map((id) => {
      const sf = w.area.surfaces.find((x) => x.id === id);
      if (!sf) throw new Error(`paper.json: нет поверхности «${id}» в area.json`);
      return { id, name: sf.name, tags: sf.tags };
    });
    const kind = point.model ? w.props.kinds.find((k) => k.id === point.model) : undefined;
    const camp = w.combat.camps.find((c) => c.point === point.id);
    const enemies = (camp?.units ?? []).map((u) => ({ kind: w.combat.enemies.find((e) => e.id === u.kind)!, count: u.count }));
    return { point, goal: s.goal, surfaces, model: kind ? { name: kind.name, tags: kind.tags } : null, enemies };
  });
}

// ---------------------------------------------------------------- Обложка

export function cover(w: PaperWorld, counts: { runeCards: number; runePages: number; enemyCards: number }, date: string): string {
  const { book, p } = w;
  const body = `
<p class="muted">Ворота 1 плана: бумажный тест системы рун — 17 января 2027. Собрано из <span class="chain">data/*.json</span> (${esc(date)}).
Поменяли руны или врагов — пересоберите: <span class="chain">npm run paper</span>.</p>
<h2>Что проверяем</h2>
<ul>
<li>Интересно ли <b>собирать заклинание под задачу</b> из рун, а не выбирать готовое.</li>
<li>Понятно ли, <b>что получится</b>, до того как посчитал; хочется ли искать <b>реакции</b> с местом и врагом.</li>
<li>Не раздражают ли <b>побочки</b> («Руны рассыпались», «Не тот адресат») — вопрос 5 из <span class="chain">docs/magic/open-questions.md</span>.</li>
<li>Какие руны не берут ни разу, а какие берут всегда (перекосы, которые автопроверка не видит).</li>
</ul>
<h2>Состав</h2>
${table(['Что', 'Сколько печатать', 'Страницы'], [
  ['Правила, лист расчёта, примеры', '1 на стол', 'правила'],
  ['Бланк расчёта', '2–3 на игрока', 'бланк'],
  ['Таблица реакций и «где взять метку»', '1 на игрока', 'реакции'],
  ['Памятка боя (раунды, состояния)', '1 на стол', 'бой'],
  ['Ситуации долины', '1 на стол (читает ведущий)', 'ситуации'],
  ['Дуэль', '1 на пару', 'дуэль'],
  ['Ключ ведущего, протокол', '1 ведущему', 'ключ, протокол'],
  ['Анкета', '1 на игрока', 'анкета'],
  [`Карточки рун: ${counts.runeCards} шт. (${book.all.length} рун)`, 'плотная бумага, резать', `${counts.runePages} листов`],
  [`Карточки врагов: ${counts.enemyCards} шт.`, 'ведущему', '1 лист'],
])}
<h2>Подготовка</h2>
<ol>
<li>Разложите карточки рун открыто, по видам: ${SLOT_ORDER.map((c) => CATEGORY_NAMES[c].toLowerCase()).join(', ')}. Набор общий: руну, которую взял один игрок, до конца раунда не берёт другой.</li>
<li>Каждому игроку — бланк расчёта, таблица реакций, карандаш. Ведущему — ключ, протокол, карточки врагов, таймер на ${p.composeMinutes} мин.</li>
<li>2–4 игрока — маги, ведущий читает ситуации, ведёт врагов и записывает протокол. Партия: режим «Долина» (~90 мин), потом «Дуэль» (~30 мин), потом анкета.</li>
</ol>`;
  return page('Бумажный тест рунной магии', body);
}

// ---------------------------------------------------------------- Правила

export function rulesPage(w: PaperWorld): string {
  const { book, combat, p } = w;
  const R = p.roundSeconds;
  const en = energyPerRound(book, R);
  const regen = heroRegen(combat, R);
  const weapon = book.weapons.find((x) => x.id === p.weapon);
  const slots = SLOT_ORDER.map((c) => {
    const req = c === 'energy' || c === 'action' || c === 'target';
    const n = c === 'action' ? ` ×1–${book.rules.maxActions}` : c === 'amplifier' ? ` ×0–${book.rules.maxAmplifiers}` : '';
    return `<span class="${req ? '' : 'opt'}">${CATEGORY_NAMES[c]}${n}</span>`;
  }).join(' → ');
  const body = `
<h2>Заклинание — цепочка рун</h2>
<div class="slots">${slots}</div>
<p>Сплошная рамка — обязательно, пунктир — по желанию. Карточки кладут слева направо. Запись для бланка — id через дефис:
<span class="chain">FIRE-WOOD-BOLT-BURN-ENEMY</span>. Усилитель кладут лицом (+1) или перевёрнутым (−1, пишется <span class="chain">AMPLIFY:-1</span>):
«−» бесплатен и удешевляет всё заклинание, но ослабляет. Скидка — только если «−» правда что-то отнимает: «Сужение» при одной цели и «Дестабилизация» без побочек не действуют и не удешевляют.</p>
<p><b>Плохое заклинание — не ошибка.</b> Любая цепочка что-то делает. Неверный порядок — «Руны рассыпались»: сгорает половина
цены рун, больше ничего. Энергия против действия (жар + заморозка) — побочный эффект и слабая сила. Тексты побочек — на странице «Побочки и место».</p>
<p>Предел одного заклинания — ${book.rules.capacity} энергии: дороже — «Истощение», сила ×${num(book.rules.backfirePowerMul)}.</p>

<h2>Режим «Долина»: ситуация</h2>
<ol>
<li>Ведущий читает ситуацию: что видно, на чём стоят цели (их метки), какие враги.</li>
<li>У игроков ${p.composeMinutes} мин: каждый собирает своё заклинание из общего набора и считает его по бланку. Можно советоваться.</li>
<li>Все открывают цепочки. Ведущий сверяет с ключом и рассказывает, что случилось: реакции с местом, побочки.
Головоломка решена, если заклинание правдоподобно делает то, что нужно (ключ — подсказка, а не единственный ответ). Новое решение — в протокол.</li>
<li>Если в ситуации враги — дальше бой раундами.</li>
</ol>

<h2>Бой раундами (раунд = ${R} с игры)</h2>
<ol>
<li><b>Начало раунда.</b> Энергия: +${en.afterCast}, если в прошлом раунде колдовал, иначе +${en.rested} (не больше ${en.max}; в начале боя — ${en.max}).
Состояния: урон «−N в конце раунда», счётчик раундов −1. Здоровье мага ${combat.hero.hp}; не ранен ${regen.quietRounds} ${plural(regen.quietRounds, 'раунд', 'раунда', 'раундов')} подряд — +${regen.perRound} за раунд.</li>
<li><b>Ведущий объявляет</b>, кто из врагов на кого замахивается. Чужой маг показывает свою цепочку.</li>
<li><b>Игроки тайно выбирают</b> одно: заклинание (записать на бланке) · удар оружием (${esc(weapon?.name ?? 'оружие')}: −${weapon?.damage ?? 0}, метки клинка ${tagChips(weapon?.tags ?? [], book)}, энергии не тратит) · уклон.</li>
<li><b>Открыли.</b> Не хватает энергии — заклинание не состоялось, энергия цела, ход потерян. Форма на перезарядке — нельзя.</li>
<li><b>Всё срабатывает по времени:</b> заклинания — по времени каста (шаг 8 бланка), враги ближнего боя — в момент замаха (на их карточке).
Кого оглушили или сбили с ног раньше его момента — теряет действие.</li>
<li><b>Урон по цели</b> = (сила на цель + бонусы реакций с метками цели и места) × условие. Поддержка лечит. Целей больше одной —
по разным врагам. «Область» и «Точка» задевают всех рядом, своих тоже — решает ведущий.</li>
<li><b>Уклон:</b> удары ближнего боя и заклинания «Вперёд» по уклонившемуся — мимо. «Враг» (автонаводка) попадает всё равно.</li>
<li><b>Здоровье 0</b> — маг повержен: до конца боя не играет, в следующей ситуации — с полным здоровьем (возродился у последней значимой точки).
Враги, когда все маги повержены, возвращаются в лагерь здоровыми.</li>
</ol>`;
  return page('Правила', body);
}

// ---------------------------------------------------------------- Лист расчёта

export function calcRulesPage(w: PaperWorld): string {
  const { rules } = w.book;
  const guard = w.book.amplifiers.find((a) => (a.guard ?? 0) > 0);
  const body = `
<p>Считайте по шагам, числа — на карточках. Округлять только в конце, до десятых.</p>
${table(['Шаг', 'Что делать'], [
  ['1. Цены рун', `Сложить цены всех рун (число в кружке). Усилитель −1 — 0. Тот же усилитель или действие второй раз — ×${num(rules.repeatCostMul)}, третий — ×${num(rules.repeatCostMul ** 2)}.`],
  ['2. Цена', `Умножить на «цена заклинания ×» с карточки цели и усилителей. Это и есть цена (не меньше 1). Больше ${rules.capacity} — «Истощение» (шаг 5).`],
  ['3. Действия', `Сила каждого действия. Если у энергии или объекта есть метка из «сродства» — ×${num(rules.affinityMul)}. Если у энергии метка из «не терпит» — ×${num(rules.backfirePowerMul)} и побочка ${guard ? `(с «${guard.name}» +1 — ×${num(Math.min(1, rules.backfirePowerMul + (guard.guard ?? 0)))})` : ''}. «Эхо» — предыдущее действие ×${num(rules.echoPowerMul)}.`],
  ['4. Добавки', 'Плюс сила объекта. Плюс бонус каждой реакции между метками самого заклинания (энергия, объект, метки действий) — по таблице реакций.'],
  ['5. Сила на цель', `Сумма шагов 3–4 × «сила ×» формы × «сила ×» усилителей (× ${num(rules.backfirePowerMul)} при истощении). Если ни одно действие не дало силы — 0.`],
  ['6. Целей', 'Целей у формы (без формы — 1) × «целей ×» цели, плюс «целей +» усилителей. Не меньше 1.'],
  ['7. Условие', 'Если условие выполнено — × большее число на карточке, иначе × меньшее. Без условия — ×1.'],
  ['8. Время каста', `${num(rules.baseCastTime)} + ${num(rules.castTimePerRune)} × число рун, × «время каста ×» усилителей. Кто быстрее — тот раньше в раунде.`],
  ['В цель', 'Урон или лечение = (сила на цель + бонусы реакций с меткой цели и места) × условие.'],
])}`;
  return page('Лист расчёта', body);
}

/** Разобранные примеры — отдельной страницей рядом с листом расчёта. */
export function examplesPage(w: PaperWorld): string {
  return page('Разобранные примеры', w.p.examples.map((c) => example(paperCast(c, w.book), w.book)).join(''));
}

/** Пример по шагам. Числа — из paperCast; тест сверяет их с ядром. */
function example(pc: PaperCast, book: RuneBook): string {
  const list = (ls: Line[], op: string) =>
    ls.map((l) => {
      const o = l.op ?? op;
      const v = o === '+' && l.value < 0 ? num(l.value) : `${o}${num(l.value)}`;
      return `${esc(l.what)} ${v}${l.note ? ` <span class="muted">(${esc(l.note)})</span>` : ''}`;
    }).join(' · ');
  const sumRunes = pc.costRunes.reduce((s, l) => s + l.value, 0);
  const sumPower = pc.actions.reduce((s, l) => s + l.value, 0) + pc.extras.reduce((s, l) => s + l.value, 0);
  const bf = pc.backfires.map((id) => book.backfires.get(id)?.name ?? id);
  const rows = [
    ['1. Цены рун', `${list(pc.costRunes, '')} → <b>${num(round1(sumRunes))}</b>`],
    ['2. Цена', `${num(round1(sumRunes))}${pc.costMuls.length ? ' · ' + list(pc.costMuls, '×') : ''} → <b>${num(round1(pc.cost))}</b>`],
    ['3. Действия', list(pc.actions, '')],
    ['4. Добавки', pc.extras.length ? list(pc.extras, '+') : '—'],
    ['5. Сила на цель', `сумма шагов 3–4 = ${num(round1(sumPower))}${pc.powerMuls.length ? ' · ' + list(pc.powerMuls, '×') : ''} → <b>${num(round1(pc.perTarget))}</b>`],
    ['6. Целей', `${list(pc.targetLines, '')} → <b>${pc.targets}</b>`],
    ['7. Условие', pc.condMet === 1 && pc.condMiss === 1 ? 'нет' : `×${num(pc.condMet)} / ×${num(pc.condMiss)}`],
    ['8. Время каста', `${pc.castMuls.length ? list(pc.castMuls, '×') + ' → ' : ''}<b>${num(round2(pc.castTime))} с</b>`],
    ['Побочки', bf.length ? esc(bf.join(', ')) : 'нет'],
  ];
  return `<div class="box"><div class="chain"><b>${esc(pc.chain)}</b></div>${table([], rows, 'small')}</div>`;
}

export function calcBlankPage(w: PaperWorld): string {
  const one = (i: number) => `<div class="box"><b>Заклинание ${i}</b> · цепочка: <span class="write" style="min-width:120mm"></span>
<table class="calc"><tbody>
<tr><td class="lbl">1. Цены рун (сумма)</td><td></td><td class="lbl">5. Сила на цель</td><td></td></tr>
<tr><td class="lbl">2. Цена (× цели и усилители)</td><td></td><td class="lbl">6. Целей</td><td></td></tr>
<tr><td class="lbl">3. Действия (каждое)</td><td></td><td class="lbl">7. Условие ×</td><td></td></tr>
<tr><td class="lbl">4. Объект + реакции</td><td></td><td class="lbl">8. Время каста, с</td><td></td></tr>
<tr><td class="lbl">Побочки, реакции с целью</td><td colspan="3"></td></tr>
</tbody></table></div>`;
  return page('Бланк расчёта', `<p class="muted small">Игрок: <span class="write" style="min-width:60mm"></span> · запас энергии
${energyPerRound(w.book, w.p.roundSeconds).max}, здоровье ${w.combat.hero.hp}</p>${[1, 2, 3, 4].map(one).join('')}`);
}

// ---------------------------------------------------------------- Реакции и побочки

export function reactionsPage(w: PaperWorld): string {
  const { book, combat, p } = w;
  const rows = book.reactions.map((r) => [
    `${tagChips([r.a], book)} + ${tagChips([r.b], book)}`,
    `<b>${esc(r.name)}</b>`,
    `+${r.powerBonus}`,
    r.adds.map((s) => esc(stateText(s, book, combat, p.roundSeconds))).join('<br>') || '—',
  ]);
  // Где взять метку: руны, оружие, поверхности долины.
  const all = new Set(book.reactions.flatMap((r) => [r.a, r.b]));
  const where = [...all].map((t) => {
    const runes = book.all.filter((r) => ('tags' in r ? (r.tags as string[]) : []).includes(t)).map((r) => r.name);
    const blades = book.weapons.filter((x) => x.tags.includes(t)).map((x) => x.name);
    const places = w.area.surfaces.filter((s) => s.tags.includes(t)).map((s) => s.name);
    return [tagChips([t], book), esc([...runes, ...blades].join(', ') || '—'), esc(places.join(', ') || '—')];
  });
  const body = `
<p>Реакция случается, когда встречаются две метки: внутри заклинания (энергия, объект, метки действий) или заклинания с целью и местом.
Каждая реакция — один раз за заклинание.</p>
${table(['Метки', 'Реакция', 'Сила', 'Что добавляет цели'], rows)}`;
  return page('Таблица реакций', body) + page('Где взять метку', `<p>Для реакции нужна вторая метка: здесь — у каких рун и клинков она есть и где в долине лежит.</p>
${table(['Метка', 'Руны и клинки', 'Места в долине'], where)}`);
}

export function backfiresPage(w: PaperWorld): string {
  const { book } = w;
  const conflicts = book.conflicts.map((c) => [tagChips(c.tags, book), esc(book.backfires.get(c.backfire)?.name ?? c.backfire)]);
  const all = [...book.backfires.values()].map((b) => [`<b>${esc(b.name)}</b>`, esc(b.text)]);
  const world = w.effects.states.map((s) => {
    const what: string[] = [];
    if (s.add?.length) what.push(`+ ${tagChips(s.add, book)}`);
    if (s.remove?.length) what.push(`− ${tagChips(s.remove, book)}`);
    if (s.holds) what.push('по воде можно пройти');
    if (s.harm?.dps) what.push(`стоящим −${Math.round(s.harm.dps * w.p.roundSeconds)} за раунд`);
    if (s.spread) what.push(`расползается на ${tagChips(s.spread.into, book)}`);
    const from = (s.from ?? []).map((id) => book.reactions.find((r) => r.id === id)?.name ?? id).join(', ');
    return [`<b>${esc(s.name)}</b>`, esc(from || '—'), `${Math.ceil(s.duration / w.p.roundSeconds)}`, what.join(' ')];
  });
  const body = `
<h2>Энергия против действия</h2>
<p>Метка энергии из «не терпит» действия — сила действия ×${num(book.rules.backfirePowerMul)} и побочка. Особые пары:</p>
${table(['Пара меток', 'Побочка'], conflicts)}
<p class="muted">Остальные конфликты — «${esc(book.backfires.get('dissonance')?.name ?? 'dissonance')}».</p>
<h2>Все побочки</h2>
${table(['Побочка', 'Что происходит (ведущий читает вслух)'], all)}
<h2>Место после реакции</h2>
<p>Реакция заклинания с местом меняет его на время (data/effects.json). Ведущий отмечает это на столе.</p>
${table(['Состояние места', 'От реакции', 'Раундов', 'Что значит'], world)}`;
  return page('Побочки и место', body);
}

// ---------------------------------------------------------------- Памятка боя

export function combatPage(w: PaperWorld): string {
  const { book, combat, p } = w;
  const R = p.roundSeconds;
  const en = energyPerRound(book, R);
  const forms = book.forms.map((f) => {
    const n = cooldownRounds(f, R);
    return [esc(f.name), `${num(f.cooldown ?? 0)} с`, n ? `пропустить ${n}` : 'нет'];
  });
  const states = Object.entries(combat.states).map(([id, def]) => [
    tagChips([id], book),
    String(stateRounds(def, R)),
    esc(stateEffects(def, R).join('; ')),
  ]);
  const enemies = combat.enemies.map((k) => [
    `<b>${esc(k.name)}</b>`,
    String(k.hp),
    tagChips(k.tags, book),
    k.attack ? `−${enemyDamagePerRound(k, R)} в ${num(k.attack.windup)} с` : 'заклинания',
    enemyNotes(k, book, combat, R).join(' '),
  ]);
  const body = `
<div class="cols"><div>
<h2>Энергия</h2>
<p>Запас ${en.max}. В начале раунда: +${en.afterCast} после каста, +${en.rested} после раунда без каста.</p>
<h2>Перезарядка форм</h2>
${table(['Форма', 'В игре', 'Раундов после каста'], forms)}
</div><div>
<h2>Состояния</h2>
${table(['Состояние', 'Раундов', 'Что значит'], states)}
</div></div>
<h2>Враги</h2>
${table(['Враг', 'Здоровье', 'Метки', 'Удар', 'Особенности'], enemies)}
<p class="muted small">Раунд = ${R} с игры. Удар за раунд = урон удара × ${R} с ÷ (замах + перерыв) из data/combat.json.</p>`;
  return page('Памятка боя', body);
}

// ---------------------------------------------------------------- Ситуации (для игроков)

export function situationPages(w: PaperWorld, list: Situation[]): string[] {
  const boxes = list.map((s, i) => {
    const place = s.surfaces.map((sf) => `<div>${esc(sf.name)}: ${tagChips(sf.tags, w.book)}</div>`).join('');
    const model = s.model ? `<div><b>${esc(s.model.name)}:</b> ${tagChips(s.model.tags, w.book)}</div>` : '';
    const foes = s.enemies.length
      ? `<h3>Враги</h3>${s.enemies.map((e) => `<div><b>${esc(e.kind.name)} ×${e.count}</b> — здоровье ${e.kind.hp}, ${tagChips(e.kind.tags, w.book)}</div>`).join('')}`
      : '';
    return `<div class="situation"><h2>${i + 1}. ${esc(s.point.name)}</h2>
<p><b>${esc(s.goal)}</b></p>
<h3>Что здесь</h3>${model}${place}${foes}</div>`;
  });
  const pages: string[] = [];
  for (let i = 0; i < boxes.length; i += 3) pages.push(page(i === 0 ? 'Ситуации долины' : '', boxes.slice(i, i + 3).join('')));
  return pages;
}

// ---------------------------------------------------------------- Дуэль

export function duelPage(w: PaperWorld): string {
  const { book, combat, p } = w;
  const en = energyPerRound(book, p.roundSeconds);
  const places = p.duel.surfaces.map((id) => {
    const s = w.area.surfaces.find((x) => x.id === id)!;
    return `<li>${esc(s.name)}: ${tagChips(s.tags, book)}</li>`;
  }).join('');
  const track = (n: number) => `<div class="track">${Array.from({ length: n / 5 }, (_, i) => `<i>${(i + 1) * 5}</i>`).join('')}</div>`;
  const player = (i: number) => `<div class="box"><b>Маг ${i}</b>: <span class="write" style="min-width:50mm"></span>
<div class="small">Здоровье (${combat.hero.hp})</div>${track(combat.hero.hp)}<div class="small">Энергия (${en.max})</div>${track(en.max)}
<div class="small">Перезарядка форм, состояния: <span class="write" style="min-width:110mm"></span></div></div>`;
  const body = `
<p>Двое игроков колдуют друг в друга по правилам боя раундами (памятка боя). Ведущий судит и считает время.
Здоровье ${combat.hero.hp}, энергия ${en.max}. Всё открывают одновременно: заклинание, удар или уклон.
Победа — здоровье противника 0; после ${p.duel.rounds} раундов — у кого больше здоровья.</p>
<p>Три дуэли, каждая на своём месте — метки места реагируют с заклинаниями обоих:</p><ol>${places}</ol>
<p>Что смотреть: повторяют ли одно и то же заклинание; уклоняются ли от «Вперёд»; используют ли место.</p>
${player(1)}${player(2)}`;
  return page('Дуэль магов', body);
}

// ---------------------------------------------------------------- Ключ ведущего

export function keyPages(w: PaperWorld, list: Situation[]): string[] {
  const boxes = list.map((s, i) => `<div class="box key"><h3>${i + 1}. ${esc(s.point.name)}</h3>${keyBody(w, s)}</div>`);
  const pages: string[] = [];
  for (let i = 0; i < boxes.length; i += 4) pages.push(page(i === 0 ? 'Ключ ведущего' : '', boxes.slice(i, i + 4).join('')));
  return pages;
}

function keyBody(w: PaperWorld, s: Situation): string {
  const { book } = w;
  const targetTags = [...new Set([...(s.model?.tags ?? []), ...s.surfaces.flatMap((x) => x.tags)])];
  // Заметка дизайнера из area.json — только ведущему: в ней бывают подсказки и id меток.
  const out: string[] = s.point.note ? [`<div class="muted">${esc(s.point.note)}</div>`] : [];
  for (const sol of s.point.solutions ?? []) {
    if (!sol.chain) {
      out.push(`<div>• ${esc(sol.text)} <span class="muted">(без заклинания)</span></div>`);
      continue;
    }
    out.push(`<div>• ${esc(sol.text)}: ${castLine(cast(sol.chain, book), targetTags, book)}</div>`);
  }
  if (!s.point.solutions?.length) {
    // Разминка и бой: какие реакции здесь возможны — с местом и с врагами.
    for (const sf of s.surfaces) out.push(`<div><b>${esc(sf.name)}</b>: ${reactionHints(sf.tags, book)}</div>`);
    for (const e of s.enemies) out.push(`<div><b>${esc(e.kind.name)}</b>: ${reactionHints(e.kind.tags, book)}</div>`);
  }
  return out.join('');
}

/** Цепочка + числа ядра + реакции с целью. */
function castLine(r: CastResult, targetTags: string[], book: RuneBook): string {
  const world = findReactions(r.tags, targetTags, book).map((x) => x.name);
  const bf = r.backfires.map((b) => b.name);
  return `<span class="chain">${esc(r.chain)}</span> — цена ${num(r.cost)}, сила ${num(r.totalPower)}` +
    (world.length ? `, с целью: ${esc(world.join(', '))}` : '') + (bf.length ? `, <b>побочка:</b> ${esc(bf.join(', '))}` : '');
}

/** Реакции, которые возможны с этими метками, и чем их вызвать. */
function reactionHints(tags: string[], book: RuneBook): string {
  // Реакция может сработать с любой стороны пары: у цели «жизнь» — нужна «органика», и наоборот.
  const hits = book.reactions.filter((r) => tags.includes(r.a) || tags.includes(r.b));
  if (!hits.length) return '<span class="muted">реакций нет</span>';
  return hits.map((r) => {
    const need = [...new Set([tags.includes(r.a) ? r.b : null, tags.includes(r.b) ? r.a : null])].filter((t): t is string => t !== null);
    const by = book.all.filter((x) => ('tags' in x ? (x.tags as string[]) : []).some((t) => need.includes(t))).map((x) => x.name);
    return `${esc(r.name)} (+${r.powerBonus}) ← ${esc(by.join(', ') || need.map((t) => tagName(t, book)).join(', '))}`;
  }).join('; ');
}

/** Карточки врагов для ведущего — по одной на каждого в лагерях ситуаций. */
export function enemyCardsList(w: PaperWorld, list: Situation[]): string[] {
  return list.flatMap((s) => s.enemies.flatMap((e) => Array.from({ length: e.count }, () => enemyCard(e.kind, w.book, w.combat, w.p))));
}

// ---------------------------------------------------------------- Протокол и анкета

export function protocolPage(w: PaperWorld, list: Situation[]): string {
  const rows = list.map((s, i) => [`${i + 1}. ${esc(s.point.name)}`, '', '', '', '', '']);
  const body = `
<p class="muted">Дата <span class="write"></span> · ведущий <span class="write" style="min-width:40mm"></span> · игроки <span class="write" style="min-width:70mm"></span></p>
<p>Записывайте как есть, без оценок. Время — от «собирайте» до «открыли». «Ошибся в счёте» — сверить по ключу или <span class="chain">npm run cast</span>.</p>
${table(['Ситуация', 'Время, мин', 'Цепочки игроков', 'Ошибки в счёте', 'Решено? Как?', 'Заметки: где застряли, что смешно'], rows, 'proto')}
<h2>Дуэль</h2>
${table(['Место', 'Раундов', 'Победил', 'Чем побеждали', 'Заметки'], w.p.duel.surfaces.map((id) => [esc(w.area.surfaces.find((x) => x.id === id)!.name), '', '', '', '']), 'calc')}`;
  return page('Протокол ведущего', body);
}

export function surveyPage(w: PaperWorld): string {
  const one = `<div class="box"><b>Анкета игрока</b> · имя <span class="write" style="min-width:50mm"></span>
${table(['Вопрос', '1', '2', '3', '4', '5'], w.p.survey.filter((q) => q.kind === 'scale').map((q) => [esc(q.text), '', '', '', '', '']), 'small')}
${w.p.survey.filter((q) => q.kind === 'open').map((q) => `<p class="small">${esc(q.text)}<br><span class="write" style="min-width:178mm"></span></p>`).join('')}</div>`;
  return page('', one + one);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
