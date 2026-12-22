// Как выглядит земля вблизи: рисунок луга и утоптанной земли, рельеф от солнца, дорога с колеями, камешками
// и клочьями травы. Числа — data/ground.json, текстуры — ground-textures.ts.
//
// Это образец формул: те же самые шаги повторены в шейдерах — web/ground-material.js (GLSL, песочница) и
// engine/unity/…/Shaders/OpenFWGround.hlsl (Unity). Меняете здесь — поменяйте и там. По этому файлу рисуются
// снимки (npm run shots:nature), и по маске травы на дороге (roadGrass) ставятся живые пучки (paths.ts → pathTufts).

import type { Area } from './area.ts';
import { STONE } from './ground-textures.ts';
import type { GroundLayer, GroundTexture } from './ground-textures.ts';

type RGB = [number, number, number];

export interface GroundTones { base: string; dark: string; light: string; contrast: number; macro: number }

export interface GroundParams {
  textures: { size: number; sizeWeb: number; seed: number; layers: Record<GroundLayer, { tile: number; relief: number; seed: number }> };
  tones: Record<GroundLayer, GroundTones>;
  relief: { strength: number; lit: number; shade: number; shadow: string };
  road: {
    grass: { shift: number; clump: number; fray: number; blades: number; soft: number };
    middle: { from: number; amount: number };
    edgeShade: { width: number; strength: number };
    dry: { width: number; strength: number };
    rut: { depth: number; dark: number };
    bank: { depth: number; width: number; turf: number; far: number };
    stone: string;
  };
  under: { strength: number; far: number };
  tufts: { perM2: number; reach: number; edge: [number, number]; middle: [number, number] };
}

export const GROUND_LAYERS: GroundLayer[] = ['meadow', 'earth'];

/** Размер шума в мире: сколько метров занимает вся текстура (в ней 16 крупных пятен на сторону). */
export const NOISE_TILE = { broad: 72, clump: 14, fray: 4.6 };
/** Второй экземпляр рисунка повёрнут и чуть крупнее: вместе они прячут повтор плитки. */
export const TWIST = { cos: 0.8, sin: 0.6, scale: 1.31, shift: 0.37 };
/** Во сколько раз крупнее рисунок для среднего плана. */
export const MACRO_SCALE = 4.3;

/** Поверхность → вес слоёв одним числом: 1 — луг, 0 — земля, 0,5 — рисунка нет (остальные поверхности). */
export function layerCode(surfaceId: string): number {
  return surfaceId === 'meadow' ? 1 : surfaceId === 'earth' ? 0 : 0.5;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const clamp = (x: number, m: number) => Math.min(m, Math.max(-m, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const rgb01 = (hex: string): RGB => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255) as RGB;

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

/** Рисунок слоя в точке: наклон (по x и z), тон и высота 0..1. */
interface Detail { sx: number; sz: number; tone: number; height: number }

const slopeOf = (v: number) => (v * 255 - 128) / 127;

/** Место точки дороги: e — метров от края (минус — внутри), q — метров от середины колеи (минус — к середине дороги, 9 — колей нет). */
export interface RoadPoint { e: number; q: number; ax: number; az: number }

export interface GroundShader {
  /** Цвет земли слоя: albedo — цвет места (0..1), code — layerCode, n — нормаль, sun — куда солнце. */
  ground(x: number, z: number, albedo: RGB, code: number, n: RGB, sun: RGB, px: number, dist?: number): RGB;
  /**
   * Цвет и непрозрачность дороги. view — откуда смотрим: единичный вектор от глаза к точке, dist — расстояние, м.
   * Дорога утоплена ниже травы: лента лежит на уровне дёрна, а луч взгляда идёт сквозь неё до дна.
   */
  road(x: number, z: number, r: RoadPoint, n: RGB, sun: RGB, px: number, view: RGB, dist: number): { rgb: RGB; alpha: number };
  /** Сколько метров до края травы на дороге: больше нуля — трава. blade — высота травы в текстуре 0..1. */
  grass(x: number, z: number, e: number, q: number, blade?: number, px?: number): number;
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

/**
 * Считает цвет земли. tex — текстуры с mip, colors — цвета дороги (data/paths.json → colors), rutWidth — ширина
 * колеи, м. Все цвета — sRGB 0..1.
 */
export function createGroundShader(p: GroundParams, tex: Record<GroundLayer, MipTexture> & { noise: MipTexture }, colors: { center: string; worn: string; rut: string; edge: string }, rutWidth: number): GroundShader {
  const noise = (x: number, z: number, tile: number, px: number) => sampleTexture(tex.noise, x, z, tile, px);
  const shadow = rgb01(p.relief.shadow);
  const c = { center: rgb01(colors.center), worn: rgb01(colors.worn), rut: rgb01(colors.rut), edge: rgb01(colors.edge), stone: rgb01(p.road.stone) };
  const ratio = Object.fromEntries(GROUND_LAYERS.map((l) => {
    const t = p.tones[l], b = rgb01(t.base);
    return [l, { dark: rgb01(t.dark).map((v, k) => v / b[k]) as RGB, light: rgb01(t.light).map((v, k) => v / b[k]) as RGB }];
  })) as Record<GroundLayer, { dark: RGB; light: RGB }>;

  function detail(layer: GroundLayer, x: number, z: number, broad: number, px: number): Detail {
    const { tile } = p.textures.layers[layer];
    const a = sampleTexture(tex[layer], x, z, tile, px);
    const s = TWIST.shift * tile * TWIST.scale;
    const b = sampleTexture(tex[layer], x * TWIST.cos - z * TWIST.sin + s, x * TWIST.sin + z * TWIST.cos + s, tile * TWIST.scale, px);
    // Где какой экземпляр: крупными пятнами, а на границе — тот, что выше (травинка ложится поверх, а не просвечивает).
    const w = smooth(-0.12, 0.12, (b[3] - a[3]) * 0.6 + (broad - 0.5) * 2);
    const bx = slopeOf(b[0]), bz = slopeOf(b[1]);
    const far = sampleTexture(tex[layer], x + 0.31 * tile, z + 0.67 * tile, tile * MACRO_SCALE, px)[2] - 0.502;
    return {
      sx: mix(slopeOf(a[0]), bx * TWIST.cos + bz * TWIST.sin, w),
      sz: mix(slopeOf(a[1]), -bx * TWIST.sin + bz * TWIST.cos, w),
      tone: mix(a[2], b[2], w) - 0.502 + far * p.tones[layer].macro,
      height: mix(a[3], b[3], w),
    };
  }

  /** Цвет по тону: ниже нуля — к тёмному оттенку слоя, выше — к светлому. */
  function tinted(layer: GroundLayer, base: RGB, tone: number): RGB {
    const k = tone * 2 * p.tones[layer].contrast;
    const r = ratio[layer];
    const d = clamp01(-k), l = clamp01(k);
    return base.map((v, i) => v * mix(1, r.dark[i], d) * mix(1, r.light[i], l)) as RGB;
  }

  /** Рельеф: наклон (sx, sz) светлеет к солнцу и уходит в холодную тень от него. Мягкими ступенями, как весь свет игры. */
  function relief(rgb: RGB, sx: number, sz: number, n: RGB, sun: RGB): RGB {
    const v: RGB = [n[0] + sx * p.relief.strength, n[1], n[2] + sz * p.relief.strength];
    const l = Math.hypot(v[0], v[1], v[2]);
    const delta = (v[0] * sun[0] + v[1] * sun[1] + v[2] * sun[2]) / l - (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
    const lit = 1 + smooth(0.02, 0.24, delta) * p.relief.lit;
    const dark = smooth(0.02, 0.26, -delta) * p.relief.shade;
    return rgb.map((q, i) => q * lit * mix(1, shadow[i], dark)) as RGB;
  }

  const grass = (x: number, z: number, e: number, q: number, blade = 0.5, px = 0) =>
    roadGrass(p.road, e, q, noise(x, z, NOISE_TILE.clump, px)[0], noise(x, z, NOISE_TILE.fray, px)[1], noise(x, z, NOISE_TILE.broad, px)[2], blade);

  return {
    grass,
    ground(x, z, albedo, code, n, sun, px, dist = Infinity) {
      const wMeadow = clamp01(code * 2 - 1), wEarth = clamp01(1 - code * 2);
      if (wMeadow + wEarth <= 0.001) return albedo;
      const broad = noise(x, z, NOISE_TILE.broad, px)[0];
      const layer: GroundLayer = wMeadow > 0 ? 'meadow' : 'earth';
      const w = Math.max(wMeadow, wEarth);
      const d = detail(layer, x, z, broad, px);
      // Рядом с героем земля под живой травой в тени: тёмный низ и светлые кончики дают траве толщину.
      const under = layer === 'meadow' ? p.under.strength * (1 - smooth(p.under.far * 0.6, p.under.far, dist)) * (1 - d.height * 0.6) : 0;
      let rgb = tinted(layer, albedo, (d.tone - under) * w);
      if (layer === 'earth') {
        const st = smooth(STONE - 0.03, STONE + 0.03, d.height) * w;
        rgb = rgb.map((v, i) => mix(v, c.stone[i] * (1 + d.tone), st)) as RGB;
      }
      return relief(rgb, d.sx * w, d.sz * w, n, sun);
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
        const g = roadGrass(p.road, e, q, clump[0], fray[1], broad[2], 0.5);
        const sunk = smooth(0, bank.width, -g);
        // Край колеи крошится, а не идёт по линейке; местами колея глубже, местами почти сошла.
        const wear = r.q > 5 ? 0 : mix(0.6, 1, smooth(0.35, 0.6, broad[1]));
        const inRut = r.q > 5 ? 0 : rutProfile(q + (clump[1] - 0.5) * 0.14 + (fray[2] - 0.5) * 0.1, half) * wear;
        const depth = (sunk * (bank.depth + rut.depth * inRut + (fray[0] - 0.5) * 0.03) - smooth(0, 0.3, g) * bank.turf) * near;
        return { g, sunk, inRut, depth, broad, clump };
      };

      const top = floor(0, 0);
      const blade = sampleTexture(tex.meadow, x, z, p.textures.layers.meadow.tile, px)[3];
      const soft = Math.max(p.road.grass.soft, px);
      const alpha = 1 - smooth(-soft, soft, top.g + (blade - 0.5) * p.road.grass.blades);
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

      const d = detail('earth', hx, hz, hit.broad[0], px);
      let rgb = c.center.map((v, i) => mix(v, c.worn[i], smooth(0.4, 0.7, hit.clump[2]) * 0.6)) as RGB;
      rgb = rgb.map((v, i) => mix(v, c.rut[i], clamp01(hit.inRut) * rut.dark)) as RGB;
      rgb = rgb.map((v, i) => mix(v, c.edge[i], smooth(-p.road.dry.width, 0, hit.g) * p.road.dry.strength)) as RGB;
      rgb = tinted('earth', rgb, d.tone);
      const st = smooth(STONE - 0.03, STONE + 0.03, d.height);
      rgb = rgb.map((v, i) => mix(v, c.stone[i] * (1 + d.tone), st * 0.85)) as RGB;
      // Стенка обрыва под дёрном — сырая тёмная земля.
      const wall = (1 - hit.sunk) * near;
      rgb = rgb.map((v, i) => mix(v, c.rut[i] * (0.95 + d.tone), smooth(0.1, 0.7, wall) * 0.8)) as RGB;

      // Форма дна: наклон из соседних точек, дальше — обычный рельеф от солнца.
      let sx = d.sx, sz = d.sz;
      if (near > 0) {
        const s = 0.035;
        sx += clamp(-(Math.max(0, hit.depth) - Math.max(0, floor(dx + s, dz).depth)) / s, 0.9);
        sz += clamp(-(Math.max(0, hit.depth) - Math.max(0, floor(dx, dz + s).depth)) / s, 0.9);
      }
      rgb = relief(rgb, sx, sz, n, sun);

      // Тень от дёрна, травы на нём и края колеи: луч к солнцу поднимается со дна до верха травы.
      let shade = 0;
      if (near > 0) {
        const low = Math.max(0, hit.depth), rise = low + bank.turf * near;
        const run = rise / Math.max(0.2, sun[1]);
        for (let k = 1; k <= SUN_STEPS; k++) {
          const t = (k - 0.5) / SUN_STEPS;
          const f = floor(dx + sun[0] * run * t, dz + sun[2] * run * t);
          shade = Math.max(shade, smooth(0.004, 0.035, low - rise * t - f.depth));
        }
      }
      const under = Math.max(shade * p.road.edgeShade.strength, (1 - smooth(0, p.road.edgeShade.width, -hit.g)) * p.road.edgeShade.strength * 0.6);
      rgb = rgb.map((v, i) => v * mix(1, shadow[i] * 0.8, under)) as RGB;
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
  for (const l of GROUND_LAYERS) {
    if (!area.surfaces.some((s) => s.id === l)) out.push(`ground: в area.json нет поверхности ${l}`);
    const t = p.textures?.layers?.[l];
    if (!pos(t?.tile) || !pos(t?.relief)) out.push(`ground: textures.layers.${l} — tile и relief > 0`);
    const c = p.tones?.[l];
    if (!color(c?.base) || !color(c?.dark) || !color(c?.light)) out.push(`ground: tones.${l} — цвета #rrggbb`);
    if (!(c?.contrast >= 0) || !(c?.macro >= 0)) out.push(`ground: tones.${l} — contrast и macro ≥ 0`);
  }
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
  if (!share(p.under?.strength) || !pos(p.under.far)) out.push('ground: under — strength от 0 до 1, far > 0');
  if (!color(p.road?.stone)) out.push('ground: road.stone — цвет #rrggbb');
  const f = p.tufts;
  if (!(f?.perM2 >= 0) || !(f.reach >= 0) || [f.edge, f.middle].some((s) => !(s?.[0] > 0 && s[1] >= s[0]))) out.push('ground: tufts — perM2 и reach ≥ 0, edge и middle — [мин, макс] > 0');
  return out;
}

