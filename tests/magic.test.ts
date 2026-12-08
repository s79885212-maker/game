import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cast, findReactions, loadRuneBook, parseChain, resolveCondition, runeCost } from '../src/magic/index.ts';

const book = loadRuneBook();

test('данные: 5 энергий, 10 объектов, 8 форм, 15 действий, 5 целей', () => {
  assert.equal(book.energies.length, 5);
  assert.equal(book.objects.length, 10);
  assert.equal(book.forms.length, 8);
  assert.equal(book.actions.length, 15);
  assert.equal(book.targets.length, 5);
  assert.equal(book.amplifiers.length, 6);
  assert.equal(book.conditions.length, 6);
});

test('новые слоты не сдвигают номера старых рун', () => {
  assert.equal(book.byId.get('FIRE')!.code, 0);
  assert.equal(book.byId.get('POINT')!.code, 42);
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
  assert.deepEqual(resolveCondition(r.condition, { tags: ['wet', 'liquid'] }), { met: true, mul: 1.6, delay: 0 });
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
  assert.deepEqual(resolveCondition(null, { tags: [] }), { met: true, mul: 1, delay: 0 });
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
