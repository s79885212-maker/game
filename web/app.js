// Интерфейс песочницы: гримуар, каст в сцене, оружие, бой, журнал метрик.
// Вся логика магии — в ядре (src/spell/, в браузере — /spell/*.js), здесь только интерфейс.
// Сборка заклинаний — web/grimoire.js.

import { createArmsMastery, createCaster, describeItem, describeWeapon, empowerMove, enchantMove, fetchMagic, sceneCondition, sceneKinds } from './spell/browser.js';
import { addBodyXp, bodyStats, defenseXp, heroStats, learnBoost, newGrowth, recordStyle, styleFor, styleProfile } from './spell/browser.js';
import { createGrimoire } from './grimoire.js';
import { createScene } from './scene.js';
import { loadValley } from './valley.js';
import { enemySpellFrom } from './world/combat.js';
import { createDefense, innerBody, innerDrain, innerPower, validateWarrior } from './world/defense.js';

const $ = (id) => document.getElementById(id);

const LOG_KEY = 'openfw.sandbox.log.v1';
let scene;
let casting = false;
/** Запас маны мага (src/spell/caster.ts): размер — от уровня мага, mastery.json → mage.pool. */
let caster = null;
/** Заклинания врагов, которые маг уже видел: сообщение — один раз, подсмотр — каждый каст. */
const peeked = new Set();
/** Оружие в руке и его удар (kit.weapon: метки клинка реагируют с целью). */
let weapon = null;
/** Зачарование клинка (src/spell/enchant.ts) или null; сколько осталось — scene.enchantLeft. */
let enchant = null;
/** Магия: данные (fetchMagic), всё для мира (kit) и гримуар. */
let magic = null;
let kit = null;
let grimoire = null;
/** Выносливость и защита (data/warrior.json, src/world/defense.ts): удары, рывок, блок, броня. */
let warrior = null;
let defense = null;
/** Мастерство по виду оружия (weapons.json → mastery, src/spell/weapon-mastery.ts), хранится в localStorage. */
const ARMS_KEY = 'openfw.armsMastery';
let arms = null;
/** Предметы мага на герое (data/magic/items.json, этап О3) и что из них действует с оружием в руке (kit.gear). */
const ITEMS_KEY = 'openfw.sandbox.items';
let items = [];
let gear = null;
/**
 * Усиление воина (этап О4, warrior.json → inner): включается кнопкой, пока включено — мана тратится каждую
 * секунду, а воин быстрее, лечится и восстанавливает выносливость, удары сильнее. Кончилась мана — гаснет.
 */
let innerOn = false;
/** Когда последний раз считали расход маны усиления (renderVitals, 10 раз в секунду). */
let innerTick = 0;
/** Включить или выключить усиление воина; why — почему (для сообщения), пусто — без сообщения. */
function setInner(on, why = '') {
  if (innerOn === on) return;
  innerOn = on;
  if (why) toast('Усиление воина', why, on ? 'good' : '');
  refreshBody();
}
/** Стиль, тело и общий уровень (data/growth.json, этапы К1–К2), хранится в localStorage. */
const GROWTH_KEY = 'openfw.growth';
let growth = null;
/** Уровень тела и что мана воина даёт телу — пересчитываются, когда тело растёт (не каждый кадр). */
let body = { level: 0, stamina: 100, power: 1, boost: null };
const store = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* без сохранения */
  }
};
function saveArms() {
  try {
    localStorage.setItem(ARMS_KEY, JSON.stringify(arms));
  } catch {
    /* без сохранения */
  }
}
/** 1.25 → «1,25». */
const num2 = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
/** «KeyF» → «F». */
const keyLabel = (code) => code.replace(/^Key|^Digit/, '');
const reactionName = (id) => kit.reactionById(id)?.name ?? id;
let setViewMode = () => {};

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

// ---------- журнал: сводка и последние касты ----------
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
      li.querySelector('.c').onclick = () => !x.chain.startsWith('⚔') && grimoire.setChain(x.chain);
      list.appendChild(li);
    });
}

// ---------- каст из гримуара или слота ----------
/**
 * Ядро считает заклинание с мастерством и контролем мага и бросает на сбой (seed случайный — сам бросок
 * детерминирован), toSceneCast переводит его в то, что показывает сцена, мир получает готовый след.
 * После каста — прокачка практикой: место и цель берутся из того, во что попали (vision §11).
 */
async function doCast(chainText = grimoire.chain, { ready = false } = {}) {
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
  const sc = kit.toScene(spell);
  const can = caster.check(sc, t0);
  if (!can.ok) {
    toast('Нельзя колдовать', can.why);
    return;
  }
  caster.spend(sc, t0);
  renderVitals();
  casting = true;
  history.replaceState(null, '', `#${chainText}`); // ссылка на заклинание и для «Полигон / Долина»
  if (spell.failure) toast(`⚠ Сбой: ${spell.failure.kind.name}`, `${spell.failure.text} (стабильность ${Math.round(spell.stability * 100)}%)`);
  try {
    const runes = spell.run.spell.placed.map((p) => ({ name: p.block.name, category: { phenomenon: 'action', direction: 'target' }[p.block.stage] ?? p.block.stage }));
    const report = await scene.playCast(sc, {
      targetSide: sc.aim.targetSide,
      aim: sc.aim.aim,
      kinds: sceneKinds(sc),
      runes,
      findReactions: kit.react,
      resolveCondition: (_c, state) => sceneCondition(sc, magic.world, state),
    });
    if (!report) return;
    pulse();
    // На оружие: заклинание легло на клинок (src/spell/enchant.ts) — сцена светит клинком, удары берут его.
    if (report.weapon && sc.enchant) {
      if (!weapon) toast('Нет оружия в руке', 'Возьмите оружие (1–6), чтобы зачаровать клинок');
      else {
        enchant = sc.enchant;
        scene.setEnchant({ duration: enchant.seconds, color: sc.visual.color, reactions: kit.react(weapon.tags, enchant.tags), conflict: null });
        toast(`Клинок: ${enchant.name}`, `+${enchant.bonus} к удару · ${enchant.tags.map(kit.tagName).join(', ')} · ${enchant.seconds} с`, 'good');
      }
    }
    const world = [...new Set(report.worldReactions)];
    if (world.length) {
      const names = world.map(reactionName);
      toast(report.ground ? `Реакция: ${report.ground.surface}` : 'Реакция с миром', names.join(', '), 'react');
    }
    // Прокачка: настоящая ситуация — попали в цель или в мир; в пустоту — опыта нет.
    const hit = report.hits[0];
    const target = hit?.name ?? report.summoned ?? (report.weapon ? 'клинок' : undefined) ?? (report.stopped ? 'остановка времени' : undefined) ?? report.ground?.surface ?? '';
    const place = scene.world ? (scene.groundInfo().surface.name) : (hit?.surface ?? 'полигон');
    const before = grimoire.mastery(chainText);
    // Стиль (К1): маг в своём стиле учится быстрее; талант мастерство заклинаний учитывает само.
    const mageStyle = styleFor(kit.growth, { spell: true }).id;
    const boost = learnBoost(growth, kit.growth, mageStyle);
    const pr = grimoire.practice(chainText, { place, target: target || 'воздух', empty: !target || sc.empty, boost });
    if (pr.gained > 0) learned(mageStyle, kit.growth.styles.points.spell, 0);
    if (pr.level > before.level) toast(`Мастерство: ${grimoire.mastery(chainText).name}`, grimoire.mastery(chainText).look, 'good');
    // Опыты (vision §13): что получилось, чем колдовал, какие реакции с миром — открывают блоки сами.
    grimoire.experiment({
      made: spell.run.things.map((t) => t.material).filter(Boolean),
      used: spell.phenomena.map((p) => p.id),
      reactions: world,
    });
    // Маг вырос — запас маны больше (mageStats → pool + мана предметов).
    refreshGear();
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

// ---------- оружие ----------
// Удар — метки клинка реагируют с целью (data/weapons.json, src/spell/weapon.ts). Зачарование клинка —
// src/spell/enchant.ts, мана воина в ударе — src/spell/inner.ts, руки и предметы мага — src/spell/gear.ts.
function renderWeapons() {
  const box = $('weapons');
  box.innerHTML = '';
  kit.weapons.forEach((w, i) => {
    const b = document.createElement('button');
    b.className = 'weapon' + (w.id === weapon?.id ? ' on' : '');
    b.style.setProperty('--blade', w.glow ?? w.color);
    b.innerHTML = `<span class="key">${i + 1}</span><span></span>`;
    b.lastChild.textContent = w.name;
    b.title = describeWeapon(w, kit.tagName);
    b.onclick = () => {
      setWeapon(w);
      b.blur();
    };
    box.appendChild(b);
  });
}

function setWeapon(w) {
  weapon = kit.weapon(w.id);
  scene.setWeapon(weapon);
  try {
    localStorage.setItem('openfw.sandbox.weapon', w.id);
  } catch {
    /* без сохранения */
  }
  renderWeapons();
  refreshGear();
  $('hudWeapon').textContent = `⚔ ${weapon.name}`;
}

// ---------- предметы мага и руки (этап О3) ----------
/**
 * Что действует с оружием в руке (kit.gear): занятые руки, предметы, их мана. Гримуар пересчитывает
 * стабильность и силу, запас маны — мага плюс предметы. Зовётся при смене оружия, предметов и росте мага.
 */
function refreshGear() {
  if (!kit || !grimoire || !caster) return;
  gear = kit.gear(weapon?.id ?? null, items);
  grimoire.setGear(gear);
  caster.setMax(grimoire.stats().pool + gear.mana, performance.now() / 1000);
  renderItems();
  renderWeaponInfo();
}

/** Кнопки предметов: надет — подсвечен; надет, но не действует (рук не хватает) — пунктиром с причиной. */
function renderItems() {
  const box = $('items');
  box.innerHTML = '';
  const aspect = (id) => magic.book.world.aspects[id]?.name ?? id;
  // Посох — оружие-фокус (weapons.json → focus): его берут как оружие, а не надевают.
  const focusIds = new Set(kit.weapons.map((w) => w.focus).filter(Boolean));
  for (const it of kit.items.items) {
    if (focusIds.has(it.id)) continue;
    const on = gear?.items.includes(it);
    const off = gear?.off.find((o) => o.item === it);
    const b = document.createElement('button');
    b.className = 'weapon' + (on ? ' on' : off ? ' on off' : '');
    b.style.setProperty('--blade', '#c3a6ff');
    b.textContent = it.name;
    b.title = `${describeItem(it, aspect)}\n${it.text}${off ? `\nНе действует: ${off.why}` : ''}`;
    b.onclick = () => {
      items = items.includes(it.id) ? items.filter((x) => x !== it.id) : [...items, it.id];
      store(ITEMS_KEY, items);
      refreshGear();
      const now = gear.off.find((o) => o.item === it);
      if (now) toast(it.name, `Не действует: ${now.why}`);
      b.blur();
    };
    box.appendChild(b);
  }
}

// ---------- стиль, тело и общий уровень (этапы К1–К2) ----------
/**
 * Действие чему-то научило: очки стилю style (К1) и опыт телу bodyXp (уже с талантом и стилем, К2).
 * Тело выросло — выносливость больше, мана воина сильнее.
 */
function learned(style, points, bodyXp) {
  recordStyle(growth, kit.growth, style, points);
  if (bodyXp > 0) {
    const r = addBodyXp(growth, kit.growth, bodyXp);
    if (r.levelUp) toast(`Тело: ${r.level} ур.`, 'Выносливость больше, мана воина сильнее', 'good');
  }
  store(GROWTH_KEY, growth);
  refreshBody();
}

/** Уровень тела → запас выносливости (defense.setMax) и сила маны воина; и строка «стиль · тело · герой». */
function refreshBody() {
  const s = bodyStats(growth, kit.growth, warrior.stamina.max);
  const power = innerPower(warrior, s.level);
  body = { level: s.level, stamina: s.stamina, power, boost: innerBody(warrior, power) };
  // Ярость вокруг воина — пока горит усиление; сильнее тело — ярче.
  scene.setRage(innerOn ? power : 0);
  defense.setMax(s.stamina, performance.now() / 1000);
  const profile = styleProfile(growth, kit.growth);
  const hero = heroStats(grimoire.stats().xp, growth, kit.growth);
  const shares = profile.ready ? profile.list.filter((x) => x.share >= 0.05).map((x) => `${x.name} ${Math.round(x.share * 100)}%`).join(', ') : '';
  const talent = grimoire.stats().talent;
  $('growthInfo').innerHTML =
    `Стиль: <b class="g-style">${esc(profile.title)}</b>${shares ? ` (${esc(shares)})` : ''}<br>` +
    `Герой <b>${hero.level}</b> ур. · тело <b>${s.level}</b> ур. (выносливость ${s.stamina}) · талант ×${String(talent).replace('.', ',')}<br>` +
    `Усиление воина (${keyLabel(warrior.keys.inner)}): ${innerOn ? `<b>вкл</b> · −${warrior.inner.drain} маны/с` : 'выкл'} · сила ${String(Math.round(power * 100) / 100).replace('.', ',')}`;
}

/** Опыт мастерства оружия и телу — с талантом и стилем вида оружия. */
function armsBoost(kindId) {
  const style = styleFor(kit.growth, { kind: kindId });
  return { style: style?.id ?? null, boost: learnBoost(growth, kit.growth, style?.id ?? null, grimoire.stats().talent) };
}

/** Оружие, его вид, мастерство вида и приёмы с клавишами (числа — с бонусом мастерства). */
function renderWeaponInfo() {
  const kind = weapon.kindDef;
  const level = arms.level(kind.id);
  const next = arms.next(kind.id);
  const box = $('weaponInfo');
  box.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = describeWeapon(weapon, kit.tagName);
  const mastery = document.createElement('div');
  mastery.className = 'w-mastery';
  mastery.textContent = `${kind.name}: мастерство ${level} · опыт ${Math.floor(arms.xp(kind.id))}${next === null ? ' (предел)' : ` · до следующего ${Math.ceil(next)}`}`;
  mastery.title = 'Мастерство — одно на вид оружия. Бой с врагами учит больше, полигон меньше, воздух — нисколько; разные цели и приёмы — больше, чем одно и то же. Ржавчины нет.';
  box.append(head, mastery);
  // Руки (этап О3): обе заняты оружием без предмета мага — колдовать труднее.
  if (gear) {
    const hands = document.createElement('div');
    hands.className = 'w-hands' + (gear.busyHands ? ' busy' : '');
    hands.textContent = gear.busyHands
      ? `Руки заняты (${kind.name.toLowerCase()}): стабильность заклинаний −${Math.round(magic.book.stability.penalties.hands.busy * 100)}%`
      : weapon.focus
        ? 'Посох — предмет мага: колдовать легче'
        : 'Свободная рука: колдовать свободно';
    box.appendChild(hands);
  }
  kind.moves.forEach((m, i) => {
    const use = weapon.move(i, arms.bonus(kind.id));
    const row = document.createElement('div');
    row.className = 'w-move';
    row.textContent = `${keyLabel(warrior.keys.moves[i] ?? '?')} — ${m.name}: урон ${use.damage}, сил ${use.stamina}, ${use.time} с${use.ranged ? `, стрела ${use.reach} м` : use.arc >= 360 ? ', вокруг' : ''}${use.push ? `, отбрасывает ${use.push} м` : ''}${use.state ? `, ${kit.tagName(use.state)}` : ''}`;
    row.title = m.text;
    box.appendChild(row);
  });
}

/** Приём оружия номер slot (warrior.json → keys.moves): 0 — обычный удар. */
async function doStrike(slot = 0) {
  if (!weapon || casting || scene.busy) return;
  let use = weapon.move(slot, arms.bonus(weapon.kind));
  if (!use) return;
  const plain = use.damage;
  // Зачарование клинка (направление «На оружие»): метки и состояния вещества, удар сильнее.
  if (enchant && scene.enchantLeft > 0) use = enchantMove(use, enchant, kit.reactions);
  // Усиление воина (О4) включено: удар и эффекты оружия сильнее за ману; маны мало — удар обычный.
  const t0 = performance.now() / 1000;
  if (innerOn) {
    const strong = empowerMove(use, warrior.inner.strike, body.power, plain);
    if (caster.energy(t0) >= strong.mana) use = strong;
  }
  const blocked = scene.heroBlocked();
  if (blocked) {
    toast(blocked, 'Сейчас бить нельзя');
    return;
  }
  if (defense.blocking()) return;
  // Удар стоит выносливости (weapons.json → stamina).
  const tired = defense.spend(use.stamina, t0);
  if (!tired.ok) {
    toast('Нет сил', tired.why);
    return;
  }
  if (use.mana) caster.spend({ cost: use.mana }, t0);
  const report = await scene.playStrike(use);
  if (!report) return;
  pulse();
  // Мастерство вида: опыт за попадания (по воздуху — ноль), разные задачи — больше.
  const kind = weapon.kindDef;
  // Талант и стиль (К1–К2) ускоряют мастерство; часть опыта идёт в тело.
  const ab = armsBoost(kind.id);
  const rec = arms.record(kind.id, report.hits.map((h) => ({ target: h.target, what: h.what, move: use.move.id })), ab.boost);
  saveArms();
  if (rec.gained > 0 && ab.style) learned(ab.style, kit.growth.styles.points.strike, rec.gained * kit.growth.body.share);
  if (rec.levelUp) toast(`${kind.name}: мастерство ${rec.level}`, 'Приёмы сильнее, дешевле и быстрее', 'good');
  renderWeaponInfo();
  const world = [...new Set(report.hits.flatMap((h) => h.reactions))];
  if (world.length) toast('Удар: реакция', world.map(reactionName).join(', '), 'react');
  for (const h of report.hits) {
    log.push({
      t: new Date().toISOString(),
      chain: `⚔ ${weapon.id} · ${use.name}`,
      ok: true, clean: true, empty: false, cost: 0, power: h.damage,
      backfires: [], reactions: [], world: h.reactions, condition: '', target: h.surface, isNew: false,
    });
  }
  if (report.hits.length) {
    saveLog(log);
    renderLog();
  }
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
  document.querySelector('.hud-keys').textContent =
    'ЛКМ — удар · ПКМ / Enter — заклинание · Q E R T G — слоты · Tab — круг · Пробел — прыжок · WASD — идти · 1–8 — оружие · Shift — выйти';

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
    for (const [id, p] of giftPoints) {
      if (Math.hypot(p.x - scene.playerPos.x, p.z - scene.playerPos.z) < near) grimoire.visit(id);
    }
    const g = scene.groundInfo();
    const tags = g.tags.map(kit.tagName).join(', ');
    // Магия меняет место: «Лес · горит», «Вода · лёд» — и метки уже с учётом состояния.
    const state = g.state ? ` · <span class="state">${esc(g.state.name.toLowerCase())}</span>` : '';
    const html = `Под ногами: <b>${esc(g.surface.name)}</b>${state} — ${esc(tags)}` +
      (g.depth > 0.05 ? ` · <span class="wet">вброд ${g.depth.toFixed(1)} м</span>` : '');
    if (html !== lastInfo) info.innerHTML = lastInfo = html;
  });
}

// ---------- бой: здоровье, мана, смерть ----------
/** Полоски здоровья и маны и перезарядка форм — 10 раз в секунду, стили пишутся только при изменении. */
const vitalsShown = { hp: -1, en: -1, st: -1, armor: '', cds: '' };
function renderVitals() {
  if (!scene) return;
  const now = performance.now() / 1000;
  const hero = scene.combat?.hero;
  // Усиление воина (О4): мана тратится каждую секунду; кончилась или маг повержен — гаснет. Пока горит —
  // тело сильнее (defense.setBoost: скорость, выносливость, физический урон) и здоровье возвращается.
  const dt = innerTick ? Math.min(0.5, now - innerTick) : 0;
  innerTick = now;
  if (innerOn && hero && !hero.alive) setInner(false);
  const drain = innerDrain(warrior, innerOn, caster.energy(now), dt);
  if (drain.spend) caster.spend({ cost: drain.spend }, now);
  if (innerOn && !drain.on) setInner(false, drain.why);
  defense.setBoost(innerOn ? body.boost : null, now);
  if (innerOn && hero) hero.heal(body.boost.hp * dt);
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
  const st = Math.floor(defense.stamina(now));
  if (st !== vitalsShown.st) {
    vitalsShown.st = st;
    $('stBar').style.width = `${(defense.stamina(now) / defense.max) * 100}%`;
    $('stText').textContent = `${st} / ${defense.max}`;
  }
  // Мана воина (О4) держит тело, пока в запасе есть немного маны: выносливость растёт быстрее, физический урон меньше.
  const armor = `🛡 ${defense.armor.name}${defense.blocking() ? ' · блок' : ''}${innerOn ? ' · ✦ усиление' : ''}`;
  if (armor !== vitalsShown.armor) $('armorText').textContent = vitalsShown.armor = armor;
  const cds = caster
    .cooldowns(now)
    .map((c) => `${c.form} ${Math.ceil(c.left)} с`)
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
  } else if (ev.type === 'loot') {
    // Подобрал добычу (src/world/loot.ts): что и сколько теперь в сумке.
    toast('Подобрано', `${ev.name} ×${ev.taken} · в сумке ${ev.total}`, 'good');
  } else if (ev.type === 'lootFull') {
    toast('Сумка полна', `${ev.name}: больше не влезает`, 'react');
  } else if (ev.type === 'discover') {
    toast('Точка возрождения', ev.point.name, 'good');
  } else if (ev.type === 'windup' && ev.enemy.action?.kind === 'spell') {
    // Враг-маг колдует той же магией: заклинание видно — блоки можно подсмотреть (learning.json → peek)
    // и, когда они изучены, собрать самому.
    const chain = ev.enemy.action.spell.chain;
    grimoire.peek(ev.enemy.type.id, chain);
    if (!peeked.has(chain)) {
      peeked.add(chain);
      const el = toast(`${ev.enemy.type.name} колдует`, `${chain} — клик, чтобы собрать самому`, 'react');
      el.classList.add('clickable');
      el.onclick = () => grimoire.setChain(chain);
    }
  } else if (ev.type === 'heroHit' && ev.defense !== 'hit' && defenseXp(kit.growth, ev.defense) > 0) {
    // Защита встретила удар врага (рывок, блок, парирование) — тело учится (К2), очки стилю защиты (К1).
    const style = styleFor(kit.growth, { defense: true }).id;
    const xp = defenseXp(kit.growth, ev.defense) * learnBoost(growth, kit.growth, style, grimoire.stats().talent).mul;
    learned(style, kit.growth.styles.points.defense, xp);
  }
  if (ev.type === 'heroHit' && ev.amount > 0) {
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
  defense.reset();
  setInner(false);
  $('death').hidden = true;
  toast('Маг снова в строю', p.name, 'good');
}

// ---------- запуск ----------
async function main() {
  try {
    magic = await fetchMagic('./data');
    kit = magic.kit;
    warrior = await (await fetch('./data/warrior.json', { cache: 'no-store' })).json();
    const tags = await (await fetch('./data/tags.json', { cache: 'no-store' })).json();
    const states = await (await fetch('./data/combat.json', { cache: 'no-store' })).json();
    const problems = validateWarrior(warrior, new Set(Object.keys(states.states)), new Set(Object.keys(tags.names)), new Set(Object.keys(magic.book.world.props)));
    if (problems.length) throw new Error(`data/warrior.json:\n${problems.join('\n')}`);
    // Броня реагирует на магию по свойствам (О3): метки — из её props, как у веществ.
    defense = createDefense(warrior, { tagsOf: kit.propTags });
    try {
      items = JSON.parse(localStorage.getItem(ITEMS_KEY) ?? '[]');
      growth = JSON.parse(localStorage.getItem(GROWTH_KEY) ?? 'null');
    } catch {
      /* начать заново */
    }
    if (!Array.isArray(items)) items = [];
    if (!growth?.styles) growth = newGrowth();
    let savedArms = null;
    try {
      savedArms = JSON.parse(localStorage.getItem(ARMS_KEY) ?? 'null');
    } catch {
      /* начать заново */
    }
    arms = createArmsMastery(kit.armsMastery, savedArms);
    try {
      defense.setArmor(localStorage.getItem('openfw.sandbox.armor') ?? warrior.armor.default);
    } catch {
      /* без сохранения */
    }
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
        react: kit.react,
        reactionIds: kit.reactions.map((r) => r.id),
        // Враг-маг колдует той же магией: заклинание считает ядро, запас маны — мага 0 уровня.
        enemySpell: (chain) => {
          const e = kit.forEnemy(chain);
          return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
        },
        pool: () => createCaster(kit.pool()),
        defense,
        guard: () => weapon,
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
    onStrike: () => doStrike(0),
    onCast: () => doCast(),
    onCombat,
    tagLabel: kit.tagName,
    crosshair: document.querySelector('.crosshair'),
    world,
    defense,
    warrior,
    summonRules: magic.world.summon,
  });
  grimoire = createGrimoire($('grimoire'), magic, {
    onCast: doCast,
    toast,
    // В долине блоки открываются по ходу игры, на полигоне — все сразу (место для опытов).
    progress: !!world,
    names: magic.names,
  });
  caster = createCaster(kit.pool(grimoire.stats().level));
  refreshBody();
  setupPlace(place, world);

  // Заклинание из ссылки (#FLAME-ORB-THROW-CHOSEN) — в гримуар.
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) grimoire.setChain(fromHash);
  // Заклинание в HUD полного экрана (панель там скрыта): пишется только при изменении.
  let hudShown = '';
  setInterval(() => {
    const text = grimoire.chain ? `✦ ${grimoire.chain}` : 'Соберите заклинание в гримуаре';
    if (text !== hudShown) $('hudChain').textContent = hudShown = text;
  }, 500);

  $('exportBtn').onclick = exportCsv;
  $('clearLogBtn').onclick = () => {
    log = [];
    saveLog(log);
    renderLog();
  };
  $('resetSceneBtn').onclick = () => {
    scene.reset();
    caster.reset();
    defense.reset();
    setInner(false);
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
  setWeapon(kit.weapons.find((w) => w.id === savedWeapon) ?? kit.weapons[0]);
  // Выход из полного экрана браузером (Esc) — выходим и из режима.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setFullMode(false);
  });

  // Вид: обзор, от 3-го лица, от 1-го лица.
  const VIEWS = ['overview', 'third', 'first'];
  const HELP = {
    overview: 'Клик по манекену — цель · по земле — точка · WASD — идти · F Z H — приёмы · C — рывок · X — блок · B — броня · M — мана воина · 1–8 — оружие · V — вид · Shift — полный экран',
    third: 'WASD — идти · тянуть мышью — осмотреться · цель — по прицелу · F Z H — приёмы · C — рывок · X — блок · B — броня · M — мана воина · V — вид · Shift — полный экран',
    first: 'WASD — идти · тянуть мышью — осмотреться · цель — по прицелу · F Z H — приёмы · C — рывок · X — блок · B — броня · M — мана воина · V — вид · Shift — полный экран',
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
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === ' ' && scene.world) {
      // В долине пробел — прыжок, заклинание — Enter или ПКМ.
      e.preventDefault();
      if (!e.repeat) scene.jump();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      doCast();
    } else if (e.key === 'Escape') {
      if (fullMode) setFullMode(false);
    } else if (warrior.keys.moves.includes(e.code)) {
      // Приёмы вида оружия: F — обычный удар, дальше — по weapons.json → kinds → moves.
      if (!e.repeat) doStrike(warrior.keys.moves.indexOf(e.code));
    } else if (e.code === warrior.keys.dodge) {
      if (!e.repeat) {
        const why = scene.dodge();
        if (why) toast('Рывок', why);
      }
    } else if (e.code === warrior.keys.block) {
      if (!e.repeat) scene.setBlock(true);
    } else if (e.code === warrior.keys.armor && !e.repeat) {
      // Сменить броню по кругу (warrior.json → armor.list).
      const list = warrior.armor.list;
      const next = list[(list.findIndex((a) => a.id === defense.armor.id) + 1) % list.length];
      defense.setArmor(next.id, performance.now() / 1000);
      try {
        localStorage.setItem('openfw.sandbox.armor', next.id);
      } catch {
        /* без сохранения */
      }
      const armorTags = defense.armorTags();
      toast('Броня', `${next.name}: физический урон ×${next.physical}, скорость ×${next.move}, выносливость растёт ×${next.staminaRegen}${armorTags.length ? ` · ${armorTags.map(kit.tagName).join(', ')}` : ''}`);
    } else if (e.code === warrior.keys.inner && !e.repeat) {
      // Мана воина вкл/выкл (warrior.json → inner): выкл — хардкор, совсем без магии.
      // Усиление воина вкл/выкл (warrior.json → inner): пока горит — мана тратится каждую секунду.
      const b = body.boost;
      setInner(
        !innerOn,
        innerOn
          ? 'Погасло: мана больше не тратится'
          : `−${warrior.inner.drain} маны/с · скорость ×${num2(b.move)} · здоровье +${num2(b.hp)}/с · выносливость ×${num2(b.staminaRegen)} · удары сильнее`,
      );
    } else if (e.key === 'Shift' && !e.repeat) {
      toggleFullscreen();
    } else if (/^Digit[1-9]$/.test(e.code) && kit.weapons[Number(e.code.slice(5)) - 1]) {
      setWeapon(kit.weapons[Number(e.code.slice(5)) - 1]);
    } else if (e.code === 'KeyV') {
      const order = ['overview', 'third', 'first'];
      setView(order[(order.indexOf($('stage').dataset.view) + 1) % order.length]);
    }
  });

  // Блок держится, пока нажата клавиша.
  document.addEventListener('keyup', (e) => {
    if (e.code === warrior.keys.block) scene.setBlock(false);
  });
  addEventListener('blur', () => scene.setBlock(false));

  renderLog();
}

main();
