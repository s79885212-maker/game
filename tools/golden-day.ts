// Golden-файл смены дня и ночи: эталон TypeScript для сверки с C#-ядром (Runtime/Core/World/DayCycle.cs, тест DayGoldenTests.cs).
//   npm run golden:day  → build/golden/day.json
// Вид каждые четверть часа и в час эталона, свет на белой площадке, часы и огни; отдельно — ночь с другой яркостью.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDayCycle, hourAt, lampFlicker, lampsLit, whiteLight } from '../src/world/daycycle.ts';
import { loadDayCycle, loadLook } from '../src/world/load.ts';

const OUT = join(import.meta.dirname, '..', 'build', 'golden');
const look = loadLook(), params = loadDayCycle();
const series = (nightBrightness: number, step: number) => {
  const cycle = createDayCycle({ ...params, nightBrightness }, look);
  const hours = [cycle.referenceHour, -1, 25.5, ...Array.from({ length: Math.round(24 / step) }, (_, i) => i * step)];
  return { nightBrightness, referenceHour: cycle.referenceHour, frames: hours.map((hour) => ({ at: hour, look: cycle.at(hour), white: whiteLight(cycle.at(hour), look) })) };
};
const golden = {
  series: [series(params.nightBrightness, 0.25), series(0.75, 1), series(1.4, 1)],
  clock: [[0, 10.5, 24], [90, 10.5, 24], [3600, 23, 24], [1000, 5, 0], [86400, 0, 7]].map(([s, start, minutes]) => ({ s, start, minutes, hour: hourAt(s, start, minutes) })),
  lamps: [0, 0.1, 0.15, 0.4, 0.8, 1].map((night) => ({ night, on: lampsLit(night, params.lamps.on) })),
  flicker: [[0, 1, 0.1], [3.7, 812.5, 0.18], [120, -4, 0]].map(([t, seed, k]) => ({ t, seed, k, value: lampFlicker(t, seed, k) })),
};
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'day.json'), JSON.stringify(golden));
console.log(`build/golden/day.json: кадров ${golden.series.reduce((n, s) => n + s.frames.length, 0)}, час эталона ${golden.series[0].referenceHour.toFixed(3)}`);
