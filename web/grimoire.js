// Гримуар новой магии (этап М7, vision §9, §11, §14): сборка заклинания из блоков-заготовок,
// шкала стабильности прямо при сборке, разбор «что получится» по шагам, сохранённые заклинания и части,
// слоты быстрого каста (клавиши и радиальное меню) и мастерство мага. Открыт и в бою — игра не на паузе.
// Блоки, которых маг не знает (этап М8), закрыты с подсказкой, где их взять; готовые заклинания кастуются
// и с незнакомыми блоками, но со штрафом. Все числа считает ядро (/spell/*.js), здесь только интерфейс.
// Сохранения — localStorage.

import {
  allKnowledge,
  castAsMage,
  experiment,
  howToGet,
  newKnowledge,
  peek,
  readySpell,
  unknownBlocks,
  visit,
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
const KEY = { source: 'openfw.grimoire.source', saved: 'openfw.grimoire.saved', slots: 'openfw.grimoire.slots', mage: 'openfw.mage', chain: 'openfw.grimoire.chain', know: 'openfw.knowledge' };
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
 * toast(title, body, kind) — сообщения. progress — блоки открываются по ходу игры (долина); иначе знает всё
 * (полигон для опытов). names — имена точек и врагов для подсказок.
 */
export function createGrimoire(root, magic, { onCast, toast, progress = false, names = { point: (id) => id, enemy: (id) => id } }) {
  const { book, mastery: mrules, visual, learning } = magic;
  let know = progress ? (load(KEY.know, null) ?? newKnowledge(learning)) : allKnowledge(learning, book);
  const knows = (id) => know.blocks.includes(id);
  const saveKnow = () => progress && save(KEY.know, know);
  const hint = (id) => howToGet(id, learning, names.point, names.enemy).join('; ') || 'пока нигде';
  const slotKeys = visual.slots.keys;
  /** Цепочка — токены { id, amount }. */
  let tokens = tokenize(load(KEY.chain, 'MOIST:10-WATER-ORB-COOL-THROW-FORWARD'));
  let saved = load(KEY.saved, []);
  let slots = load(KEY.slots, slotKeys.map(() => null));
  let mage = load(KEY.mage, null) ?? newMage(mrules);
  let slotPick = null; // что кладём в слот: { name, chain, ready? }
  /** Что маг держит (этап О3, kit.gear): занятые руки и предметы мага — в каждый каст и предпросмотр. */
  let gear = undefined;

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
    <h3 class="g-sub">Готовые заклинания <span class="muted">— слабее своих</span></h3>
    <div class="g-saved" data-r="ready"></div>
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
  /** Какой источник энергии показан в палитре: pure или natural. */
  let energySource = load(KEY.source, 'pure');
  for (const [stage, name] of STAGES) {
    const blocks = book.blocks.filter((b) => b.stage === stage);
    if (!blocks.length) continue;
    const row = document.createElement('div');
    row.className = 'g-row';
    row.innerHTML = `<span class="g-stage" style="--c:${STAGE_COLOR[stage]}">${name}</span>`;
    // Энергия — сначала выбор источника (vision §3): чистая (из ничего, любой аспект или без типа)
    // или природная (из мира, только то, что есть в природе). Блоки другого источника скрыты.
    if (stage === 'energy') {
      for (const [src, label, tip] of [
        ['pure', 'Чистая', 'Из ничего: любой аспект или без типа. Немного сильнее, вещество из неё дороже.'],
        ['natural', 'Природная', 'Из мира: только то, что есть в природе. Дешевле рядом со своим аспектом.'],
      ]) {
        const t = document.createElement('button');
        t.className = 'g-source';
        t.dataset.source = src;
        t.textContent = label;
        t.title = tip;
        t.onclick = () => {
          energySource = src;
          save(KEY.source, src);
          renderPalette();
        };
        row.appendChild(t);
      }
    }
    for (const b of blocks) {
      const btn = document.createElement('button');
      btn.className = 'g-block';
      btn.style.setProperty('--c', STAGE_COLOR[stage]);
      btn.dataset.id = b.id;
      // Высший блок (Остановить, Воскресить): слабому магу даётся тяжело — stability.json → penalties.high.
      if (b.high) btn.classList.add('high');
      if (b.stage === 'energy') btn.dataset.source = b.source;
      btn.onclick = () => {
        if (!knows(b.id)) {
          toast(`«${b.name}» ещё не изучен`, hint(b.id));
          return;
        }
        const t = { id: b.id, amount: b.stage === 'energy' ? book.rules.mana.default : undefined };
        // Энергия всегда первая: новая энергия без цепочки — в начало.
        setTokens(b.stage === 'energy' && !tokens.length ? [t] : [...tokens, t]);
      };
      row.appendChild(btn);
    }
    pal.appendChild(row);
  }

  /** Закрытые блоки — с замком и подсказкой, где взять (vision §13). Энергия — только выбранного источника. */
  function renderPalette() {
    for (const t of pal.querySelectorAll('.g-source')) t.classList.toggle('on', t.dataset.source === energySource);
    for (const btn of pal.querySelectorAll('.g-block')) {
      btn.hidden = !!btn.dataset.source && btn.dataset.source !== energySource;
      const b = blockOf(btn.dataset.id);
      const open = knows(b.id);
      btn.classList.toggle('locked', !open);
      btn.innerHTML = `${open ? '' : '🔒 '}${esc(b.name)}<small>${b.cost}</small>`;
      const aspect = b.stage === 'energy' ? ` [${book.world.aspects[b.aspect]?.name ?? b.aspect}]` : '';
      btn.title = open ? `${b.id}${aspect} — ${b.text}` : `Не изучен. Где взять: ${hint(b.id)}`;
    }
  }

  // ---------- готовые заклинания (vision §15) ----------
  function renderReady() {
    const box = $('ready');
    const list = know.ready.map((id) => readySpell(know, id, learning)).filter(Boolean);
    box.innerHTML = list.length ? '' : '<span class="muted small">Нет. Свитки находят в мире и получают наградой.</span>';
    for (const r of list) {
      const unknown = unknownBlocks(know, r.chain, book);
      const row = document.createElement('div');
      row.className = 'g-saved-row';
      row.innerHTML = `<span><b>${esc(r.name)}</b>${unknown.length ? ` <i title="Блоки на вырост: их пока не собрать самому">на вырост: ${esc(unknown.join(', '))}</i>` : ''}<br><code>${esc(r.chain)}</code></span>
        <span><button class="btn small" data-a="cast">Колдовать</button> <button class="btn small" data-a="slot">В слот</button>
        <button class="btn small" data-a="take" title="В сборку: своё — без штрафа, но только из изученных блоков">Разобрать</button></span>`;
      row.onclick = (e) => {
        const a = e.target.dataset?.a;
        if (a === 'cast') onCast(r.chain, { ready: true });
        if (a === 'take') setTokens(tokenize(r.chain));
        if (a === 'slot') {
          slotPick = { name: r.name, chain: r.chain, ready: true };
          toast('Выберите слот', `Нажмите на слот для «${r.name}»`);
          renderSlots();
        }
      };
      box.appendChild(row);
    }
  }

  /** Сообщить, что маг узнал, и перерисовать. */
  function announce(l) {
    if (!l.blocks.length && !l.ready.length) return l;
    saveKnow();
    const what = [...l.blocks.map((id) => blockOf(id)?.name ?? id), ...l.ready.map((id) => `свиток «${learning.ready.list.find((r) => r.id === id)?.name ?? id}»`)];
    toast(`Новое: ${what.join(', ')}`, l.text.join(' ') || 'Теперь это есть в гримуаре', 'good');
    render();
    return l;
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
    return castAsMage(chain(), mage, book, mrules, { gear });
  }

  function render() {
    renderChips();
    const input = $('input');
    if (document.activeElement !== input) input.value = chain();
    const c = preview();
    const stats = mageStats(mage, mrules);
    $('mage').innerHTML = `маг ${stats.level} ур. · запас ${stats.pool} · контроль ${Math.round(stats.control * 100)}% · блоков ${know.blocks.length}/${book.blocks.length}`;
    renderPalette();
    renderReady();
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
    const unknown = unknownBlocks(know, chain(), book);
    $('odd').innerHTML = unknown.map((id) => `<div class="g-oddity">🔒 «${esc(blockOf(id).name)}» ещё не изучен — своё не собрать. <span class="muted">${esc(hint(id))}</span></div>`).join('') + c.run.oddities.map((o) => `<div class="g-oddity">⚠ ${esc(o.text)}${o.fix ? ` <span class="muted">— ${esc(o.fix)}</span>` : ''}</div>`).join('');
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
          slotPick = { name: s.name, chain: s.chain };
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
      b.className = 'g-slot' + (slotPick ? ' pick' : '') + (s?.ready ? ' ready' : '');
      b.innerHTML = `<kbd>${keyName(code)}</kbd>${s ? esc(s.name) : '<span class="muted">пусто</span>'}`;
      b.title = s ? s.chain : 'Пустой слот: «В слот» у сохранённого заклинания';
      b.onclick = () => {
        if (slotPick) {
          slots[i] = slotPick;
          slotPick = null;
          save(KEY.slots, slots);
          renderSlots();
        } else if (s) onCast(s.chain, { ready: !!s.ready });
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
      onCast(slots[i].chain, { ready: !!slots[i].ready });
    } else if (e.code === visual.slots.radialKey) {
      e.preventDefault();
      openRadial(...mouse);
    }
  });
  addEventListener('keyup', (e) => {
    if (e.code !== visual.slots.radialKey || radial.hidden) return;
    radial.hidden = true;
    if (radialPick >= 0 && slots[radialPick]) onCast(slots[radialPick].chain, { ready: !!slots[radialPick].ready });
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
    /** Каст с мастерством и контролем этого мага; seed — бросок на сбой; ready — готовое (со штрафом). */
    cast(text, seed, { ready = false, available } = {}) {
      return castAsMage(text, mage, book, mrules, { seed, available, gear, penalty: ready ? learning.ready.penalty : undefined });
    },
    /** Оружие и предметы мага в руках (kit.gear) — шкала стабильности и сила пересчитываются. */
    setGear(next) {
      gear = next;
      render();
    },
    /** Незнакомые блоки цепочки — своё с ними не собрать. */
    unknown: (text) => unknownBlocks(know, text, book),
    hint,
    /** Маг у точки: учёба и находки. */
    visit: (point) => announce(visit(know, point, learning)),
    /** Враг-маг колдует на глазах: подсмотреть. */
    peek: (enemy, text) => {
      const l = peek(know, enemy, text, learning);
      saveKnow();
      return announce(l);
    },
    /** После каста: опыты. */
    experiment: (facts) => {
      const l = experiment(know, facts, learning);
      saveKnow();
      return announce(l);
    },
    resetKnowledge() {
      know = progress ? newKnowledge(learning) : allKnowledge(learning, book);
      saveKnow();
      render();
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
