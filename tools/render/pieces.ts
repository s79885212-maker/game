// Куски модели генератора → куски для программного растеризатора (снимки и витрины).
// Листва с текстурой берёт атлас tools/models/textures.ts (рисуется в памяти один раз).

import type { Model } from '../models/mesh.ts';
import { foliageAtlas } from '../models/textures.ts';
import { makeTexture, rgb255 } from './raster.ts';
import type { MeshPiece, Texture } from './raster.ts';

let atlas: Texture | null = null;
const atlasTexture = () => {
  if (!atlas) {
    const a = foliageAtlas();
    // Та же светлота, что уходит в PNG (atlasRgba): 0,62..1.
    atlas = makeTexture(a.size, a.shade.map((v) => 0.62 + 0.38 * Math.min(1, Math.max(0, v))), a.alpha);
  }
  return atlas;
};

export function modelPieces(m: Model): MeshPiece[] {
  return m.pieces.map((p) => ({
    p: p.p,
    n: p.n,
    i: p.i,
    color: rgb255(p.paint.color),
    glow: p.paint.finish === 'glow',
    c: p.c,
    uv: p.uv,
    tex: p.paint.texture ? atlasTexture() : undefined,
    // Листва и трава — нормали свои, изнанка в сетке (см. tools/models/foliage.ts).
    ownNormals: !!p.paint.wind,
    foliage: !!p.paint.texture,
  }));
}
