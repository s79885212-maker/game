// Интерфейс песочницы: сборка цепочки, предпросмотр, каст в сцене, журнал метрик.
// Вся логика магии — из ядра (src/magic), здесь только интерфейс.

import {
  amplifierEffect,
  cast,
  createCaster,
  describeAmplifier,
  describeCondition,
  describeWeapon,
  enchantFromCast,
  fetchRuneBook,
  findReactions,
  formatChain,
  formatToken,
  parseChain,
  REPEATABLE,
  REQUIRED,
  resolveCondition,
  SLOT_ORDER,
  strike,
  tagName,
  tokenize,
} from './core/browser.js';
import { fetchMagic, sceneCondition, sceneKinds, toSceneCast } from './spell/browser.js';
import { createGrimoire } from './grimoire.js';
import { createScene } from './scene.js';
import { loadValley } from './valley.js';
import { enemySpellFrom } from './world/combat.js';

const $ = (id) => document.getElementById(id);
const CAT_NAMES = {
  energy: 'Энергия', object: 'Объект', form: 'Форма', amplifier: 'Усилитель',
  action: 'Действие', condition: 'Условие', target: 'Цель',
};
const CAT_KEYS = {
  energy: 'energies', object: 'objects', form: 'forms', amplifier: 'amplifiers',
  action: 'actions', condition: 'conditions', target: 'targets',
};
const ISSUE_ICON = { error: '⛔', backfire: '⚠', empty: '∅', weak: '↓', tip: 'ℹ' };
const ISSUE_TITLE = { error: 'Не собирается', backfire: 'Побочный эффект', empty: 'Ничего не сделает', weak: 'Слабее, чем могло бы', tip: 'Подсказка' };
const signed = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/** Человеческое описание руны для подсказки. */
function describe(r) {
  if (r.category === 'amplifier') {
    const up = describeAmplifier(amplifierEffect(r, 1, book));
    const down = describeAmplifier(amplifierEffect(r, -1, book));
    return `+1: ${up}\n−1 (${r.weakName ?? 'ослабление'}): ${down}\nУровень: от ${signed(book.rules.amplifierLevelMin)} до ${signed(book.rules.amplifierLevelMax)}`;
  }
  if (r.category === 'condition') return `Условие ${describeCondition(r, book)}`;
  return r.tags?.length ? `метки: ${r.tags.map((t) => tagName(t, book)).join(', ')}` : '';
}

// Готовые заклинания — «рецепты наставников»: весёлые с первой минуты и показывают, как устроены цепочки.
const RECIPES = [
  ['Фаербол', 'FIRE-WOOD-BOLT-BURN-ENEMY'],
  ['Фаербол без наводки — дешевле, целься сам', 'FIRE-WOOD-BOLT-BURN-FORWARD'],
  ['Огненный клинок (на оружие)', 'FIRE-WOOD-BURN-WEAPON'],
  ['Грозовой клинок (на оружие)', 'STORM-METAL-SHOCK-WEAPON'],
  ['Цепная молния', 'STORM-METAL-BEAM-SHOCK-ENEMY'],
  ['Ледяная ловушка', 'FROST-WATER-TRAP-FREEZE-ENEMY'],
  ['Песчаный вихрь', 'STORM-SAND-RING-PUSH-AREA'],
  ['Обмен местами', 'VOID-SWAP-ENEMY'],
  ['Лечение союзника', 'LIFE-ORB-HEAL-ALLY'],
  ['Обвал', 'VOID-STONE-SHATTER-ENEMY'],
  ['Поджечь и добить: сначала Фаербол', 'FIRE-AMPLIFY-BURN-IF_BURNING-ENEMY'],
  ['Мокрый разряд (цель — лужа)', 'STORM-SHOCK-IF_WET-ENEMY'],
  ['Отложенный обвал', 'VOID-STONE-TRAP-SHATTER-DELAY-ENEMY'],
  ['Быстрая искра', 'STORM-BOLT-QUICKEN-SHOCK-ENEMY'],
  ['Перегрузка', 'FIRE-OVERCHARGE-BURN-ENEMY'],
  ['Максимум силы (шкала +3)', 'FIRE-WOOD-ORB-AMPLIFY:3-BURN-ENEMY'],
  ['Дёшево, но слабо (шкала −2)', 'FIRE-WOOD-BOLT-AMPLIFY:-2-BURN-ENEMY'],
  ['Сфокусированное кольцо (сужение)', 'STORM-WATER-RING-WIDEN:-1-SHOCK-ENEMY'],
  ['Безопасная недогрузка', 'FIRE-OVERCHARGE:-1-BURN-ENEMY'],
  ['Не делайте так', 'FROST-BURN-ENEMY'],
  ['…или хотя бы стабилизируйте', 'FROST-STABILIZE-BURN-ENEMY'],
];

const LOG_KEY = 'openfw.sandbox.log.v1';
let book;
let scene;
let text = '';
let casting = false;
/** Запас энергии и перезарядка форм мага (ядро: caster.ts, числа — rules.json → pool). */
let caster = null;
/** Цепочки врагов, которые маг уже видел (подсмотренные заклинания). */
const peeked = new Set();
/** Оружие в руке и зачарование на нём (из ядра: enchantFromCast). */
let weapon = null;
let enchant = null;
let charges = 0;
let setViewMode = () => {};
/** Какая магия в песочнице: new — гримуар и новое ядро (src/spell, этап М7), old — руны (src/magic, до М9). */
const MAGIC_KEY = 'openfw.magic';
let magicMode = localStorage.getItem(MAGIC_KEY) === 'old' ? 'old' : 'new';
/** Новая магия: данные (fetchMagic) и гримуар. */
let magic = null;
let grimoire = null;

// ---------- журнал метрик (localStorage) ----------
function loadLog() {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]');
  } catch {
    return [];
  }
}
function saveLog(log) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(-2000)));
  } catch {
    /* приватный режим — журнал живёт до перезагрузки */
  }
}
let log = loadLog();

// ---------- состояние цепочки ----------
function setText(value, { fromInput = false } = {}) {
  text = value;
  if (!fromInput) $('chainInput').value = value;
  render();
}
const tokens = () => tokenize(text);
const formatTokens = (ts) => ts.map((t) => formatToken(t.id, t.level)).join('-');
function appendRune(id) {
  setText(formatTokens([...tokens(), { id }]));
}
function setLevel(index, level) {
  const ts = tokens();
  ts[index] = { ...ts[index], level };
  setText(formatTokens(ts));
}

// ---------- отрисовка ----------
function renderRunes() {
  const root = $('runes');
  root.innerHTML = '';
  for (const cat of SLOT_ORDER) {
    const group = document.createElement('div');
    group.className = 'rune-group';
    group.dataset.cat = cat;
    const optional =
      cat === 'action' ? ` · 1–${book.rules.maxActions}`
      : cat === 'amplifier' ? ` · по желанию, до ${book.rules.maxAmplifiers}`
      : REQUIRED.has(cat) ? '' : ' · по желанию';
    group.innerHTML = `<h2>${CAT_NAMES[cat]}${optional}</h2><div class="rune-grid"></div>`;
    const grid = group.querySelector('.rune-grid');
    for (const r of book[CAT_KEYS[cat]]) {
      const b = document.createElement('button');
      b.className = 'rune';
      b.title = [r.name, describe(r), `цена ${r.cost}`].filter(Boolean).join('\n');
      const dot = r.color ? `<span class="dot" style="background:${r.color}"></span>` : '';
      b.innerHTML = `<span class="nm">${dot}${r.name}</span><span class="id">${r.id}</span><span class="cost">${r.cost}</span>`;
      b.onclick = () => appendRune(r.id);
      grid.appendChild(b);
    }
    root.appendChild(group);
  }
}

function render() {
  const parsed = parseChain(text, book);
  const result = cast(parsed, book);

  // Фишки цепочки. Руны-виновники проблем подсвечены: красным — ошибка или побочка, жёлтым — слабое место.
  const chips = $('chips');
  chips.innerHTML = '';
  const ts = tokens();
  if (!ts.length) chips.innerHTML = '<span class="empty">Нажимайте руны ниже или вставьте код</span>';
  const badIdx = new Set(parsed.diagnostics.filter((d) => d.index !== undefined).map((d) => d.index));
  const blame = new Map();
  for (const is of result.issues) {
    for (const id of is.runes) {
      const sev = is.level === 'weak' || is.level === 'tip' ? (is.level === 'weak' ? 'warn' : '') : 'bad';
      if (sev && blame.get(id) !== 'bad') blame.set(id, sev);
    }
  }
  ts.forEach((tok, i) => {
    const rune = book.byId.get(tok.id);
    const chip = document.createElement('span');
    const sev = !rune || badIdx.has(i) ? 'bad' : blame.get(tok.id) ?? '';
    chip.className = `chip ${sev}`;
    if (rune) chip.dataset.cat = rune.category;
    let label = rune ? rune.name : tok.raw;
    if (rune?.category === 'amplifier') {
      const level = tok.level ?? 1;
      label = `${level < 0 && rune.weakName ? rune.weakName : rune.name} <b class="lvl ${level < 0 ? 'neg' : 'pos'}">${signed(level)}</b>`;
    }
    chip.title = 'Убрать';
    chip.innerHTML = `${label}<span class="x">×</span>`;
    chip.onclick = () => setText(formatTokens(ts.filter((_, j) => j !== i)));
    chips.appendChild(chip);
  });

  renderScales(ts);

  // Подсказка: какой слот следующий.
  const lastRank = parsed.runes.reduce((m, r) => Math.max(m, SLOT_ORDER.indexOf(r.category)), -1);
  const hasTarget = parsed.runes.some((r) => r.category === 'target');
  // Следующий обязательный слот и необязательные, которые ещё можно вставить перед ним.
  const lastCat = SLOT_ORDER[lastRank];
  const next = hasTarget ? null : SLOT_ORDER.find((c, i) => REQUIRED.has(c) && i > lastRank);
  const nextRank = next ? SLOT_ORDER.indexOf(next) : -1;
  const open = new Set(SLOT_ORDER.filter((c, i) => i > lastRank && i < nextRank));
  if (lastCat && REPEATABLE.has(lastCat) && !hasTarget) open.add(lastCat);
  const optionalText = [...open].filter((c) => c !== next).map((c) => CAT_NAMES[c].toLowerCase());
  $('slotHint').textContent = hasTarget
    ? 'готово к касту'
    : `дальше: ${CAT_NAMES[next].toLowerCase()}${optionalText.length ? ` · можно: ${optionalText.join(', ')}` : ''}`;
  document.querySelectorAll('.rune-group').forEach((g) => {
    const cat = g.dataset.cat;
    g.classList.toggle('dim', hasTarget || !(cat === next || open.has(cat)));
    g.classList.toggle('next', cat === next);
  });

  renderPreview(parsed, result);
  // Цепочка в HUD полного экрана: панель там скрыта.
  $('hudChain').textContent = parsed.runes.length
    ? `✦ ${formatChain(parsed.runes, parsed.levels)} · энергия ${result.cost} · сила ${result.totalPower}${result.issues[0] && result.issues[0].level !== 'tip' ? ` · ⚠ ${result.issues[0].text}` : ''}`
    : 'Соберите цепочку в панели';
}

/** Шкала для каждого усилителя в цепочке: плюс — усиление, минус — ослабление и экономия энергии. */
function renderScales(ts) {
  const box = $('scales');
  const { amplifierLevelMin: lo, amplifierLevelMax: hi } = book.rules;
  const rows = ts
    .map((tok, index) => ({ tok, index, rune: book.byId.get(tok.id) }))
    .filter((x) => x.rune?.category === 'amplifier');
  box.hidden = rows.length === 0;
  box.innerHTML = rows.length ? '<h2>Шкала усилителей</h2>' : '';
  for (const { tok, index, rune } of rows) {
    const level = Math.min(hi, Math.max(lo, tok.level ?? 1)) || 1;
    const fx = amplifierEffect(rune, level, book);
    const row = document.createElement('div');
    row.className = `scale ${level < 0 ? 'neg' : 'pos'}`;
    row.innerHTML = `
      <div class="scale-head"><span class="scale-name"></span><b class="lvl ${level < 0 ? 'neg' : 'pos'}">${signed(level)}</b></div>
      <input type="range" min="${lo}" max="${hi}" step="1" value="${level}" aria-label="Уровень ${esc(rune.name)}">
      <div class="scale-ends"><span>ослабить · дешевле</span><span>усилить · дороже</span></div>
      <div class="scale-fx"></div>`;
    row.querySelector('.scale-name').textContent = fx.name;
    row.querySelector('.scale-fx').textContent = describeAmplifier(fx);
    const input = row.querySelector('input');
    input.style.setProperty('--zero', `${((0 - lo) / (hi - lo)) * 100}%`);
    input.oninput = () => {
      let v = Number(input.value);
      // Нуля на шкале нет: проскакиваем его в сторону движения.
      if (v === 0) v = level > 0 ? -1 : 1;
      setLevel(index, v);
    };
    box.appendChild(row);
  }
}

function renderIssues(r) {
  const real = r.issues.filter((i) => i.level !== 'tip');
  if (!r.issues.length) return r.clean ? '<div class="note ok">Заклинание стабильно — ничего не мешает</div>' : '';
  let html = `<div class="issues"><h2>${real.length ? `Что мешает заклинанию · ${real.length}` : 'Подсказки'}</h2>`;
  for (const is of r.issues) {
    const bf = is.backfire ? book.backfires.get(is.backfire) : null;
    html += `<div class="issue ${is.level}">
      <div class="issue-head"><span class="ic">${ISSUE_ICON[is.level]}</span><span class="kind">${ISSUE_TITLE[is.level]}${bf ? `: ${esc(bf.name)}` : ''}</span></div>
      <div class="issue-text">${esc(is.text)}</div>
      ${is.fix ? `<div class="issue-fix"><b>Как исправить:</b> ${esc(is.fix)}</div>` : ''}
      ${bf && is.level !== 'error' ? `<div class="issue-bf">${esc(bf.text)}</div>` : ''}
    </div>`;
  }
  if (r.clean && !real.length) html += '<div class="note ok">Заклинание стабильно</div>';
  return html + '</div>';
}

function renderPreview(parsed, r) {
  const el = $('preview');
  if (!tokens().length) {
    el.innerHTML = '';
    return;
  }
  const cap = book.rules.capacity;
  const pct = Math.min(100, (r.cost / cap) * 100);
  let html = `
    <div>
      <div class="kv" style="margin-bottom:4px"><dt>Энергия</dt><dd>${r.cost} / ${cap}</dd></div>
      <div class="meter ${r.cost > cap ? 'over' : ''}"><div style="width:${pct}%"></div></div>
    </div>`;
  if (parsed.ok) {
    html += `<dl class="kv">
      <dt>Сила</dt><dd>${r.powerPerTarget} × ${r.targets} ${plural(r.targets, 'цель', 'цели', 'целей')}${r.condition ? ` × ${Math.max(r.condition.metMul, r.condition.missMul)}` : ''} = <b>${r.totalPower}</b></dd>
      <dt>Эффективность</dt><dd>${r.efficiency}${r.condition ? ' <span class="muted">(если условие выполнено)</span>' : ''}</dd>
      <dt>Время каста</dt><dd>${r.castTime} с</dd>

    </dl>`;
    const chips = [
      ...r.reactions.map((x) => `<span class="tag reaction">${x.name}</span>`),
      ...r.tags.map((t) => `<span class="tag" title="${t}">${esc(tagName(t, book))}</span>`),
    ];
    if (chips.length) html += `<div class="tags">${chips.join('')}</div>`;
  }
  html += renderIssues(r);
  el.innerHTML = html;
}

function renderLog() {
  const unique = new Set(log.map((x) => x.chain));
  const backfired = log.filter((x) => x.backfires.length).length;
  const reactions = log.reduce((s, x) => s + x.reactions.length + x.world.length, 0);
  $('stats').innerHTML = [
    [log.length, 'кастов'],
    [unique.size, 'разных'],
    [backfired, 'побочек'],
    [reactions, 'реакций'],
  ]
    .map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`)
    .join('');
  const list = $('logList');
  list.innerHTML = '';
  const seen = new Set();
  const firstIdx = new Map();
  log.forEach((x, i) => {
    if (!seen.has(x.chain)) firstIdx.set(i, true);
    seen.add(x.chain);
  });
  log
    .map((x, i) => [x, i])
    .slice(-10)
    .reverse()
    .forEach(([x, i]) => {
      const li = document.createElement('li');
      if (x.backfires.length) li.className = 'bf';
      li.innerHTML = `<span class="c"></span><span>${firstIdx.has(i) ? '<span class="new">новое</span> ' : ''}${x.power}</span>`;
      li.querySelector('.c').textContent = x.chain;
      li.querySelector('.c').onclick = () => setText(x.chain);
      list.appendChild(li);
    });
}

// ---------- каст ----------
async function doCast() {
  if (magicMode === 'new') return doCastNew(grimoire.chain);
  if (casting || !tokens().length) return;
  const parsed = parseChain(text, book);
  const result = cast(parsed, book);
  const blocked = scene.heroBlocked();
  if (blocked) {
    toast(blocked, 'Сейчас колдовать нельзя');
    return;
  }
  if (scene.busy) return; // идёт удар или другой каст
  const t0 = performance.now() / 1000;
  const can = caster.check(result, t0);
  if (!can.ok) {
    toast('Нельзя колдовать', can.why);
    return;
  }
  // Энергия уходит в начале каста, а не после анимации: иначе за время полёта запас успевал бы восстановиться.
  caster.spend(result, t0);
  renderVitals();
  casting = true;
  const isNew = !log.some((x) => x.chain === result.chain);
  const target = parsed.runes.find((r) => r.category === 'target');
  const kinds = parsed.runes.filter((r) => r.category === 'action').map((r) => r.kind);

  // Тост называет причину, а не только последствие.
  for (const is of result.issues.filter((i) => i.level === 'error' || i.level === 'backfire').slice(0, 2)) {
    const bf = is.backfire ? book.backfires.get(is.backfire) : null;
    toast(`⚠ ${bf?.name ?? 'Ошибка'}`, is.text);
  }
  if (parsed.ok) history.replaceState(null, '', `#${formatChain(parsed.runes, parsed.levels)}`);

  try {
    const report = await scene.playCast(result, {
      targetSide: target?.side ?? 'enemy',
      aim: target?.aim,
      kinds,
      runes: parsed.runes,
      findReactions: (a, b) => findReactions(a, b, book),
      resolveCondition: (c, state) => resolveCondition(c, state, book),
    });
    if (!report) return; // маг занят: идёт удар или другой каст
    pulse();
    if (report.weapon) {
      enchant = enchantFromCast(result, weapon, book);
      charges = enchant?.charges ?? 0;
      scene.setEnchant(enchant);
      if (enchant) {
        toast('Клинок зачарован', `${enchant.chain}: ${charges} ударов, каждый +${enchant.powerPerHit}`, 'good');
        if (enchant.conflict) toast(`⚠ ${enchant.conflict.name}`, `${weapon.name} и заклинание спорят: зачарование ослаблено. ${enchant.conflict.text}`);
        for (const r of enchant.reactions) toast(`Клинок + заклинание: ${r.name}`, 'реакция при наложении', 'react');
      }
      renderWeapon();
    }
    for (const c of report.conditions.filter((x) => !x.met)) {
      toast(`✗ «${c.name}» не сработало`, `${c.target}: ${c.reason}. Сила ×${c.mul}.`);
    }
    const world = [...new Set(report.worldReactions)];
    if (world.length) {
      const names = world.map((id) => book.reactions.find((r) => r.id === id)?.name ?? id);
      const where = report.ground?.object ? 'Реакция с объектом' : 'Реакция с землёй';
      toast(report.ground ? `${where}: ${report.ground.surface}` : 'Реакция с миром', names.join(', '), 'react');
    }
    if (isNew && result.clean) toast('Новое заклинание', `${result.chain} — в мастерство пойдёт бонус за новизну`, 'good');
    log.push({
      t: new Date().toISOString(),
      chain: result.chain,
      ok: parsed.ok,
      clean: result.clean,
      empty: result.empty,
      cost: result.cost,
      power: result.totalPower,
      backfires: result.backfires.map((b) => b.id),
      reactions: result.reactions.map((r) => r.id),
      world,
      condition: report.conditions.length ? `${report.conditions[0].id}:${report.conditions.some((c) => c.met) ? 'met' : 'miss'}` : '',
      target: report.ground
        ? `${report.ground.object ? 'объект' : 'земля'}: ${report.ground.surface}`
        : scene.point ? 'point' : scene.selected?.surfaceName ?? '',
      isNew,
    });
    saveLog(log);
    renderLog();
  } finally {
    casting = false;
  }
}

// ---------- новая магия: каст из гримуара или слота ----------
/**
 * Ядро считает заклинание с мастерством и контролем мага и бросает на сбой (seed случайный — сам бросок
 * детерминирован), toSceneCast переводит его в то, что показывает сцена, мир получает готовый след.
 * После каста — прокачка практикой: место и цель берутся из того, во что попали (vision §11).
 */
async function doCastNew(chainText, { ready = false } = {}) {
  if (casting || !chainText) return;
  // Своё заклинание — только из изученных блоков (этап М8); готовое из свитка — можно, но со штрафом.
  const unknown = ready ? [] : grimoire.unknown(chainText);
  if (unknown.length) {
    toast(`Не изучено: ${unknown.join(', ')}`, grimoire.hint(unknown[0]));
    return;
  }
  const blocked = scene.heroBlocked();
  if (blocked) {
    toast(blocked, 'Сейчас колдовать нельзя');
    return;
  }
  if (scene.busy) return;
  const t0 = performance.now() / 1000;
  const spell = grimoire.cast(chainText, Math.floor(Math.random() * 2 ** 31), { ready });
  const sc = toSceneCast(spell, magic.book, magic.world, magic.visual, (id) => book.reactions.find((r) => r.id === id));
  const can = caster.check(sc, t0);
  if (!can.ok) {
    toast('Нельзя колдовать', can.why);
    return;
  }
  caster.spend(sc, t0);
  renderVitals();
  casting = true;
  if (spell.failure) toast(`⚠ Сбой: ${spell.failure.kind.name}`, `${spell.failure.text} (стабильность ${Math.round(spell.stability * 100)}%)`);
  try {
    const runes = spell.run.spell.placed.map((p) => ({ name: p.block.name, category: { phenomenon: 'action', direction: 'target' }[p.block.stage] ?? p.block.stage }));
    const report = await scene.playCast(sc, {
      targetSide: sc.aim.targetSide,
      aim: sc.aim.aim,
      kinds: sceneKinds(sc),
      runes,
      findReactions: (a, b) => findReactions(a, b, book),
      resolveCondition: (_c, state) => sceneCondition(sc, magic.world, state),
    });
    if (!report) return;
    pulse();
    const world = [...new Set(report.worldReactions)];
    if (world.length) {
      const names = world.map((id) => book.reactions.find((r) => r.id === id)?.name ?? id);
      toast(report.ground ? `Реакция: ${report.ground.surface}` : 'Реакция с миром', names.join(', '), 'react');
    }
    // Прокачка: настоящая ситуация — попали в цель или в мир; в пустоту — опыта нет.
    const hit = report.hits[0];
    const target = hit?.name ?? report.ground?.surface ?? '';
    const place = scene.world ? (scene.groundInfo().surface.name) : (hit?.surface ?? 'полигон');
    const before = grimoire.mastery(chainText);
    const pr = grimoire.practice(chainText, { place, target: target || 'воздух', empty: !target || sc.empty });
    if (pr.level > before.level) toast(`Мастерство: ${grimoire.mastery(chainText).name}`, grimoire.mastery(chainText).look, 'good');
    // Опыты (vision §13): что получилось, чем колдовал, какие реакции с миром — открывают блоки сами.
    grimoire.experiment({
      made: spell.run.things.map((t) => t.material).filter(Boolean),
      used: spell.phenomena.map((p) => p.id),
      reactions: world,
    });
    if (pr.spam) toast('Ржавеет', 'Одно и то же в одном месте — заклинание теряет мастерство. Смените место или цель.');
    log.push({
      t: new Date().toISOString(),
      chain: sc.chain,
      ok: spell.run.oddities.length === 0,
      clean: sc.clean,
      empty: sc.empty,
      cost: sc.cost,
      power: sc.totalPower,
      backfires: sc.backfires.map((b) => b.id),
      reactions: sc.reactions.map((r) => r.id),
      world,
      condition: report.conditions.length ? `${report.conditions[0].id}:${report.conditions.some((c) => c.met) ? 'met' : 'miss'}` : '',
      target: report.ground ? `${report.ground.object ? 'объект' : 'земля'}: ${report.ground.surface}` : target,
      isNew: pr.xp === pr.gained,
    });
    saveLog(log);
    renderLog();
  } finally {
    casting = false;
  }
}

/** Переключить магию в песочнице: гримуар новой магии или старые руны. */
function setMagicMode(mode) {
  magicMode = mode;
  localStorage.setItem(MAGIC_KEY, mode);
  const isNew = mode === 'new';
  $('grimoire').hidden = !isNew;
  for (const el of document.querySelectorAll('.old-magic')) el.hidden = isNew;
  document.querySelectorAll('.magic-switch button').forEach((b) => b.classList.toggle('on', b.dataset.magic === mode));
}

// ---------- оружие ----------
function renderWeapons() {
  const box = $('weapons');
  box.innerHTML = '';
  book.weapons.forEach((w, i) => {
    const b = document.createElement('button');
    b.className = 'weapon' + (w === weapon ? ' on' : '');
    b.style.setProperty('--blade', w.glow ?? w.color);
    b.innerHTML = `<span class="key">${i + 1}</span><span></span>`;
    b.lastChild.textContent = w.name;
    b.title = describeWeapon(w, book);
    b.onclick = () => {
      setWeapon(w);
      b.blur();
    };
    box.appendChild(b);
  });
}

function setWeapon(w) {
  weapon = w;
  scene.setWeapon(w);
  try {
    localStorage.setItem('openfw.sandbox.weapon', w.id);
  } catch {
    /* без сохранения */
  }
  renderWeapons();
  renderWeapon();
}

/** Подпись оружия и зачарования — в панели и в HUD полного экрана. */
function renderWeapon() {
  if (!weapon) return;
  $('weaponInfo').textContent = describeWeapon(weapon, book);
  const left = scene.enchantLeft;
  if (enchant && (charges <= 0 || left <= 0)) {
    enchant = null;
    scene.setEnchant(null);
  }
  const text = enchant
    ? `✦ ${enchant.chain}: +${enchant.powerPerHit} к удару · ${charges} ${plural(charges, 'удар', 'удара', 'ударов')} · ${Math.ceil(left)} с`
    : 'Без зачарования — наложите заклинание с целью «На оружие»';
  $('enchantInfo').textContent = text;
  $('enchantInfo').classList.toggle('on', !!enchant);
  if (enchant) $('enchantInfo').style.setProperty('--glow', enchant.color);
  $('hudWeapon').textContent = `⚔ ${weapon.name}${enchant ? ` · ${text}` : ''}`;
}

async function doStrike() {
  if (!weapon || casting) return;
  const blocked = scene.heroBlocked();
  if (blocked) {
    toast(blocked, 'Сейчас бить нельзя');
    return;
  }
  const report = await scene.playStrike((tags) => strike(weapon, enchant, tags, book));
  if (!report) return;
  pulse();
  if (enchant && report.hits.length) charges--;
  const world = [...new Set(report.hits.flatMap((h) => h.reactions))];
  if (world.length) toast('Удар: реакция', world.map((id) => book.reactions.find((r) => r.id === id)?.name ?? id).join(', '), 'react');
  for (const h of report.hits) {
    log.push({
      t: new Date().toISOString(),
      chain: `⚔ ${weapon.id}${enchant ? `+${enchant.chain}` : ''}`,
      ok: true, clean: true, empty: false, cost: 0, power: h.damage,
      backfires: [], reactions: [], world: h.reactions, condition: '', target: h.surface, isNew: false,
    });
  }
  if (report.hits.length) {
    saveLog(log);
    renderLog();
  }
  renderWeapon();
}

// ---------- полный экран ----------
// Shift: сцена на весь экран, мышь захвачена — курсор становится прицелом в центре,
// движение мыши поворачивает камеру. ЛКМ — удар, ПКМ или пробел — заклинание (в долине пробел — прыжок).
// Если браузер запрещает настоящий полный экран (встроенное окно), сцена всё равно растягивается
// на всё окно, а взгляд работает по движению мыши.
let fullMode = false;
function setFullMode(on) {
  if (fullMode === on) return;
  fullMode = on;
  document.body.classList.toggle('full', on);
  $('stage').classList.toggle('full', on);
  if (on && $('stage').dataset.view === 'overview') setViewMode('third');
  scene.setFreeLook(on);
  if (on) $('stage').requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
const toggleFullscreen = () => setFullMode(!fullMode);

function pulse() {
  const c = document.querySelector('.crosshair');
  c.classList.remove('pulse');
  void c.offsetWidth;
  c.classList.add('pulse');
}

// ---------- утилиты ----------
function toast(title, body, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<b></b><span></span>`;
  el.querySelector('b').textContent = title;
  el.querySelector('span').textContent = body;
  $('toasts').prepend(el);
  setTimeout(() => el.remove(), 4500);
  while ($('toasts').children.length > 4) $('toasts').lastChild.remove();
  return el;
}
function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function exportCsv() {
  const cols = ['t', 'chain', 'ok', 'clean', 'empty', 'cost', 'power', 'backfires', 'reactions', 'world', 'condition', 'target', 'isNew'];
  const rows = log.map((x) => cols.map((c) => `"${String(Array.isArray(x[c]) ? x[c].join(' ') : x[c] ?? '').replace(/"/g, '""')}"`).join(','));
  const blob = new Blob(['﻿' + [cols.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `sandbox-log-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- долина ----------
/**
 * Переключатель «Полигон / Долина» (перезагружает страницу с ?place=, заклинание в #ссылке сохраняется),
 * а в долине — мини-карта, «Перейти к…» и строка «что под ногами».
 */
function setupPlace(place, world) {
  document.querySelectorAll('.place-switch button').forEach((b) => {
    b.classList.toggle('on', b.dataset.place === place);
    b.onclick = () => {
      if (b.dataset.place === place) return;
      const url = new URL(location.href);
      if (b.dataset.place === 'valley') url.searchParams.set('place', 'valley');
      else url.searchParams.delete('place');
      location.href = url.toString();
    };
  });
  if (!world) return;
  $('stage').classList.add('valley'); // в долине тосты уходят под строку «Под ногами»
  // В долине пробел — прыжок (решено 10 дек 2026), заклинание — Enter или ПКМ.
  $('castBtn').title = 'Enter (пробел в долине — прыжок)';
  document.querySelector('.hud-keys').textContent =
    'ЛКМ — удар · ПКМ / Enter — заклинание · Q E R T G — слоты · Tab — круг · Пробел — прыжок · WASD — идти · 1–5 — оружие · Shift — выйти';

  const travel = $('travel');
  travel.hidden = false;
  travel.innerHTML = '<option value="">Перейти к…</option>';
  for (const p of world.area.points) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.name;
    travel.appendChild(o);
  }
  travel.onchange = () => {
    const pos = world.pointPos(travel.value);
    if (pos) scene.teleport(pos);
    travel.value = '';
    travel.blur(); // иначе стрелки и пробел достанутся списку
  };

  $('minimap').hidden = false;
  const minimap = world.attachMinimap($('minimap'), (pos) => scene.teleport(pos));
  const info = $('groundInfo');
  info.hidden = false;
  let lastInfo = '';
  // Без своего цикла: сцена зовёт это только в кадрах, где маг сдвинулся или повернулся.
  // Учёба у NPC и находки (этап М8): подошёл к точке ближе visitRadius — узнал.
  const near = magic.learning.visitRadius + 3;
  // Места считаются один раз: в цикле кадра — никаких новых объектов (docs/world/performance.md).
  const giftPoints = [...magic.learning.teach.list, ...magic.learning.find.list].map((g) => [g.point, world.pointPos(g.point)]).filter(([, p]) => p);
  scene.onMove(() => {
    minimap.update(scene.playerPos, scene.yaw);
    if (magicMode === 'new' && grimoire) {
      for (const [id, p] of giftPoints) {
        if (Math.hypot(p.x - scene.playerPos.x, p.z - scene.playerPos.z) < near) grimoire.visit(id);
      }
    }
    const g = scene.groundInfo();
    const tags = g.tags.map((t) => tagName(t, book)).join(', ');
    // Магия меняет место: «Лес · горит», «Вода · лёд» — и метки уже с учётом состояния.
    const state = g.state ? ` · <span class="state">${esc(g.state.name.toLowerCase())}</span>` : '';
    const html = `Под ногами: <b>${esc(g.surface.name)}</b>${state} — ${esc(tags)}` +
      (g.depth > 0.05 ? ` · <span class="wet">вброд ${g.depth.toFixed(1)} м</span>` : '');
    if (html !== lastInfo) info.innerHTML = lastInfo = html;
  });
}

// ---------- бой: здоровье, энергия, смерть ----------
/** Полоски здоровья и энергии и перезарядка форм — 10 раз в секунду, стили пишутся только при изменении. */
const vitalsShown = { hp: -1, en: -1, cds: '' };
function renderVitals() {
  if (!scene) return;
  const now = performance.now() / 1000;
  const hero = scene.combat?.hero;
  if (hero) {
    const hp = Math.round(hero.hp);
    if (hp !== vitalsShown.hp) {
      vitalsShown.hp = hp;
      $('hpBar').style.width = `${(hero.hp / hero.maxHp) * 100}%`;
      $('hpText').textContent = `${hp} / ${hero.maxHp}`;
    }
  }
  const en = Math.floor(caster.energy(now));
  if (en !== vitalsShown.en) {
    vitalsShown.en = en;
    $('enBar').style.width = `${(caster.energy(now) / caster.max) * 100}%`;
    $('enText').textContent = `${en} / ${caster.max}`;
  }
  const cds = caster
    .cooldowns(now)
    .map((c) => `${book.forms.find((f) => f.id === c.form)?.name ?? c.form} ${Math.ceil(c.left)} с`)
    .join(' · ');
  if (cds !== vitalsShown.cds) $('cooldowns').textContent = vitalsShown.cds = cds;
  if (hero && !hero.alive) {
    const left = hero.deathLeft(now);
    $('respawnBtn').disabled = left > 0;
    $('respawnBtn').textContent = left > 0 ? `Возродиться через ${Math.ceil(left)} с` : 'Возродиться';
  }
}

/** События боя из сцены: смерть мага, новая точка возрождения, подсмотренная цепочка врага. */
function onCombat(ev) {
  if (ev.type === 'die' && !ev.enemy) {
    $('death').hidden = false;
    $('deathWhere').textContent = `Возрождение: ${scene.combat.hero.safe.name}`;
    renderVitals();
  } else if (ev.type === 'discover') {
    toast('Точка возрождения', ev.point.name, 'good');
  } else if (ev.type === 'windup' && ev.enemy.action?.kind === 'spell') {
    // Враг-маг колдует из тех же рун: цепочку видно — её можно подсмотреть и собрать самому.
    const chain = ev.enemy.action.spell.chain;
    if (magicMode === 'new') {
      // Новая магия: та же цепочка у врага записана блоками (combat.json → spell) — её и подсматриваем.
      const def = ev.enemy.type.spells?.find((x) => x.chain === chain);
      if (def?.spell) {
        grimoire.peek(ev.enemy.type.id, def.spell);
        toast(`${ev.enemy.type.name} колдует`, def.spell, 'react');
      }
    } else if (!peeked.has(chain)) {
      peeked.add(chain);
      const el = toast(`${ev.enemy.type.name} колдует`, `${chain} — клик, чтобы собрать самому`, 'react');
      el.classList.add('clickable');
      el.onclick = () => setText(chain);
    }
  } else if (ev.type === 'heroHit' && ev.amount > 0) {
    const stage = $('stage');
    stage.classList.remove('hurt');
    void stage.offsetWidth; // перезапустить вспышку
    stage.classList.add('hurt');
  }
}

function respawn() {
  const p = scene.respawnHero();
  if (!p) return;
  caster.reset();
  $('death').hidden = true;
  toast('Маг снова в строю', p.name, 'good');
}

// ---------- запуск ----------
async function main() {
  try {
    book = await fetchRuneBook('./data');
    caster = createCaster(book.rules.pool);
    magic = await fetchMagic('./data');
  } catch (err) {
    $('error').hidden = false;
    $('error').textContent = `Не удалось загрузить данные магии.\n\n${err.message}`;
    return;
  }

  // Локация: ?place=valley — долина из data/area.json, иначе серый полигон.
  const place = new URLSearchParams(location.search).get('place') === 'valley' ? 'valley' : 'arena';
  let world = null;
  if (place === 'valley') {
    $('loading').hidden = false;
    try {
      world = await loadValley('./data', {
        react: (a, b) => findReactions(a, b, book),
        reactionIds: book.reactions.map((r) => r.id),
        // Враг-маг колдует теми же рунами: цепочку считает ядро, запас энергии — как у мага.
        enemySpell: (chain) => {
          const parsed = parseChain(chain, book);
          if (!parsed.ok) return 'цепочка не разбирается';
          const target = parsed.runes.find((r) => r.category === 'target');
          const kinds = parsed.runes.filter((r) => r.category === 'action').map((r) => r.kind);
          return enemySpellFrom(cast(parsed, book), target, kinds);
        },
        pool: () => createCaster(book.rules.pool),
      });
    } catch (err) {
      $('error').hidden = false;
      $('error').textContent = `Не удалось построить долину.\n\n${err.message}`;
      return;
    } finally {
      $('loading').hidden = true;
    }
  }

  scene = createScene($('scene'), $('labels'), {
    onStrike: doStrike,
    onCast: doCast,
    onCombat,
    tagLabel: (t) => tagName(t, book),
    crosshair: document.querySelector('.crosshair'),
    world,
  });
  setupPlace(place, world);
  renderRunes();
  grimoire = createGrimoire($('grimoire'), magic, {
    onCast: doCastNew,
    toast,
    // В долине блоки открываются по ходу игры, на полигоне — все сразу (место для опытов).
    progress: !!world,
    names: magic.names,
  });
  document.querySelectorAll('.magic-switch button').forEach((b) => (b.onclick = () => setMagicMode(b.dataset.magic)));
  setMagicMode(magicMode);

  const recipes = $('recipes');
  for (const [name, chain] of RECIPES) {
    const b = document.createElement('button');
    b.className = 'recipe';
    b.innerHTML = `<span>${name}</span><code>${chain}</code>`;
    b.onclick = () => setText(chain);
    recipes.appendChild(b);
  }

  $('chainInput').addEventListener('input', (e) => setText(e.target.value, { fromInput: true }));
  $('chainInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doCast();
    }
  });
  $('castBtn').onclick = doCast;
  $('undoBtn').onclick = () => setText(formatTokens(tokens().slice(0, -1)));
  $('clearBtn').onclick = () => setText('');
  $('shareBtn').onclick = async () => {
    const url = `${location.origin}${location.pathname}#${formatTokens(tokens())}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Ссылка скопирована', url, 'good');
    } catch {
      toast('Ссылка', url, 'good');
    }
  };
  $('exportBtn').onclick = exportCsv;
  $('clearLogBtn').onclick = () => {
    log = [];
    saveLog(log);
    renderLog();
  };
  $('resetSceneBtn').onclick = () => {
    scene.reset();
    caster.reset();
    $('death').hidden = true;
  };
  $('respawnBtn').onclick = respawn;
  $('vitals').classList.toggle('arena', !world);
  setInterval(renderVitals, 100);
  $('strikeBtn').onclick = (e) => {
    doStrike();
    e.currentTarget.blur();
  };
  $('fullscreenBtn').onclick = (e) => {
    toggleFullscreen();
    e.currentTarget.blur();
  };
  let savedWeapon;
  try {
    savedWeapon = localStorage.getItem('openfw.sandbox.weapon');
  } catch {
    /* приватный режим */
  }
  setWeapon(book.weapons.find((w) => w.id === savedWeapon) ?? book.weapons[0]);
  setInterval(renderWeapon, 500);
  // Выход из полного экрана браузером (Esc) — выходим и из режима.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setFullMode(false);
  });

  // Вид: обзор, от 3-го лица, от 1-го лица.
  const VIEWS = ['overview', 'third', 'first'];
  const HELP = {
    overview: 'Клик по манекену — цель · по земле — точка · WASD — идти · F — удар · 1–5 — оружие · V — вид · Shift — полный экран',
    third: 'WASD — идти · тянуть мышью — осмотреться · цель — по прицелу · F — удар · V — вид · Shift — полный экран',
    first: 'WASD — идти · тянуть мышью — осмотреться · цель — по прицелу · F — удар · V — вид · Shift — полный экран',
  };
  const setView = (mode) => {
    scene.setView(mode);
    document.querySelectorAll('.view-switch button').forEach((b) => b.classList.toggle('on', b.dataset.view === mode));
    $('stage').dataset.view = mode;
    $('helpText').textContent = HELP[mode];
    try {
      localStorage.setItem('openfw.sandbox.view', mode);
    } catch {
      /* без сохранения */
    }
  };
  document.querySelectorAll('.view-switch button').forEach((b) => (b.onclick = () => {
    setView(b.dataset.view);
    b.blur(); // иначе пробел «нажмёт» кнопку вида вместо каста
  }));
  let savedView = 'overview';
  try {
    savedView = localStorage.getItem('openfw.sandbox.view') ?? 'overview';
  } catch {
    /* приватный режим */
  }
  setView(VIEWS.includes(savedView) ? savedView : 'overview');
  setViewMode = setView;

  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === ' ' && scene.world) {
      // В долине пробел — прыжок, заклинание — Enter или ПКМ.
      e.preventDefault();
      if (!e.repeat) scene.jump();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      doCast();
    } else if (e.key === 'Backspace') {
      setText(formatTokens(tokens().slice(0, -1)));
    } else if (e.key === 'Escape') {
      if (fullMode) setFullMode(false);
      else setText('');
    } else if (e.code === 'KeyF') {
      doStrike();
    } else if (e.key === 'Shift' && !e.repeat) {
      toggleFullscreen();
    } else if (/^Digit[1-9]$/.test(e.code) && book.weapons[Number(e.code.slice(5)) - 1]) {
      setWeapon(book.weapons[Number(e.code.slice(5)) - 1]);
    } else if (e.code === 'KeyV') {
      const order = ['overview', 'third', 'first'];
      setView(order[(order.indexOf($('stage').dataset.view) + 1) % order.length]);
    }
  });

  const fromHash = decodeURIComponent(location.hash.slice(1));
  setText(fromHash || RECIPES[0][1]);
  renderLog();
}

main();
