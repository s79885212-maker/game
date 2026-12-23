// Подгрузка подробных моделей в песочнице (web/model-stream.js): дыр между уровнями не бывает,
// а очередь грузит сначала ближнее и забывает то, от чего маг ушёл.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModelQueue, levelRanges } from '../web/model-stream.js';

const levels = (...ready: boolean[]) => ready.map((r, i) => ({ from: [0, 25, 60][i], ready: r }));

test('уровни: место незагруженного занимает более простой', () => {
  assert.deepEqual(levelRanges(levels(true, true, true)), [{ near: 0, until: 25 }, { near: 25, until: 60 }, { near: 60, until: Infinity }]);
  assert.deepEqual(levelRanges(levels(false, false, true)), [null, null, { near: 0, until: Infinity }]);
  assert.deepEqual(levelRanges(levels(false, true, true)), [null, { near: 0, until: 60 }, { near: 60, until: Infinity }]);
  assert.deepEqual(levelRanges(levels(true, false, true)), [{ near: 0, until: 25 }, null, { near: 25, until: Infinity }]);
});

test('уровни: дальнего нет — ближний виден до конца', () => {
  assert.deepEqual(levelRanges(levels(true, true, false)), [{ near: 0, until: 25 }, { near: 25, until: Infinity }, null]);
  assert.deepEqual(levelRanges(levels(false, false, false)), [null, null, null]);
});

test('очередь: не больше parallel сразу, ближние первыми, при равенстве — простой', async () => {
  type Level = { id: string; from: number; ready?: boolean; failed?: boolean };
  const order: string[] = [];
  const done = new Map<string, () => void>();
  const queue = createModelQueue(1, (l: Level) => {
    order.push(l.id);
    return new Promise<void>((ok) => done.set(l.id, () => ((l.ready = l.id !== 'broken'), ok())));
  });
  const level = (id: string, from: number): Level => ({ id, from });
  const [far, near0, near1, gone, broken] = [level('far', 0), level('near0', 0), level('near1', 25), level('gone', 0), level('broken', 0)];
  const finish = async (id: string) => {
    done.get(id)!();
    await new Promise((ok) => setImmediate(ok));
  };
  queue.begin();
  for (const [l, d] of [[far, 50], [near0, 10], [near1, 10], [gone, 5]] as [Level, number][]) queue.want(l, d);
  queue.pump();
  assert.deepEqual(order, ['gone']);
  // Маг перенёсся: gone уже грузится — доедет, остальные запрашиваются заново, far больше не нужен.
  queue.begin();
  for (const [l, d] of [[near0, 10], [near1, 10], [near0, 90], [broken, 40], [gone, 5]] as [Level, number][]) queue.want(l, d);
  queue.pump();
  assert.equal(queue.left(), 4);
  await finish('gone');
  await finish('near1');
  await finish('near0');
  await finish('broken');
  assert.deepEqual(order, ['gone', 'near1', 'near0', 'broken']);
  // Загруженное и сломанное второй раз не грузится.
  queue.begin();
  for (const l of [near0, broken]) queue.want(l, 1);
  queue.pump();
  assert.equal(queue.left(), 0);
  assert.equal(broken.failed, true);
});
