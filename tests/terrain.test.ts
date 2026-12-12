import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTerrain, heightAt, maxPathSlope, slopeAt, surfaceAt, tagsAt, waterAt } from '../src/world/terrain.ts';
import { loadArea, loadTerrainParams } from '../src/world/load.ts';

const area = loadArea();
const params = loadTerrainParams();
const t = generateTerrain(area, params);
const surfaceId = (x: number, z: number) => area.surfaces[surfaceAt(t, x, z)].id;
const point = (id: string) => area.points.find((p) => p.id === id)!.pos;

test('рельеф: одинаковый seed — одинаковая карта, другой seed — другая', () => {
  const small = { ...params, resolution: 65 };
  const a = generateTerrain(area, small);
  const b = generateTerrain(area, small);
  const c = generateTerrain(area, { ...small, seed: small.seed + 1 });
  assert.deepEqual(a.heights, b.heights);
  assert.notDeepEqual(a.heights, c.heights);
});

test('рельеф: высоты в пределах шкалы 16-bit карты', () => {
  for (const h of t.heights) assert.ok(h >= 0 && h <= params.maxHeight, `высота ${h}`);
});

test('рельеф: до всех точек можно дойти пешком и они не под водой (кроме on: cliff/water)', () => {
  for (const p of area.points) {
    if (p.on) continue;
    const [x, z] = p.pos;
    assert.equal(waterAt(t, x, z), null, `${p.id} под водой`);
    const s = slopeAt(t, x, z);
    assert.ok(s <= params.walkableSlope, `${p.id}: склон ${s.toFixed(1)}°`);
  }
});

test('рельеф: по всем тропам и серпантину можно пройти пешком', () => {
  for (const road of area.roads) {
    const worst = maxPathSlope(t, road.points, params.slopeProbe);
    assert.ok(worst.slope <= params.walkableSlope, `${road.id}: ${worst.slope.toFixed(1)}° в точке [${worst.at.map(Math.round)}]`);
  }
});

test('рельеф: серпантин действительно поднимается на плато', () => {
  const serp = area.roads.find((r) => r.id === 'serpentine')!;
  const top = heightAt(t, ...serp.points.at(-1)!);
  const ruins = area.zones.find((z) => z.id === 'ruins')!.height![0];
  assert.ok(Math.abs(top - ruins) < 1.5, `конец серпантина на ${top.toFixed(1)} м, руины на ${ruins} м`);
});

test('рельеф: под руинами отвесный обрыв, без магии или серпантина не подняться', () => {
  const [x, z] = point('p2_ledge');
  const drop = heightAt(t, x, z - 10) - heightAt(t, x, z + 8);
  assert.ok(drop >= 20, `перепад ${drop.toFixed(1)} м`);
  assert.ok(slopeAt(t, x, z - 2) > params.walkableSlope, 'стена должна быть круче, чем можно пройти');
});

test('рельеф: деревня и площадки для боя ровные', () => {
  for (const id of ['village', 'wolf_meadow', 'bandit_camp']) {
    const zone = area.zones.find((z) => z.id === id)!;
    const [cx, cz] = zone.circle!.center;
    const r = zone.circle!.radius - params.blend.flat! - 2;
    for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const h = heightAt(t, cx + dx, cz + dz);
      assert.ok(Math.abs(h - zone.height![0]) < 0.5, `${id}: ${h.toFixed(2)} м вместо ${zone.height![0]}`);
    }
  }
});

test('рельеф: вода в реке, заводи и ручье на плато; на старте сухо', () => {
  assert.equal(waterAt(t, 886, 272), area.waterLevel);
  assert.equal(waterAt(t, 904, 218), area.waterLevel);
  assert.equal(waterAt(t, 940, 120), area.rivers.find((r) => r.id === 'upper_river')!.waterLevel);
  assert.equal(waterAt(t, ...point('start')), null);
  // Брод мельче основного русла.
  const ford = area.rivers.find((r) => r.shallows)!.shallows![0];
  assert.ok(area.waterLevel - heightAt(t, ...ford) <= 1, 'брод должен быть мелким');
});

test('рельеф: поверхности и метки там, где задумано', () => {
  assert.equal(surfaceId(815, 342), 'earth');
  assert.equal(surfaceId(886, 272), 'water');
  assert.equal(surfaceId(975, 169), 'ore');
  assert.equal(surfaceId(922, 132), 'crystal');
  assert.equal(surfaceId(3, 3), 'rock');
  assert.equal(surfaceId(1020, 240), 'forest');
  assert.ok(tagsAt(t, area, 886, 272).includes('wet'));
  assert.ok(tagsAt(t, area, 1020, 240).includes('flammable'));
});
