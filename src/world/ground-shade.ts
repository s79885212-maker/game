// Как выглядит земля вблизи: рисунок каждого вида земли с рельефом от солнца и объёмом, рваные границы между ними,
// скала на крутых склонах, дорога с колеями и клочьями травы. Числа — data/ground.json, рисунки — ground-drawings.ts.
//
// Это образец формул: те же самые шаги повторены в шейдерах — web/ground-material.js (GLSL, песочница) и
// engine/unity/…/Shaders/OpenFWGround.hlsl (Unity). Меняете здесь — поменяйте и там. По этому файлу рисуются
// снимки (npm run shots:nature), и по маске травы на дороге (roadGrass) ставятся живые пучки (paths.ts → pathTufts).

import type { Area } from './area.ts';
import { GROUND_LAYERS, STONE } from './ground-textures.ts';
import type { GroundLayer, GroundTexture } from './ground-textures.ts';

export type RGB = [number, number, number];

export interface GroundLayerParams {
  tile: number; relief: number; depth: number; seed: number; turn: boolean; under: number;
  base: string; dark: string; light: string; contrast: number; macro: number;
  accent?: string;
  low?: { color: string; to: number; shine: number };
}

export interface GroundParams {
  textures: { size: number; sizeWeb: number; seed: number };
  layers: Record<GroundLayer, GroundLayerParams>;
  surfaces: Record<string, GroundLayer>;
  blend: { warp: number; mix: number; far: number };
  steep: { slope: [number, number]; color: string };
  relief: { strength: number; lit: number; shade: number; shadow: string };
  sky: string;
  grassFar: number;
  road: {
    grass: { shift: number; clump: number; fray: number; blades: number; soft: number };
    middle: { from: number; amount: number };
    edgeShade: { width: number; strength: number };
    dry: { width: number; strength: number };
    rut: { depth: number; dark: number };
    bank: { depth: number; width: number; turf: number; far: number };
  };
  tufts: { perM2: number; reach: number; edge: [number, number]; middle: [number, number] };
}

/** Размер шума в мире: сколько метров занимает вся текстура (в ней 16 крупных пятен на сторону). */
export const NOISE_TILE = { broad: 72, clump: 14, fray: 4.6 };
/** Второй экземпляр рисунка повёрнут и чуть крупнее: вместе они прячут повтор плитки. */
export const TWIST = { cos: 0.8, sin: 0.6, scale: 1.31, shift: 0.37 };
/** Во сколько раз крупнее рисунок для среднего плана. */
export const MACRO_SCALE = 4.3;
/** На склонах плиты скалы крупнее: их видно издалека. */
export const CLIFF_ZOOM = 2.6;
/** Номер «рисунка нет» в карте земли. */
export const NO_LAYER = 255;

/** Поверхность → номер слоя (место в GROUND_LAYERS) или NO_LAYER. */
export function layerIndex(p: Pick<GroundParams, 'surfaces'>, surfaceId: string): number {
  const i = GROUND_LAYERS.indexOf(p.surfaces[surfaceId] ?? (surfaceId as GroundLayer));
  return i < 0 ? NO_LAYER : i;
}

/** Карта земли по узлам рельефа: цвет поверхности (0..255) и номер слоя — RGBA подряд, строка 0 — север. */
export function groundMap(p: Pick<GroundParams, 'surfaces'>, area: Area, surface: Uint8Array): Uint8Array {
  const by = area.surfaces.map((s) => [...[1, 3, 5].map((k) => parseInt(s.color.slice(k, k + 2), 16)), layerIndex(p, s.id)]);
  const out = new Uint8Array(surface.length * 4);
  for (let i = 0; i < surface.length; i++) out.set(by[surface[i]], i * 4);
  return out;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const clamp = (x: number, m: number) => Math.min(m, Math.max(-m, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const rgb01 = (hex: string): RGB => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255) as RGB;
const mix3 = (a: RGB, b: RGB, k: number): RGB => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const scale3 = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const mul3 = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

/** Текстура с уменьшенными копиями (mip): вдали рисунок усредняется, а не рябит. */
export interface MipTexture {
  levels: { size: number; data: Float32Array }[];
}

export function mipTexture(t: GroundTexture): MipTexture {
  const levels = [{ size: t.size, data: Float32Array.from(t.data, (v) => v / 255) }];
  while (levels[levels.length - 1].size > 1) {
    const a = levels[levels.length - 1];
    const n = a.size >> 1;
    const data = new Float32Array(n * n * 4);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        for (let c = 0; c < 4; c++) {
          const at = (i: number, j: number) => a.data[(x * 2 + i + (y * 2 + j) * a.size) * 4 + c];
          data[(x + y * n) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
        }
      }
    }
    levels.push({ size: n, data });
  }
  return { levels };
}

type Texel = [number, number, number, number];

function bilinear(l: { size: number; data: Float32Array }, u: number, v: number): Texel {
  const n = l.size;
  const x = (u - Math.floor(u)) * n - 0.5, y = (v - Math.floor(v)) * n - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const x0 = (ix + n) % n, x1 = (ix + 1) % n, y0 = ((iy + n) % n) * n, y1 = ((iy + 1) % n) * n;
  const out: Texel = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const top = mix(l.data[(x0 + y0) * 4 + c], l.data[(x1 + y0) * 4 + c], fx);
    const low = mix(l.data[(x0 + y1) * 4 + c], l.data[(x1 + y1) * 4 + c], fx);
    out[c] = mix(top, low, fy);
  }
  return out;
}

/** Точка текстуры в месте (x, z), м. tile — метров на текстуру, px — размер пикселя экрана на земле, м. */
export function sampleTexture(t: MipTexture, x: number, z: number, tile: number, px = 0): Texel {
  const lod = Math.min(t.levels.length - 1, Math.max(0, Math.log2(Math.max(1e-6, (px / tile) * t.levels[0].size))));
  const k = Math.floor(lod), f = lod - k;
  const a = bilinear(t.levels[k], x / tile, z / tile);
  if (f < 0.01 || k + 1 >= t.levels.length) return a;
  const b = bilinear(t.levels[k + 1], x / tile, z / tile);
  return [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f), mix(a[3], b[3], f)];
}

/** Рисунок слоя в точке: наклон (по осям рисунка), тон (0 — основной цвет), высота 0..1 и тень от соседних выступов. */
interface Detail { sx: number; sz: number; tone: number; height: number; shade: number }

const slopeOf = (v: number) => (v * 255 - 128) / 127;

/**
 * Место точки дороги: e — метров от края (минус — внутри), q — метров от середины колеи (минус — к середине дороги,
 * 9 — колей нет), (ax, az) — вбок от середины, turf — есть ли вокруг трава (1) или голая земля города (0).
 */
export interface RoadPoint { e: number; q: number; ax: number; az: number; turf: number }

export interface GroundShader {
  /** Цвет земли (0..1). n — нормаль, sun — куда солнце, px — размер пикселя на земле, м, view — от глаза к точке, dist — м. y — высота точки, м. */
  ground(x: number, y: number, z: number, n: RGB, sun: RGB, px: number, view: RGB, dist: number): RGB;
  /**
   * Цвет и непрозрачность дороги. Дорога утоплена ниже травы: лента лежит на уровне дёрна, а луч взгляда идёт
   * сквозь неё до дна.
   */
  road(x: number, z: number, r: RoadPoint, n: RGB, sun: RGB, px: number, view: RGB, dist: number): { rgb: RGB; alpha: number };
  /** Сколько метров до края травы на дороге: больше нуля — трава. */
  grass(x: number, z: number, e: number, q: number): number;
}

/** Маска травы на дороге: клочья у края и полоса между колеями. Больше нуля — трава, м. */
export function roadGrass(p: GroundParams['road'], e: number, q: number, clump: number, fray: number, broad: number, blade: number): number {
  const g = p.grass;
  const wobble = (fray - 0.5) * g.fray + (blade - 0.5) * g.blades;
  const side = e + g.shift + (clump - 0.5) * g.clump + wobble;
  // Посередине: трава только между колеями и только местами (broad — крупные пятна вдоль дороги).
  // Колею она не закрывает никогда — иначе дорогу не прочесть.
  const middle = -q - p.middle.from + Math.min(0, (broad - 1 + p.middle.amount) * 1.6) + wobble * 0.7;
  return Math.max(side, q > 5 ? -9 : middle);
}

/** Профиль колеи 0..1 по глубине: плавный жёлоб, снаружи — выдавленный валик (минус). half — половина ширины, м. */
export function rutProfile(q: number, half: number): number {
  const a = Math.abs(q) / half;
  return 1 - smooth(0.25, 1, a) - 0.3 * smooth(0.9, 1.35, a) * (1 - smooth(1.45, 2.3, a));
}

/** Шагов луча взгляда до дна дороги, уточнений и шагов луча к солнцу за тенью: больше — точнее и дороже. */
export const VIEW_STEPS = 6;
export const REFINE_STEPS = 4;
export const SUN_STEPS = 4;

/** Текстуры для шейдера: рисунки по порядку GROUND_LAYERS, шум и карта земли (groundMap) на сетке res с шагом cell. */
export interface GroundTextures { layers: MipTexture[]; noise: MipTexture; map: { data: Uint8Array; res: number; cell: number } }

/** Считает цвет земли. colors — цвета дороги (data/paths.json → colors), rutWidth — ширина колеи, м. Все цвета — sRGB 0..1. */
export function createGroundShader(p: GroundParams, tex: GroundTextures, colors: { center: string; worn: string; rut: string; edge: string }, rutWidth: number): GroundShader {
  const noise = (x: number, z: number, tile: number, px: number) => sampleTexture(tex.noise, x, z, tile, px);
  const shadow = rgb01(p.relief.shadow);
  const c = { center: rgb01(colors.center), worn: rgb01(colors.worn), rut: rgb01(colors.rut), edge: rgb01(colors.edge) };
  const sky = rgb01(p.sky);
  const table = GROUND_LAYERS.map((id) => {
    const l = p.layers[id], b = rgb01(l.base);
    return {
      ...l,
      dark3: rgb01(l.dark).map((v, k) => v / b[k]) as RGB,
      light3: rgb01(l.light).map((v, k) => v / b[k]) as RGB,
      accent3: l.accent ? rgb01(l.accent) : null,
      low3: l.low ? rgb01(l.low.color) : null,
    };
  });
  const EARTH = GROUND_LAYERS.indexOf('earth'), MEADOW = GROUND_LAYERS.indexOf('meadow'), ROCK = GROUND_LAYERS.indexOf('rock');
  const steepFrom = Math.cos((p.steep.slope[0] * Math.PI) / 180), steepTo = Math.cos((p.steep.slope[1] * Math.PI) / 180);
  const steepColor = rgb01(p.steep.color);

  /** Рисунок без объёма. broad — крупный шум: где какой из двух экземпляров. */
  function flat(k: number, x: number, z: number, broad: number, px: number, zoom = 1): { r: number; g: number; b: number; a: number } {
    const { turn } = table[k];
    const tile = table[k].tile * zoom;
    const a = sampleTexture(tex.layers[k], x, z, tile, px);
    if (!turn) return { r: slopeOf(a[0]), g: slopeOf(a[1]), b: a[2] - 0.502, a: a[3] };
    const s = TWIST.shift * tile * TWIST.scale;
    const b = sampleTexture(tex.layers[k], x * TWIST.cos - z * TWIST.sin + s, x * TWIST.sin + z * TWIST.cos + s, tile * TWIST.scale, px);
    // Крупными пятнами, а на границе — тот, что выше: травинка ложится поверх, а не просвечивает.
    const w = smooth(-0.12, 0.12, (b[3] - a[3]) * 0.6 + (broad - 0.5) * 2);
    const bx = slopeOf(b[0]), bz = slopeOf(b[1]);
    return {
      r: mix(slopeOf(a[0]), bx * TWIST.cos + bz * TWIST.sin, w),
      g: mix(slopeOf(a[1]), -bx * TWIST.sin + bz * TWIST.cos, w),
      b: mix(a[2], b[2], w) - 0.502,
      a: mix(a[3], b[3], w),
    };
  }

  /**
   * Рисунок слоя с объёмом. (x, z) — место на рисунке, view и sun — направления в его осях: третье число — поперёк
   * рисунка (вверх для земли). near — вблизи 1, вдали 0: там объёма не видно и он не считается.
   */
  function detail(k: number, x: number, z: number, broad: number, px: number, view: RGB, sun: RGB, near: number, zoom = 1): Detail {
    const l = table[k];
    const deep = l.depth * near * zoom;
    let d = flat(k, x, z, broad, px, zoom);
    if (deep > 0) {
      // Низины видны со сдвигом: взгляд проходит над ними дальше. Два уточнения — и камень закрывает шов за собой.
      const kx = view[0] / Math.max(0.3, -view[1]), kz = view[2] / Math.max(0.3, -view[1]);
      let h = d.a;
      for (let i = 0; i < 2; i++) {
        const t = (1 - h) * deep;
        d = flat(k, x + kx * t, z + kz * t, broad, px, zoom);
        h = mix(h, d.a, 0.6);
      }
      const t = (1 - h) * deep;
      x += kx * t;
      z += kz * t;
    }
    let shade = 0;
    if (deep > 0) {
      // Тень: выше ли рисунок на пути к солнцу.
      const run = (deep * 0.45) / Math.max(0.25, sun[1]);
      const up = flat(k, x + sun[0] * run, z + sun[2] * run, broad, px, zoom).a;
      shade = smooth(0.1, 0.4, up - d.a - 0.2) * near;
    }
    const wide = l.macro > 0 ? (sampleTexture(tex.layers[k], x + 0.31 * l.tile, z + 0.67 * l.tile, l.tile * zoom * MACRO_SCALE, px)[2] - 0.502) * l.macro : 0;
    return { sx: d.r, sz: d.g, tone: d.b + wide, height: d.a, shade };
  }

  /** Цвет слоя: тон, второй и третий цвета. under — насколько темнее под живой травой. */
  function paint(k: number, base: RGB, d: Detail, under: number, view: RGB, n: RGB, accent = 0.85): RGB {
    const l = table[k];
    const t = (d.tone - under * l.under * (1 - d.height * 0.6)) * 2 * l.contrast;
    let rgb = mul3(mul3(base, mix3([1, 1, 1], l.dark3, clamp01(-t))), mix3([1, 1, 1], l.light3, clamp01(t)));
    if (l.accent3) rgb = mix3(rgb, scale3(l.accent3, 1 + d.tone), smooth(STONE - 0.03, STONE + 0.03, d.height) * accent);
    if (l.low && l.low3) {
      const w = 1 - smooth(l.low.to - 0.05, l.low.to + 0.05, d.height);
      // Лужа отражает небо, тем сильнее, чем ниже взгляд.
      const glance = Math.pow(1 - clamp01(-(view[0] * n[0] + view[1] * n[1] + view[2] * n[2])), 3);
      rgb = mix3(rgb, mix3(scale3(l.low3, 1 + d.tone), sky, l.low.shine * (0.25 + 0.75 * glance)), w * 0.9);
    }
    return rgb;
  }

  /** Рельеф: наклон bump светлеет к солнцу и уходит в холодную тень от него. Мягкими ступенями, как весь свет игры. */
  function relief(rgb: RGB, bump: RGB, n: RGB, sun: RGB, shade = 0): RGB {
    const k = p.relief.strength;
    const v: RGB = [n[0] + bump[0] * k, n[1] + bump[1] * k, n[2] + bump[2] * k];
    const l = Math.hypot(v[0], v[1], v[2]);
    const delta = (v[0] * sun[0] + v[1] * sun[1] + v[2] * sun[2]) / l - (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
    const lit = 1 + smooth(0.02, 0.24, delta) * p.relief.lit * (1 - shade);
    const dark = Math.max(smooth(0.02, 0.26, -delta), shade) * p.relief.shade;
    return mul3(scale3(rgb, lit), mix3([1, 1, 1], shadow, dark));
  }

  /** Скала на склоне: рисунок проецируется сбоку (по x и по z), а не сверху — иначе он растянулся бы полосами. */
  function cliff(x: number, y: number, z: number, base: RGB, n: RGB, sun: RGB, broad: number, px: number, view: RGB, near: number): RGB {
    const ax = Math.pow(Math.abs(n[0]), 4), az = Math.pow(Math.abs(n[2]), 4);
    const w = ax / Math.max(1e-5, ax + az);
    // Оси бока: вдоль склона по горизонтали, вниз по y; «вверх» рисунка — наружу из склона.
    const sx = Math.sign(n[0]) || 1, sz = Math.sign(n[2]) || 1;
    const a = detail(ROCK, z, -y, broad, px, [view[2], view[0] * sx, -view[1]], [sun[2], sun[0] * sx, -sun[1]], near, CLIFF_ZOOM);
    const b = detail(ROCK, x, -y, broad, px, [view[0], view[2] * sz, -view[1]], [sun[0], sun[2] * sz, -sun[1]], near, CLIFF_ZOOM);
    const m = (k: 'sx' | 'sz' | 'tone' | 'height' | 'shade') => mix(b[k], a[k], w);
    const d: Detail = { sx: 0, sz: 0, tone: m('tone'), height: m('height'), shade: m('shade') };
    return relief(paint(ROCK, base, d, 0, view, n, 0.45), [b.sx * (1 - w), -m('sz'), a.sx * w], n, sun, d.shade);
  }

  const { map } = tex;
  const texel = (ix: number, iz: number) => (Math.min(map.res - 1, Math.max(0, ix)) + Math.min(map.res - 1, Math.max(0, iz)) * map.res) * 4;

  /** Два главных вида земли рядом: место их узлов в карте и доля второго (0..0,5). Границу рвёт шум. */
  function around(x: number, z: number, wx: number, wz: number): [number, number, number] {
    const u = (x + (wx - 0.5) * p.blend.warp) / map.cell, v = (z + (wz - 0.5) * p.blend.warp) / map.cell;
    const ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz;
    const at = [texel(ix, iz), texel(ix + 1, iz), texel(ix, iz + 1), texel(ix + 1, iz + 1)];
    const w = [(1 - fx) * (1 - fz), fx * (1 - fz), (1 - fx) * fz, fx * fz];
    const same = (a: number, b: number) => map.data[at[a]] === map.data[at[b]] && map.data[at[a] + 1] === map.data[at[b] + 1] && map.data[at[a] + 3] === map.data[at[b] + 3];
    // Вес узла — вместе с такими же соседями.
    const sum = w.map((_, i) => w.reduce((s, q, j) => s + (same(i, j) ? q : 0), 0));
    let a = 0;
    for (let i = 1; i < 4; i++) if (sum[i] > sum[a]) a = i;
    let b = -1;
    for (let i = 0; i < 4; i++) if (!same(i, a) && (b < 0 || sum[i] > sum[b])) b = i;
    return b < 0 ? [at[a], at[a], 0] : [at[a], at[b], sum[b] / (sum[a] + sum[b])];
  }

  const grass = (x: number, z: number, e: number, q: number) =>
    roadGrass(p.road, e, q, noise(x, z, NOISE_TILE.clump, 0)[0], noise(x, z, NOISE_TILE.fray, 0)[1], noise(x, z, NOISE_TILE.broad, 0)[2], 0.5);

  return {
    grass,
    ground(x, y, z, n, sun, px, view, dist) {
      const broad = noise(x, z, NOISE_TILE.broad, px)[0];
      const clump = noise(x, z, NOISE_TILE.clump, px);
      const near = 1 - smooth(p.blend.far * 0.6, p.blend.far, dist);
      // Рядом с героем земля под живой травой в тени: тёмный низ и светлые кончики дают траве толщину.
      const under = 1 - smooth(p.grassFar * 0.6, p.grassFar, dist);
      // Скала выходит из земли рваными языками, а не просвечивает сквозь траву.
      const slope = 1 - smooth(steepTo, steepFrom, n[1]);
      const steep = smooth(0.35, 0.65, slope + (clump[1] + noise(x, z, NOISE_TILE.fray, px)[0] - 1) * 4 * slope * (1 - slope));

      /** Один вид земли: цвет и высота рисунка (по ней он ложится на соседний). */
      const one = (i: number): { rgb: RGB; height: number } => {
        const base: RGB = [map.data[i] / 255, map.data[i + 1] / 255, map.data[i + 2] / 255];
        const k = map.data[i + 3];
        if (k === NO_LAYER) return { rgb: base, height: 0.3 };
        const d = detail(k, x, z, broad, px, view, sun, near);
        return { rgb: relief(paint(k, base, d, under, view, n), [d.sx, 0, d.sz], n, sun, d.shade), height: d.height };
      };
      let rgb: RGB = [0, 0, 0];
      if (steep < 1) {
        const [ia, ib, share] = around(x, z, clump[3], clump[2]);
        const a = one(ia);
        rgb = a.rgb;
        const from = 0.5 - p.blend.mix;
        if (share > from) {
          const b = one(ib);
          rgb = mix3(a.rgb, b.rgb, smooth(-0.1, 0.1, ((share - 0.5) / p.blend.mix) * 0.6 + (b.height - a.height) * (share - from) / p.blend.mix));
        }
      }
      if (steep > 0) rgb = mix3(rgb, cliff(x, y, z, steepColor, n, sun, broad, px, view, near), steep);
      return rgb;
    },
    road(x, z, r, n, sun, px, view, dist) {
      const half = rutWidth / 2;
      const { bank, rut } = p.road;
      // Вдали объём не виден — считаем дорогу плоской.
      const near = 1 - smooth(bank.far * 0.6, bank.far, dist);

      /** Дно в точке со сдвигом (dx, dz) от луча: глубина под дёрном, м (минус — трава над ним), маска травы и место в колее. */
      const floor = (dx: number, dz: number) => {
        const side = dx * r.ax + dz * r.az;
        const e = r.e + side, q = r.q + (r.q > 5 ? 0 : side);
        const at: [number, number] = [x + dx, z + dz];
        const broad = noise(...at, NOISE_TILE.broad, px), clump = noise(...at, NOISE_TILE.clump, px), fray = noise(...at, NOISE_TILE.fray, px);
        // В городе вокруг голая земля: ни обрыва, ни травы посередине.
        const g = roadGrass(p.road, e, q + (1 - r.turf) * 9, clump[0], fray[1], broad[2], 0.5);
        const sunk = smooth(0, mix(0.4, bank.width, r.turf), -g);
        // Край колеи крошится, а не идёт по линейке; местами колея глубже, местами почти сошла.
        const wear = r.q > 5 ? 0 : mix(0.6, 1, smooth(0.35, 0.6, broad[1]));
        const inRut = r.q > 5 ? 0 : rutProfile(q + (clump[1] - 0.5) * 0.14 + (fray[2] - 0.5) * 0.1, half) * wear;
        const depth = (sunk * (bank.depth * r.turf + rut.depth * inRut + (fray[0] - 0.5) * 0.03) - smooth(0, 0.3, g) * bank.turf * r.turf) * near;
        return { g, sunk, inRut, depth, broad, clump };
      };

      const top = floor(0, 0);
      const blade = sampleTexture(tex.layers[MEADOW], x, z, table[MEADOW].tile, px)[3];
      const soft = Math.max(mix(0.35, p.road.grass.soft, r.turf), px);
      const alpha = 1 - smooth(-soft, soft, top.g + (blade - 0.5) * p.road.grass.blades * r.turf);
      if (alpha <= 0) return { rgb: c.edge, alpha: 0 };

      // Луч взгляда уходит под дёрн шагами, пока не упрётся в дно или в стенку.
      const down = 1 / Math.max(0.16, -view[1]);
      const deepest = (bank.depth + rut.depth + 0.015) * near;
      let hit = top, dx = 0, dz = 0;
      if (near > 0) {
        let prevT = 0;
        for (let k = 1; k <= VIEW_STEPS; k++) {
          const t = (deepest * k) / VIEW_STEPS;
          const f = floor(view[0] * down * t, view[2] * down * t);
          const gap = Math.max(0, f.depth) - t;
          if (gap <= 0) {
            // Дно между двумя шагами — уточняем делением пополам, иначе стенка обрыва идёт ступеньками.
            let lo = prevT, hi = t;
            for (let j = 0; j < REFINE_STEPS; j++) {
              const m = (lo + hi) / 2;
              if (Math.max(0, floor(view[0] * down * m, view[2] * down * m).depth) > m) lo = m;
              else hi = m;
            }
            dx = view[0] * down * hi;
            dz = view[2] * down * hi;
            break;
          }
          prevT = t;
        }
        hit = floor(dx, dz);
      }
      const hx = x + dx, hz = z + dz;

      const d = detail(EARTH, hx, hz, hit.broad[0], px, view, sun, 0);
      let rgb = mix3(c.center, c.worn, smooth(0.4, 0.7, hit.clump[2]) * 0.6);
      rgb = mix3(rgb, c.rut, clamp01(hit.inRut) * rut.dark);
      rgb = mix3(rgb, c.edge, smooth(-p.road.dry.width, 0, hit.g) * p.road.dry.strength * r.turf);
      rgb = paint(EARTH, rgb, d, 0, view, n);
      // Стенка обрыва под дёрном — сырая тёмная земля.
      rgb = mix3(rgb, scale3(c.rut, 0.95 + d.tone), smooth(0.1, 0.7, (1 - hit.sunk) * near) * 0.8 * r.turf);

      // Форма дна: наклон из соседних точек, дальше — обычный рельеф от солнца.
      let sx = d.sx, sz = d.sz;
      if (near > 0) {
        const s = 0.035;
        sx += clamp(-(Math.max(0, hit.depth) - Math.max(0, floor(dx + s, dz).depth)) / s, 0.9);
        sz += clamp(-(Math.max(0, hit.depth) - Math.max(0, floor(dx, dz + s).depth)) / s, 0.9);
      }
      rgb = relief(rgb, [sx, 0, sz], n, sun);

      // Тень от дёрна, травы на нём и края колеи: луч к солнцу поднимается со дна до верха травы.
      let shade = 0;
      if (near > 0) {
        const low = Math.max(0, hit.depth), rise = low + bank.turf * r.turf * near;
        const run = rise / Math.max(0.2, sun[1]);
        for (let k = 1; k <= SUN_STEPS; k++) {
          const t = (k - 0.5) / SUN_STEPS;
          const f = floor(dx + sun[0] * run * t, dz + sun[2] * run * t);
          shade = Math.max(shade, smooth(0.004, 0.035, low - rise * t - f.depth));
        }
      }
      const under = Math.max(shade * p.road.edgeShade.strength, (1 - smooth(0, p.road.edgeShade.width, -hit.g)) * p.road.edgeShade.strength * 0.6 * r.turf);
      rgb = mul3(rgb, mix3([1, 1, 1], scale3(shadow, 0.8), under));
      return { rgb, alpha };
    },
  };
}

/** Проверка data/ground.json. Пустой список — всё в порядке. */
export function validateGround(p: GroundParams, area: Area): string[] {
  const out: string[] = [];
  const pos = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const share = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;
  const color = (v: unknown) => /^#[0-9a-f]{6}$/i.test(String(v));
  for (const k of ['size', 'sizeWeb'] as const) {
    const s = p.textures?.[k];
    if (!pos(s) || !Number.isInteger(Math.log2(s)) || s < 64 || s > 2048) out.push(`ground: textures.${k} — степень двойки от 64 до 2048`);
  }
  // Порядок ключей не важен: номер слоя задаёт ground-drawings.ts.
  for (const id of GROUND_LAYERS) {
    const l = p.layers?.[id];
    if (!l) {
      out.push(`ground: нет слоя ${id}`);
      continue;
    }
    if (!pos(l.tile) || !pos(l.relief)) out.push(`ground: layers.${id} — tile и relief > 0`);
    if (!(l.depth >= 0 && l.depth <= 0.3)) out.push(`ground: layers.${id}.depth — от 0 до 0,3 м`);
    if (!color(l.base) || !color(l.dark) || !color(l.light) || (l.accent !== undefined && !color(l.accent))) out.push(`ground: layers.${id} — цвета #rrggbb`);
    if (!(l.contrast >= 0) || !(l.macro >= 0) || !share(l.under) || typeof l.turn !== 'boolean') out.push(`ground: layers.${id} — contrast и macro ≥ 0, under от 0 до 1, turn — да или нет`);
    if (l.low && (!color(l.low.color) || !share(l.low.to) || !share(l.low.shine))) out.push(`ground: layers.${id}.low — color, to и shine от 0 до 1`);
  }
  for (const id of Object.keys(p.layers ?? {})) if (!GROUND_LAYERS.includes(id as GroundLayer)) out.push(`ground: слоя ${id} нет в ground-drawings.ts`);
  for (const [id, l] of Object.entries(p.surfaces ?? {})) {
    if (!area.surfaces.some((s) => s.id === id)) out.push(`ground: в area.json нет поверхности ${id}`);
    if (!GROUND_LAYERS.includes(l)) out.push(`ground: surfaces.${id} — неизвестный слой ${l}`);
  }
  if (!(p.blend?.warp >= 0) || !(p.blend.mix > 0 && p.blend.mix <= 0.5) || !pos(p.blend.far)) out.push('ground: blend — warp ≥ 0, mix от 0 до 0,5, far > 0');
  if (!(p.steep?.slope?.[0] > 0 && p.steep.slope[1] > p.steep.slope[0] && p.steep.slope[1] < 90) || !color(p.steep.color)) out.push('ground: steep — slope [от, до] в градусах, color — цвет');
  if (!pos(p.grassFar)) out.push('ground: grassFar > 0');
  if (!color(p.sky)) out.push('ground: sky — цвет #rrggbb');
  const r = p.relief;
  if (!(r?.strength >= 0) || !share(r?.lit) || !share(r?.shade) || !color(r?.shadow)) out.push('ground: relief — strength ≥ 0, lit и shade от 0 до 1, shadow — цвет');
  const g = p.road?.grass;
  if (!g || [g.clump, g.fray, g.blades].some((v) => !(v >= 0)) || !pos(g.soft) || typeof g.shift !== 'number') out.push('ground: road.grass — shift, clump, fray, blades (≥ 0) и soft (> 0), м');
  if (!share(p.road?.middle?.amount) || !(p.road.middle.from >= 0)) out.push('ground: road.middle — from ≥ 0, amount от 0 до 1');
  if (!pos(p.road?.edgeShade?.width) || !share(p.road.edgeShade.strength)) out.push('ground: road.edgeShade — width > 0, strength от 0 до 1');
  if (!pos(p.road?.dry?.width) || !share(p.road.dry.strength)) out.push('ground: road.dry — width > 0, strength от 0 до 1');
  if (!(p.road?.rut?.depth >= 0) || !share(p.road.rut.dark)) out.push('ground: road.rut — depth ≥ 0, dark от 0 до 1');
  const k = p.road?.bank;
  if (!(k?.depth >= 0 && k.depth <= 0.3) || !pos(k.width) || !(k.turf >= 0) || !pos(k.far)) out.push('ground: road.bank — depth от 0 до 0,3, width и far > 0, turf ≥ 0, м');
  const f = p.tufts;
  if (!(f?.perM2 >= 0) || !(f.reach >= 0) || [f.edge, f.middle].some((s) => !(s?.[0] > 0 && s[1] >= s[0]))) out.push('ground: tufts — perM2 и reach ≥ 0, edge и middle — [мин, макс] > 0');
  return out;
}

