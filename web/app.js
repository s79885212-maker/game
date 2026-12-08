// Интерфейс песочницы: сборка цепочки, предпросмотр, каст в сцене, журнал метрик.
// Вся логика магии — из ядра (src/magic), здесь только интерфейс.

import {
  cast,
  fetchRuneBook,
  findReactions,
  formatChain,
  parseChain,
  REPEATABLE,
  REQUIRED,
  resolveCondition,
  SLOT_ORDER,
} from './core/browser.js';
import { createScene } from './scene.js';

const $ = (id) => document.getElementById(id);
const CAT_NAMES = {
  energy: 'Энергия', object: 'Объект', form: 'Форма', amplifier: 'Усилитель',
  action: 'Действие', condition: 'Условие', target: 'Цель',
};
const CAT_KEYS = {
  energy: 'energies', object: 'objects', form: 'forms', amplifier: 'amplifiers',
  action: 'actions', condition: 'conditions', target: 'targets',
};
const TAG_RU = { wet: 'мокрое', burning: 'горит', conductive: 'металл', organic: 'органика', living: 'живое' };

/** Человеческое описание руны для подсказки. */
function describe(r) {
  if (r.category === 'amplifier') return r.hint ?? '';
  if (r.category === 'condition') {
    const effect = `×${r.metMul}, иначе ×${r.missMul}`;
    if (r.kind === 'tag') return `Если цель: ${r.requires.map((t) => TAG_RU[t] ?? t).join(' или ')} — ${effect}`;
    if (r.kind === 'hp') return `Если здоровье цели ниже ${Math.round(r.hpBelow * 100)}% — ${effect}`;
    if (r.kind === 'delay') return `Срабатывает через ${r.delay} с, сила ×${r.metMul}`;
  }
  return r.tags?.length ? `метки: ${r.tags.join(', ')}` : '';
}

// Готовые заклинания — «рецепты наставников»: весёлые с первой минуты и показывают, как устроены цепочки.
const RECIPES = [
  ['Фаербол', 'FIRE-WOOD-BOLT-BURN-ENEMY'],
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
  ['Не делайте так', 'FROST-BURN-ENEMY'],
  ['…или хотя бы стабилизируйте', 'FROST-STABILIZE-BURN-ENEMY'],
];

const LOG_KEY = 'openfw.sandbox.log.v1';
let book;
let scene;
let text = '';
let casting = false;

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
const tokens = () => text.toUpperCase().split(/[\s\-,>+]+/).filter(Boolean);
function appendRune(id) {
  setText(formatTokens([...tokens(), id]));
}
const formatTokens = (ts) => ts.join('-');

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

  // Фишки цепочки.
  const chips = $('chips');
  chips.innerHTML = '';
  const ts = tokens();
  if (!ts.length) chips.innerHTML = '<span class="empty">Нажимайте руны ниже или вставьте код</span>';
  const badIdx = new Set(parsed.diagnostics.filter((d) => d.index !== undefined).map((d) => d.index));
  ts.forEach((tok, i) => {
    const rune = book.byId.get(tok);
    const chip = document.createElement('span');
    chip.className = 'chip' + (!rune || badIdx.has(i) ? ' bad' : '');
    if (rune) chip.dataset.cat = rune.category;
    chip.title = 'Убрать';
    chip.innerHTML = `${rune ? rune.name : tok}<span class="x">×</span>`;
    chip.onclick = () => setText(formatTokens(ts.filter((_, j) => j !== i)));
    chips.appendChild(chip);
  });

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
      ${r.condition ? `<dt>Условие</dt><dd>${esc(describe(r.condition))}</dd>` : ''}
    </dl>`;
    const chips = [
      ...r.reactions.map((x) => `<span class="tag reaction">${x.name}</span>`),
      ...r.tags.map((t) => `<span class="tag">${t}</span>`),
    ];
    if (chips.length) html += `<div class="tags">${chips.join('')}</div>`;
  }
  for (const d of parsed.diagnostics) html += `<div class="note err">${esc(d.message)}</div>`;
  for (const b of r.backfires) html += `<div class="note warn"><b>⚠ ${esc(b.name)}</b>${esc(b.text)}</div>`;
  if (r.empty && !r.backfires.length && parsed.ok) html += `<div class="note err">Заклинание ничего не делает</div>`;
  if (r.clean) html += `<div class="note ok">Заклинание стабильно</div>`;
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
  if (casting || !tokens().length) return;
  casting = true;
  const parsed = parseChain(text, book);
  const result = cast(parsed, book);
  const isNew = !log.some((x) => x.chain === result.chain);
  const target = parsed.runes.find((r) => r.category === 'target');
  const kinds = parsed.runes.filter((r) => r.category === 'action').map((r) => r.kind);

  for (const b of result.backfires) toast(`⚠ ${b.name}`, b.text);
  if (parsed.ok) history.replaceState(null, '', `#${formatChain(parsed.runes)}`);

  try {
    const report = await scene.playCast(result, {
      targetSide: target?.side ?? 'enemy',
      kinds,
      runes: parsed.runes,
      findReactions: (a, b) => findReactions(a, b, book),
      resolveCondition,
    });
    const world = [...new Set(report.worldReactions)];
    if (world.length) {
      const names = world.map((id) => book.reactions.find((r) => r.id === id)?.name ?? id);
      toast('Реакция с миром', names.join(', '), 'react');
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
      target: scene.point ? 'point' : scene.selected?.surfaceName ?? '',
      isNew,
    });
    saveLog(log);
    renderLog();
  } finally {
    casting = false;
  }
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

// ---------- запуск ----------
async function main() {
  try {
    book = await fetchRuneBook('./data');
  } catch (err) {
    $('error').hidden = false;
    $('error').textContent = `Не удалось загрузить данные рун.\n\n${err.message}`;
    return;
  }

  scene = createScene($('scene'), $('labels'), {});
  renderRunes();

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
  $('resetSceneBtn').onclick = () => scene.reset();

  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      doCast();
    } else if (e.key === 'Backspace') {
      setText(formatTokens(tokens().slice(0, -1)));
    } else if (e.key === 'Escape') {
      setText('');
    }
  });

  const fromHash = decodeURIComponent(location.hash.slice(1));
  setText(fromHash || RECIPES[0][1]);
  renderLog();
}

main();
