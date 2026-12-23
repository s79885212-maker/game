// Смена дня и ночи: общие часы мира и свет по часу (data/daycycle.json). Одно правило на песочницу, Unity и снимки:
// по часу выходит, где солнце и луна, каким цветом свет, тень, небо, дымка и облака, есть ли звёзды, как ярки огни.
// C# повторяет эти формулы (Runtime/Core/World/DayCycle.cs), сверка — npm run golden:day.
//
// Ясный день не задан отдельно: чего в фазе нет, то берётся из look.json. Поэтому днём картинка ровно та, по которой
// принимают арт. Путь солнца тоже выведен из look.json: он проходит точно через заданные там высоту и азимут.
//
// Свет один: днём это солнце, ночью луна. Меняются они у горизонта, где сила света (contrast) падает до нуля:
// освещённая сторона и тень там одного цвета, и поворот света с запада на восток не виден.
//
// Цвета — [r, g, b] 0..1 в sRGB, как в файле. Направления — к светилу, в осях области: x на восток, y вверх, z на юг.

import type { LookParams } from './look.ts';

export type RGB = [number, number, number];
export type Dir = [number, number, number];

export interface DayPhase {
  id: string;
  name: string;
  /** С какого по какой час фаза стоит целиком (ночь — через полночь). */
  hours: [number, number];
  light?: { color: string; intensity: number };
  shadow?: string;
  ambient?: number;
  rim?: number;
  sky?: { zenith: string; horizon: string };
  fog?: { color: string; near: number; far: number };
  clouds?: { color: string; shade: string };
  water?: string;
  stars: number;
  glow: number;
}

export interface DayParams {
  dayMinutes: number;
  nightBrightness: number;
  startHour: number;
  dawn: [number, number];
  dusk: [number, number];
  sun: { minElevation: number; fade: number; disk: { size: number } };
  moon: { elevation: number; disk: { color: string; size: number } };
  lamps: { on: number; max: number; kinds: Record<string, LampKind> };
  phases: DayPhase[];
}

/** Огонь, освещающий землю вокруг: фонарь, костёр. */
export interface LampKind {
  color: string;
  height: number;
  reach: number;
  power: number;
  flicker: number;
}

/** Вид мира в один час. Цвета sRGB 0..1. */
export interface DayLook {
  hour: number;
  /** Главная фаза сейчас: id. */
  phase: string;
  /** Насколько сейчас ночь по цвету, 0..1. */
  night: number;
  /** Где солнце и луна на небе (могут быть под горизонтом). */
  sun: Dir;
  moon: Dir;
  /** Цвет солнца на небе и зарева вокруг него. */
  sunColor: RGB;
  /** Главный свет: moon — светит луна; dir — откуда (не ниже minElevation); contrast 0..1 — сила света и теней. */
  light: { moon: boolean; dir: Dir; color: RGB; intensity: number; contrast: number };
  shadow: RGB;
  ambient: number;
  rim: number;
  zenith: RGB;
  horizon: RGB;
  fog: { color: RGB; near: number; far: number };
  clouds: { color: RGB; shade: RGB };
  /** На что умножается цвет самой воды (белый — как днём). */
  water: RGB;
  stars: number;
  glow: number;
}

export interface DayCycle {
  params: DayParams;
  /** Час, в который солнце стоит ровно как в look.json: эталон ясного дня. */
  referenceHour: number;
  /** Вид в час hour. out — куда записать (чтобы не создавать объекты каждый кадр). */
  at(hour: number, out?: DayLook): DayLook;
}

const DEG = Math.PI / 180;
/** Час в пределах суток 0..24. */
export const wrapHour = (h: number) => ((h % 24) + 24) % 24;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** #rrggbb → 0..1. */
export function hexRgb(hex: string): RGB {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/** Который час через seconds настоящих секунд после startHour; dayMinutes 0 — время стоит. */
export function hourAt(seconds: number, startHour: number, dayMinutes: number): number {
  return wrapHour(dayMinutes > 0 ? startHour + (seconds / 60 / dayMinutes) * 24 : startHour);
}

/** Направление к точке неба: высота и азимут (0 — север, 90 — восток), градусы. */
export function skyDir(elevation: number, azimuth: number): Dir {
  const e = elevation * DEG, a = azimuth * DEG;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/** Фаза со всеми числами: свои или из look.json. */
interface Full {
  id: string;
  from: number;
  to: number;
  light: RGB;
  intensity: number;
  shadow: RGB;
  ambient: number;
  rim: number;
  zenith: RGB;
  horizon: RGB;
  fog: RGB;
  near: number;
  far: number;
  cloud: RGB;
  cloudShade: RGB;
  water: RGB;
  stars: number;
  glow: number;
}

function fullPhase(p: DayPhase, look: LookParams, params: DayParams): Full {
  // Яркость ночи — множитель света, поэтому считаем в линейном цвете; ярче белого цвет не бывает.
  const k = p.id === 'night' ? params.nightBrightness : 1;
  const c = (hex: string): RGB => (k === 1 ? hexRgb(hex) : (hexRgb(hex).map((v) => Math.min(1, toSrgb(toLinear(v) * k))) as RGB));
  return {
    id: p.id,
    from: p.hours[0],
    to: p.hours[1],
    light: hexRgb(p.light?.color ?? look.sun.color),
    intensity: (p.light?.intensity ?? look.sun.intensity) * k,
    shadow: c(p.shadow ?? look.toon.shadowColor),
    ambient: p.ambient ?? look.toon.ambient,
    rim: p.rim ?? look.toon.rim.strength,
    zenith: c(p.sky?.zenith ?? look.sky.zenith),
    horizon: c(p.sky?.horizon ?? look.sky.horizon),
    fog: c(p.fog?.color ?? look.sky.fog.color),
    near: p.fog?.near ?? look.sky.fog.near,
    far: p.fog?.far ?? look.sky.fog.far,
    cloud: c(p.clouds?.color ?? look.clouds.color),
    cloudShade: c(p.clouds?.shade ?? look.clouds.shade),
    water: hexRgb(p.water ?? '#ffffff'),
    stars: p.stars,
    glow: p.glow,
  };
}

/** Пустой вид: сюда пишет at. */
export function emptyLook(): DayLook {
  const c = (): RGB => [0, 0, 0];
  return {
    hour: 0, phase: '', night: 0, sun: [0, 1, 0], moon: [0, 1, 0], sunColor: c(),
    light: { moon: false, dir: [0, 1, 0], color: c(), intensity: 0, contrast: 0 },
    shadow: c(), ambient: 0, rim: 0, zenith: c(), horizon: c(),
    fog: { color: c(), near: 0, far: 0 }, clouds: { color: c(), shade: c() }, water: c(), stars: 0, glow: 1,
  };
}

export function createDayCycle(params: DayParams, look: LookParams): DayCycle {
  const phases = params.phases.map((p) => fullPhase(p, look, params));
  const night = phases.find((p) => p.id === 'night')!;
  const rise = (params.dawn[0] + params.dawn[1]) / 2;
  const set = (params.dusk[0] + params.dusk[1]) / 2;
  const dayLength = set - rise;

  // Путь солнца — круг с востока на запад, наклонённый к югу. Угол вдоль пути a: 0 — восход, 180° — закат.
  // Наклон выводим из места в look.json: x = cos a, вверх = sin a · up, на юг = sin a · south.
  const ref = skyDir(look.sun.elevation, look.sun.azimuth);
  const across = Math.hypot(ref[1], ref[2]);
  const sunUp = ref[1] / across, sunSouth = ref[2] / across;
  const moonUp = Math.sin(params.moon.elevation * DEG), moonSouth = Math.cos(params.moon.elevation * DEG);
  const referenceHour = wrapHour(rise + (Math.acos(ref[0]) / Math.PI) * dayLength);

  const arc = (out: Dir, a: number, up: number, south: number) => {
    out[0] = Math.cos(a);
    out[1] = Math.sin(a) * up;
    out[2] = Math.sin(a) * south;
  };
  const minUp = Math.sin(params.sun.minElevation * DEG);
  const mixRgb = (out: RGB, a: RGB, b: RGB, k: number) => {
    for (let i = 0; i < 3; i++) out[i] = mix(a[i], b[i], k);
  };

  function at(hour: number, out: DayLook = emptyLook()): DayLook {
    const h = wrapHour(hour);
    out.hour = h;

    // Между какими фазами час и насколько вторая уже наступила.
    let a = phases[phases.length - 1], b = a, k = 0;
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i], q = phases[(i + 1) % phases.length];
      const hold = wrapHour(p.to - p.from), since = wrapHour(h - p.from), gap = wrapHour(q.from - p.to);
      if (since <= hold) {
        a = b = p;
        k = 0;
        break;
      }
      if (since < hold + gap) {
        a = p;
        b = q;
        k = smooth((since - hold) / gap);
        break;
      }
    }
    out.phase = k < 0.5 ? a.id : b.id;
    out.night = (a.id === 'night' ? 1 - k : 0) + (b.id === 'night' ? k : 0);

    // Солнце и луна. Ночью солнце идёт под землёй, днём — луна.
    const day = wrapHour(h - rise);
    const sunAngle = day <= dayLength ? (day / dayLength) * Math.PI : Math.PI + ((day - dayLength) / (24 - dayLength)) * Math.PI;
    arc(out.sun, sunAngle, sunUp, sunSouth);
    arc(out.moon, sunAngle - Math.PI, moonUp, moonSouth);
    const L = out.light;
    L.moon = day > dayLength;
    const body = L.moon ? out.moon : out.sun;
    // Луна набирает силу вместе с ночью: пока небо закатное, её свет был бы темнее тени.
    L.contrast = smooth(Math.asin(clamp01(body[1])) / DEG / params.sun.fade) * (L.moon ? out.night : 1);
    // Не ниже minElevation: тот же азимут, но выше.
    const up = Math.max(body[1], minUp);
    const flat = Math.hypot(body[0], body[2]) || 1;
    const side = Math.sqrt(1 - up * up) / flat;
    L.dir[0] = body[0] * side;
    L.dir[1] = up;
    L.dir[2] = body[2] * side;

    mixRgb(out.sunColor, a.light, b.light, k);
    // У луны свой цвет всю ночь; цвета рассвета и заката — это солнце.
    mixRgb(L.color, L.moon ? night.light : a.light, L.moon ? night.light : b.light, k);
    L.intensity = L.moon ? night.intensity : mix(a.intensity, b.intensity, k);
    mixRgb(out.shadow, a.shadow, b.shadow, k);
    out.ambient = mix(a.ambient, b.ambient, k);
    out.rim = mix(a.rim, b.rim, k);
    mixRgb(out.zenith, a.zenith, b.zenith, k);
    mixRgb(out.horizon, a.horizon, b.horizon, k);
    mixRgb(out.fog.color, a.fog, b.fog, k);
    out.fog.near = mix(a.near, b.near, k);
    out.fog.far = mix(a.far, b.far, k);
    mixRgb(out.clouds.color, a.cloud, b.cloud, k);
    mixRgb(out.clouds.shade, a.cloudShade, b.cloudShade, k);
    mixRgb(out.water, a.water, b.water, k);
    out.stars = mix(a.stars, b.stars, k);
    out.glow = mix(a.glow, b.glow, k);
    return out;
  }

  return { params, referenceHour, at };
}

/** Насколько разгорелись огни у дорог: днём 0, ночью 1. */
export const lampsLit = (night: number, on: number) => smooth((night - on) / Math.max(1e-6, 1 - on));

/** Свет огня на расстоянии d: 1 рядом, 0 у края reach; мягкий, без резкой границы. */
export const lampFalloff = (d: number, reach: number) => clamp01(1 - (d / reach) ** 2) ** 2;

/** Дрожь пламени: множитель около 1. t — секунды, seed — свой у каждого огня. */
export const lampFlicker = (t: number, seed: number, flicker: number) =>
  1 + flicker * (0.6 * Math.sin(t * 7.3 + seed * 5.1) + 0.4 * Math.sin(t * 12.7 + seed * 9.7));

/** Сколько света на белой площадке: на свету (lit) и в тени (shade), линейные r, g, b — как в шейдере OpenFWToon.hlsl. */
export interface WhiteLight {
  lit: RGB;
  shade: RGB;
}
export function whiteLight(d: DayLook, look: LookParams, out: WhiteLight = { lit: [0, 0, 0], shade: [0, 0, 0] }): WhiteLight {
  const toon = hexRgb(look.toon.lightColor);
  for (let i = 0; i < 3; i++) {
    const sky = toLinear(d.zenith[i]) * d.ambient;
    const shadow = toLinear(d.shadow[i]);
    const sun = toLinear(d.light.color[i]) * d.light.intensity * toLinear(toon[i]);
    out.shade[i] = shadow + sky;
    out.lit[i] = mix(shadow, sun, d.light.contrast) + sky;
  }
  return out;
}

const COLOR = /^#[0-9a-f]{6}$/i;

/** Проверка data/daycycle.json. propKinds — виды из props.json. Пустой список — всё в порядке. */
export function validateDayCycle(p: DayParams, look: LookParams, propKinds?: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const need = (ok: boolean, msg: string) => {
    if (!ok) problems.push(msg);
  };
  const color = (v: unknown, path: string) => need(typeof v === 'string' && COLOR.test(v), `${path}: цвет в виде #rrggbb`);
  const hour = (v: unknown) => typeof v === 'number' && v >= 0 && v < 24;
  need(p.dayMinutes >= 0, 'dayMinutes: минут на сутки, 0 — время стоит');
  need(p.nightBrightness >= 0.6 && p.nightBrightness <= 1.6, 'nightBrightness: 0.6..1.6 (ночь светлая, а не чёрная)');
  need(hour(p.startHour), 'startHour: 0..24');
  for (const k of ['dawn', 'dusk'] as const) need(Array.isArray(p[k]) && p[k].length === 2 && hour(p[k][0]) && hour(p[k][1]) && p[k][0] < p[k][1], `${k}: [начало, конец], часы`);
  need(p.dawn?.[1] <= p.dusk?.[0], 'dawn: рассвет должен кончиться раньше заката');
  need(p.sun?.minElevation > 0 && p.sun?.minElevation <= 30, 'sun.minElevation: 0..30°');
  need(p.sun?.fade > 0 && p.sun?.fade <= 20, 'sun.fade: 0..20°');
  need(p.moon?.elevation >= 20 && p.moon?.elevation <= 80, 'moon.elevation: 20..80°');
  color(p.moon?.disk?.color, 'moon.disk.color');
  for (const k of ['sun', 'moon'] as const) need(p[k]?.disk?.size > 0 && p[k]?.disk?.size <= 6, `${k}.disk.size: 0..6°`);
  const lamps = p.lamps;
  need(lamps?.on >= 0 && lamps?.on < 1, 'lamps.on: 0..1');
  need(Number.isInteger(lamps?.max) && lamps.max >= 0 && lamps.max <= 8, 'lamps.max: целое 0..8');
  for (const [id, l] of Object.entries(lamps?.kinds ?? {})) {
    need(propKinds === undefined || propKinds.has(id), `lamps.kinds.${id}: нет такого вида в props.json`);
    color(l.color, `lamps.kinds.${id}.color`);
    need(l.height >= 0 && l.reach > 0 && l.reach <= 30, `lamps.kinds.${id}: height ≥ 0, reach 0..30 м`);
    need(l.power >= 0 && l.power <= 4, `lamps.kinds.${id}.power: 0..4`);
    need(l.flicker >= 0 && l.flicker <= 0.3, `lamps.kinds.${id}.flicker: 0..0.3 (без вспышек)`);
  }
  // Путь солнца выводится из look.json: оно должно стоять на юге, иначе наклона нет.
  need(skyDir(look.sun.elevation, look.sun.azimuth)[2] > 0, 'look.json → sun.azimuth: солнце на южной стороне, 90..270');

  need(Array.isArray(p.phases) && p.phases.length >= 2, 'phases: не меньше двух');
  if (!Array.isArray(p.phases)) return problems;
  for (const id of ['day', 'night']) need(p.phases.filter((f) => f.id === id).length === 1, `phases: одна фаза «${id}»`);
  let total = 0;
  p.phases.forEach((f, i) => {
    const at = `phases.${f.id}`;
    need(hour(f.hours?.[0]) && hour(f.hours?.[1]), `${at}.hours: [с, по], часы`);
    const next = p.phases[(i + 1) % p.phases.length];
    const gap = wrapHour((next.hours?.[0] ?? 0) - (f.hours?.[1] ?? 0));
    need(gap >= 0.25, `${at}: до следующей фазы не меньше четверти часа, иначе свет прыгнет`);
    total += wrapHour((f.hours?.[1] ?? 0) - (f.hours?.[0] ?? 0)) + gap;
    if (f.light) {
      color(f.light.color, `${at}.light.color`);
      need(f.light.intensity > 0 && f.light.intensity <= 3, `${at}.light.intensity: 0..3`);
    }
    if (f.shadow !== undefined) color(f.shadow, `${at}.shadow`);
    if (f.water !== undefined) color(f.water, `${at}.water`);
    if (f.ambient !== undefined) need(f.ambient >= 0 && f.ambient <= 1, `${at}.ambient: 0..1`);
    if (f.rim !== undefined) need(f.rim >= 0 && f.rim <= 1, `${at}.rim: 0..1`);
    for (const k of ['zenith', 'horizon'] as const) if (f.sky) color(f.sky[k], `${at}.sky.${k}`);
    for (const k of ['color', 'shade'] as const) if (f.clouds) color(f.clouds[k], `${at}.clouds.${k}`);
    if (f.fog) {
      color(f.fog.color, `${at}.fog.color`);
      need(f.fog.near < f.fog.far, `${at}.fog: near < far`);
      need(f.fog.far <= look.sky.fog.far, `${at}.fog.far: не дальше look.json → sky.fog.far (дальше ничего не рисуется)`);
    }
    need(f.stars >= 0 && f.stars <= 1, `${at}.stars: 0..1`);
    need(f.glow >= 0 && f.glow <= 3, `${at}.glow: 0..3`);
  });
  need(Math.abs(total - 24) < 1e-6, 'phases: идут по порядку часов и вместе дают одни сутки');
  const day = p.phases.find((f) => f.id === 'day');
  if (day) {
    for (const k of ['light', 'shadow', 'ambient', 'rim', 'sky', 'fog', 'clouds', 'water'] as const) need(day[k] === undefined, `phases.day.${k}: ясный день — эталон, его цвета в look.json`);
    if (!problems.length) {
      const r = createDayCycle(p, look).referenceHour;
      need(r >= day.hours[0] && r <= day.hours[1], `phases.day.hours: внутри должен быть час эталона (${r.toFixed(2)})`);
    }
  }
  return problems;
}
