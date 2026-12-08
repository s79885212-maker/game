import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cast, findReactions, loadRuneBook, parseChain, runeCost } from '../src/magic/index.ts';

const book = loadRuneBook();

test('данные: 5 энергий, 10 объектов, 8 форм, 15 действий, 5 целей', () => {
  assert.equal(book.energies.length, 5);
  assert.equal(book.objects.length, 10);
  assert.equal(book.forms.length, 8);
  assert.equal(book.actions.length, 15);
  assert.equal(book.targets.length, 5);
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
