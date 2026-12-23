// Вода для снимков времени суток: те же формулы, что в игре (Shaders/WaterMath.hlsl), переписанные на TypeScript.
// Отражается только небо, без берегов; пены и сетки на дне нет. Нужна, чтобы увидеть, какой вода станет ночью.

import { hexRgb, toLinear, toSrgb, whiteLight } from '../../src/world/daycycle.ts';
import type { DayLook, RGB } from '../../src/world/daycycle.ts';
import type { LookParams } from '../../src/world/look.ts';
import type { V3 } from './raster.ts';

const fract = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const step = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function wtHash(x: number, y: number): number {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fract((a + b) * c);
}
function wtNoise(x: number, y: number): V3 {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), dx = 6 * fx * (1 - fx), dy = 6 * fy * (1 - fy);
  const a = wtHash(ix, iy), b = wtHash(ix + 1, iy), c = wtHash(ix, iy + 1), d = wtHash(ix + 1, iy + 1), k = a - b - c + d;
  return [a + (b - a) * ux + (c - a) * uy + k * ux * uy, dx * (b - a + k * uy), dy * (c - a + k * ux)];
}
function wtWaves(px: number, py: number, fine: number): [number, number] {
  const qx = px * 0.8 - py * 0.6, qy = px * 0.6 + py * 0.8;
  const a = wtNoise(px, py), b = wtNoise(qx * 1.9 + a[0] * 0.6, qy * 1.9 + a[0] * 0.6);
  const s: [number, number] = [a[1] + (b[1] * 0.8 + b[2] * 0.6) * 0.75, a[2] + (b[2] * 0.8 - b[1] * 0.6) * 0.75];
  if (fine > 0.01) {
    const c = wtNoise(px * 4.3 + b[0], py * 4.3 + b[0]);
    s[0] += c[1] * 0.45 * fine;
    s[1] += c[2] * 0.45 * fine;
  }
  return s;
}

/** Цвет воды в точке: at — место, view — от глаза к точке, depth — глубина, dist — м. rgb 0..255, alpha — сколько закрывает дно. */
export function waterShade(look: LookParams, d: DayLook): (at: V3, view: V3, depth: number, dist: number) => { rgb: V3; alpha: number } {
  const w = look.water;
  const lin = (hex: string) => hexRgb(hex).map(toLinear) as RGB;
  const own = (hex: string) => lin(hex).map((c, i) => c * toLinear(d.water[i])) as RGB;
  const shallow = own(w.shallow), deepColor = own(w.deep);
  const zenith = d.zenith.map(toLinear), horizon = d.horizon.map(toLinear);
  const light = whiteLight(d, look).lit;
  const sun = d.light.color.map((c) => toLinear(c) * d.light.intensity * d.light.contrast * 0.5);
  const dir = d.light.dir;
  return (at, view, depth, dist) => {
    const fine = 1 - step(42, 120, dist);
    const power = (w.ripple.strength * (0.45 + 0.55 * step(0, 1.2, depth))) / (1 + dist * 0.012);
    const s = wtWaves(at[0] / w.ripple.size, at[2] / w.ripple.size, fine).map((v) => v * power);
    const l = Math.hypot(s[0], 1, s[1]);
    const n = [-s[0] / l, 1 / l, -s[1] / l];
    const eye = [-view[0], -view[1], -view[2]];
    const ndv = clamp01(n[0] * eye[0] + n[1] * eye[1] + n[2] * eye[2]);
    const up = clamp01(Math.abs(2 * ndv * n[1] - eye[1])) ** 0.6;
    const k = clamp01(depth / w.deepAt), deep = 1 - (1 - k) ** 2;
    const crest = 1 + 0.9 * Math.min(0.35, Math.max(-0.25, -(s[0] * dir[0] + s[1] * dir[2])));
    const veil = mix(w.opacity[0], w.opacity[1], step(w.clear, w.deepAt, depth));
    const fres = (w.reflect.base + (1 - w.reflect.base) * (1 - ndv) ** w.reflect.power) * mix(0.45, 1, step(0.2, 2.2, depth)) * w.reflect.strength;
    const h = [dir[0] + eye[0], dir[1] + eye[1], dir[2] + eye[2]], hl = Math.hypot(...h) || 1;
    const glow = clamp01((n[0] * h[0] + n[1] * h[1] + n[2] * h[2]) / hl) ** 90 * 0.35;
    const rgb = [0, 1, 2].map((c) => {
      const body = mix(shallow[c], deepColor[c], deep) * light[c] * crest;
      return Math.min(255, toSrgb(mix(body, mix(horizon[c], zenith[c], up), fres) + sun[c] * glow) * 255);
    }) as V3;
    return { rgb, alpha: step(0, 0.03, depth) * (1 - (1 - veil) * (1 - fres)) };
  };
}
