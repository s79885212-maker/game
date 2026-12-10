// Детерминированный шум для рельефа: одинаковый seed → одинаковая карта на любой машине.
// Без зависимостей и без Node API.

/** Псевдослучайное число 0..1 для целой точки решётки. */
export function hash(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Плавный шум 0..1: случайные значения в узлах решётки, сглаженные между ними. */
export function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Несколько слоёв шума: крупные холмы + мелкие детали. Результат 0..1. */
export function fbm(x: number, z: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * freq, z * freq, seed + o * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** Гребни для гор: острые хребты вместо круглых холмов. Результат 0..1. */
export function ridged(x: number, z: number, seed: number, octaves: number): number {
  return 1 - Math.abs(2 * fbm(x, z, seed, octaves) - 1);
}
