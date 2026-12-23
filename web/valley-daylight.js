// Смена дня и ночи в песочнице: общие часы долины и свет сцены по часу (правила — src/world/daycycle.ts,
// числа — data/daycycle.json). Час отсюда берут и звери, и волки, и небо.
//   ?hour=22 — начать в этот час; ?day=10 — сутки за 10 минут; ?day=0 — время стоит.
//
// Ясный день не меняется: цвета света и тумана, с которыми сцена создана (scene-stage.js), — это час эталона,
// а остальные часы — их множители. Во время кадра новых объектов нет: только числа в уже созданных.

import * as THREE from 'three';
import { createDayCycle, emptyLook, hourAt, lampFlicker, lampsLit, toLinear, whiteLight } from './world/daycycle.js';
import { glowPower } from './models.js';
import { createSky, SKY_LAYER } from './valley-sky.js';

/** Как далеко от героя стоит солнце, м: дальше — и тень бросает то, что стоит в стороне света при низком солнце. */
const SUN_DISTANCE = 70;
/** Сила света three.js, при которой огонь с power 1 освещает землю под собой как в снимках (tools/render/day-light.ts). */
const LAMP_POWER = 9;
/** Как часто искать ближайшие огни, с. */
const LAMPS_EVERY = 0.5;

/**
 * params — daycycle.json, look — look.json; lamps — огни долины [{ kind, x, y, z }] в координатах сцены;
 * lampLights — сколько огней светят по-настоящему (render.json → lamps).
 */
export function createDaylight({ params, look, lamps = [], lampLights = 0, search = '' }) {
  const query = new URLSearchParams(search);
  const number = (name, or) => (query.has(name) && Number.isFinite(Number(query.get(name))) && query.get(name) !== '' ? Number(query.get(name)) : or);
  const startHour = number('hour', params.startHour);
  const dayMinutes = Math.max(0, number('day', params.dayMinutes));
  const cycle = createDayCycle(params, look);
  const now = emptyLook();
  const white = { lit: [0, 0, 0], shade: [0, 0, 0] };
  const reference = cycle.at(cycle.referenceHour);
  const refWhite = whiteLight(reference, look);
  const brightness = (w) => (w.lit[0] + w.lit[1] + w.lit[2]) / 3;

  let scene = null, hemi = null, sun = null, water = null;
  let base = null;
  const sky = createSky(look, params);
  const fogRgb = [0, 0, 0];

  // Огни: ближайшие к герою получают настоящий свет. Их число постоянно, иначе материалы пересобирались бы.
  const lights = [];
  const near = []; // какой огонь у какого света
  let lampsAt = -Infinity;

  /** Подключить сцену: свет неба и солнце, туман и фон уже созданы (scene-stage.js); camera увидит купол неба. */
  function attach(s, { hemi: h, sun: directional, camera, software = false }) {
    [scene, hemi, sun] = [s, h, directional];
    base = { sky: hemi.color.clone(), ground: hemi.groundColor.clone(), sun: sun.color.clone(), power: sun.intensity, fog: scene.fog.color.clone().convertLinearToSRGB(), near: scene.fog.near, far: scene.fog.far };
    scene.add(sky.mesh);
    camera.layers.enable(SKY_LAYER);
    for (let i = 0; i < (software ? 0 : Math.min(lampLights, lamps.length)); i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 1.5);
      light.name = 'lamp';
      lights.push(light);
      scene.add(light);
    }
  }

  function pickLamps(x, z) {
    near.length = 0;
    for (const l of lamps) {
      l.d = (l.x - x) ** 2 + (l.z - z) ** 2;
      // Вставка в короткий список ближайших — без сортировки всех огней.
      let i = near.length;
      while (i > 0 && near[i - 1].d > l.d) i--;
      if (i >= lights.length) continue;
      near.splice(i, 0, l);
      if (near.length > lights.length) near.pop();
    }
    near.forEach((l, i) => {
      const k = params.lamps.kinds[l.kind];
      lights[i].position.set(l.x, l.y + k.height, l.z);
      lights[i].color.set(k.color);
      lights[i].distance = k.reach;
    });
  }

  /** Который час в момент t (секунды с начала). */
  const hour = (t) => hourAt(t, startHour, dayMinutes);

  /** Каждый кадр: час → свет, небо, туман, огни. t — секунды, at — где герой (сцена). */
  function update(t, at) {
    const d = cycle.at(hour(t), now);
    if (!scene) return d;
    whiteLight(d, look, white);
    const L = d.light;
    // Свет неба заменяет тень: во сколько раз светлее или темнее тень в этот час, во столько и он.
    hemi.color.setRGB((base.sky.r * white.shade[0]) / refWhite.shade[0], (base.sky.g * white.shade[1]) / refWhite.shade[1], (base.sky.b * white.shade[2]) / refWhite.shade[2]);
    hemi.groundColor.setRGB((base.ground.r * white.shade[0]) / refWhite.shade[0], (base.ground.g * white.shade[1]) / refWhite.shade[1], (base.ground.b * white.shade[2]) / refWhite.shade[2]);
    const R = reference.light;
    sun.color.setRGB((base.sun.r * toLinear(L.color[0])) / toLinear(R.color[0]), (base.sun.g * toLinear(L.color[1])) / toLinear(R.color[1]), (base.sun.b * toLinear(L.color[2])) / toLinear(R.color[2]));
    sun.intensity = (base.power * L.intensity * L.contrast) / R.intensity;
    sun.position.set(at.x + L.dir[0] * SUN_DISTANCE, at.y + L.dir[1] * SUN_DISTANCE, at.z + L.dir[2] * SUN_DISTANCE);
    sun.target.position.copy(at);

    fogRgb[0] = (base.fog.r * d.fog.color[0]) / reference.fog.color[0];
    fogRgb[1] = (base.fog.g * d.fog.color[1]) / reference.fog.color[1];
    fogRgb[2] = (base.fog.b * d.fog.color[2]) / reference.fog.color[2];
    scene.fog.color.setRGB(fogRgb[0], fogRgb[1], fogRgb[2], THREE.SRGBColorSpace);
    scene.fog.near = (base.near * d.fog.near) / reference.fog.near;
    scene.background.copy(scene.fog.color);
    sky.update(d, fogRgb, t);
    water?.setDay(d);

    // Светящееся (руны, кристаллы, фонари) рисуется обычным материалом: добавляем столько, сколько не хватает света.
    glowPower.value = Math.max(0, d.glow - brightness(white) / brightness(refWhite));

    if (lights.length) {
      if (t - lampsAt > LAMPS_EVERY || t < lampsAt) {
        lampsAt = t;
        pickLamps(at.x, at.z);
      }
      const on = lampsLit(d.night, params.lamps.on);
      for (let i = 0; i < lights.length; i++) {
        const k = params.lamps.kinds[near[i].kind];
        lights[i].intensity = on * k.power * LAMP_POWER * lampFlicker(t, near[i].x + near[i].z, k.flicker);
      }
    }
    return d;
  }

  return {
    cycle,
    attach,
    update,
    hour,
    /** Вид сейчас (после update). */
    now,
    /** Вода берёт отсюда цвет зенита и свой ночной тон (valley-water.js → setDay). */
    setWater(view) {
      water = view;
    },
  };
}

/** Часть долины: часы и свет; огни — объекты видов из daycycle.json → lamps.kinds. */
export function createDay(valley) {
  const { nature, props, render, water, ax, ay, az } = valley;
  const params = nature.day;
  const daylight = params
    ? createDaylight({
        params,
        look: nature.look,
        lamps: props.filter((p) => params.lamps.kinds[p.kind]).map((p) => ({ kind: p.kind, x: p.x - ax, y: p.y - ay, z: p.z - az, d: 0 })),
        lampLights: render.lamps ?? 0,
        search: globalThis.location?.search ?? '',
      })
    : null;
  if (daylight && water) daylight.setWater(water.view);
  /** Который час в момент t: по нему живут звери. */
  const hourNow = (t) => daylight?.hour(t) ?? 12;

  return { daylight, hourNow };
}
