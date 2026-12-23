// Объекты мира: деревья, камни, дома и объекты на точках (мост, дверь, печать).
// Без зависимостей и без Node API — работает и в браузере, и в инструментах.
//
// Откуда берутся объекты:
//   1) model у точки в area.json — объект на месте точки;
//   2) placed в area.json — поставлены руками (дома, шатры);
//   3) scatter в data/props.json — россыпь по поверхностям: карта бьётся на клетки, в каждой клетке
//      не больше одного объекта в случайном месте. Россыпь обходит тропы, точки, воду, «чистые» зоны
//      и объекты из пунктов 1–2. Один и тот же seed → те же объекты на любой машине.
// Вид объекта — набор простых фигур (parts), метки — для реакций с заклинаниями, как у поверхностей.
// Фигуры остаются всегда: по ним считаются высота, тень и дальность, их рисует песочница. Если у вида
// есть model — движок ставит вместо фигур готовую 3D-модель, подогнанную под ту же высоту.

import type { Area, Vec2 } from './area.ts';
import { inZone } from './area.ts';
import type { Terrain } from './terrain.ts';
import { boxOf, heightAt, polylineDistance, slopeAt, surfaceAt, waterAt, zoneBox } from './terrain.ts';
import type { Box } from './terrain.ts';
import { hash, valueNoise } from './noise.ts';

export type Shape = 'cylinder' | 'cone' | 'sphere' | 'rock' | 'box' | 'roof';
export const SHAPES: ReadonlySet<string> = new Set(['cylinder', 'cone', 'sphere', 'rock', 'box', 'roof']);
/** Форматы моделей, которые Unity открывает без дополнительных пакетов. */
export const MODEL_FORMATS: readonly string[] = ['.fbx', '.obj'];
/** Формат моделей веб-песочницы (three.js читает его без конвертации). */
export const WEB_MODEL_FORMATS: readonly string[] = ['.glb'];

/** Фигура объекта. size — [ширина по x, высота, глубина по z]; y — низ над землёй; x, z — сдвиг. */
export interface PropPart {
  shape: Shape;
  size: [number, number, number];
  x?: number;
  y?: number;
  z?: number;
  color: string;
  /** Свечение 0..1 (огонь, кристаллы). */
  glow?: number;
}

export interface PropKind {
  id: string;
  name: string;
  tags: string[];
  /** Радиус «твёрдой» части (ствол, валун), м. 0 — проходим и не ловит заклинания. */
  radius: number;
  /** Разброс размера при россыпи: [мин, макс]. */
  scale: [number, number];
  parts: PropPart[];
  /**
   * Во что объект превращается в состоянии из data/effects.json: id состояния → id вида
   * ("" — объекта нет). Когда состояние кончается, объект возвращается (src/world/effects.ts).
   */
  becomes?: Record<string, string>;
  /** Прочность: удары и вредящие заклинания снимают её, на нуле — состояние effects.broken. Нет — не ломается. */
  hp?: number;
  /**
   * Если у вида метка лазания (terrain.json → climb.tag): как близко к объекту можно лезть, м (от края ствола).
   * Нет — climb.reach. Лестнице в скале за дверью нужно больше, чем плющу.
   */
  climb?: number;
   //* 3D-модель вместо фигур в движке: путь внутри папки моделей (art/models в репозитории), например
   //* "nature/pine.fbx". Модель масштабируется так, чтобы её высота совпала с высотой фигур (kindHeight),
   //* и ставится основанием на землю. Нет поля — остаются фигуры.
  model?: string;
  /** Поворот модели вокруг вертикали, градусы против часовой сверху, — если модель «смотрит» не туда. */
  modelYaw?: number;
  /**
   * 3D-модель для веб-песочницы: .glb внутри art/models (например "props/barrel.glb"). Ставится так же, как
   * model в Unity: высота — как у фигур, основание на земле, середина над точкой, поворот modelYaw.
   * Не загрузилась — рисуются фигуры.
   */
  webModel?: string;
  /**
   * Как ставить модель (model и webModel). "height" (по умолчанию) — подогнать под высоту фигур, основание
   * на землю, середину над точкой. "origin" — как сделана: метры модели, её ноль — точка на земле. Так стоят
   * дома из набора зданий (art/models/buildings): фундамент уходит в землю на склоне, а уровни подробности
   * (webLods) совпадают друг с другом, хотя их границы разные.
   */
  modelFit?: 'height' | 'origin';
  /**
   * Уровни подробности для веб-песочницы: дальше from метров от камеры вместо webModel рисуется model
   * (.glb). По возрастанию from. Дом вблизи — полная модель, на среднем плане — упрощённая, вдали — коробка.
   */
  webLods?: { model: string; from: number }[];
  /**
   * Набор моделей из кода (data/models.json → nature, npm run models): путь без расширения внутри art/models,
   * например "nature/pine". Вместо model/webModel: у вида modelVariants вариантов (разные силуэты в толпе —
   * nature/pine_a…, _b…) и уровни подробности — _a_lod0 вблизи, _a_lod1 дальше modelLods[0] м, общий _far
   * дальше последнего modelLods. Ставится как modelFit (у природы — "origin": ноль модели — земля под стволом).
   */
  modelSet?: string;
  /** Сколько вариантов в наборе modelSet (1–26). */
  modelVariants?: number;
  /** С каких расстояний (м) включаются следующие уровни набора: [] — один уровень, [40] — lod0 и _far, [40, 110] — lod0, lod1, _far. */
  modelLods?: number[];
  /**
   * Дальний уровень набора. "shared" (по умолчанию) — один _far на все варианты (лес вдали одинаков);
   * "own" — у каждого варианта свой _a_lod2, _b_lod2… (дома Рунгарда: фасады разного цвета и силуэта).
   */
  modelFar?: 'shared' | 'own';
}

/** Уровень модели вида: файл без расширения (внутри art/models) и с какого расстояния он виден. */
export interface ModelLevel {
  file: string;
  from: number;
}

/**
 * Модели вида по вариантам: [вариант][уровень]. Набор modelSet раскрывается в файлы (имена — как пишет
 * npm run models), а одиночная модель (webModel + webLods) — один вариант. Нет моделей — пустой список.
 * Расширение не пишется: песочница берёт .glb, Unity — .obj рядом (у одиночной модели — как в model).
 */
export function kindModelVariants(kind: PropKind): ModelLevel[][] {
  if (kind.modelSet) {
    const lods = kind.modelLods ?? [];
    return Array.from({ length: kind.modelVariants ?? 1 }, (_, v) => {
      const letter = String.fromCharCode(97 + v);
      const levels: ModelLevel[] = [{ file: `${kind.modelSet}_${letter}_lod0`, from: 0 }];
      if (lods.length >= 2) levels.push({ file: `${kind.modelSet}_${letter}_lod1`, from: lods[0] });
      if (lods.length >= 1) levels.push({ file: kind.modelFar === 'own' ? `${kind.modelSet}_${letter}_lod2` : `${kind.modelSet}_far`, from: lods[lods.length - 1] });
      return levels;
    });
  }
  if (!kind.webModel) return [];
  const strip = (f: string) => f.replace(/\.[a-z0-9]+$/i, '');
  return [[{ file: strip(kind.webModel), from: 0 }, ...(kind.webLods ?? []).map((l) => ({ file: strip(l.model), from: l.from }))]];
}

/**
 * Какой вариант модели у объекта: по его месту (не по порядку в списке) — тот же объект на любой машине,
 * в песочнице и в Unity, и после того как магия сожгла соседа. n — число вариантов.
 */
export function propVariant(p: { x: number; z: number }, n: number): number {
  if (n <= 1) return 0;
  return Math.floor(hash(Math.round(p.x * 10), Math.round(p.z * 10), 7177) * n) % n;
}

/** Способы поставить модель вида (PropKind.modelFit). */
export const MODEL_FITS: readonly string[] = ['height', 'origin'];

export interface ScatterRule {
  /** Размер клетки, м: в клетке не больше одного объекта. */
  cell: number;
  /** Вид → вероятность на клетку. */
  items: Record<string, number>;
}

/** Один вид в рощице: сколько штук, на каком удалении от центра и какого размера. */
export interface GroveItem {
  kind: string;
  /** [мин, макс] штук. */
  count: [number, number];
  /** Кольцо: [от, до] в долях radius рощицы (0 — центр, 1 — край). */
  ring: [number, number];
  /** Доля разброса размера вида: [от, до] внутри kind.scale (0 — самый мелкий, 1 — самый крупный). Нет — весь разброс. */
  size?: [number, number];
}

/**
 * Рощица — группа объектов вокруг одного центра (дубрава с подлеском, березняк у воды, каменная гряда).
 * where — где такая рощица уместна: у воды, на бугре, на ровном. Не подошло ни одно условие — рощицы нет.
 */
export interface GroveType {
  id: string;
  name: string;
  /** Вес при выборе среди подходящих. */
  weight: number;
  /** Радиус рощицы, м. */
  radius: number;
  where?: {
    /** Вода не дальше стольких метров (березняк, ивняк). */
    water?: number;
    /** Центр выше окрестностей (на радиусе × 1.5) хотя бы на столько метров — бугор, холм. */
    rise?: number;
    /** Склон в центре не круче, градусы. */
    maxSlope?: number;
    /** Склон в центре не положе, градусы (каменные гряды на склонах). */
    minSlope?: number;
  };
  items: GroveItem[];
}

/** Рощицы на поверхности: сетка cell×cell м, в клетке — не больше одной рощицы. */
export interface GroveRule {
  cell: number;
  /** Вероятность рощицы на клетку (умножается на пятна clumps). */
  chance: number;
  /** id типов из groveTypes. */
  types: string[];
}

export interface PropsParams {
  seed: number;
  budget: number;
  heroRadius: number;
  kinds: PropKind[];
  /** Поверхность (id из area.surfaces) → правило россыпи. */
  scatter: Record<string, ScatterRule>;
  /** Поверхность → рощицы (ставятся раньше россыпи, россыпь их обходит). */
  groves?: Record<string, GroveRule>;
  groveTypes?: GroveType[];
  clumps: { scale: number; strength: number };
  clear: { roadMargin: number; pointRadius: number; zones: string[]; maxSlope: number; waterMargin: number };
}

/** Один объект в мире. x, z — координаты области, y — высота основания, rot — радианы против часовой. */
export interface Prop {
  kind: string;
  x: number;
  z: number;
  y: number;
  rot: number;
  scale: number;
  from: 'point' | 'placed' | 'scatter';
  /** id точки, если объект стоит на точке. */
  point?: string;
}

const DEG = Math.PI / 180;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Высота объекта вида (верх самой высокой фигуры) при размере 1. */
export function kindHeight(kind: PropKind): number {
  return Math.max(...kind.parts.map((p) => (p.y ?? 0) + p.size[1]));
}

/** Проверка data/props.json вместе со схемой области. Пустой список — всё в порядке. */
export function validateProps(p: PropsParams, area: Area, knownTags: Iterable<string>): string[] {
  const problems: string[] = [];
  const tags = new Set(knownTags);
  const kinds = new Set<string>();
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

  for (const k of p.kinds ?? []) {
    const where = `вид ${k.id}`;
    if (kinds.has(k.id)) problems.push(`${where}: id повторяется`);
    kinds.add(k.id);
    if (!k.name) problems.push(`${where}: нет name`);
    for (const t of k.tags ?? []) if (!tags.has(t)) problems.push(`${where}: неизвестная метка ${t} (нет в tags.json)`);
    if (!num(k.radius) || k.radius < 0) problems.push(`${where}: radius должен быть ≥ 0`);
    if (!Array.isArray(k.scale) || !(k.scale[0] > 0) || !(k.scale[1] >= k.scale[0])) problems.push(`${where}: scale — [мин > 0, макс ≥ мин]`);
    if (!k.parts?.length) problems.push(`${where}: нет фигур (parts)`);
    for (const [i, part] of (k.parts ?? []).entries()) {
      if (!SHAPES.has(part.shape)) problems.push(`${where}, фигура ${i + 1}: неизвестная форма ${part.shape} (есть: ${[...SHAPES].join(', ')})`);
      if (!Array.isArray(part.size) || part.size.length !== 3 || !part.size.every((v) => num(v) && v > 0)) {
        problems.push(`${where}, фигура ${i + 1}: size — три положительных числа [x, высота, z]`);
      }
      if (!/^#[0-9a-f]{6}$/i.test(part.color ?? '')) problems.push(`${where}, фигура ${i + 1}: цвет в виде #rrggbb`);
    }
    if (k.hp !== undefined && !(num(k.hp) && k.hp > 0)) problems.push(`${where}: hp должен быть > 0`);
    if (k.model !== undefined) {
      const m = String(k.model);
      if (!MODEL_FORMATS.some((ext) => m.toLowerCase().endsWith(ext))) {
        problems.push(`${where}: model — файл ${MODEL_FORMATS.join(' или ')} (сейчас «${m}»)`);
      }
      if (m.startsWith('/') || m.includes('..') || m.includes('\\')) problems.push(`${where}: model — путь внутри art/models через /, без .. и без / в начале`);
    }
    if (k.modelYaw !== undefined && !num(k.modelYaw)) problems.push(`${where}: modelYaw — число градусов`);
    if (k.webModel !== undefined) {
      const m = String(k.webModel);
      if (!WEB_MODEL_FORMATS.some((ext) => m.toLowerCase().endsWith(ext))) problems.push(`${where}: webModel — файл ${WEB_MODEL_FORMATS.join(' или ')} (сейчас «${m}»)`);
      if (m.startsWith('/') || m.includes('..') || m.includes('\\')) problems.push(`${where}: webModel — путь внутри art/models через /, без .. и без / в начале`);
    }
    if (k.modelSet !== undefined) {
      const m = String(k.modelSet);
      if (m.startsWith('/') || m.includes('..') || m.includes('\\') || /\.[a-z0-9]+$/i.test(m)) problems.push(`${where}: modelSet — путь без расширения внутри art/models через /, без ..`);
      if (k.webModel || k.model) problems.push(`${where}: modelSet вместе с model/webModel — оставьте что-то одно`);
      if (!(Number.isInteger(k.modelVariants) && k.modelVariants! >= 1 && k.modelVariants! <= 26)) problems.push(`${where}: modelVariants — целое от 1 до 26`);
      const lods = k.modelLods ?? [];
      if (!Array.isArray(lods) || lods.length > 2 || lods.some((d, i) => !num(d) || d <= (i ? lods[i - 1] : 0))) problems.push(`${where}: modelLods — 0–2 расстояния в метрах по возрастанию`);
      if (k.modelFar !== undefined && k.modelFar !== 'shared' && k.modelFar !== 'own') problems.push(`${where}: modelFar — shared или own`);
      if (k.modelFar === 'own' && lods.length !== 2) problems.push(`${where}: modelFar own — нужны два расстояния modelLods (_lod1 и _lod2)`);
    } else if (k.modelFar !== undefined) problems.push(`${where}: modelFar без modelSet`);
    if (k.modelFit !== undefined && !MODEL_FITS.includes(k.modelFit)) problems.push(`${where}: modelFit — ${MODEL_FITS.join(' или ')}`);
    if (k.webLods !== undefined) {
      if (!k.webModel) problems.push(`${where}: webLods без webModel — нечего показывать вблизи`);
      if (!Array.isArray(k.webLods)) problems.push(`${where}: webLods — список { model, from }`);
      let last = 0;
      for (const [i, lod] of (Array.isArray(k.webLods) ? k.webLods : []).entries()) {
        const m = String(lod?.model ?? '');
        if (!WEB_MODEL_FORMATS.some((ext) => m.toLowerCase().endsWith(ext)) || m.startsWith('/') || m.includes('..') || m.includes('\\')) {
          problems.push(`${where}, webLods ${i + 1}: model — .glb внутри art/models через /, без ..`);
        }
        if (!(num(lod?.from) && lod.from > last)) problems.push(`${where}, webLods ${i + 1}: from — метры, больше, чем у прошлого уровня`);
        else last = lod.from;
      }
    }
  }
  // becomes ссылается на виды — проверяем, когда все виды уже известны.
  for (const k of p.kinds ?? []) {
    for (const [state, to] of Object.entries(k.becomes ?? {})) {
      if (to !== '' && !kinds.has(to)) problems.push(`вид ${k.id}: becomes.${state} — нет вида ${to}`);
    }
  }

  const surfaces = new Set(area.surfaces.map((s) => s.id));
  for (const [surface, rule] of Object.entries(p.scatter ?? {})) {
    const where = `россыпь на ${surface}`;
    if (!surfaces.has(surface)) problems.push(`${where}: нет такой поверхности в area.json`);
    if (!(rule.cell > 0)) problems.push(`${where}: cell должен быть > 0`);
    let sum = 0;
    for (const [kind, prob] of Object.entries(rule.items ?? {})) {
      if (!kinds.has(kind)) problems.push(`${where}: нет вида ${kind}`);
      if (!num(prob) || prob < 0) problems.push(`${where}: вероятность ${kind} должна быть ≥ 0`);
      sum += prob;
    }
    if (sum > 1 + 1e-9) problems.push(`${where}: сумма вероятностей ${sum.toFixed(2)} > 1`);
  }

  const groveTypes = new Set<string>();
  for (const g of p.groveTypes ?? []) {
    const where = `рощица ${g.id}`;
    if (groveTypes.has(g.id)) problems.push(`${where}: id повторяется`);
    groveTypes.add(g.id);
    if (!g.name) problems.push(`${where}: нет name`);
    if (!(num(g.weight) && g.weight > 0)) problems.push(`${where}: weight должен быть > 0`);
    if (!(num(g.radius) && g.radius > 0)) problems.push(`${where}: radius должен быть > 0`);
    for (const [key, v] of Object.entries(g.where ?? {})) {
      if (!['water', 'rise', 'maxSlope', 'minSlope'].includes(key)) problems.push(`${where}: where.${key} — неизвестное условие (есть water, rise, maxSlope, minSlope)`);
      else if (!num(v)) problems.push(`${where}: where.${key} — число`);
    }
    if (!g.items?.length) problems.push(`${where}: нет items`);
    for (const [i, it] of (g.items ?? []).entries()) {
      const at = `${where}, items[${i}]`;
      if (!kinds.has(it.kind)) problems.push(`${at}: нет вида ${it.kind}`);
      if (!(Array.isArray(it.count) && Number.isInteger(it.count[0]) && Number.isInteger(it.count[1]) && it.count[0] >= 0 && it.count[1] >= it.count[0] && it.count[1] <= 12)) {
        problems.push(`${at}: count — [мин ≥ 0, макс ≥ мин, не больше 12]`);
      }
      if (!(Array.isArray(it.ring) && num(it.ring[0]) && num(it.ring[1]) && it.ring[0] >= 0 && it.ring[1] >= it.ring[0] && it.ring[1] <= 1.5)) problems.push(`${at}: ring — [от ≥ 0, до ≥ от, до ≤ 1.5]`);
      if (it.size !== undefined && !(Array.isArray(it.size) && it.size[0] >= 0 && it.size[1] >= it.size[0] && it.size[1] <= 1)) problems.push(`${at}: size — [от, до] внутри 0..1`);
    }
  }
  for (const [surface, rule] of Object.entries(p.groves ?? {})) {
    const where = `рощицы на ${surface}`;
    if (!surfaces.has(surface)) problems.push(`${where}: нет такой поверхности в area.json`);
    if (!(rule.cell > 0)) problems.push(`${where}: cell должен быть > 0`);
    if (!(num(rule.chance) && rule.chance >= 0 && rule.chance <= 1)) problems.push(`${where}: chance — от 0 до 1`);
    if (!rule.types?.length) problems.push(`${where}: нет types`);
    for (const id of rule.types ?? []) if (!groveTypes.has(id)) problems.push(`${where}: нет рощицы ${id} в groveTypes`);
  }

  const zones = new Set(area.zones.map((z) => z.id));
  for (const z of p.clear?.zones ?? []) if (!zones.has(z)) problems.push(`clear.zones: нет зоны ${z}`);
  if (!(p.budget > 0)) problems.push('budget должен быть > 0');
  if (!num(p.heroRadius) || p.heroRadius < 0) problems.push('heroRadius должен быть ≥ 0');

  for (const pt of area.points) {
    if (pt.model !== undefined && !kinds.has(pt.model)) problems.push(`точка ${pt.id}: нет вида ${pt.model} в props.json`);
  }
  const onMap = ([x, z]: Vec2 | number[] = []) => x >= 0 && x <= area.size && z >= 0 && z <= area.size;
  for (const [i, pl] of (area.placed ?? []).entries()) {
    const where = `placed[${i}] (${pl.kind})`;
    if (!kinds.has(pl.kind)) problems.push(`${where}: нет такого вида в props.json`);
    if (pl.along) {
      if (pl.along.length < 2) problems.push(`${where}: в along нужно хотя бы две точки`);
      if (!pl.along.every((q) => onMap(q))) problems.push(`${where}: точка along вне карты`);
      if (!(pl.spacing! > 0)) problems.push(`${where}: у ряда along нужен spacing > 0`);
    } else if (!onMap(pl.pos)) {
      problems.push(`${where}: позиция вне карты`);
    }
  }
  return problems;
}

/**
 * Высота основания: самая низкая земля под объектом (центр и четыре точки на радиусе),
 * чтобы на склоне низ не висел в воздухе. Над водой — уровень воды.
 */
function baseHeight(t: Terrain, x: number, z: number, r: number): number {
  let h = heightAt(t, x, z);
  for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) h = Math.min(h, heightAt(t, x + dx, z + dz));
  const w = waterAt(t, x, z);
  return w === null ? h : Math.max(h, w);
}

/**
 * Места ряда вдоль ломаной через spacing метров, от первой точки до последней включительно.
 * Поворот — вдоль отрезка: ось x объекта смотрит по ходу линии.
 */
function alongLine(points: Vec2[], spacing: number): { x: number; z: number; rot: number }[] {
  const out: { x: number; z: number; rot: number }[] = [];
  let next = 0; // где стоит следующий объект, м от начала текущего отрезка
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1];
    const [bx, bz] = points[k];
    const len = Math.hypot(bx - ax, bz - az);
    if (!len) continue;
    const rot = Math.atan2(-(bz - az), bx - ax);
    for (; next <= len + 1e-6; next += spacing) out.push({ x: ax + ((bx - ax) * next) / len, z: az + ((bz - az) * next) / len, rot });
    next -= len;
  }
  const [lx, lz] = points[points.length - 1];
  const last = out[out.length - 1];
  if (last && Math.hypot(last.x - lx, last.z - lz) > spacing / 2) out.push({ x: lx, z: lz, rot: last.rot });
  return out;
}

/** Пятна рощ и полян: множитель вероятности от 1 − strength до 1 + strength. */
function clumpFactor(p: PropsParams, x: number, z: number): number {
  const { scale, strength } = p.clumps;
  const n = (valueNoise(x / scale, z / scale, p.seed + 7) * 2 + valueNoise((x / scale) * 2.3, (z / scale) * 2.3, p.seed + 8)) / 3;
  return 1 + strength * (2 * clamp01((n - 0.5) * 2.5 + 0.5) - 1);
}

/** Все объекты области: на точках, поставленные руками и россыпь. */
export function placeProps(area: Area, t: Terrain, p: PropsParams): Prop[] {
  const kinds = new Map(p.kinds.map((k) => [k.id, k]));
  const fixed: Prop[] = [];

  for (const pt of area.points) {
    if (!pt.model) continue;
    const [x, z] = pt.pos;
    fixed.push({ kind: pt.model, x, z, y: pt.y ?? baseHeight(t, x, z, 0), rot: (pt.rot ?? 0) * DEG, scale: 1, from: 'point', point: pt.id });
  }
  for (const pl of area.placed ?? []) {
    const k = kinds.get(pl.kind)!;
    const spots = pl.along ? alongLine(pl.along, pl.spacing!) : [{ x: pl.pos![0], z: pl.pos![1], rot: (pl.rot ?? 0) * DEG }];
    for (const { x, z, rot } of spots) {
      fixed.push({ kind: pl.kind, x, z, y: baseHeight(t, x, z, Math.max(0.3, k.radius)), rot, scale: 1, from: 'placed' });
    }
  }

  const surfaceIndex = new Map(area.surfaces.map((s, i) => [s.id, i]));
  const clearZones = area.zones.filter((z) => z.clear || p.clear.zones.includes(z.id));
  const { roadMargin, pointRadius, maxSlope, waterMargin } = p.clear;
  const dry = (x: number, z: number) =>
    waterAt(t, x, z) === null &&
    [[waterMargin, 0], [-waterMargin, 0], [0, waterMargin], [0, -waterMargin]].every(([dx, dz]) => waterAt(t, x + dx, z + dz) === null);

  // Быстрый отсев для большой карты: прямоугольники троп и чистых зон, сетка поставленных объектов.
  // Результат тот же, что при переборе всего подряд, — просто не проверяем заведомо далёкое.
  const maxSize = Math.max(0, ...p.kinds.map((k) => k.radius * k.scale[1]));
  const roadBoxes: Box[] = area.roads.map((road) => boxOf(road.points, road.width / 2 + roadMargin + maxSize));
  const clearBoxes: Box[] = clearZones.map((zone) => zoneBox(zone));
  const inBox = (b: Box, x: number, z: number) => x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3];
  const fixedIndex = indexProps(fixed, 16);
  const fixedReach = Math.max(0, ...fixed.map((f) => kinds.get(f.kind)!.radius * f.scale)) + maxSize + 1.5;

  // Общие запреты россыпи и рощиц: круча, вода, тропа, точка, чистая зона, поставленный объект рядом.
  const blocked = (x: number, z: number, size: number) =>
    slopeAt(t, x, z) > maxSlope ||
    !dry(x, z) ||
    area.roads.some((road, k) => inBox(roadBoxes[k], x, z) && polylineDistance(x, z, road.points) < road.width / 2 + roadMargin + size) ||
    area.points.some(({ pos: [px, pz] }) => Math.hypot(x - px, z - pz) < pointRadius) ||
    clearZones.some((zone, k) => inBox(clearBoxes[k], x, z) && inZone([x, z] as Vec2, zone)) ||
    fixedIndex.near(x, z, fixedReach).some((f) => Math.hypot(x - f.x, z - f.z) < kinds.get(f.kind)!.radius * f.scale + size + 1.5);

  const groved = placeGroves(area, t, p, kinds, surfaceIndex, blocked);
  const groveIndex = indexProps(groved, 16);
  const groveReach = maxSize * 2 + 1.5;

  const scattered: Prop[] = [];
  Object.entries(p.scatter).forEach(([surface, rule], r) => {
    const si = surfaceIndex.get(surface);
    if (si === undefined) return;
    const items = Object.entries(rule.items);
    const seed = p.seed * 1000 + r * 17;
    const n = Math.ceil(area.size / rule.cell);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        // Случайное место внутри клетки (с отступом, чтобы соседи не слипались).
        const x = (ix + 0.1 + 0.8 * hash(ix, iz, seed)) * rule.cell;
        const z = (iz + 0.1 + 0.8 * hash(ix, iz, seed + 1)) * rule.cell;
        if (x >= area.size || z >= area.size || surfaceAt(t, x, z) !== si) continue;

        // Какой вид (или пусто): вероятности × пятна рощ.
        const clump = clumpFactor(p, x, z);
        const roll = hash(ix, iz, seed + 2);
        let acc = 0;
        const pick = items.find(([, prob]) => roll < (acc += prob * clump));
        if (!pick) continue;
        const k = kinds.get(pick[0])!;
        const scale = k.scale[0] + (k.scale[1] - k.scale[0]) * hash(ix, iz, seed + 3);
        const size = k.radius * scale;

        if (blocked(x, z, size)) continue;
        if (groveIndex.near(x, z, groveReach).some((g) => Math.hypot(x - g.x, z - g.z) < kinds.get(g.kind)!.radius * g.scale + size + 1.5)) continue;

        scattered.push({
          kind: k.id,
          x,
          z,
          y: baseHeight(t, x, z, Math.max(0.3, size)),
          rot: hash(ix, iz, seed + 4) * Math.PI * 2,
          scale,
          from: 'scatter',
        });
      }
    }
  });
  // Рощицы — после россыпи: первые объекты россыпи идут сразу за поставленными (на этом стоят сверки с Unity).
  return [...fixed, ...scattered, ...groved];
}

/** Восемь направлений по кругу (без тригонометрии — одинаково в TS и C#). */
const DIRS8: readonly [number, number][] = [
  [1, 0], [0.7071067811865476, 0.7071067811865476], [0, 1], [-0.7071067811865476, 0.7071067811865476],
  [-1, 0], [-0.7071067811865476, -0.7071067811865476], [0, -1], [0.7071067811865476, -0.7071067811865476],
];

/** Подходит ли место рощице: у воды, на бугре, на ровном или на склоне — как сказано в where. */
export function groveFits(t: Terrain, g: GroveType, x: number, z: number): boolean {
  const w = g.where ?? {};
  if (w.maxSlope !== undefined && slopeAt(t, x, z) > w.maxSlope) return false;
  if (w.minSlope !== undefined && slopeAt(t, x, z) < w.minSlope) return false;
  if (w.rise !== undefined) {
    const r = g.radius * 1.5;
    const around = (heightAt(t, x + r, z) + heightAt(t, x - r, z) + heightAt(t, x, z + r) + heightAt(t, x, z - r)) / 4;
    if (heightAt(t, x, z) - around < w.rise) return false;
  }
  if (w.water !== undefined) {
    let wet = false;
    for (let d = 4; d <= w.water && !wet; d += 4) {
      for (const [dx, dz] of DIRS8) {
        if (waterAt(t, x + dx * d, z + dz * d) !== null) {
          wet = true;
          break;
        }
      }
    }
    if (!wet) return false;
  }
  return true;
}

/**
 * Рощицы: сетка cell×cell на поверхности, в клетке — не больше одной рощицы. Тип выбирается среди
 * подходящих месту (groveFits) по весу; объекты — по кольцам вокруг центра. Каждый объект проходит те же
 * запреты, что и россыпь (blocked), на той же поверхности, и не наезжает на соседей по рощицам:
 * между твёрдыми частями — 1.5 м (герой проходит), куст или камень — не ближе 0.9 м.
 */
function placeGroves(
  area: Area,
  t: Terrain,
  p: PropsParams,
  kinds: Map<string, PropKind>,
  surfaceIndex: Map<string, number>,
  blocked: (x: number, z: number, size: number) => boolean,
): Prop[] {
  const out: Prop[] = [];
  const types = new Map((p.groveTypes ?? []).map((g) => [g.id, g]));
  // Сетка уже поставленных объектов рощиц (пополняется по ходу).
  const CELL = 8;
  const grid = new Map<number, Prop[]>();
  const key = (cx: number, cz: number) => cx * 100003 + cz;
  const maxR = Math.max(0, ...p.kinds.map((k) => k.radius * k.scale[1]));
  const free = (x: number, z: number, size: number) => {
    const reach = size + maxR + 1.5;
    for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++) {
      for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) {
        for (const q of grid.get(key(cx, cz)) ?? []) {
          const qs = kinds.get(q.kind)!.radius * q.scale;
          if (Math.hypot(x - q.x, z - q.z) < qs + size + (qs > 0 && size > 0 ? 1.5 : 0.9)) return false;
        }
      }
    }
    return true;
  };

  Object.entries(p.groves ?? {}).forEach(([surface, rule], r) => {
    const si = surfaceIndex.get(surface);
    if (si === undefined) return;
    const list = rule.types.map((id) => types.get(id)!);
    const seed = p.seed * 1000 + 5000 + r * 1009;
    const n = Math.ceil(area.size / rule.cell);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const cx = (ix + 0.2 + 0.6 * hash(ix, iz, seed)) * rule.cell;
        const cz = (iz + 0.2 + 0.6 * hash(ix, iz, seed + 1)) * rule.cell;
        if (cx >= area.size || cz >= area.size || surfaceAt(t, cx, cz) !== si) continue;
        if (hash(ix, iz, seed + 2) >= rule.chance * clumpFactor(p, cx, cz)) continue;
        const fit = list.filter((g) => groveFits(t, g, cx, cz));
        if (!fit.length) continue;
        let roll = hash(ix, iz, seed + 3) * fit.reduce((a, g) => a + g.weight, 0);
        let g = fit[fit.length - 1];
        for (const c of fit) {
          if (roll < c.weight) {
            g = c;
            break;
          }
          roll -= c.weight;
        }
        g.items.forEach((it, j) => {
          const k = kinds.get(it.kind)!;
          const [lo, hi] = it.count;
          const s0 = seed + 10 + j * 97;
          const count = lo + Math.min(hi - lo, Math.floor(hash(ix, iz, s0) * (hi - lo + 1)));
          const [sz0, sz1] = it.size ?? [0, 1];
          for (let m = 0; m < count; m++) {
            const s = s0 + 1 + m * 5;
            const a = hash(ix, iz, s) * Math.PI * 2;
            const d = g.radius * (it.ring[0] + (it.ring[1] - it.ring[0]) * Math.sqrt(hash(ix, iz, s + 1)));
            const x = cx + Math.cos(a) * d;
            const z = cz + Math.sin(a) * d;
            if (x < 0 || z < 0 || x >= area.size || z >= area.size || surfaceAt(t, x, z) !== si) continue;
            const scale = k.scale[0] + (k.scale[1] - k.scale[0]) * (sz0 + (sz1 - sz0) * hash(ix, iz, s + 2));
            const size = k.radius * scale;
            if (blocked(x, z, size) || !free(x, z, size)) continue;
            const pr: Prop = { kind: k.id, x, z, y: baseHeight(t, x, z, Math.max(0.3, size)), rot: hash(ix, iz, s + 3) * Math.PI * 2, scale, from: 'scatter' };
            out.push(pr);
            const gk = key(Math.floor(x / CELL), Math.floor(z / CELL));
            let cell = grid.get(gk);
            if (!cell) grid.set(gk, (cell = []));
            cell.push(pr);
          }
        });
      }
    }
  });
  return out;
}

/** Быстрый поиск объектов рядом с точкой: сетка клеток по cell метров. */
export interface PropIndex {
  /** Объекты, чьи центры могут быть ближе r (с запасом по клетке) — дальше фильтруйте расстоянием. */
  near(x: number, z: number, r: number): Prop[];
}

export function indexProps(props: Prop[], cell = 8): PropIndex {
  const grid = new Map<string, Prop[]>();
  const key = (cx: number, cz: number) => `${cx},${cz}`;
  for (const pr of props) {
    const k = key(Math.floor(pr.x / cell), Math.floor(pr.z / cell));
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(pr);
  }
  return {
    near(x, z, r) {
      const out: Prop[] = [];
      for (let cz = Math.floor((z - r) / cell); cz <= Math.floor((z + r) / cell); cz++) {
        for (let cx = Math.floor((x - r) / cell); cx <= Math.floor((x + r) / cell); cx++) {
          const list = grid.get(key(cx, cz));
          if (list) out.push(...list);
        }
      }
      return out;
    },
  };
}

/** Самый большой радиус «твёрдой» части среди видов — запас для поиска соседей. */
export function maxSolidRadius(p: PropsParams): number {
  return Math.max(0, ...p.kinds.map((k) => k.radius * k.scale[1]));
}

/**
 * Текущий вид объекта, если магия его изменила (src/world/effects.ts): вид, null — объекта нет,
 * undefined — не менялся (берётся вид из данных).
 */
export type KindOf = (pr: Prop) => PropKind | null | undefined;

/**
 * «Твёрдый» объект (radius > 0), чья твёрдая часть ближе extra к точке (x, z), — ближайший из таких.
 * extra — толщина того, кто проверяет: героя при ходьбе, снаряда при попадании.
 * kindOf — текущий вид с учётом магии (сгоревшие заросли не мешают, пень мешает меньше дерева).
 */
export function solidAt(
  index: PropIndex,
  kinds: Map<string, PropKind>,
  x: number,
  z: number,
  extra: number,
  reach: number,
  kindOf?: KindOf,
): Prop | null {
  let best: Prop | null = null;
  let bestGap = Infinity;
  for (const pr of index.near(x, z, reach + extra)) {
    const changed = kindOf?.(pr);
    const k = changed === undefined ? kinds.get(pr.kind) : changed;
    if (!k || k.radius <= 0) continue;
    const gap = Math.hypot(x - pr.x, z - pr.z) - k.radius * pr.scale;
    if (gap < extra && gap < bestGap) {
      best = pr;
      bestGap = gap;
    }
  }
  return best;
}
