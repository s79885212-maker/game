// Страницы бумажного теста новой магии: правила, лист расчёта, вещества, сбои, примеры, ситуации, ключ, протокол.
// Все числа — из data/magic; тексты правил — здесь, рядом с расчётом (calc.ts), чтобы они менялись вместе.

import { esc, num, page, table } from './html.ts';
import { describeSteps } from '../../src/spell/index.ts';
import type { BlockBook } from '../../src/spell/index.ts';
import type { Area } from '../../src/world/area.ts';
import { manaPower, paperSpell } from './calc.ts';
import type { MagicPaperParams, PaperSpell } from './calc.ts';
import { propsWords, STAGE_NAMES } from './cards.ts';

export interface MagicPaperWorld {
  book: BlockBook;
  area: Area;
  p: MagicPaperParams;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const aspectNames = (book: BlockBook, ids: string[]) => ids.map((a) => book.world.aspects[a]?.name ?? a).join(', ');

/** Имя места: точка или зона area.json. */
export function placeName(area: Area, id: string): string | null {
  return area.points.find((x) => x.id === id)?.name ?? area.zones.find((z) => z.id === id)?.name ?? null;
}

export function cover(w: MagicPaperWorld, date: string, pages: number, cards: number): string {
  const { book, p } = w;
  const stages = (Object.keys(STAGE_NAMES) as (keyof typeof STAGE_NAMES)[])
    .map((s) => `<span class="${['energy', 'phenomenon', 'direction'].includes(s) ? '' : 'opt'}">${STAGE_NAMES[s]}</span>`)
    .join('');
  return page(
    'Бумажный тест новой магии',
    `<p class="muted">OPENFW · ворота 17 января 2027 · собрано ${esc(date)} · страниц ${pages}, карточек ${cards}</p>
<div class="box"><b>Что проверяем.</b> Интересно ли собирать заклинание как рецепт из блоков: энергия → объект → явление → направление.
Понятно ли, что получится. Хочется ли рисковать стабильностью ради силы. Карточки, таблицы и лист расчёта собраны из тех же
данных, что и игра (<span class="chain">data/magic</span>), и сверены с ядром тестом.</div>
<h2>Что нужно</h2>
<ul><li>2–4 игрока и ведущий.</li><li>Карточки блоков (разрезать), по листу расчёта на каждое заклинание, карандаши.</li>
<li>Кубик d10 (или 2d10 как d100 для вида сбоя). Таймер: на сборку — ${p.composeMinutes} мин.</li></ul>
<h2>Как собирается заклинание</h2>
<div class="slots">${stages}</div>
<p class="small muted">Сплошная рамка — без неё никак: энергия, явление или объект, направление. Пунктир — по желанию.</p>
<ol>
<li><b>Энергия всегда первая.</b> Число после двоеточия — сколько маны вложить: <span class="chain">FLAME:20</span>. На бумаге — только ${p.manaSteps.join(', ')}.</li>
<li><b>Дальше порядок свободный</b>, ступени можно повторять: объект → явление → объект → явление.</li>
<li><b>Шаги выполняются по очереди, как рецепт.</b> Явление действует на то, что стоит перед ним.
Нет объекта — на саму энергию: <span class="chain">FLAME-THROW</span> — сгусток огня.</li>
<li><b>Объекты подряд — один объект:</b> вода + шар = водяной шар; вода + земля = грязь (таблица смесей).</li>
<li><b>Усилитель</b> кладётся к явлению слева от него; <b>модификатор</b> — к объекту; <b>условие</b> — ко всему заклинанию.</li>
<li><b>Порядок важен:</b> «охладить → бросить» — лёд летит; «бросить → охладить» — вода летит и замерзает в полёте.</li>
<li><b>Нелогичный порядок не запрещён</b> — он снижает стабильность (лист расчёта, шаг 5).</li>
</ol>
<h2>Ход партии</h2>
<ol><li>Ведущий зачитывает ситуацию: где маг, что рядом (аспекты), что на месте и цель.</li>
<li>Игроки за ${p.composeMinutes} мин собирают заклинание из карточек и считают его на листе.</li>
<li>Каждый рассказывает, что делает заклинание по шагам, и бросает d10 на сбой.</li>
<li>Ведущий решает, получилось ли — по таблице веществ и здравому смыслу. Записывает в протокол.</li></ol>
<p class="small muted">Блоков в наборе: ${book.blocks.length}. Мастерства на бумаге нет — все заклинания новые; контроль мага — ${num(p.control)} у всех.</p>`,
  );
}

export function calcRulesPage(w: MagicPaperWorld): string {
  const { book, p } = w;
  const r = book.rules;
  const pen = book.stability.penalties;
  const manaRows = p.manaSteps.map((m) => [String(m), num(manaPower(book, m))]);
  const odd = Object.entries(pen.oddities)
    .filter(([, v]) => v > 0 && v < 1)
    .map(([k, v]) => `${ODDITY_WORDS[k] ?? k} −${pct(v)}`)
    .join('; ');
  return page(
    'Лист расчёта: правила',
    `<div class="cols"><div>
<h3>1. Цена блоков</h3>
<p>Сложите цены на карточках. Вещество после <b>чистой</b> энергии — ×${num(r.cost.pureCreateMul)}.
Усилитель +L — цена × L; с минусом — бесплатно. Прибавьте вложенную ману.</p>
<h3>2. Множители цены</h3>
<p>Природная энергия: аспект рядом — ×${num(r.environment.naturalNearCostMul)}, аспекта нет вокруг — ×${num(r.environment.naturalAbsentCostMul)}.
Ослабление: −${pct(r.cost.weakenDiscountPerLevel)} за каждую ступень с минусом (не больше −${pct(r.cost.maxDiscount)}). Округлите до десятых.</p>
<h3>3. Сила</h3>
${table(['мана', 'сила'], manaRows)}
<p>Чистая энергия, аспект рядом — ×${num(r.environment.pureNearPowerMul)}.</p>
<h3>4. Сила явления</h3>
<p>Сила × (1 + ${num(r.power.perLevel)} × L) от «Силы» на этом явлении (не меньше ×${num(r.power.weakFloor)}).
«Ширина» и «Длительность» так же меняют размер и время.</p>
</div><div>
<h3>5. Стабильность</h3>
<p>Начните со 100% и вычтите:</p>
<ul class="small">
<li>каждый блок сверх ${pen.freeBlocks} — −${pct(pen.perBlock)};</li>
<li>каждая ступень усилителя с плюсом — −${pct(pen.perPositiveLevel)}; с минусом — +${pct(-pen.perNegativeLevel)};</li>
<li>новое заклинание — −${pct(pen.unmastered)}; контроль мага — −${pct(pen.weakMage * (1 - p.control))};</li>
<li>чистая энергия, а её аспекта вокруг нет — −${pct(pen.pureAbsent)};</li>
<li>высший блок (Остановить, Воскресить) — −${pct(pen.high.minLevel * pen.high.perLevelBelow)} (на бумаге маг — новичок);</li>
<li>оружие в обеих руках (двуручное, лук) без посоха или жезла — −${pct(pen.hands.busy)};</li>
<li>мана сверх ${r.mana.default} — −${pct(pen.perExtraManaStep)} за каждые ${r.mana.default};</li>
<li>каждая ступень явления на «то, что в мире» — −${pct(pen.perWorldPhenomenon)};</li>
<li>странности: ${esc(odd)}.</li></ul>
<h3>6. Бросок на сбой</h3>
<p>Округлите стабильность до десятков: 74% → 7. Бросьте d10: <b>выпало больше — сбой</b> (таблица сбоев).</p>
<h3>7. Условие — ставка</h3>
<p>Сработало — сила × «сработало», нет — × «нет». Никогда не ноль.</p>
<h3>Не хватает маны?</h3>
<p>Заклинание не срабатывает совсем.</p>
</div></div>`,
  );
}

const ODDITY_WORDS: Record<string, string> = {
  unknown_block: 'неизвестный блок',
  energy_not_first: 'энергия не первая',
  amplifier_without_phenomenon: 'усилитель без явления',
  modifier_without_object: 'модификатор без объекта',
  nothing_to_act_on: 'явление до энергии',
  no_direction: 'нет направления',
  unmixable: 'вещества не смешиваются',
  no_effect: 'явление ничего не меняет',
};

export function materialsPage(w: MagicPaperWorld): string {
  const { book } = w;
  const scale = Object.entries(book.world.props).map(([, p]) => [esc(p.name), `${esc(p.low[0])} · ${esc(p.low[1])}`, 'обычное', `${esc(p.high[0])} · ${esc(p.high[1])}`]);
  const mats = [...book.world.materials.values()]
    .filter((m) => m.id !== 'nothing')
    .map((m) => [
      `<b>${esc(m.name)}</b>`,
      esc(propsWords(book, m.props)),
      m.responses
        .map((r) => {
          const cond = Object.entries(r.when)
            .map(([k, c]) => `${book.world.props[k].name.toLowerCase()} ${c.min !== undefined ? `≥ ${c.min}` : `≤ ${c.max}`}`)
            .join(', ');
          const then = r.becomes ? `→ ${book.world.materials.get(r.becomes)?.name}` : r.adds ? `+ ${book.world.states[r.adds] ?? r.adds}` : `− ${book.world.states[r.removes!] ?? r.removes}`;
          return `${esc(cond)} ${esc(then)}`;
        })
        .join('<br>') || '—',
    ]);
  const mixes = book.world.mixes.map((x) => [
    `${esc(book.world.materials.get(x.of[0])!.name)} + ${esc(book.world.materials.get(x.of[1])!.name)}`,
    esc(book.world.materials.get(x.makes)!.name) + (x.adds ? ` (${esc(propsWords(book, x.adds))})` : ''),
  ]);
  const aspects = Object.values(book.world.aspects).map((a) => [esc(a.name), esc(book.world.materials.get(a.material)!.name), esc(propsWords(book, a.adds)) || '—']);
  return page(
    'Свойства и вещества',
    `<p>Свойство — ступень от −2 до +2. Явление сдвигает её («Нагреть» +1 к температуре). Дошло до порога — вещество отвечает.
Превращаясь, вещество сохраняет температуру, остальное берёт от нового.</p>
${table(['свойство', '−2 · −1', '0', '+1 · +2'], scale)}
${table(['вещество', 'свойства', 'ответы на пороги'], mats)}
<div class="cols"><div><h3>Смеси</h3>${table(['что', 'получается'], mixes)}<p class="small muted">Не смешиваются — получаются рядом, по отдельности (−стабильность).</p></div>
<div><h3>Энергия как вещество</h3>${table(['аспект', 'без объекта — это', 'добавляет созданному'], aspects)}</div></div>`,
  );
}

export function failuresPage(w: MagicPaperWorld): string {
  const fs = w.book.stability.failures;
  const total = fs.reduce((s, f) => s + f.weight, 0);
  let from = 1;
  const rows = fs.map((f) => {
    const to = from + Math.round((f.weight / total) * 100) - 1;
    const range = `${String(from).padStart(2, '0')}–${String(Math.min(100, f === fs[fs.length - 1] ? 100 : to)).padStart(2, '0')}`;
    from = to + 1;
    const needs = f.needs.map((n) => ({ thing: 'что-то создано или есть сила', direction: 'есть направление', created: 'создано вещество' })[n]).join(', ');
    return [range, `<b>${esc(f.name)}</b>`, esc(f.text.replace('{thing}', 'Заклинание')), esc(needs || 'любое'), f.powerMul !== 1 ? `×${num(f.powerMul)}` : '', f.costMul ? `×${num(f.costMul)}` : ''];
  });
  return page(
    'Сбои',
    `<p>Сбой — не ошибка, а то, что заклинание сделало само: оно собирается из ваших же блоков.
Бросьте 2d10 как d100. Если вид сбоя не подходит заклинанию (колонка «нужно») — перебросьте.</p>
${table(['d100', 'сбой', 'что происходит', 'нужно', 'сила', 'цена'], rows)}
<div class="box key"><b>Ведущему.</b> Опишите сбой через вещи заклинания: «ледяной шар срывается и бьёт по магу»,
«каменная стена встаёт не там». Сила сбоя — это сила заклинания × множитель из таблицы.</div>`,
  );
}

function spellBox(book: BlockBook, s: PaperSpell, env: { near: string[]; absent: string[] }): string {
  const lines = (ls: { what: string; value: number }[]) => ls.map((l) => `${esc(l.what)}${l.what.includes(":") ? " =" : ""} <b>${num(l.value)}</b>`).join(" · ");
  const envText = [env.near.length ? `рядом: ${aspectNames(book, env.near)}` : '', env.absent.length ? `нет вокруг: ${aspectNames(book, env.absent)}` : ''].filter(Boolean).join('; ');
  const events = s.run.events.map((e) => `<li>${esc(e.text)}</li>`).join('');
  return `<div class="box"><div class="chain"><b>${esc(s.chain)}</b>${envText ? ` <span class="muted">(${esc(envText)})</span>` : ''}</div>
<p class="small muted">${esc(describeSteps(s.run.spell))}</p>
<ol class="small">${events}</ol>
<p class="small"><b>1.</b> ${lines(s.blocks)} + мана <b>${s.mana}</b> = ${num(s.blockSum + s.mana)}
${s.costMuls.length ? `<br><b>2.</b> ${lines(s.costMuls)}` : ''} → <b>цена ${num(s.cost)}</b>
<br><b>3.</b> мана ${s.mana} → ${num(s.basePower)}${s.powerMuls.length ? ` · ${lines(s.powerMuls)}` : ''} → <b>сила ${num(s.power)}</b>
<br><b>4.</b> ${lines(s.phenomena) || '—'}
<br><b>5.</b> 100 − ${s.penalties.map((l) => `${l.value} <span class="muted">(${esc(l.what)})</span>`).join(' − ')} = <b>${s.stability}%</b>
<br><b>6.</b> сбой, если на d10 больше <b>${s.d10}</b>
${s.condMet !== 1 ? `<br><b>7.</b> сработало ×${num(s.condMet)}, нет ×${num(s.condMiss)}` : ''}</p></div>`;
}

export function examplesPage(w: MagicPaperWorld): string {
  const boxes = w.p.examples.map((e) => spellBox(w.book, paperSpell(e.chain, w.book, e, w.p.control), e)).join('');
  return page('Разобранные примеры', `<p class="small muted">Каждое число посчитано правилом листа и сверено с игрой.</p>${boxes}`);
}

export function blankPage(): string {
  const sheet = `<div class="box"><p>Цепочка: <span class="write" style="min-width:150mm"></span></p>
<p class="small">Рядом: <span class="write"></span> Нет вокруг: <span class="write"></span> Мана: <span class="write"></span></p>
${table(
  ['шаг', 'считаем', 'итог'],
  [
    ['1', 'цены блоков (+ ×1,5 за вещество из чистой) + мана', ''],
    ['2', 'окружение × ослабление', '<b>цена</b>'],
    ['3', 'сила из таблицы маны × окружение', '<b>сила</b>'],
    ['4', 'сила каждого явления (× «Сила»)', ''],
    ['5', '100 − штрафы', '<b>стабильность %</b>'],
    ['6', 'd10 больше десятков стабильности — сбой', ''],
    ['7', 'условие: сработало / нет', ''],
  ],
  'calc',
)}
<p class="small">Что получилось по шагам: <span class="write" style="min-width:140mm"></span></p></div>`;
  return page('Лист расчёта', sheet + sheet);
}

export function situationPages(w: MagicPaperWorld): string[] {
  const { book, area, p } = w;
  const boxes = p.situations.map((s, i) => {
    const where = placeName(area, s.point) ?? s.point;
    const there = s.there
      .map((m) => {
        const mat = book.world.materials.get(m);
        return mat ? `<span class="tag">${esc(mat.name)}: ${esc(propsWords(book, mat.props))}</span>` : '';
      })
      .join(' ');
    const env = [s.near.length ? `рядом: <b>${esc(aspectNames(book, s.near))}</b>` : '', s.absent.length ? `нет вокруг: <b>${esc(aspectNames(book, s.absent))}</b>` : ''].filter(Boolean).join(' · ');
    return `<div class="situation"><h2>${i + 1}. ${esc(s.title)} <span class="muted small">· ${esc(where)}</span></h2>
<p>${esc(s.goal)}</p>${env ? `<p class="small">${env}</p>` : ''}${there ? `<p class="small">На месте: ${there}</p>` : ''}
<p class="small muted">Время на сборку — ${p.composeMinutes} мин.</p></div>`;
  });
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i += 3) out.push(page(i ? '' : 'Ситуации', boxes.slice(i, i + 3).join('')));
  return out;
}

export function keyPage(w: MagicPaperWorld): string {
  const rows = w.p.situations.map((s, i) => [`${i + 1}. ${esc(s.title)}`, s.ideas.map((x) => `<span class="chain">${esc(x)}</span>`).join('<br>')]);
  return page(
    'Ключ ведущего',
    `<p class="small muted">Это подсказки, а не единственные ответы. Засчитывайте любое решение, которое по таблице веществ и здравому смыслу работает.
Записывайте необычные решения — они важнее всего.</p>${table(['ситуация', 'чем можно решить'], rows)}`,
  );
}

export function protocolPage(w: MagicPaperWorld): string {
  const rows = w.p.situations.map((s, i) => [`${i + 1}. ${esc(s.title)}`, '', '', '', '', '']);
  return page(
    'Протокол ведущего',
    `${table(['ситуация', 'игрок', 'цепочка', 'стаб. / d10', 'решило?', 'заметки'], rows, 'proto')}
<p class="small muted">Отметьте: где спорили о порядке блоков, где пересчитывали, кто рисковал стабильностью, что вызвало смех или досаду.</p>`,
  );
}

export function surveyPage(w: MagicPaperWorld): string {
  const items = w.p.survey
    .map((q, i) =>
      q.kind === 'scale'
        ? `<li>${esc(q.text)}<br><span class="small">1 · 2 · 3 · 4 · 5</span></li>`
        : `<li>${esc(q.text)}<br><span class="write" style="min-width:170mm"></span><br><span class="write" style="min-width:170mm"></span></li>`,
    )
    .join('');
  return page('Анкета игрока', `<p class="small muted">Имя: <span class="write" style="min-width:60mm"></span></p><ol>${items}</ol>`);
}
