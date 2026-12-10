// Картинка области для глаз: цвета поверхностей с тенью рельефа, вода, горизонтали, объекты.
// Общая для npm run terrain (docs/world/terrain-preview.png) и npm run walk (docs/world/walk-map.png).

import type { Area } from '../src/world/area.ts';
import type { Terrain } from '../src/world/terrain.ts';
import type { Prop, PropsParams } from '../src/world/props.ts';

const CONTOUR_STEP = 5; // м, горизонтали

export function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** RGB-картинка размером с сетку рельефа (res×res): пиксель (ix, iz) — узел сетки. */
export function renderPreview(area: Area, t: Terrain, props: Prop[], propsParams: PropsParams): Uint8Array {
  const { res, heights, water, surface, cell } = t;
  const colors = area.surfaces.map((s) => hexToRgb(s.color));
  const waterRgb = hexToRgb(area.surfaces.find((s) => s.id === 'water')?.color ?? '#3d7fc0');
  const img = new Uint8Array(res * res * 3);
  const light = [-0.5, 0.7, -0.5]; // свет сверху с северо-запада (x, y, z)
  const ll = Math.hypot(...light);
  const h = (ix: number, iz: number) => heights[Math.min(res - 1, Math.max(0, ix)) + Math.min(res - 1, Math.max(0, iz)) * res];
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const i = ix + iz * res;
      const gx = (h(ix + 1, iz) - h(ix - 1, iz)) / (2 * cell);
      const gz = (h(ix, iz + 1) - h(ix, iz - 1)) / (2 * cell);
      const nl = Math.hypot(gx, 1, gz);
      const lambert = Math.max(0, (-gx * light[0] + 1 * light[1] - gz * light[2]) / (nl * ll));
      const shade = 0.45 + 0.75 * lambert;
      let [r, g, b] = colors[surface[i]].map((c) => c * shade);
      if (!Number.isNaN(water[i])) {
        const depth = Math.min(1, (water[i] - heights[i]) / 3);
        [r, g, b] = waterRgb.map((c) => c * (1 - 0.35 * depth));
      }
      const band = Math.floor(heights[i] / CONTOUR_STEP);
      if (band !== Math.floor(h(ix + 1, iz) / CONTOUR_STEP) || band !== Math.floor(h(ix, iz + 1) / CONTOUR_STEP)) {
        r *= 0.72;
        g *= 0.72;
        b *= 0.72;
      }
      img[i * 3] = Math.min(255, r);
      img[i * 3 + 1] = Math.min(255, g);
      img[i * 3 + 2] = Math.min(255, b);
    }
  }
  // Объекты: тёмное пятно по размеру самой широкой фигуры (крона, крыша, валун).
  const kinds = new Map(propsParams.kinds.map((k) => [k.id, k]));
  for (const p of props) {
    const k = kinds.get(p.kind)!;
    const r = ((Math.max(...k.parts.map((part) => Math.max(part.size[0], part.size[2]))) / 2) * p.scale) / cell;
    const cx = p.x / cell;
    const cz = p.z / cell;
    for (let iz = Math.floor(cz - r); iz <= Math.ceil(cz + r); iz++) {
      for (let ix = Math.floor(cx - r); ix <= Math.ceil(cx + r); ix++) {
        if (ix < 0 || iz < 0 || ix >= res || iz >= res || (ix - cx) ** 2 + (iz - cz) ** 2 > r * r) continue;
        const i = (ix + iz * res) * 3;
        img[i] *= 0.62;
        img[i + 1] *= 0.62;
        img[i + 2] *= 0.62;
      }
    }
  }
  return img;
}
