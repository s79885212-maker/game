import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cast, enchantFromCast, strike, findReactions, formatChain, loadRuneBook, parseChain, resolveCondition, runeCost } from '../src/magic/index.ts';

const book = loadRuneBook();

test('данные: 5 энергий, 10 объектов, 8 форм, 15 действий, 7 целей', () => {
  assert.equal(book.energies.length, 5);
  assert.equal(book.objects.length, 10);
  assert.equal(book.forms.length, 8);
  assert.equal(book.actions.length, 15);
  assert.equal(book.targets.length, 7);
  assert.equal(book.weapons.length, 5);
  assert.equal(book.amplifiers.length, 6);
  assert.equal(book.conditions.length, 6);
});

test('новые слоты не сдвигают номера старых рун', () => {
  assert.equal(book.byId.get('FIRE')!.code, 0);
  assert.equal(book.byId.get('POINT')!.code, 42);
  // Цели, добавленные позже, получают коды после условий.
  assert.equal(book.byId.get('FORWARD')!.code, 55);
});

test('усилитель стоит между формой и действием', () => {
  assert.equal(parseChain('FIRE-BOLT-AMPLIFY-BURN-ENEMY', book).ok, true);
  assert.ok(parseChain('FIRE-BURN-AMPLIFY-ENEMY', book).diagnostics.some((d) => d.code === 'bad_order'));
  assert.ok(parseChain('FIRE-AMPLIFY-AMPLIFY-AMPLIFY-BURN-ENEMY', book).diagnostics.some((d) => d.code === 'too_many_amplifiers'));
});

test('условие стоит перед целью, не больше одного', () => {
  assert.equal(parseChain('STORM-SHOCK-IF_WET-ENEMY', book).ok, true);
  assert.ok(parseChain('STORM-SHOCK-ENEMY-IF_WET', book).diagnostics.some((d) => d.code === 'bad_order'));
  assert.ok(parseChain('STORM-SHOCK-IF_WET-IF_METAL-ENEMY', book).diagnostics.some((d) => d.code === 'duplicate_slot'));
});

test('усиление умножает силу и цену', () => {
  const base = cast('FIRE-BURN-ENEMY', book);
  const amp = cast('FIRE-AMPLIFY-BURN-ENEMY', book);
  assert.equal(amp.powerPerTarget, Math.round(base.powerPerTarget * 1.5 * 10) / 10);
  assert.ok(amp.cost > base.cost);
});

test('расширение добавляет цели', () => {
  assert.equal(cast('FIRE-WIDEN-BURN-ENEMY', book).targets, cast('FIRE-BURN-ENEMY', book).targets + 2);
});

test('быстрый каст и концентрация меняют время каста', () => {
  const base = cast('FIRE-BURN-ENEMY', book).castTime;
  assert.ok(cast('FIRE-QUICKEN-BURN-ENEMY', book).castTime < base);
  const conc = cast('FIRE-CONCENTRATE-BURN-ENEMY', book);
  assert.ok(conc.castTime > base);
  assert.ok(conc.cost < cast('FIRE-BURN-ENEMY', book).cost + 2);
});

test('перегрузка: сила ×2, но всегда побочка', () => {
  const r = cast('FIRE-OVERCHARGE-BURN-ENEMY', book);
  assert.ok(r.backfires.some((b) => b.id === 'overload'));
  assert.equal(r.clean, false);
});

test('стабилизация смягчает паровой хлопок', () => {
  const raw = cast('FROST-BURN-ENEMY', book);
  const stable = cast('FROST-STABILIZE-BURN-ENEMY', book);
  assert.ok(stable.powerPerTarget > raw.powerPerTarget);
  assert.ok(stable.backfires.some((b) => b.id === 'steam_burst'));
});

test('условие проверяется по цели в мире', () => {
  const r = cast('STORM-SHOCK-IF_WET-ENEMY', book);
  assert.equal(resolveCondition(r.condition, { tags: ['wet', 'liquid'] }).mul, 1.6);
  assert.equal(resolveCondition(r.condition, { tags: ['dry'] }).mul, 0.5);
  assert.equal(r.totalPower, Math.round(r.powerPerTarget * 1.6 * 10) / 10);
});

test('условие «если горит» срабатывает от метки, которую даёт реакция', () => {
  const ignite = cast('FIRE-WOOD-BURN-ENEMY', book);
  assert.ok(ignite.tags.includes('burning'));
  const r = cast('FIRE-BURN-IF_BURNING-ENEMY', book);
  assert.equal(resolveCondition(r.condition, { tags: ignite.tags }).met, true);
});

test('добивание и отсрочка', () => {
  const fin = cast('FIRE-BURN-FINISHER-ENEMY', book).condition;
  assert.equal(resolveCondition(fin, { tags: [], hpRatio: 0.2 }).mul, 2);
  assert.equal(resolveCondition(fin, { tags: [], hpRatio: 0.9 }).mul, 0.7);
  const delay = resolveCondition(cast('FIRE-BURN-DELAY-ENEMY', book).condition, { tags: [] });
  assert.equal(delay.met, true);
  assert.equal(delay.delay, 1.5);
});

test('без условия — множитель 1', () => {
  assert.equal(resolveCondition(null, { tags: [] }).mul, 1);
});

test('разбор: цепочка превращается в номера рун', () => {
  const p = parseChain('fire wood bolt burn enemy', book);
  assert.equal(p.ok, true);
  assert.deepEqual(
    p.codes,
    ['FIRE', 'WOOD', 'BOLT', 'BURN', 'ENEMY'].map((id) => book.byId.get(id)!.code),
  );
});

test('разбор: ошибки порядка и пропуски распознаются', () => {
  const p = parseChain('BOLT-FIRE-BURN', book);
  assert.equal(p.ok, false);
  const codes = p.diagnostics.map((d) => d.code);
  assert.ok(codes.includes('bad_order'));
  assert.ok(codes.includes('missing_target'));
});

test('разбор: лимит действий', () => {
  const p = parseChain('FIRE-BURN-BURN-BURN-BURN-ENEMY', book);
  assert.ok(p.diagnostics.some((d) => d.code === 'too_many_actions'));
});

test('битая цепочка даёт побочный эффект, а не исключение', () => {
  const r = cast('XYZ-FIRE', book);
  assert.equal(r.clean, false);
  assert.equal(r.backfires[0].id, 'rune_scatter');
});

test('фаербол по дереву поджигает', () => {
  const r = cast('FIRE-WOOD-BOLT-BURN-ENEMY', book);
  assert.equal(r.clean, true);
  assert.ok(r.reactions.some((x) => x.id === 'ignite'));
  assert.ok(r.tags.includes('burning'));
});

test('холод + поджог = паровой хлопок', () => {
  const r = cast('FROST-BURN-ENEMY', book);
  assert.deepEqual(r.backfires.map((b) => b.id), ['steam_burst']);
  assert.ok(r.totalPower < cast('FIRE-BURN-ENEMY', book).totalPower);
});

test('лечение врага и вред себе — понятные побочки', () => {
  assert.equal(cast('LIFE-HEAL-ENEMY', book).backfires[0].id, 'enemy_buffed');
  assert.equal(cast('FIRE-BURN-SELF', book).backfires[0].id, 'self_harm');
});

test('обмен местами с собой — пустой результат', () => {
  assert.equal(cast('VOID-SWAP-SELF', book).empty, true);
});

test('эхо без предыдущего действия — побочка', () => {
  assert.equal(cast('STORM-ECHO-ENEMY', book).backfires[0].id, 'empty_echo');
});

test('мастерство снижает цену, но не до нуля', () => {
  const fire = book.byId.get('FIRE')!;
  assert.equal(runeCost(fire, book), 10);
  assert.ok(runeCost(fire, book, { FIRE: 1 }) > 0);
  assert.ok(runeCost(fire, book, { FIRE: 1 }) < 10);
  assert.ok(runeCost(fire, book, { FIRE: 99 }) === runeCost(fire, book, { FIRE: 1 }));
});

test('повтор действия дорожает', () => {
  const one = cast('FIRE-BURN-ENEMY', book).cost;
  const two = cast('FIRE-BURN-BURN-ENEMY', book).cost;
  assert.ok(two - one > book.byId.get('BURN')!.cost);
});

test('перерасход энергии — истощение', () => {
  const r = cast('VOID-CRYSTAL-AURA-SWAP-SWAP-SHATTER-AREA', book);
  assert.ok(r.backfires.some((b) => b.id === 'exhaustion'));
});

test('реакции на поверхностях мира: огонь по траве', () => {
  const ids = findReactions(['hot'], ['flammable', 'organic'], book).map((r) => r.id);
  assert.deepEqual(ids, ['ignite']);
});

test('визуал собирается из блоков', () => {
  const v = cast('STORM-WATER-RING-SHOCK-AREA', book).visual!;
  assert.equal(v.color, book.energies.find((e) => e.id === 'STORM')!.color);
  assert.equal(v.geometry, 'ring');
  assert.deepEqual(v.motion, ['zigzag']);
  assert.ok(v.reactionFx.includes('arc-field'));
});

// ---------- шкала усилителей ----------

test('уровень усилителя пишется через двоеточие, без уровня = +1', () => {
  const p = parseChain('FIRE-AMPLIFY:-2-WIDEN-BURN-ENEMY', book);
  assert.equal(p.ok, true);
  assert.deepEqual(p.levels, [undefined, -2, 1, undefined, undefined]);
  assert.equal(formatChain(p.runes, p.levels), 'FIRE-AMPLIFY:-2-WIDEN-BURN-ENEMY');
});

test('уровень вне шкалы, ноль и уровень у не-усилителя — ошибки с подсказкой', () => {
  for (const chain of ['FIRE-AMPLIFY:4-BURN-ENEMY', 'FIRE-AMPLIFY:0-BURN-ENEMY', 'FIRE:2-BURN-ENEMY']) {
    const d = parseChain(chain, book).diagnostics.find((x) => x.code === 'bad_level');
    assert.ok(d, chain);
    assert.ok(d.fix);
  }
});

test('усиление +2 сильнее и дороже +1', () => {
  const one = cast('FIRE-AMPLIFY-BURN-ENEMY', book);
  const two = cast('FIRE-AMPLIFY:2-BURN-ENEMY', book);
  assert.ok(two.powerPerTarget > one.powerPerTarget);
  assert.ok(two.cost > one.cost);
});

test('ослабление снижает затраты всего заклинания и силу', () => {
  const base = cast('FIRE-BURN-ENEMY', book);
  const weak = cast('FIRE-AMPLIFY:-2-BURN-ENEMY', book);
  assert.ok(weak.cost < base.cost);
  assert.ok(weak.powerPerTarget < base.powerPerTarget);
  assert.equal(weak.amplifiers[0].name, 'Приглушение');
});

test('ослабление «Расширения» сужает: меньше целей, но сильнее', () => {
  const base = cast('STORM-RING-SHOCK-ENEMY', book);
  const narrow = cast('STORM-RING-WIDEN:-1-SHOCK-ENEMY', book);
  assert.equal(narrow.targets, base.targets - 2);
  assert.ok(narrow.powerPerTarget > base.powerPerTarget);
});

test('недогрузка не обжигает руку', () => {
  assert.ok(cast('FIRE-OVERCHARGE-BURN-ENEMY', book).backfires.some((b) => b.id === 'overload'));
  assert.equal(cast('FIRE-OVERCHARGE:-1-BURN-ENEMY', book).backfires.length, 0);
});

test('дестабилизация делает побочки больнее', () => {
  const raw = cast('FROST-BURN-ENEMY', book);
  const worse = cast('FROST-STABILIZE:-1-BURN-ENEMY', book);
  assert.ok(worse.powerPerTarget < raw.powerPerTarget);
});

// ---------- что мешает заклинанию ----------

test('конфликт стихий объясняет виновников и предлагает замену', () => {
  const i = cast('FROST-BURN-ENEMY', book).issues[0];
  assert.equal(i.level, 'backfire');
  assert.deepEqual(i.runes, ['FROST', 'BURN']);
  assert.match(i.text, /холод/);
  assert.match(i.fix!, /Огонь/);
});

test('ошибки разбора превращаются в объяснения с исправлением', () => {
  const r = cast('BOLT-FIRE-BURN', book);
  assert.ok(r.issues.length >= 2);
  assert.ok(r.issues.every((i) => i.level === 'error' && i.fix));
  assert.deepEqual(r.issues.find((i) => i.runes.length)!.runes, ['FIRE', 'BOLT']);
});

test('истощение называет дорогие руны и сколько не хватает', () => {
  const i = cast('VOID-CRYSTAL-AURA-SWAP-SWAP-SHATTER-AREA', book).issues.find((x) => x.backfire === 'exhaustion')!;
  assert.match(i.text, /не хватает/);
  assert.ok(i.runes.length > 0);
});

test('действие без сродства — подсказка, а не побочка', () => {
  const r = cast('STORM-BURN-ENEMY', book);
  assert.equal(r.clean, true);
  assert.equal(r.issues[0].level, 'weak');
});

test('чистое заклинание без условия — без проблем', () => {
  assert.deepEqual(cast('FIRE-WOOD-BOLT-BURN-ENEMY', book).issues, []);
});

test('условие объясняет, почему не сработало', () => {
  const r = cast('STORM-SHOCK-IF_WET-ENEMY', book);
  const out = resolveCondition(r.condition, { tags: ['flammable'] }, book);
  assert.equal(out.met, false);
  assert.match(out.reason, /нет: влага/);
});

test('автонаводка «Враг» дороже, чем «Вперёд»', () => {
  const auto = cast('FIRE-BURN-ENEMY', book);
  const fwd = cast('FIRE-BURN-FORWARD', book);
  assert.equal(auto.powerPerTarget, fwd.powerPerTarget);
  assert.ok(auto.cost > fwd.cost * 1.3, `${auto.cost} vs ${fwd.cost}`);
});

test('«Вперёд» и «На оружие» стоят в слоте цели', () => {
  assert.ok(parseChain('FIRE-BOLT-BURN-FORWARD', book).ok);
  assert.ok(parseChain('FIRE-BURN-WEAPON', book).ok);
  assert.ok(parseChain('FIRE-WEAPON-BURN', book).diagnostics.some((d) => d.code === 'bad_order'));
});

test('зачарование оружия: заклинание переходит в удары', () => {
  const sword = book.weapons.find((w) => w.id === 'SWORD')!;
  const r = cast('FIRE-BURN-WEAPON', book);
  assert.ok(r.issues.some((i) => i.level === 'tip' && /ляжет на оружие/.test(i.text)));
  const enchant = enchantFromCast(r, sword, book)!;
  assert.equal(enchant.charges, book.enchantRules.charges);
  assert.ok(enchant.powerPerHit > 0);
  const plain = strike(sword, null, ['flammable', 'organic'], book);
  const fiery = strike(sword, enchant, ['flammable', 'organic'], book);
  assert.ok(fiery.damage > plain.damage);
  assert.ok(fiery.tags.includes('hot'));
  assert.ok(fiery.adds.includes('burning'), 'огненный удар поджигает траву');
});

test('у клинка свой эффект: пламенный клинок поджигает без заклинания', () => {
  const blade = book.weapons.find((w) => w.id === 'FLAME_BLADE')!;
  assert.ok(strike(blade, null, ['flammable'], book).adds.includes('burning'));
});

test('клинок и зачарование реагируют между собой', () => {
  const storm = book.weapons.find((w) => w.id === 'STORM_BLADE')!;
  const molten = enchantFromCast(cast('FIRE-BURN-WEAPON', book), storm, book)!;
  assert.ok(molten.reactions.some((r) => r.id === 'molten'), 'проводящий клинок + жар');
  const flame = book.weapons.find((w) => w.id === 'FLAME_BLADE')!;
  const frost = cast('FROST-FREEZE-WEAPON', book);
  const clash = enchantFromCast(frost, flame, book)!;
  assert.equal(clash.conflict?.id, 'steam_burst', 'жар клинка + холод заклинания');
  assert.ok(clash.powerPerHit < enchantFromCast(frost, book.weapons[0], book)!.powerPerHit);
});

test('сорвавшееся заклинание не зачаровывает оружие', () => {
  assert.equal(enchantFromCast(cast('FIRE-WEAPON', book), book.weapons[0], book), null);
});
