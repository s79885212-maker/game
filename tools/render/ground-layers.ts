// Рисунки всех слоёв земли сразу: по слою на фоновый поток, иначе 1024 точки на сторону рисуются по одному почти полминуты.

import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { GROUND_LAYERS, groundTexture } from '../../src/world/ground-textures.ts';
import type { GroundTexture } from '../../src/world/ground-textures.ts';
import type { GroundParams } from '../../src/world/ground-shade.ts';

/** Слои по порядку GROUND_LAYERS, size — сторона в пикселях. */
export async function drawGroundLayers(p: Pick<GroundParams, 'layers'>, size: number): Promise<GroundTexture[]> {
  const out: GroundTexture[] = [];
  let next = 0;
  const lane = () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url));
    const give = () => {
      if (next >= GROUND_LAYERS.length) return void worker.terminate().then(() => resolve());
      const k = next++;
      worker.once('message', (data: Uint8Array) => {
        out[k] = { size, data };
        give();
      });
      worker.postMessage({ id: GROUND_LAYERS[k], size, layer: p.layers[GROUND_LAYERS[k]] });
    };
    worker.once('error', reject);
    give();
  });
  await Promise.all(Array.from({ length: Math.min(GROUND_LAYERS.length, availableParallelism()) }, lane));
  return out;
}

if (!isMainThread) {
  parentPort!.on('message', ({ id, size, layer }) => parentPort!.postMessage(groundTexture(id, size, layer).data));
}
