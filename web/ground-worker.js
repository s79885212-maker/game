// Фоновый поток: рисует слои земли (src/world/ground-drawings.ts) по одному, чтобы страница не замирала на несколько секунд.

import { GROUND_LAYERS, groundTexture } from './world/ground-textures.js';

self.onmessage = ({ data: { size, layers } }) => {
  GROUND_LAYERS.forEach((id, k) => {
    const { data } = groundTexture(id, size, layers[id]);
    self.postMessage({ k, data }, [data.buffer]);
  });
};
