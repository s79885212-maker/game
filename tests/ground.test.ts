// Земля вблизи: рисованные текстуры, маска травы на дороге, живая трава на клочьях (data/ground.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIFF_ZOOM, createGroundShader, groundMap, layerIndex, mipTexture, MACRO_SCALE, NO_LAYER, NOISE_TILE, REFINE_STEPS, SUN_STEPS, TWIST, validateGround, VIEW_STEPS } from '../src/world/ground-shade.ts';
import type { RGB } from '../src/world/ground-shade.ts';
import { GROUND_LAYERS, groundTexture, NOISE_SIZE, noiseTexture, STONE } from '../src/world/ground-textures.ts';
import { grassyGround, naturalPaths, NO_RUT, pathRibbon, pathTufts } from '../src/world/paths.ts';
import { loadArea, loadGround, loadPaths } from '../src/world/load.ts';

const area = loadArea();
const params = loadGround();
const pathParams = loadPaths();
const N = 128;
const textures = GROUND_LAYERS.map((id) => groundTexture(id, N, params.layers[id]));
const noise = noiseTexture(params.textures.seed);
const layers = textures.map(mipTexture), noiseMip = mipTexture(noise);
const at = (id: string) => area.surfaces.findIndex((s) => s.id === id);
const world = (surface: Uint8Array, res: number) =>
  createGroundShader(params, { layers, noise: noiseMip, map: { data: groundMap(params, area, surface), res, cell: 2 } }, pathParams.colors, pathParams.ruts.width);
/** Вся карта — одна поверхность. */
const only = (id: string) => world(new Uint8Array(4).fill(at(id)), 2);
const shader = only('meadow');
const trails = naturalPaths(area, pathParams, 11);
const UP: RGB = [0, 1, 0], SUN: RGB = [-0.46, 0.81, -0.36], VIEW: RGB = [0.4, -0.8, 0.45];
const color = (id: string) => [1, 3, 5].map((k) => parseInt(area.surfaces[at(id)].color.slice(k, k + 2), 16) / 255);

test('земля: данные без ошибок, ошибки ловятся', () => {
  assert.deepEqual(validateGround(params, area), []);
  const bad = structuredClone(params);
  bad.textures.size = 1000;
  bad.layers.rock.dark = 'серый';
  bad.surfaces.lava = 'rock';
  assert.equal(validateGround(bad, area).length, 3);
});

test('земля: у каждой поверхности, по которой ходят, есть свой рисунок', () => {
  const bare = area.surfaces.filter((s) => layerIndex(params, s.id) === NO_LAYER).map((s) => s.id);
  assert.deepEqual(bare.sort(), ['tar', 'water']);
});

test('земля: рисунки повторяются от запуска к запуску, без шва, средний тон — основной цвет', () => {
  assert.deepEqual(groundTexture('meadow', N, params.layers.meadow).data, textures[0].data);
  textures.forEach((t, k) => {
    let tone = 0;
    for (let i = 0; i < N * N; i++) tone += t.data[i * 4 + 2];
    assert.ok(Math.abs(tone / (N * N) - 128) < 2.5, `${GROUND_LAYERS[k]}: средний тон ${tone / (N * N)}`);
  });
  // Шов: перепад через край плитки не больше, чем между соседними столбцами и строками внутри.
  [...textures, noise].forEach((t, k) => {
    for (const [along, across] of [[t.size, 1], [1, t.size]]) {
      const diff = (a: number, b: number) => {
        let s = 0;
        for (let y = 0; y < t.size; y++) for (let c = 0; c < 4; c++) s += Math.abs(t.data[(a * across + y * along) * 4 + c] - t.data[(b * across + y * along) * 4 + c]);
        return s;
      };
      let inner = 0;
      for (let x = 0; x < t.size - 1; x++) inner = Math.max(inner, diff(x, x + 1));
      assert.ok(diff(t.size - 1, 0) <= inner * 1.05, `виден шов: ${GROUND_LAYERS[k] ?? 'noise'}`);
    }
  });
});

test('земля: вдали рисунок сходится к цвету места, вблизи — нет; где рисунка нет, заливка ровная', () => {
  for (const id of ['meadow', 'field', 'cobble', 'sand']) {
    const s = only(id), base = color(id);
    s.ground(900, 0, 1300, UP, SUN, 50, VIEW, 500).forEach((v, k) => assert.ok(Math.abs(v - base[k]) < 0.06, `${id}: ${v} вместо ${base[k]}`));
    const near = new Set(Array.from({ length: 30 }, (_, i) => s.ground(900 + i * 0.07, 0, 1300, UP, SUN, 0.004, VIEW, 3)[1].toFixed(2)));
    assert.ok(near.size > 4, `${id}: вблизи ровная заливка`);
  }
  assert.deepEqual(only('water').ground(900, 0, 1300, UP, SUN, 0.004, VIEW, 3), color('water'));
});

test('земля: граница двух поверхностей рваная, далеко от неё — чистые слои', () => {
  // Запад — луг, восток — мостовая; граница между узлами 7 и 8, то есть около x = 15 м.
  const res = 16;
  const s = world(Uint8Array.from({ length: res * res }, (_, i) => at(i % res < 8 ? 'meadow' : 'cobble')), res);
  // Травяной цвет — зелёный заметно больше красного.
  const green = (x: number, z: number) => {
    const c = s.ground(x, 0, z, UP, SUN, 0.02, VIEW, 100);
    return c[1] - c[0] > 0.07;
  };
  const edge: number[] = [];
  for (let z = 4; z < 26; z += 0.5) {
    assert.ok(green(12.5, z) && !green(17.5, z), 'слой залез далеко за границу');
    let x = 12.5;
    while (green(x, z)) x += 0.05;
    edge.push(x);
  }
  assert.ok(Math.max(...edge) - Math.min(...edge) > 0.3, 'граница ровная');
});

test('земля: крутой склон — скала, какой бы ни была поверхность', () => {
  const c = shader.ground(900, 10, 1300, [0.8, 0.6, 0], SUN, 5, VIEW, 500);
  const rock = [1, 3, 5].map((k) => parseInt(params.steep.color.slice(k, k + 2), 16) / 255);
  // Вдали остаётся цвет камня с примесью мха; травяного — нет.
  assert.ok(Math.abs(c[0] - rock[0]) < 0.12 && c[1] - c[0] < 0.08, `цвет ${c}`);
});

test('дорога: в городе вокруг голая земля — ни травы посередине, ни обрыва', () => {
  const res = 16;
  const surface = Uint8Array.from({ length: res * res }, (_, i) => at(i % res < 8 ? 'meadow' : 'cobble'));
  const turf = grassyGround(area, { res, cell: 2 } as never, surface);
  assert.equal(turf(6, 10), 1);
  assert.equal(turf(24, 10), 0);
  for (let i = 0; i < 200; i++) {
    const s = shader.road(900 + i * 0.4, 1330, { e: -1.6, q: -0.8, ax: 1, az: 0, turf: 0 }, UP, SUN, 0.004, VIEW, 3);
    assert.ok(s.alpha > 0.99, 'трава посередине городской дороги');
  }
});

test('дорога: середина голая, за краем трава, в колее травы нет', () => {
  for (const trail of trails.filter((q) => q.ruts).slice(0, 3)) {
    for (let i = 5; i < trail.samples.length; i += 7) {
      const s = trail.samples[i];
      assert.ok(shader.grass(s.x, s.z, pathParams.edge, NO_RUT) > 0, 'за мягким краем должна быть трава');
      assert.ok(shader.grass(s.x, s.z, -1.2, 0) < 0, 'в колее трава');
    }
  }
});

test('дорога: у края под дёрном темнее, чем на открытой середине (стенка и тень), вдали дорога плоская', () => {
  const mean = (e: number, dist: number) => {
    let sum = 0, n = 0;
    for (let i = 0; i < 400; i++) {
      const x = 900 + i * 0.13;
      const s = shader.road(x, 1330 + (i % 20) * 0.11, { e, q: NO_RUT, ax: 1, az: 0, turf: 1 }, UP, SUN, 0.004, VIEW, dist);
      if (s.alpha > 0.9) [sum, n] = [sum + s.rgb[0] + s.rgb[1] + s.rgb[2], n + 1];
    }
    return sum / n;
  };
  assert.ok(mean(-0.2, 3) < mean(-1.5, 3) * 0.95, 'у края нет тени');
  assert.ok(Math.abs(mean(-1.5, 1000) - mean(-1.5, 3)) < 0.25, 'цвет вдали и вблизи расходится');
});

test('дорога: место точки в ленте — по краям плюс, посередине минус, колеи на своих столбцах', () => {
  trails.forEach((trail, k) => {
    const r = pathRibbon(trail, k, pathParams, 11, () => 10, () => false);
    assert.equal(r.road.length, r.rows * r.across * 4);
    assert.equal(r.turf.length, r.rows * r.across);
    for (let i = 0; i < r.rows; i += 5) {
      const at = (c: number) => r.road.subarray((i * r.across + c) * 4, (i * r.across + c) * 4 + 4);
      const mid = (r.across - 1) / 2;
      assert.ok(at(mid)[0] < 0, 'середина не внутри');
      if (trail.ruts) assert.ok(Math.abs(at(mid - 2)[1]) < 0.02 || at(mid - 2)[0] > -0.5, 'колея не на месте');
      else assert.equal(at(mid)[1], NO_RUT);
    }
  });
});

test('трава у дороги: стоит только на нарисованных клочьях и повторяется', () => {
  const some = trails.filter((q) => q.ruts).slice(0, 2);
  const near = (x: number, z: number) => Math.hypot(x - some[0].samples[60].x, z - some[0].samples[60].z) < 40;
  const grass = (x: number, z: number, e: number, q: number) => shader.grass(x, z, e, q);
  const a = pathTufts(some, pathParams, params.tufts, 11, grass, near);
  assert.ok(a.length > 100, `пучков ${a.length}`);
  assert.deepEqual(pathTufts(some, pathParams, params.tufts, 11, grass, near), a);
});

test('шейдеры: числа, вписанные в код, те же, что в формулах TypeScript', () => {
  const root = join(import.meta.dirname, '..', 'engine', 'unity', 'com.fluxenweb.openfw', 'Shaders');
  // На Windows git ставит концы строк CRLF — приводим к \n.
  const hlsl = ['OpenFWGround.hlsl', 'ToonPath.shader'].map((f) => readFileSync(join(root, f), 'utf8')).join('').replace(/\r\n/g, '\n');
  for (const v of [
    `${NOISE_TILE.broad.toFixed(1)}, px)`, `${NOISE_TILE.clump.toFixed(1)}, px)`, `${NOISE_TILE.fray}, px)`, `* ${NOISE_SIZE.toFixed(1)}`,
    `k <= ${VIEW_STEPS}`, `j < ${REFINE_STEPS}`, `i < ${SUN_STEPS}`,
    `* ${TWIST.scale}`, `float2(${TWIST.cos}, ${TWIST.sin})`, `+ ${TWIST.shift}`, `* ${MACRO_SCALE}`, `, ${CLIFF_ZOOM}, broad`,
    `smoothstep(${(STONE - 0.03).toFixed(2)}, ${(STONE + 0.03).toFixed(2)}`,
    `k >= ${GROUND_LAYERS.length}`, ...(['meadow', 'earth', 'rock'] as const).map((id) => `OPENFW_LAYER_${id.toUpperCase()} ${GROUND_LAYERS.indexOf(id)}\n`),
  ]) {
    assert.ok(hlsl.includes(v), `в шейдерах Unity нет «${v}»`);
  }
});
