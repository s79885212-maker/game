// Быстрая геометрия рельефа (src/world/edges.ts) обязана давать ровно то же, что перебор «в лоб»:
// иначе карта поедет, а с ней эталон для C#.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inZone, pointInPolygon } from '../src/world/area.ts';
import type { Vec2, Zone } from '../src/world/area.ts';
import { edgeIndex, nearEdgeDistance, polylineDistance, rowCrossings, segmentsOf, topZone, zoneGrid } from '../src/world/edges.ts';
import { loadArea } from '../src/world/load.ts';
import { zoneBox } from '../src/world/terrain.ts';

const area = loadArea();
const zones = area.zones;

/** Повторяемые точки: по карте и немного за её краем (рваные края зон туда заглядывают). */
function points(count: number, seed: number): Vec2[] {
  let s = seed;
  const next = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  return Array.from({ length: count }, () => [next() * (area.size + 20) - 10, next() * (area.size + 20) - 10] as Vec2);
}

test('ближайшее ребро: в пределах радиуса — ровно как перебором всех, дальше — не меньше радиуса', () => {
  for (const radius of [6, 24, 90]) {
    for (const line of [...area.rivers, ...area.cliffs, ...area.roads]) {
      const index = edgeIndex(segmentsOf(line.points), radius);
      for (const [px, pz] of points(300, 5)) {
        // Половина точек — рядом с линией, иначе почти все окажутся слишком далеко.
        const at = line.points[Math.floor(Math.abs(px)) % line.points.length];
        for (const [x, z] of [[px, pz], [at[0] + (px % 60) - 30, at[1] + (pz % 60) - 30]]) {
          const full = polylineDistance(x, z, line.points);
          const fast = nearEdgeDistance(index, x, z);
          if (full < radius) assert.equal(fast, full);
          else assert.ok(fast >= radius, `${fast} < ${radius}, на деле ${full}`);
        }
      }
    }
  }
  assert.equal(nearEdgeDistance(edgeIndex([], 10), 0, 0), Infinity);
});

test('строка сетки: внутри ли точка — как в pointInPolygon, и на вершинах тоже', () => {
  for (const { polygon } of zones) {
    if (!polygon) continue;
    const xs = polygon.map((p) => p[0]);
    for (const z of [...polygon.slice(0, 12).map((p) => p[1]), ...points(6, 9).map((p) => p[1])]) {
      const cross = rowCrossings(polygon, z);
      for (const x of [...xs.slice(0, 12), ...cross, ...points(6, 3).map((p) => p[0])]) {
        const right = cross.filter((c) => x < c).length;
        assert.equal(right % 2 === 1, pointInPolygon([x, z], polygon));
      }
    }
  }
});

test('верхняя зона по клеткам — та же, что перебором всех зон с конца', () => {
  const boxes = zones.map((zone: Zone) => zoneBox(zone));
  const grid = zoneGrid(zones, boxes, area.size);
  const near = zones.flatMap((zone) => (zone.polygon ?? []).map((p) => [p[0] + 0.01, p[1] - 0.01] as Vec2));
  for (const [x, z] of [...points(20000, 7), ...near]) {
    let k = zones.length - 1;
    while (k >= 0 && !inZone([x, z], zones[k])) k--;
    assert.equal(topZone(grid, zones, boxes, x, z), k, `точка ${x}, ${z}`);
  }
});
