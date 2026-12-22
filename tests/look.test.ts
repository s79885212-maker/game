import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLook } from '../src/world/look.ts';
import { loadArea, loadLook } from '../src/world/load.ts';

const area = loadArea();
const ids = area.surfaces.map((s) => s.id);
const look = loadLook();

test('вид: data/look.json без ошибок', () => {
  assert.deepEqual(validateLook(look, ids), []);
});

test('вид: проверка ловит ошибки', () => {
  const broken = structuredClone(look);
  broken.toon.shadowColor = 'синий';
  broken.grass.density.lava = 2;
  broken.grass.density.meadow = 40;
  broken.grass.height = [1, 0.2];
  broken.water.opacity = [0.5, 1.5];
  broken.sky.fog.near = 2000;
  broken.trees.far = 5000;
  broken.ground.surfaces.moon = { second: '#000000' };
  broken.clouds.cover = 3;
  broken.shadows.cascades = 9;
  broken.shadows.resolution = 1000;
  broken.ssao.radius = 0;
  broken.post.contrast = 500;
  broken.post.tonemapping = 'красиво' as 'aces';
  broken.post.bloom.scatter = 2;
  broken.lights.max = 40;
  broken.water.edge = 10;
  broken.water.clear = 9;
  broken.water.reflect.steps = 500;
  broken.water.murk.deep = 'тина';
  const problems = validateLook(broken, ids);
  for (const part of ['toon.shadowColor', 'grass.density.lava', 'grass.density.meadow', 'grass.height', 'water.opacity', 'sky.fog', 'ground.surfaces.moon', 'grass.chunk', 'trees.far', 'clouds.cover', 'shadows.cascades', 'shadows.resolution', 'ssao.radius', 'post.contrast', 'post.tonemapping', 'post.bloom.scatter', 'lights.max', 'water.edge', 'water.clear', 'water.reflect.steps', 'water.murk.deep']) {
    assert.ok(problems.some((p) => p.includes(part)), `нет проблемы про «${part}»:\n${problems.join('\n')}`);
  }
});

test('вид: трава и пятна земли ссылаются на поверхности области', () => {
  for (const id of [...Object.keys(look.grass.density), ...Object.keys(look.ground.surfaces)]) assert.ok(ids.includes(id), id);
});
