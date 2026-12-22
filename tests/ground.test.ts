// Земля вблизи: рисованные текстуры, маска травы на дороге, живая трава на клочьях (data/ground.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGroundShader, layerCode, mipTexture, MACRO_SCALE, NOISE_TILE, REFINE_STEPS, SUN_STEPS, TWIST, validateGround, VIEW_STEPS } from '../src/world/ground-shade.ts';
import { groundTexture, NOISE_SIZE, noiseTexture, STONE } from '../src/world/ground-textures.ts';
import { naturalPaths, NO_RUT, pathRibbon, pathTufts } from '../src/world/paths.ts';
import { loadArea, loadGround, loadPaths } from '../src/world/load.ts';

const area = loadArea();
const params = loadGround();
const pathParams = loadPaths();
const N = 256;
const textures = {
  meadow: groundTexture('meadow', N, params.textures.layers.meadow),
  earth: groundTexture('earth', N, params.textures.layers.earth),
  noise: noiseTexture(params.textures.seed),
};
const shader = createGroundShader(params, { meadow: mipTexture(textures.meadow), earth: mipTexture(textures.earth), noise: mipTexture(textures.noise) }, pathParams.colors, pathParams.ruts.width);
const trails = naturalPaths(area, pathParams, 11);

test('земля: данные без ошибок, ошибки ловятся', () => {
  assert.deepEqual(validateGround(params, area), []);
  const bad = structuredClone(params);
  bad.textures.size = 1000;
  bad.road.stone = 'серый';
  assert.equal(validateGround(bad, area).length, 2);
});

test('земля: текстуры повторяются от запуска к запуску, без шва, средний тон — основной цвет', () => {
  for (const layer of ['meadow', 'earth'] as const) {
    const t = textures[layer];
    assert.deepEqual(groundTexture(layer, N, params.textures.layers[layer]).data, t.data);
    let tone = 0;
    for (let i = 0; i < N * N; i++) tone += t.data[i * 4 + 2];
    assert.ok(Math.abs(tone / (N * N) - 128) < 2, `${layer}: средний тон ${tone / (N * N)}`);
  }
  // Шов: перепад через край плитки не больше, чем между соседними столбцами внутри.
  for (const t of Object.values(textures)) {
    const diff = (a: number, b: number) => {
      let s = 0;
      for (let y = 0; y < t.size; y++) for (let c = 0; c < 4; c++) s += Math.abs(t.data[(a + y * t.size) * 4 + c] - t.data[(b + y * t.size) * 4 + c]);
      return s;
    };
    let inner = 0;
    for (let x = 0; x < t.size - 1; x++) inner = Math.max(inner, diff(x, x + 1));
    assert.ok(diff(t.size - 1, 0) <= inner, 'виден шов');
  }
});

test('земля: вдали рисунок сходится к цвету места, у остальных поверхностей его нет', () => {
  const grass: [number, number, number] = [0.5, 0.7, 0.4];
  const up: [number, number, number] = [0, 1, 0], sun: [number, number, number] = [-0.46, 0.81, -0.36];
  const far = shader.ground(900, 1300, grass, layerCode('meadow'), up, sun, 50);
  far.forEach((v, k) => assert.ok(Math.abs(v - grass[k]) < 0.02));
  assert.deepEqual(shader.ground(900, 1300, grass, layerCode('forest'), up, sun, 0.002), grass);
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
  const up: [number, number, number] = [0, 1, 0], sun: [number, number, number] = [-0.46, 0.81, -0.36];
  const view: [number, number, number] = [0.4, -0.8, 0.45];
  const mean = (e: number, dist: number) => {
    let sum = 0, n = 0;
    for (let i = 0; i < 400; i++) {
      const x = 900 + i * 0.13;
      const s = shader.road(x, 1330 + (i % 20) * 0.11, { e, q: NO_RUT, ax: 1, az: 0 }, up, sun, 0.004, view, dist);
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
  const hlsl = readFileSync(join(root, 'OpenFWGround.hlsl'), 'utf8') + readFileSync(join(root, 'ToonPath.shader'), 'utf8');
  for (const v of [`${NOISE_TILE.broad.toFixed(1)}, px)`, `${NOISE_TILE.clump.toFixed(1)}, px)`, `${NOISE_TILE.fray}, px)`, `* ${NOISE_SIZE.toFixed(1)}`, `k <= ${VIEW_STEPS}`, `j < ${REFINE_STEPS}`, `i < ${SUN_STEPS}`, `* ${TWIST.scale}`, `float2(${TWIST.cos}, ${TWIST.sin})`, `+ ${TWIST.shift}`, `* ${MACRO_SCALE}`, `smoothstep(${(STONE - 0.03).toFixed(2)}, ${(STONE + 0.03).toFixed(2)}`]) {
    assert.ok(hlsl.includes(v), `в шейдерах Unity нет «${v}»`);
  }
});
