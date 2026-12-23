import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDayCycle, emptyLook, hexRgb, hourAt, lampFalloff, lampFlicker, lampsLit, skyDir, toLinear, validateDayCycle, whiteLight, wrapHour } from '../src/world/daycycle.ts';
import type { RGB } from '../src/world/daycycle.ts';
import { skyColor, starsAt } from '../src/world/sky.ts';
import { nightness } from '../src/world/fauna.ts';
import { loadArea, loadCreatures, loadDayCycle, loadLook, loadProps } from '../src/world/load.ts';

const look = loadLook();
const params = loadDayCycle();
const kinds = new Set(loadProps().kinds.map((k) => k.id));
const cycle = createDayCycle(params, look);
const close = (a: readonly number[], b: readonly number[], eps: number, what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= eps, `${what}: ${a} и ${b}`));
/** Яркость линейного цвета. */
const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const hours = Array.from({ length: 24 * 60 }, (_, i) => i / 60);

test('сутки: data/daycycle.json без ошибок', () => {
  assert.deepEqual(validateDayCycle(params, look, kinds), []);
});

test('сутки: проверка ловит ошибки', () => {
  const b = structuredClone(params) as any;
  b.dayMinutes = -1;
  b.nightBrightness = 0.2;
  b.dawn = [7, 5];
  b.sun.fade = 0;
  b.moon.disk.color = 'луна';
  b.lamps.kinds.torchwood = { color: '#ffffff', height: 1, reach: 5, power: 1, flicker: 0.9 };
  b.phases.find((f: any) => f.id === 'day').shadow = '#000000';
  b.phases.find((f: any) => f.id === 'night').fog.far = 5000;
  b.phases[0].hours = [5.8, 7.2];
  const problems = validateDayCycle(b, look, kinds).join('\n');
  for (const part of ['dayMinutes', 'nightBrightness', 'dawn', 'sun.fade', 'moon.disk.color', 'torchwood', 'flicker', 'phases.day.shadow', 'phases.night.fog.far', 'phases.dawn: до следующей']) assert.ok(problems.includes(part), `нет проблемы про «${part}»:\n${problems}`);
});

test('сутки: в час эталона всё ровно как в look.json — ясный день не изменился', () => {
  const d = cycle.at(cycle.referenceHour);
  close(d.light.dir, skyDir(look.sun.elevation, look.sun.azimuth), 1e-9, 'солнце');
  close(d.light.color, hexRgb(look.sun.color), 1e-12, 'цвет');
  assert.equal(d.light.intensity, look.sun.intensity);
  assert.equal(d.light.contrast, 1);
  close(d.shadow, hexRgb(look.toon.shadowColor), 1e-12, 'тень');
  close(d.zenith, hexRgb(look.sky.zenith), 1e-12, 'зенит');
  close(d.fog.color, hexRgb(look.sky.fog.color), 1e-12, 'дымка');
  assert.deepEqual([d.ambient, d.rim, d.fog.near, d.fog.far, d.stars, d.glow], [look.toon.ambient, look.toon.rim.strength, look.sky.fog.near, look.sky.fog.far, 0, 1]);
  close(d.water, [1, 1, 1], 0, 'вода');
});

test('сутки: солнце встаёт на востоке, в полдень на юге, садится на западе; ночью светит луна', () => {
  assert.ok(cycle.at(7).sun[0] > 0.9);
  const noon = cycle.at(13).sun;
  assert.ok(Math.abs(noon[0]) < 1e-9 && noon[2] > 0 && noon[1] > 0.7);
  assert.ok(cycle.at(19).sun[0] < -0.9);
  assert.equal(cycle.at(12).light.moon, false);
  assert.equal(cycle.at(23).light.moon, true);
  assert.ok(cycle.at(1).moon[1] > 0.7 && cycle.at(1).sun[1] < 0);
});

test('сутки: свет меняется плавно, без скачков — и когда солнце сменяется луной', () => {
  const white = (h: number) => whiteLight(cycle.at(h), look);
  for (const h of hours) {
    const a = white(h), b = white(h + 1 / 60), da = cycle.at(h), db = cycle.at(h + 1 / 60);
    // Игровая минута — секунда при сутках в 24 минуты: свет меняется меньше чем на 3 % яркости белого.
    for (const k of ['lit', 'shade'] as const) for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[k][i] - b[k][i]) < 0.03, `${k} в ${h.toFixed(2)}`);
    for (const k of ['zenith', 'horizon', 'shadow'] as const) for (let i = 0; i < 3; i++) assert.ok(Math.abs(da[k][i] - db[k][i]) < 0.02, `${k} в ${h.toFixed(2)}`);
    // Поворот света с запада на восток — только когда света и тени уже не различить.
    const turn = da.light.dir[0] * db.light.dir[0] + da.light.dir[1] * db.light.dir[1] + da.light.dir[2] * db.light.dir[2];
    if (turn < 0.999) assert.ok(Math.max(da.light.contrast, db.light.contrast) < 0.01, `свет повернулся в ${h.toFixed(2)} при силе ${da.light.contrast}`);
  }
});

test('сутки: ночь синяя и светлая, не чёрная; тени цветные', () => {
  for (const h of [22, 0, 2, 4]) {
    const d = cycle.at(h), w = whiteLight(d, look);
    assert.ok(luma(w.lit) > 0.2, `на свету ночью слишком темно: ${luma(w.lit)}`);
    assert.ok(luma(w.shade) > 0.1, `в тени ночью слишком темно: ${luma(w.shade)}`);
    assert.ok(w.lit[2] > w.lit[1] && w.lit[1] > w.lit[0], 'ночь синяя');
    assert.ok(w.shade[2] > 1.5 * w.shade[0], 'тень цветная, не серая');
    assert.ok(d.stars === 1 && d.glow > 1.3, 'звёзды и свечение');
  }
});

test('сутки: в любой час свет не темнее тени, а тропа отличается от травы', () => {
  const surfaces = loadArea().surfaces;
  const lin = (id: string) => hexRgb(surfaces.find((s) => s.id === id)!.color).map(toLinear);
  const meadow = lin('meadow'), earth = lin('earth');
  const eye = (rgb: number[], light: RGB) => luma(rgb.map((c, i) => c * light[i]));
  // Разница цвета, а не только яркости: ночью земля и трава обе синеют.
  const apart = (light: RGB) => Math.hypot(...earth.map((c, i) => Math.cbrt(c * light[i]) - Math.cbrt(meadow[i] * light[i])));
  const day = whiteLight(cycle.at(cycle.referenceHour), look);
  for (const h of hours) {
    const w = whiteLight(cycle.at(h), look);
    assert.ok(luma(w.lit) >= luma(w.shade) - 1e-9, `свет темнее тени в ${h.toFixed(2)}`);
    for (const k of ['lit', 'shade'] as const) assert.ok(apart(w[k]) > 0.6 * apart(day[k]), `тропа сливается с травой в ${h.toFixed(2)} (${k}): ${apart(w[k])} и ${apart(day[k])}`);
    assert.ok(eye(earth, w.shade) > 0.03, `тропу в тени не видно в ${h.toFixed(2)}`);
  }
});

test('сутки: вода ночью темнее, чем днём, и не ярче берега', () => {
  const body = (h: number) => {
    const d = cycle.at(h), w = whiteLight(d, look);
    return hexRgb(look.water.deep).map((c, i) => toLinear(c) * toLinear(d.water[i]) * w.lit[i]);
  };
  for (const h of [22, 1, 4]) {
    for (let i = 0; i < 3; i++) assert.ok(body(h)[i] < 0.6 * body(12)[i], `канал ${i} в ${h}`);
    const meadow = hexRgb(loadArea().surfaces.find((s) => s.id === 'meadow')!.color).map((c, i) => toLinear(c) * whiteLight(cycle.at(h), look).lit[i]);
    assert.ok(luma(body(h)) < luma(meadow));
  }
});

test('сутки: nightBrightness меняет только ночь', () => {
  const dim = createDayCycle({ ...params, nightBrightness: 0.7 }, look), bright = createDayCycle({ ...params, nightBrightness: 1.4 }, look);
  const at = (c: typeof dim, h: number) => luma(whiteLight(c.at(h), look).lit);
  assert.ok(at(dim, 1) < at(cycle, 1) && at(cycle, 1) < at(bright, 1));
  assert.equal(at(dim, 12), at(bright, 12));
});

test('сутки: у зверей и у света одни рассвет и закат', () => {
  const day = loadCreatures().behavior!.day;
  assert.deepEqual([day.dawn, day.dusk], [params.dawn, params.dusk]);
  // Когда звери ложатся (ночь 0,9), на небе уже ночь.
  for (const h of hours) if (nightness(h, day) >= 0.9 && h > 12) assert.ok(cycle.at(h).night > 0.6, `час ${h}`);
});

test('сутки: часы, огни, звёзды и небо', () => {
  assert.equal(hourAt(60, 10.5, 24), 11.5);
  assert.equal(hourAt(3600, 10.5, 0), 10.5);
  assert.equal(wrapHour(-1), 23);
  assert.equal(lampsLit(0, params.lamps.on), 0);
  assert.equal(lampsLit(1, params.lamps.on), 1);
  assert.equal(lampFalloff(0, 9), 1);
  assert.equal(lampFalloff(9, 9), 0);
  for (let t = 0; t < 60; t += 0.1) assert.ok(Math.abs(lampFlicker(t, 3, 0.18) - 1) <= 0.18 + 1e-12);
  const d = cycle.at(23);
  let n = 0;
  for (let i = 0; i < 4000; i++) {
    const a = i * 2.399963, y = (i + 0.5) / 4000, r = Math.sqrt(1 - y * y);
    if (starsAt([Math.cos(a) * r, y, Math.sin(a) * r]) > 0) n++;
    for (const v of skyColor([Math.cos(a) * r, y, Math.sin(a) * r], d, look, params)) assert.ok(v >= 0 && v <= 1);
  }
  assert.ok(n > 5 && n < 200, `звёзд ${n}`);
  // at пишет в готовый объект и не создаёт новых массивов.
  const out = emptyLook(), sun = out.sun;
  assert.equal(cycle.at(8, out), out);
  assert.equal(out.sun, sun);
});
