// Долгая работа порциями по кадрам (web/frame-slices.js): укладывается во время кадра и доходит до конца.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameSlices } from '../web/frame-slices.js';

/** Часы, которые идут, только когда работа работает: порция — 1 мс. */
function setup(budget: number) {
  let now = 0;
  const log: string[] = [];
  const job = function* (name: string, steps: number) {
    for (let i = 0; i < steps; i++) {
      now++;
      log.push(name + i);
      yield;
    }
    log.push(name + ' готово');
  };
  return { slices: createFrameSlices(budget, () => now), job, log, time: () => now };
}

test('порции: за кадр — не больше отведённого времени, работы по очереди', () => {
  const { slices, job, log, time } = setup(3);
  slices.add(job('a', 4));
  slices.add(job('b', 2));
  slices.run();
  assert.equal(time(), 3);
  assert.deepEqual(log, ['a0', 'a1', 'a2']);
  slices.run();
  slices.run();
  assert.deepEqual(log, ['a0', 'a1', 'a2', 'a3', 'a готово', 'b0', 'b1', 'b готово']);
  assert.equal(slices.left(), 0);
  slices.run(); // нечего делать — ничего и не происходит
});

test('порции: одна порция длиннее кадра — всё равно идём вперёд', () => {
  const { slices, job } = setup(0);
  slices.add(job('a', 3));
  for (let i = 0; i < 4; i++) slices.run();
  assert.equal(slices.left(), 0);
});

test('порции: finish доделывает сразу и убирает из очереди', () => {
  const { slices, job, log } = setup(1);
  const [a, b] = [job('a', 5), job('b', 1)];
  slices.add(a);
  slices.add(b);
  slices.run();
  slices.finish(a);
  assert.equal(log.at(-1), 'a готово');
  assert.equal(slices.left(), 1);
  slices.finish(job('c', 2)); // можно и то, чего в очереди не было
  assert.equal(slices.left(), 1);
});
