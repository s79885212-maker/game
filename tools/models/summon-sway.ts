// Насколько вершина свободна качаться: расстояние до ближайшей неподвижной части модели (коры), м.
// Лоза, которая обвивает ствол, прижата — расстояние почти ноль, и она стоит; плеть на весу и край кроны качаются.
// Лежит во второй развёртке (TEXCOORD_1.x) — её читает шейдер (Shaders/SummonMath.hlsl → SmSway). Числа покачивания —
// data/summons.json → surfaces.sway.

import { numbersOf } from './glb.ts';
import type { Glb } from './glb.ts';

/** Дальше этого не ищем: всё равно «совсем свободна», м. */
const FAR = 1;
const CELL = 0.1;

/** Расстояние от точки до ближайшей из точек solid, не больше FAR. */
export function distanceTo(solid: ArrayLike<number>): (x: number, y: number, z: number) => number {
  const cells = new Map<string, number[]>();
  const c = (v: number) => Math.floor(v / CELL);
  for (let i = 0; i < solid.length; i += 3) {
    const key = `${c(solid[i])},${c(solid[i + 1])},${c(solid[i + 2])}`;
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  return (x, y, z) => {
    let best = FAR;
    // Кольца ячеек наружу: кольцо r не ближе (r − 1) ячеек, поэтому останавливаемся, как только нашли ближе.
    for (let r = 0; (r - 1) * CELL < best; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        for (const i of cells.get(`${c(x) + dx},${c(y) + dy},${c(z) + dz}`) ?? []) best = Math.min(best, Math.hypot(solid[i] - x, solid[i + 1] - y, solid[i + 2] - z));
      }
    }
    return best;
  };
}

/** Дописывает TEXCOORD_1 частям с материалами swaying. Остальное не меняется. */
export function withSway(src: Glb, swaying: ReadonlySet<string>): Glb {
  if (!swaying.size) return src;
  const json = structuredClone(src.json);
  const prims = json.meshes.flatMap((m) => m.primitives);
  const sways = (p: { material: number }) => swaying.has(json.materials[p.material].name);
  const solid = prims.filter((p) => !sways(p)).flatMap((p) => Array.from(numbersOf(src, p.attributes.POSITION)));
  const near = distanceTo(solid);
  const parts = [src.bin];
  let length = src.bin.byteLength;
  for (const p of prims.filter(sways)) {
    const pos = numbersOf(src, p.attributes.POSITION);
    const count = pos.length / 3;
    const loose = new Float32Array(count * 2);
    for (let v = 0; v < count; v++) loose[v * 2] = near(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
    const gap = new Uint8Array(-length & 3);
    json.bufferViews.push({ buffer: 0, byteOffset: length + gap.length, byteLength: loose.byteLength });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count, type: 'VEC2' });
    p.attributes.TEXCOORD_1 = json.accessors.length - 1;
    parts.push(gap, new Uint8Array(loose.buffer));
    length += gap.length + loose.byteLength;
  }
  const bin = new Uint8Array(length);
  let at = 0;
  for (const b of parts) {
    bin.set(b, at);
    at += b.length;
  }
  return { json, bin };
}
