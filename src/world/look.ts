// Вид мира в движке (data/look.json): cel-shading, трава, вода, дальние горы, небо.
// Это картинка, не правила игры: ядро и проверки пешком на эти числа не смотрят.
// Здесь только проверка файла — числа читает импорт долины в Unity.

/** Все строки в look.json (кроме пояснений "_…") — цвета #rrggbb. */
export interface LookParams {
  toon: { lightColor: string; shadowColor: string; threshold: number; softness: number; ambient: number; rim: { color: string; strength: number; power: number } };
  sun: { elevation: number; azimuth: number; color: string; intensity: number };
  ground: {
    blotch: { size: number; strength: number; dark: number; hue: number };
    fine: { size: number; strength: number };
    edgeNoise: number;
    /** id поверхности → основной тон (вместо цвета из area.json), второй тон пятен и светлый тон. */
    surfaces: Record<string, { base?: string; second?: string; light?: string }>;
  };
  rock: { slope: [number, number]; light: string; dark: string; moss: string; strata: number; snow: { height: number; color: string } };
  grass: {
    radius: number;
    fadeFrom: number;
    chunk: number;
    bladesPerClump: number;
    height: [number, number];
    width: number;
    /** id поверхности → пучков на м². */
    density: Record<string, number>;
    tip: string;
    tipMix: number;
    wind: { strength: number; speed: number; gust: number };
  };
  water: {
    shallow: string;
    deep: string;
    /** До этой глубины (м) дно видно целиком. */
    clear: number;
    /** С этой глубины вода полностью тёмная. */
    deepAt: number;
    opacity: [number, number];
    /** width — ширина пены у берега, м. */
    foam: { width: number; color: string; strength: number };
    sparkle: number;
    ripple: { size: number; speed: number; strength: number };
    /** Мягкая кромка у берега: с этой глубины, м, вода полностью видна. */
    edge: number;
    /** Отражение: сила, доля при взгляде сверху, степень (меньше — раньше к скользящему взгляду), насколько рябь его ломает; steps и reach — луч в Unity. */
    reflect: { strength: number; base: number; power: number; distort: number; steps: number; reach: number };
    /** Сдвиг дна рябью, м. */
    refract: number;
    /** Солнечная сетка на мелком дне, 0 — нет. */
    caustics: number;
    /** Дно под водой: светлый и тёмный тон. */
    bottom: { sand: [string, string]; stone: [string, string]; weed: [string, string] };
    /** Болотная вода: у берега и на глубине. */
    murk: { shallow: string; deep: string };
  };
  clouds: { color: string; shade: string; cover: number; softness: number; scale: number; speed: number; opacity: number };
  shadows: { enabled: boolean; distance: number; cascades: number; resolution: number; soft: boolean };
  ssao: { enabled: boolean; intensity: number; radius: number };
  post: {
    enabled: boolean;
    tonemapping: 'none' | 'neutral' | 'aces';
    bloom: { intensity: number; threshold: number; scatter: number };
    exposure: number;
    contrast: number;
    saturation: number;
    vignette: number;
    antialiasing: boolean;
  };
  lights: { perPixel: boolean; max: number; sceneCopy: boolean };
  mountains: { width: number; cell: number; rise: number; height: [number, number]; peak: number; seed: number };
  sky: { zenith: string; horizon: string; sharpness: number; fog: { color: string; near: number; far: number } };
  /** Дальность деревьев земли в Unity, м. */
  trees: { far: number };
}

const COLOR = /^#[0-9a-f]{6}$/i;
const TONEMAPPING: readonly string[] = ['none', 'neutral', 'aces'];
/** Строки, которые не цвета. */
const WORDS = new Set(['post.tonemapping']);

/** Проверка data/look.json. surfaceIds — поверхности из area.json. Пустой список — всё в порядке. */
export function validateLook(look: LookParams, surfaceIds: Iterable<string>): string[] {
  const problems: string[] = [];
  const surfaces = new Set(surfaceIds);

  // Обход всего файла: строки — цвета, числа — конечные.
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') {
      if (!WORDS.has(path) && !COLOR.test(v)) problems.push(`${path}: цвет в виде #rrggbb (сейчас «${v}»)`);
    } else if (typeof v === 'number') {
      if (!Number.isFinite(v)) problems.push(`${path}: не число`);
    } else if (typeof v === 'boolean') {
      return;
    } else if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`));
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) if (!k.startsWith('_')) walk(x, path ? `${path}.${k}` : k);
    } else {
      problems.push(`${path}: пусто`);
    }
  };
  walk(look, '');

  const need = (ok: boolean, msg: string) => {
    if (!ok) problems.push(msg);
  };
  const range = (r: unknown, path: string) =>
    need(Array.isArray(r) && r.length === 2 && r[0] <= r[1], `${path}: [мин, макс], мин ≤ макс`);
  const positive = (v: number, path: string) => need(v > 0, `${path}: должно быть > 0`);

  const missing = (['toon', 'sun', 'ground', 'rock', 'grass', 'water', 'mountains', 'sky', 'trees', 'clouds', 'shadows', 'ssao', 'post', 'lights'] as const).filter((k) => look[k] === undefined);
  for (const key of missing) problems.push(`нет раздела ${key}`);
  if (missing.length) return problems; // дальше разделы нужны целиком

  need(look.toon.softness >= 0 && look.toon.softness <= 1, 'toon.softness: 0..1');
  need(look.toon.ambient >= 0 && look.toon.ambient <= 1, 'toon.ambient: 0..1');
  need(look.sun.elevation > 0 && look.sun.elevation < 90, 'sun.elevation: 0..90°');

  for (const id of Object.keys(look.ground.surfaces)) need(surfaces.has(id), `ground.surfaces.${id}: нет такой поверхности в area.json`);
  positive(look.ground.blotch.size, 'ground.blotch.size');
  positive(look.ground.fine.size, 'ground.fine.size');

  range(look.rock.slope, 'rock.slope');
  need(look.rock.slope[0] > 0 && look.rock.slope[1] < 90, 'rock.slope: от 0 до 90°');

  const g = look.grass;
  for (const [id, d] of Object.entries(g.density)) {
    need(surfaces.has(id), `grass.density.${id}: нет такой поверхности в area.json`);
    need(d >= 0 && d <= 20, `grass.density.${id}: 0..20 пучков на м²`);
  }
  range(g.height, 'grass.height');
  need(g.fadeFrom > 0 && g.fadeFrom < g.radius, 'grass.fadeFrom: больше 0 и меньше radius');
  // Пучков в одном куске — не больше 1023: столько Unity рисует за один вызов.
  const maxDensity = Math.max(0, ...Object.values(g.density));
  need(maxDensity * g.chunk * g.chunk <= 1023, `grass.chunk: при плотности ${maxDensity} в куске ${g.chunk}×${g.chunk} м больше 1023 пучков — уменьшите chunk`);
  need(Number.isInteger(g.bladesPerClump) && g.bladesPerClump >= 1 && g.bladesPerClump <= 16, 'grass.bladesPerClump: целое 1..16');
  need(g.tipMix >= 0 && g.tipMix <= 1, 'grass.tipMix: 0..1');

  const w = look.water;
  positive(w.deepAt, 'water.deepAt');
  range(w.opacity, 'water.opacity');
  need(w.opacity[0] >= 0 && w.opacity[1] <= 1, 'water.opacity: 0..1');
  need(w.clear >= 0 && w.clear < w.deepAt, 'water.clear: от 0 до deepAt');
  positive(w.foam.width, 'water.foam.width');
  positive(w.ripple.size, 'water.ripple.size');
  need(w.reflect.strength >= 0 && w.reflect.strength <= 1, 'water.reflect.strength: 0..1');
  need(w.reflect.base >= 0 && w.reflect.base < 1, 'water.reflect.base: 0..1');
  positive(w.reflect.power, 'water.reflect.power');
  need(Number.isInteger(w.reflect.steps) && w.reflect.steps >= 0 && w.reflect.steps <= 64, 'water.reflect.steps: целое 0..64 (0 — отражается одно небо)');
  positive(w.reflect.reach, 'water.reflect.reach');
  for (const k of ['sand', 'stone', 'weed'] as const) need(Array.isArray(w.bottom[k]) && w.bottom[k].length === 2, `water.bottom.${k}: [светлый, тёмный]`);

  const m = look.mountains;
  positive(m.cell, 'mountains.cell');
  need(m.width >= m.rise && m.rise > 0, 'mountains: 0 < rise ≤ width');
  range(m.height, 'mountains.height');
  need(m.width / m.cell <= 200, 'mountains: width / cell ≤ 200 (иначе слишком большой меш)');

  need(w.edge >= 0 && w.edge < w.deepAt, 'water.edge: от 0 до deepAt');

  const c = look.clouds;
  need(c.cover >= 0 && c.cover <= 1, 'clouds.cover: 0..1');
  need(c.softness > 0 && c.softness <= 0.5, 'clouds.softness: больше 0, не больше 0.5');
  need(c.opacity >= 0 && c.opacity <= 1, 'clouds.opacity: 0..1');
  positive(c.scale, 'clouds.scale');

  const sh = look.shadows;
  positive(sh.distance, 'shadows.distance');
  need(Number.isInteger(sh.cascades) && sh.cascades >= 1 && sh.cascades <= 4, 'shadows.cascades: целое 1..4');
  need([512, 1024, 2048, 4096].includes(sh.resolution), 'shadows.resolution: 512, 1024, 2048 или 4096');

  need(look.ssao.intensity >= 0 && look.ssao.intensity <= 4, 'ssao.intensity: 0..4');
  positive(look.ssao.radius, 'ssao.radius');

  const p = look.post;
  need(p.bloom.intensity >= 0, 'post.bloom.intensity: ≥ 0');
  need(p.bloom.threshold >= 0, 'post.bloom.threshold: ≥ 0');
  need(TONEMAPPING.includes(p.tonemapping), `post.tonemapping: ${TONEMAPPING.join(', ')}`);
  need(p.bloom.scatter >= 0 && p.bloom.scatter <= 1, 'post.bloom.scatter: 0..1');
  need(p.vignette >= 0 && p.vignette <= 1, 'post.vignette: 0..1');
  need(Number.isInteger(look.lights.max) && look.lights.max >= 1 && look.lights.max <= 8, 'lights.max: целое 1..8');
  need(Math.abs(p.contrast) <= 100, 'post.contrast: −100..100');
  need(Math.abs(p.saturation) <= 100, 'post.saturation: −100..100');

  need(look.sky.fog.near < look.sky.fog.far, 'sky.fog: near < far');
  positive(look.trees.far, 'trees.far');
  need(look.trees.far <= look.sky.fog.far, 'trees.far ≤ sky.fog.far (дальше дымка всё равно закрывает)');
  return problems;
}
