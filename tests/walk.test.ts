import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Area } from '../src/world/area.ts';
import { pathLength } from '../src/world/area.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { cellsNear, makeWalker, reach } from '../src/world/walk.ts';
import { checkRoutes } from '../src/world/routes.ts';
import { loadArea, loadProps, loadTerrainParams } from '../src/world/load.ts';

const area = loadArea();
const params = loadTerrainParams();
const props = loadProps();
const t = generateTerrain(area, params);
const report = checkRoutes(area, t, params, placeProps(area, t, props), props);

test('ходьба: склон круче walkableSlope не взять ни в лоб, ни зигзагом; вниз и поперёк — можно', () => {
  // Ровный склон 45° вдоль x: высота = x.
  const res = 41;
  const heights = new Float32Array(res * res);
  for (let i = 0; i < res * res; i++) heights[i] = i % res;
  const slope: Terrain = { size: 40, res, cell: 1, heights, water: new Float32Array(res * res).fill(NaN), surface: new Uint8Array(res * res) };
  const flat = { size: 40, border: { width: 0 } } as Area;
  const w = makeWalker(flat, slope, params);
  assert.equal(w.canStep(20, 20, 21, 20), false, 'в лоб вверх');
  assert.equal(w.canStep(20, 20, 20.3, 21), false, 'зигзагом вверх');
  assert.equal(w.canStep(20, 20, 19, 20), true, 'вниз');
  assert.equal(w.canStep(20, 20, 20, 21), true, 'поперёк склона, не набирая высоту');
});

test('ходьба: от старта можно дойти до всех точек (на обрыве и в воде — до края)', () => {
  const lost = report.points.filter((p) => p.length === Infinity).map((p) => p.point.id);
  assert.deepEqual(lost, []);
});

test('ходьба: нет ловушек — откуда бы герой ни спустился, к старту можно вернуться', () => {
  const area = report.traps.reduce((s, p) => s + p.area, 0);
  const where = report.traps.slice(0, 5).map((p) => `[${p.center.map(Math.round)}] ${Math.round(p.area)} м²`).join(', ');
  assert.ok(area <= params.walkCheck.maxTrapArea, `ловушек ${Math.round(area)} м²: ${where}`);
});

test('ходьба: каждый квест проходится пешком от шага к шагу', () => {
  for (const q of report.quests) {
    for (const leg of q.legs) assert.ok(leg.length < Infinity, `${q.quest}: ${leg.from} → ${leg.to} не дойти`);
  }
});

test('ходьба: сгоревший мост держит путь — обход вброд хотя бы вдвое длиннее', () => {
  const bridge = report.bypasses.find((b) => b.puzzle === 'p1_bridge');
  assert.ok(bridge, 'мост стоит на тропе to_bridge');
  assert.ok(bridge.walkLength >= bridge.roadLength * 2, `обход ${Math.round(bridge.walkLength)} м при тропе ${Math.round(bridge.roadLength)} м`);
});

// Вопрос 8 решён 9 дек 2026: обрыв продлён, под плато — терраса с обрывом на восток (west_terrace).
test('ходьба: без магии на плато — только долгим серпантином', () => {
  const g = report.grid;
  const serpentine = area.roads.find((r) => r.id === 'serpentine')!;
  const r = reach(g, [...cellsNear(g, [170, 124], 3)], { goals: cellsNear(g, area.points.find((p) => p.id === 'ruins_gate')!.pos, 3) });
  const walk = r.dist[r.reached];
  assert.ok(walk >= pathLength(serpentine.points) * 0.8, `от подножия у p2 до ворот руин ${Math.round(walk)} м пешком`);
});

// Вопрос 7 решён 9 дек 2026: лагерь обнесён колючей изгородью, заросли закрывают единственный проход.
test('ходьба: колючие заросли держат тропу к лагерю — обхода нет', () => {
  const thicket = report.bypasses.find((b) => b.puzzle === 'p3_thicket')!;
  assert.equal(thicket.walkLength, Infinity, `обход ${Math.round(thicket.walkLength)} м при тропе ${Math.round(thicket.roadLength)} м`);
});

test('ходьба: за решённой головоломкой можно дойти — разбойники в лагере досягаемы', () => {
  const bandits = report.points.find((p) => p.point.id === 'bandits')!;
  assert.ok(bandits.length < Infinity);
});
