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

/** Синтетическая земля 40×40 м: высота по x из функции h(x). */
function ground(h: (x: number) => number): Terrain {
  const res = 41;
  const heights = new Float32Array(res * res);
  for (let i = 0; i < res * res; i++) heights[i] = h(i % res);
  return { size: 40, res, cell: 1, heights, water: new Float32Array(res * res).fill(NaN), surface: new Uint8Array(res * res) };
}
const open = { size: 40, border: { width: 0 }, surfaces: [{ id: 'x', name: 'x', tags: [], color: '#000' }] } as unknown as Area;

// Вопрос 3 решён 10 дек 2026: герой прыгает и лазает по отмеченным местам.
test('прыжок: уступ до jump.height с ровным верхом — в прыжке можно, пешком нет; выше или на крутой склон — нельзя', () => {
  const ledge = (top: number) => makeWalker(open, ground((x) => (x >= 20 ? top : 0)), params);
  const low = params.jump.height * 0.8;
  assert.equal(ledge(low).canStep(19, 10, 20, 10, true, false), false, 'пешком на уступ');
  assert.equal(ledge(low).canStep(19, 10, 20, 10, true, true), true, 'прыжком на уступ');
  assert.equal(ledge(low).canStep(19, 10, 20, 10, false, true), false, 'враг не прыгает');
  assert.equal(ledge(params.jump.height * 1.5).canStep(19, 10, 20, 10, true, true), false, 'уступ выше прыжка');
  // Ровный склон 45°: подъём за шаг меньше прыжка, но приземлиться некуда — прыжками не взобраться.
  const slope = makeWalker(open, ground((x) => x), params);
  assert.equal(slope.canStep(20, 20, 21, 20, true, true), false, 'склон 45° прыжками');
});

test('лазание: где есть метка climb.tag (лоза, груда камней), герой лезет по любой крутизне; враг — нет', () => {
  const wall = ground((x) => (x >= 20 ? 30 : 0));
  const vines = { holdsAt: () => false, kindOf: () => undefined, hasTag: (x: number, _z: number, tag: string) => tag === params.climb.tag && x >= 18 && x <= 22 };
  const w = makeWalker(open, wall, params, [], undefined, vines);
  assert.equal(w.canStep(19.5, 10, 20.5, 10, true), true, 'герой по лозе');
  assert.equal(w.canStep(19.5, 10, 20.5, 10, false), false, 'враг по лозе');
  assert.equal(w.canStep(19.5, 30, 20.5, 30, true), true, 'лоза по всей стене');
  const bare = makeWalker(open, wall, params);
  assert.equal(bare.canStep(19.5, 10, 20.5, 10, true, true), false, 'без лозы стену не взять и прыжком');
});

// Вопрос 5 решён 10 дек 2026: река уходит на юг через горы, но выйти по ней нельзя — она глубже брода,
// а полоса гор по краю непроходима. Прыжок этого не меняет.
test('край области: по реке на юг не уйти, даже прыжком', () => {
  const g = report.grid;
  const w = g.walker;
  const river = area.rivers.find((r) => r.id === 'river_south')!;
  const exit = river.points[river.points.length - 1];
  assert.ok(river.depth > params.wadeDepth + params.jump.height, 'река на выходе глубже брода и прыжка');
  // Шаг через край: ни пешком, ни в прыжке.
  for (let x = exit[0] - river.width; x <= exit[0] + river.width; x += 1) {
    assert.equal(w.canStep(x, w.max - 0.2, x, w.max + 0.8, true, true), false, `шаг за край у реки x=${x}`);
  }
  // Ни одна клетка, куда герой доходит (с прыжками и лазанием), не лежит за краем.
  const r = reach(g, [...cellsNear(g, area.points.find((p) => p.id === 'start')!.pos, 1.5)]);
  for (let i = 0; i < r.dist.length; i++) {
    if (r.dist[i] === Infinity) continue;
    const x = ((i % g.n) + 0.5) * g.step;
    const z = (Math.floor(i / g.n) + 0.5) * g.step;
    assert.ok(x >= w.min && x <= w.max && z >= w.min && z <= w.max, `дошёл за край: [${x}, ${z}]`);
  }
  // В русло у края не зайти: глубже брода.
  assert.equal(w.canStand(exit[0], w.max - 1), false, 'стоять в реке у края');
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
