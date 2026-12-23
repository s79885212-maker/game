import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadArea, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { fallPoints, SHORE_REACH, spreadWater, waterLookMap } from '../src/world/water-look.ts';

const area = loadArea();
const t = generateTerrain(area, loadTerrainParams());
const falls = fallPoints(area, loadProps().kinds);
const map = waterLookMap(area, t, falls);

/** Четыре числа карты в точке области — как их читает шейдер (WaterMath.hlsl). */
function at(x: number, z: number) {
  const i = (Math.round(x / t.cell) + Math.round(z / t.cell) * t.res) * 4;
  const [r, g, b, a] = map.subarray(i, i + 4).map(Number);
  const v = Array.from([r, g, b, a], (n) => n / 255);
  return { fx: v[0] * 2 - 1.00392, fz: v[1] * 2 - 1.00392, churn: Math.max(0, v[2] * 2 - 1.02), murk: Math.max(0, 0.98 - v[2] * 2), shore: v[3] * 2 * SHORE_REACH - SHORE_REACH };
}

test('вода: река течёт вдоль своей линии вниз по течению', () => {
  for (const river of area.rivers) {
    const k = Math.floor(river.points.length / 2);
    const [ax, az] = river.points[k - 1];
    const [bx, bz] = river.points[k];
    const len = Math.hypot(bx - ax, bz - az);
    const p = at((ax + bx) / 2, (az + bz) / 2);
    const along = (p.fx * (bx - ax) + p.fz * (bz - az)) / len;
    assert.ok(along > 0.7, `${river.id}: вдоль реки ${along.toFixed(2)}`);
  }
});

test('вода: посреди озера течения нет, у берега расстояние меняет знак', () => {
  const lake = at(1500, 1620);
  assert.ok(Math.hypot(lake.fx, lake.fz) < 0.02);
  assert.ok(lake.shore > 7.9);
  for (let i = 0; i < t.water.length; i++) {
    const a = map[i * 4 + 3];
    if (!Number.isNaN(t.water[i])) assert.ok(a >= 127, `узел ${i}: под водой, а берег ${a}`);
  }
});

test('вода: под водопадом бурлит, на болоте мутная, в реке чистая', () => {
  assert.deepEqual(falls, [area.points.find((p) => p.model === 'waterfall')!.pos]);
  assert.ok(at(914, 320).churn > 0.3);
  assert.ok(at(1287, 1600).murk > 0.3);
  const river = at(1080, 970);
  assert.equal(river.murk, 0);
  assert.ok(river.churn < 0.05);
});

test('вода: гладь продлевается на сушу уровнем соседней воды, сама вода не меняется', () => {
  const wide = spreadWater(t, 3);
  let grown = 0;
  for (let i = 0; i < wide.length; i++) {
    if (!Number.isNaN(t.water[i])) assert.equal(wide[i], t.water[i]);
    else if (!Number.isNaN(wide[i])) grown++;
  }
  assert.ok(grown > 1000);
});

test('вода: WaterMath.hlsl понятен и HLSL, и GLSL', () => {
  const text = readFileSync(join(import.meta.dirname, '../engine/unity/com.fluxenweb.openfw/Shaders/WaterMath.hlsl'), 'utf8').replace(/\/\/.*/g, '');
  // Слова, у которых нет пары в другом языке или которые заняты в одном из них.
  for (const bad of [/\bstatic\b/, /\bfmod\b/, /\batan2\b/, /\bmul\s*\(/, /\(int\)|\(float\)/, /\bhalf[234]?\b/, /\b(sample|input|output|filter|line|point|flat|smooth|near|far)\b/, /\btex2D|SAMPLE_/]) {
    assert.doesNotMatch(text, bad);
  }
  // GLSL не приводит целые к дробным: 2 * x — ошибка, нужно 2.0 * x.
  assert.doesNotMatch(text.replace(/^#.*$/gm, '').replace(/float[234]|Wt\w+|\w*[a-zA-Z_]\w*/g, 'v'), /(^|[^\w.])\d+(?![\w.])/m);
});
