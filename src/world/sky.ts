// Небо по направлению взгляда: цвет от горизонта к зениту, солнце, луна, звёзды, облака. Те же формулы — в песочнице
// (web/valley-sky.js) и в Unity (Shaders/SkyGradient.shader); эта копия нужна снимкам без видеокарты.

import type { LookParams } from './look.ts';
import type { DayLook, DayParams, Dir, RGB } from './daycycle.ts';
import { hexRgb } from './daycycle.ts';

const fract = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const step = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Шум шейдеров (OpenFWToon.hlsl → OpenFWHash, OpenFWNoise, OpenFWFbm). */
function hash(x: number, y: number): number {
  let a = fract(x * 123.34), b = fract(y * 456.21);
  const d = a * (a + 45.32) + b * (b + 45.32);
  a += d;
  b += d;
  return fract(a * b);
}
function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), ux), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux), uy);
}
function fbm(x: number, y: number): number {
  let v = 0, a = 0.5;
  for (let i = 0; i < 3; i++) {
    v += a * noise(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 17.1;
    a *= 0.5;
  }
  return v / 0.875;
}

/** Клеток звёзд на единицу плоскости неба; доля клеток со звездой. */
const STAR_GRID = 26;
const STAR_SHARE = 0.2;

/** Яркость звёзд в направлении dir, 0..1. Место постоянное, мерцания нет. */
export function starsAt(dir: Dir): number {
  if (dir[1] <= 0.02) return 0;
  // Плоскость над головой: к горизонту клетки не сжимаются слишком сильно.
  const px = (dir[0] / (dir[1] + 0.6)) * STAR_GRID, py = (dir[2] / (dir[1] + 0.6)) * STAR_GRID;
  const ix = Math.floor(px), iy = Math.floor(py);
  const r = hash(ix + 3.7, iy + 11.3);
  if (r > STAR_SHARE) return 0;
  const cx = 0.25 + 0.5 * hash(ix + 51.1, iy + 7.9), cy = 0.25 + 0.5 * hash(ix + 19.4, iy + 83.2);
  const size = 0.035 + 0.05 * hash(ix + 5.5, iy + 29.8);
  const d = Math.hypot(px - ix - cx, py - iy - cy);
  return (1 - step(size * 0.4, size, d)) * step(0.02, 0.25, dir[1]);
}

/** Цвет неба, sRGB 0..1. */
export function skyColor(dir: Dir, d: DayLook, look: LookParams, params: DayParams, time = 0): RGB {
  const up = clamp01(dir[1]);
  const k = up ** (1 / Math.max(0.1, look.sky.sharpness));
  const out: RGB = [0, 0, 0];
  for (let i = 0; i < 3; i++) out[i] = mix(d.horizon[i], d.zenith[i], k);
  if (d.stars > 0) {
    const s = starsAt(dir) * d.stars;
    for (let i = 0; i < 3; i++) out[i] += s * 0.85;
  }
  // Диск и сияние: солнце — цветом света этого часа, у горизонта широкое зарево; луна — своим цветом.
  const body = (at: Dir, c: RGB, size: number, halo: number, wide: number) => {
    if (at[1] < -0.12) return;
    const dot = clamp01(dir[0] * at[0] + dir[1] * at[1] + dir[2] * at[2]);
    const edge = 1 - Math.cos((size * Math.PI) / 180);
    const rise = step(-0.12, 0.02, at[1]);
    const shine = Math.max(dot ** 64 * halo, dot ** 8 * wide) * rise;
    const face = (1 - step(edge * 0.8, edge * 1.2, 1 - dot)) * rise * step(-0.01, 0.01, dir[1]);
    for (let i = 0; i < 3; i++) out[i] = mix(mix(out[i], c[i], shine), Math.min(1, c[i] * 1.08), face);
  };
  body(d.sun, d.sunColor, params.sun.disk.size, 0.6, 0.6 * (1 - step(0.02, 0.45, d.sun[1])));
  body(d.moon, hexRgb(params.moon.disk.color), params.moon.disk.size, 0.35, 0);
  const cl = look.clouds;
  if (cl.cover > 0.001 && dir[1] > 0) {
    const w = time * cl.speed;
    const px = (dir[0] / (dir[1] + 0.15)) * cl.scale + w, py = (dir[2] / (dir[1] + 0.15)) * cl.scale + w * 0.35;
    const n = fbm(px, py), from = 1 - cl.cover;
    const cloud = step(from - cl.softness, from + cl.softness, n) * cl.opacity * step(0.02, 0.2, dir[1]);
    const thick = step(from, from + 0.3, n);
    for (let i = 0; i < 3; i++) out[i] = mix(out[i], mix(d.clouds.color[i], d.clouds.shade[i], thick), cloud);
  }
  return out.map((v) => clamp01(v)) as RGB;
}
