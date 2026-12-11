// Гримуар новой магии (этап М7, vision §9, §11, §14): сборка заклинания из блоков-заготовок,
// шкала стабильности прямо при сборке, разбор «что получится» по шагам, сохранённые заклинания и части,
// слоты быстрого каста (клавиши и радиальное меню) и мастерство мага. Открыт и в бою — игра не на паузе.
// Все числа считает ядро (/spell/*.js), здесь только интерфейс. Сохранения — localStorage.

import {
  castAsMage,
  describeSteps,
  fingerprint,
  mageStats,
  newMage,
  practice,
  spellMastery,
  tokenize,
} from './spell/browser.js';

const STAGES = [
  ['energy', 'Энергия'],
  ['object', 'Объект'],
  ['phenomenon', 'Явление'],
  ['direction', 'Направление'],
  ['amplifier', 'Усилитель'],
  ['modifier', 'Модификатор'],
  ['condition', 'Условие'],
];
const STAGE_COLOR = {
  energy: '#ff7a45', object: '#c9a27a', phenomenon: '#7fb8ff', direction: '#6fe0a8',
  amplifier: '#f0c75a', modifier: '#c3a6ff', condition: '#ff8fb1',
};
const KEY = { saved: 'openfw.grimoire.saved', slots: 'openfw.grimoire.slots', mage: 'openfw.mage', chain: 'openfw.grimoire.chain' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '') ?? d;
  } catch {
    return d;
  }
};
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

/**
 * root — элемент панели; magic — fetchMagic(); onCast(chain) — колдовать (app.js);
 * toast(title, body, kind) — сообщения.
 */
export function createGrimoire(root, magic, { onCast, toast }) {
  const { book, mastery: mrules, visual } = magic;
  const slotKeys = visual.slots.keys;
  /** Цепочка — токены { id, amount }. */
  let tokens = tokenize(load(KEY.chain, 'MOIST:10-WATER-ORB-COOL-THROW-FORWARD'));
  let saved = load(KEY.saved, []);
  let slots = load(KEY.slots, slotKeys.map(() => null));
  let mage = load(KEY.mage, null) ?? newMage(mrules);
  let slotPick = -1; // какое сохранённое кладём в слот

  root.innerHTML = `
    <div class="g-head"><h2>Гримуар</h2><span class="g-mage" data-r="mage"></span></div>
    <div class="g-chips" data-r="chips"></div>
    <input class="chain-input" data-r="input" spellcheck="false" autocomplete="off" placeholder="FLAME:10-ORB-THROW-CHOSEN">
    <div class="g-stab" data-r="stab"></div>
    <div class="g-nums" data-r="nums"></div>
    <div class="g-steps" data-r="steps"></div>
    <div class="g-odd" data-r="odd"></div>
    <div class="chain-actions">
      <button class="btn primary" data-r="cast" title="Enter">✦ Колдовать</button>
      <button class="btn" data-r="save" title="Сохранить заклинание целиком">Сохранить</button>
      <button class="btn" data-r="part" title="Сохранить часть без энергии — вставлять в другие заклинания">Часть</button>
      <button class="btn" data-r="clear">Очистить</button>
    </div>
    <div class="g-slots" data-r="slots"></div>
    <div class="g-palette" data-r="palette"></div>
    <h3 class="g-sub">Сохранённые</h3>
    <div class="g-saved" data-r="saved"></div>`;
  const $ = (r) => root.querySelector(`[data-r="${r}"]`);
  const chain = () => tokens.map((t) => (t.amount === undefined ? t.id : `${t.id}:${t.amount}`)).join('-');
  const blockOf = (id) => book.byId.get(id);

  function setTokens(ts) {
    tokens = ts;
    save(KEY.chain, chain());
    render();
  }

  // ---------- палитра блоков-заготовок ----------
  const pal = $('palette');
  for (const [stage, name] of STAGES) {
    const blocks = book.blocks.filter((b) => b.stage === stage);
    if (!blocks.length) continue;
    const row = document.createElement('div');
    row.className = 'g-row';
    row.innerHTML = `<span class="g-stage" style="--c:${STAGE_COLOR[stage]}">${name}</span>`;
    for (const b of blocks) {
      const btn = document.createElement('button');
      btn.className = 'g-block';
      btn.style.setProperty('--c', STAGE_COLOR[stage]);
      btn.innerHTML = `${esc(b.name)}<small>${b.cost}</small>`;
      btn.title = `${b.id} — ${b.text}`;
      btn.onclick = () => {
        const t = { id: b.id, amount: b.stage === 'energy' ? book.rules.mana.default : undefined };
        // Энергия всегда первая: новая энергия без цепочки — в начало.
        setTokens(b.stage === 'energy' && !tokens.length ? [t] : [...tokens, t]);
      };
      row.appendChild(btn);
    }
    pal.appendChild(row);
  }

  // ---------- цепочка ----------
  function renderChips() {
    const box = $('chips');
    box.innerHTML = '';
    tokens.forEach((t, i) => {
      const b = blockOf(t.id);
      const chip = document.createElement('span');
      chip.className = 'g-chip';
      chip.style.setProperty('--c', b ? STAGE_COLOR[b.stage] : '#ff6b6b');
      let extra = '';
      if (b?.stage === 'energy') extra = `<input type="number" class="g-mana" min="${book.rules.mana.min}" max="${book.rules.mana.max}" value="${t.amount ?? book.rules.mana.default}" title="Мана">`;
      if (b?.stage === 'amplifier') {
        const l = t.amount ?? 1;
        extra = `<button data-a="lv-">−</button><b title="${l < 0 ? esc(b.weakName) : esc(b.name)}">${l > 0 ? '+' + l : l}</b><button data-a="lv+">+</button>`;
      }
      chip.innerHTML = `<button data-a="left" title="Раньше">‹</button><span class="g-name">${esc(b?.stage === 'amplifier' && (t.amount ?? 1) < 0 ? b.weakName : (b?.name ?? t.id))}</span>${extra}<button data-a="right" title="Позже">›</button><button data-a="del" title="Убрать">×</button>`;
      chip.onclick = (e) => {
        const a = e.target.dataset?.a;
        if (!a) return;
        const ts = tokens.slice();
        if (a === 'del') ts.splice(i, 1);
        if (a === 'left' && i > 0) [ts[i - 1], ts[i]] = [ts[i], ts[i - 1]];
        if (a === 'right' && i < ts.length - 1) [ts[i + 1], ts[i]] = [ts[i], ts[i + 1]];
        if (a === 'lv+' || a === 'lv-') {
          const { min, max } = book.rules.levels;
          let l = (t.amount ?? 1) + (a === 'lv+' ? 1 : -1);
          if (l === 0) l = a === 'lv+' ? 1 : -1; // нуля на шкале нет
          ts[i] = { ...t, amount: Math.min(max, Math.max(min, l)) };
        }
        setTokens(ts);
      };
      chip.querySelector('.g-mana')?.addEventListener('change', (e) => {
        const ts = tokens.slice();
        ts[i] = { ...t, amount: Math.round(Number(e.target.value)) || book.rules.mana.default };
        setTokens(ts);
      });
      box.appendChild(chip);
    });
    if (!tokens.length) box.innerHTML = '<span class="muted">Пусто. Начните с энергии ↓</span>';
  }

  /** Что получится — считает ядро с мастерством этого заклинания и контролем мага. */
  function preview() {
    if (!tokens.length) return null;
    return castAsMage(chain(), mage, book, mrules);
  }

  function render() {
    renderChips();
    const input = $('input');
    if (document.activeElement !== input) input.value = chain();
    const c = preview();
    const stats = mageStats(mage, mrules);
    $('mage').innerHTML = `маг ${stats.level} ур. · запас ${stats.pool} · контроль ${Math.round(stats.control * 100)}%`;
    if (!c) {
      for (const r of ['stab', 'nums', 'steps', 'odd']) $(r).innerHTML = '';
      renderSlots();
      renderSaved();
      return;
    }
    // Шкала стабильности видна при сборке (vision §9).
    const pct = Math.round(c.stability * 100);
    const n = 20;
    const full = Math.round(c.stability * n);
    const parts = c.stabilityParts.map((p) => `<li>${p.value > 0 ? '−' : '+'}${Math.round(Math.abs(p.value) * 100)}% ${esc(p.text)}</li>`).join('');
    const tone = c.stability >= 0.75 ? 'ok' : c.stability >= 0.5 ? 'mid' : 'bad';
    $('stab').innerHTML = `<div class="g-bar ${tone}"><span>СТАБИЛЬНО</span><code>${'█'.repeat(full)}${'░'.repeat(n - full)}</code><span>НЕСТАБИЛЬНО</span><b>${pct}%</b></div>
      <details><summary>Что снижает · шанс сбоя ${Math.round(c.failChance * 100)}%</summary><ul>${parts}</ul></details>`;
    const m = spellMastery(mage, chain(), book, mrules);
    $('nums').innerHTML = `<span>Цена <b>${num(c.cost)}</b></span><span>Сила <b>${num(c.power)}</b></span><span>Каст <b>${num(c.castTime)} с</b></span>
      <span title="${esc(m.look)}">Мастерство <b>${esc(m.name)}</b> ${Math.round(m.mastery * 100)}%</span>`;
    const events = c.run.events.map((e) => `<li${e.inFlight ? ' class="fly"' : ''}>${esc(e.text)}</li>`).join('');
    $('steps').innerHTML = `<div class="muted small">${esc(describeSteps(c.run.spell))}</div><ol>${events}</ol>`;
    $('odd').innerHTML = c.run.oddities.map((o) => `<div class="g-oddity">⚠ ${esc(o.text)}${o.fix ? ` <span class="muted">— ${esc(o.fix)}</span>` : ''}</div>`).join('');
    renderSlots();
    renderSaved();
  }

  // ---------- сохранённые заклинания и части ----------
  function renderSaved() {
    const box = $('saved');
    box.innerHTML = saved.length ? '' : '<span class="muted small">Пока ничего. «Сохранить» — целиком, «Часть» — без энергии.</span>';
    saved.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'g-saved-row';
      row.innerHTML = `<span><b>${esc(s.name)}</b>${s.part ? ' <i>часть</i>' : ''}<br><code>${esc(s.chain)}</code></span>
        <span><button class="btn small" data-a="use">${s.part ? 'Вставить' : 'Взять'}</button>${s.part ? '' : ' <button class="btn small" data-a="slot">В слот</button>'}
        <button class="btn small" data-a="del">×</button></span>`;
      row.onclick = (e) => {
        const a = e.target.dataset?.a;
        if (a === 'use') setTokens(s.part ? [...tokens, ...tokenize(s.chain)] : tokenize(s.chain));
        if (a === 'slot') {
          slotPick = i;
          toast('Выберите слот', `Нажмите на слот для «${s.name}»`);
          renderSlots();
        }
        if (a === 'del') {
          saved.splice(i, 1);
          save(KEY.saved, saved);
          renderSaved();
        }
      };
      box.appendChild(row);
    });
  }

  function addSaved(part) {
    const ts = part ? tokens.filter((t) => blockOf(t.id)?.stage !== 'energy') : tokens;
    if (!ts.length) return;
    const c = ts.map((t) => (t.amount === undefined ? t.id : `${t.id}:${t.amount}`)).join('-');
    const name = prompt(part ? 'Название части' : 'Название заклинания', part ? c.split('-').slice(0, 2).join(' + ') : describeSteps(preview().run.spell).slice(0, 40));
    if (!name) return;
    saved.push({ name, chain: c, part });
    save(KEY.saved, saved);
    renderSaved();
  }

  // ---------- слоты быстрого каста ----------
  const keyName = (code) => code.replace(/^Key|^Digit/, '');
  function renderSlots() {
    const box = $('slots');
    box.innerHTML = '';
    slotKeys.forEach((code, i) => {
      const s = slots[i];
      const b = document.createElement('button');
      b.className = 'g-slot' + (slotPick >= 0 ? ' pick' : '');
      b.innerHTML = `<kbd>${keyName(code)}</kbd>${s ? esc(s.name) : '<span class="muted">пусто</span>'}`;
      b.title = s ? s.chain : 'Пустой слот: «В слот» у сохранённого заклинания';
      b.onclick = () => {
        if (slotPick >= 0) {
          slots[i] = { name: saved[slotPick].name, chain: saved[slotPick].chain };
          slotPick = -1;
          save(KEY.slots, slots);
          renderSlots();
        } else if (s) onCast(s.chain);
      };
      box.appendChild(b);
    });
  }

  // ---------- радиальное меню: держать Tab, направление мыши выбирает слот, отпустить — каст ----------
  const radial = document.createElement('div');
  radial.className = 'g-radial';
  radial.hidden = true;
  document.body.appendChild(radial);
  let radialPick = -1;
  let radialCenter = [0, 0];
  function openRadial(x, y) {
    radialCenter = [x, y];
    radialPick = -1;
    const used = slots.map((s, i) => [s, i]).filter(([s]) => s);
    radial.innerHTML = used
      .map(([s, i], k) => {
        const a = (k / used.length) * Math.PI * 2 - Math.PI / 2;
        return `<div class="g-rad-item" data-i="${i}" style="left:${x + Math.cos(a) * 110}px;top:${y + Math.sin(a) * 110}px">${esc(s.name)}</div>`;
      })
      .join('');
    radial.hidden = !used.length;
    if (!used.length) toast('Слоты пусты', 'Сохраните заклинание и положите его в слот');
  }
  function moveRadial(x, y) {
    if (radial.hidden) return;
    const items = [...radial.children];
    const a = Math.atan2(y - radialCenter[1], x - radialCenter[0]);
    const far = Math.hypot(x - radialCenter[0], y - radialCenter[1]) > 30;
    let best = null;
    let bestD = Infinity;
    for (const el of items) {
      const ex = parseFloat(el.style.left) - radialCenter[0];
      const ey = parseFloat(el.style.top) - radialCenter[1];
      const d = Math.abs(Math.atan2(Math.sin(Math.atan2(ey, ex) - a), Math.cos(Math.atan2(ey, ex) - a)));
      if (d < bestD) [best, bestD] = [el, d];
    }
    for (const el of items) el.classList.toggle('on', far && el === best);
    radialPick = far && best ? Number(best.dataset.i) : -1;
  }
  let mouse = [innerWidth / 2, innerHeight / 2];
  addEventListener('mousemove', (e) => {
    mouse = [e.clientX, e.clientY];
    moveRadial(e.clientX, e.clientY);
  });

  // ---------- клавиши: работают и в бою, без паузы ----------
  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.repeat) return;
    const i = slotKeys.indexOf(e.code);
    if (i >= 0 && slots[i]) {
      e.preventDefault();
      onCast(slots[i].chain);
    } else if (e.code === visual.slots.radialKey) {
      e.preventDefault();
      openRadial(...mouse);
    }
  });
  addEventListener('keyup', (e) => {
    if (e.code !== visual.slots.radialKey || radial.hidden) return;
    radial.hidden = true;
    if (radialPick >= 0 && slots[radialPick]) onCast(slots[radialPick].chain);
  });

  // ---------- кнопки ----------
  $('input').addEventListener('input', (e) => {
    tokens = tokenize(e.target.value);
    save(KEY.chain, chain());
    render();
  });
  $('input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onCast(chain());
    }
  });
  $('cast').onclick = () => onCast(chain());
  $('save').onclick = () => addSaved(false);
  $('part').onclick = () => addSaved(true);
  $('clear').onclick = () => setTokens([]);
  render();

  return {
    get chain() {
      return chain();
    },
    setChain(text) {
      setTokens(tokenize(text));
    },
    /** Каст с мастерством и контролем этого мага; seed — бросок на сбой. */
    cast(text, seed, available) {
      return castAsMage(text, mage, book, mrules, { seed, available });
    },
    /** Применение для прокачки (vision §11): где и на что. Возвращает отчёт мастерства. */
    practice(text, c) {
      const r = practice(mage, text, c, book, mrules);
      save(KEY.mage, mage);
      render();
      return r;
    },
    mastery: (text) => spellMastery(mage, text, book, mrules),
    fingerprint: (text) => fingerprint(text, book),
    stats: () => mageStats(mage, mrules),
    resetMage() {
      mage = newMage(mrules);
      save(KEY.mage, mage);
      render();
    },
    render,
  };
}
