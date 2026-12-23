// Мелочи, общие для частей долины (valley-*.js).

/** Псевдослучайный разброс 0..1 для оттенка травы — чтобы земля не была плоской заливкой. */
export const speckle = (ix, iz) => {
  const s = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Экземпляры from…to (не включая to) InstancedMesh переписаны: отправить в видеокарту только их.
 * Просто needsUpdate отправляет весь буфер — у сосен это тысячи мест ради десятка видимых.
 */
export function sendRange(mesh, from, to) {
  for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
    if (!a) continue;
    a.addUpdateRange(from * a.itemSize, (to - from) * a.itemSize);
    a.needsUpdate = true;
  }
}

/** Статичный объект: матрицу считаем один раз, а не каждый кадр. */
export function freeze(o) {
  o.updateMatrix();
  o.matrixAutoUpdate = false;
  return o;
}
