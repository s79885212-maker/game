// Свет часа для снимков без браузера: вид из src/world/daycycle.ts → множители цвета и небо растеризатора.
// Снимок ясного дня рисуется своими ступенями света (raster.ts), а час меняет их во столько раз, во сколько
// меняется свет на белой площадке по формуле шейдера Unity (whiteLight). Час эталона поэтому выглядит как раньше.

import { hexRgb, lampFalloff, lampsLit, toLinear, toSrgb, whiteLight } from '../../src/world/daycycle.ts';
import type { DayCycle, DayLook, RGB } from '../../src/world/daycycle.ts';
import type { LookParams } from '../../src/world/look.ts';
import { skyColor } from '../../src/world/sky.ts';
import type { DayPaint, V3 } from './raster.ts';

export interface LampAt {
  kind: string;
  x: number;
  y: number;
  z: number;
}

export function dayPaint(cycle: DayCycle, look: LookParams, d: DayLook, lampsNear: LampAt[]): DayPaint {
  const now = whiteLight(d, look), ref = whiteLight(cycle.at(cycle.referenceHour), look);
  const ratio = (a: RGB, b: RGB): V3 => a.map((v, i) => toSrgb(v) / toSrgb(b[i])) as V3;
  const to255 = (c: RGB): V3 => [c[0] * 255, c[1] * 255, c[2] * 255];
  const on = lampsLit(d.night, cycle.params.lamps.on);
  const lamps = on > 0
    ? lampsNear.map((l) => {
        const k = cycle.params.lamps.kinds[l.kind];
        return { ...l, y: l.y + k.height, color: hexRgb(k.color).map((c) => toLinear(c) * k.power * on) as RGB, reach: k.reach };
      })
    : [];
  return {
    lit: ratio(now.lit, ref.lit),
    shade: ratio(now.shade, ref.shade),
    sheen: d.light.contrast * Math.min(1, (toLinear(d.light.color[1]) * d.light.intensity) / (toLinear(hexRgb(look.sun.color)[1]) * look.sun.intensity)),
    glow: d.glow,
    halo: Math.max(0, d.glow - 1) * 1.4,
    fog: to255(d.fog.color),
    sky: (dir) => to255(skyColor(dir, d, look, cycle.params)),
    lamps: lamps.length
      ? (at, n) => {
          let sum: V3 | null = null;
          for (const l of lamps) {
            const dx = l.x - at[0], dy = l.y - at[1], dz = l.z - at[2];
            const r = Math.hypot(dx, dy, dz);
            if (r >= l.reach) continue;
            const facing = Math.min(1, Math.max(0, ((n[0] * dx + n[1] * dy + n[2] * dz) / (r || 1)) * 0.75 + 0.25));
            const k = lampFalloff(r, l.reach) * facing;
            sum ??= [0, 0, 0];
            for (let c = 0; c < 3; c++) sum[c] += l.color[c] * k * 0.75;
          }
          return sum;
        }
      : () => null,
  };
}
