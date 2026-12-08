// Фоновый поток: строит рельеф тем же генератором, что и npm run terrain (src/world/terrain.ts),
// чтобы страница не замирала на пару секунд. Массивы передаются обратно без копирования.

import { generateTerrain } from './world/terrain.js';

self.onmessage = ({ data: { area, params } }) => {
  try {
    const t = generateTerrain(area, params);
    self.postMessage({ terrain: t }, [t.heights.buffer, t.water.buffer, t.surface.buffer]);
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
