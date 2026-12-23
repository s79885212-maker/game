// Отбор объектов песочницы по квадратам карты (web/prop-grid.js): квадрат нельзя отбросить, если внутри есть видимое.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPropGrid } from '../web/prop-grid.js';
import { hash } from '../src/world/noise.ts';

type Ball = { x: number; y: number; z: number; r: number };
const rnd = (i: number, k: number) => hash(i, k, 77);
/** Объекты вразброс; шар смещён от точки, как у модели, которая стоит не серединой над точкой. */
const scatter = (n: number, seed: number) => {
  const points = Array.from({ length: n }, (_, i) => ({ x: rnd(i, seed) * 900 - 450, y: rnd(i, seed + 1) * 80, z: rnd(i, seed + 2) * 900 - 450 }));
  const balls: Ball[] = points.map((p, i) => ({ x: p.x + rnd(i, seed + 3) * 6 - 3, y: p.y + 2, z: p.z + rnd(i, seed + 4) * 6 - 3, r: 0.2 + rnd(i, seed + 5) * 30 }));
  return { points, balls };
};
const dist = (a: Ball | { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('квадраты: каждый объект — ровно в одном квадрате, слои не смешиваются', () => {
  const grid = createPropGrid(64);
  const [a, b] = [scatter(500, 1), scatter(300, 20)];
  grid.add('a', a.balls, a.points);
  grid.add('b', b.balls, b.points);
  for (const [owner, n] of [['a', 500], ['b', 300]] as const) {
    const items = grid.cells.flatMap((c) => c.entries.filter((e) => e.owner === owner).flatMap((e) => [...e.items]));
    assert.deepEqual(items.sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i));
  }
});

test('квадраты: шар и точка каждого объекта целиком внутри сферы квадрата', () => {
  const grid = createPropGrid(64);
  const layers = new Map([['a', scatter(500, 1)], ['b', scatter(300, 20)]]);
  // Второй слой добавлен позже (догрузилась подробная модель) — сфера растёт и под него.
  for (const [owner, s] of layers) grid.add(owner, s.balls, s.points);
  for (const c of grid.cells) {
    for (const { owner, items } of c.entries) {
      const { balls, points } = layers.get(owner)!;
      for (const i of items) {
        assert.ok(dist(c, balls[i]) + balls[i].r <= c.r + 1e-6, `${owner} ${i}: шар торчит из квадрата`);
        assert.ok(dist(c, points[i]) <= c.r + 1e-6, `${owner} ${i}: точка вне сферы`);
      }
    }
  }
});
