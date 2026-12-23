// Мелочь под ногами: пучки травы, цветы, папоротник, грибы, галька — только вокруг камеры. Это не
// объекты мира (props.json): их не видит ходьба и магия, они не в бюджете объектов, их не сохраняют.
// Расстановка детерминирована: карта бьётся на клетки, в клетке — одна штука или ничего, по хешу
// клетки. Поэтому на том же месте всегда та же травинка, сколько ни ходи. Числа — data/clutter.json.
// Песочница: web/valley-nature.js; Unity: то же правило в Runtime/Core/World/Clutter.cs (рисует Runtime/ClutterField.cs).

import type { Area } from './area.ts';
import type { Terrain } from './terrain.ts';
import { slopeAt } from './terrain.ts';
import { hash, valueNoise } from './noise.ts';

export interface ClutterKind {
  /** Набор моделей природы без расширения (nature/grass → nature/grass_a_lod0.glb …). */
  modelSet: string;
  /** Какие варианты набора (0 — a, 1 — b …). */
  variants: number[];
  scale: [number, number];
}

export interface ClutterParams {
  radius: number;
  rebuild: number;
  cell: number;
  kinds: Record<string, ClutterKind>;
  /** Поверхность → вид → вероятность на клетку. */
  surfaces: Record<string, Record<string, number>>;
  clumps: { scale: number; strength: number };
  maxSlope: number;
  seed: number;
  /** Только для Unity: рисовать ли мелочь и докуда. */
  unity?: { enabled: boolean; radius: number };
  /**
   * Ковёр травы (стиль Genshin): второй слой мелочи — густо и близко (своя клетка и радиус), чтобы
   * луг вокруг героя был сплошной травой. Тот же формат; пучок подкрашивается под цвет земли
   * (tintBase — цвет, при котором подкраска = 1, см. groundTint).
   */
  field?: ClutterParams & { tintBase?: string };
}

/**
 * Подкраска пучка травы под землю: цвет поверхности / tintBase по каналам (0,6…1,3). На лугу ≈ 1,
 * на нагорье — желтее, на болоте — темнее: трава у корня сливается с землёй, стыка не видно.
 */
export function groundTint(surfaceColor: string, tintBase: string): [number, number, number] {
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
  const s = rgb(surfaceColor), b = rgb(tintBase);
  return [0, 1, 2].map((k) => Math.min(1.3, Math.max(0.6, s[k] / Math.max(0.05, b[k])))) as [number, number, number];
}

export interface ClutterItem {
  kind: string;
  /** Номер варианта набора (буква файла: 0 — a). */
  variant: number;
  x: number;
  z: number;
  rot: number;
  scale: number;
}

/** Файл модели варианта: nature/grass + 1 → nature/grass_b_lod0. */
export function clutterModel(kind: ClutterKind, variant: number): string {
  return `${kind.modelSet}_${String.fromCharCode(97 + variant)}_lod0`;
}

/**
 * Мелочь в круге (cx, cz, radius) в координатах области. skip(i) — узел рельефа, где ничего не растёт
 * (середина тропы); blocked(x, z) — место занято (дом, стена). Оба необязательны.
 */
export function clutterAround(
  area: Area,
  t: Terrain,
  p: ClutterParams,
  cx: number,
  cz: number,
  radius = p.radius,
  skip?: (node: number) => boolean,
  blocked?: (x: number, z: number) => boolean,
): ClutterItem[] {
  const out: ClutterItem[] = [];
  for (const row of clutterRows(area, t, p, cx, cz, radius, skip, blocked)) out.push(...row);
  return out;
}

/** То же рядами клеток: после каждого ряда можно прерваться (песочница собирает траву понемногу за кадр). */
export function* clutterRows(
  area: Area,
  t: Terrain,
  p: ClutterParams,
  cx: number,
  cz: number,
  radius = p.radius,
  skip?: (node: number) => boolean,
  blocked?: (x: number, z: number) => boolean,
): Generator<ClutterItem[]> {
  const table = area.surfaces.map((s) => Object.entries(p.surfaces[s.id] ?? {}));
  const c = p.cell;
  const i0 = Math.floor((cx - radius) / c), i1 = Math.floor((cx + radius) / c);
  const j0 = Math.floor((cz - radius) / c), j1 = Math.floor((cz + radius) / c);
  const max = (t.res - 1) * t.cell;
  for (let j = j0; j <= j1; j++) {
    const out: ClutterItem[] = [];
    for (let i = i0; i <= i1; i++) {
      // Место внутри клетки — по хешу, иначе видна решётка.
      const x = (i + 0.1 + hash(i, j, p.seed) * 0.8) * c;
      const z = (j + 0.1 + hash(j, i, p.seed + 1) * 0.8) * c;
      if (x < 0 || z < 0 || x > max || z > max) continue;
      if ((x - cx) ** 2 + (z - cz) ** 2 > radius * radius) continue;
      const node = Math.round(x / t.cell) + Math.round(z / t.cell) * t.res;
      if (!Number.isNaN(t.water[node])) continue;
      const kinds = table[t.surface[node]];
      if (!kinds?.length) continue;
      if (skip?.(node)) continue;
      // Пятна гуще и реже.
      const clump = 1 + (valueNoise(x / p.clumps.scale, z / p.clumps.scale, p.seed + 3) - 0.5) * 2 * p.clumps.strength;
      let roll = hash(i, j, p.seed + 5) / Math.max(0.05, clump);
      let pick: string | null = null;
      for (const [k, prob] of kinds) {
        if (roll < prob) {
          pick = k;
          break;
        }
        roll -= prob;
      }
      if (!pick) continue;
      if (slopeAt(t, x, z) > p.maxSlope) continue;
      if (blocked?.(x, z)) continue;
      const kind = p.kinds[pick];
      const variant = kind.variants[Math.floor(hash(i, j, p.seed + 7) * kind.variants.length) % kind.variants.length];
      const scale = kind.scale[0] + (kind.scale[1] - kind.scale[0]) * hash(i, j, p.seed + 11);
      out.push({ kind: pick, variant, x, z, rot: hash(j, i, p.seed + 13) * Math.PI * 2, scale });
    }
    yield out;
  }
}

/** Проверка data/clutter.json. Пустой список — всё в порядке. */
export function validateClutter(p: ClutterParams, area: Area): string[] {
  const problems: string[] = [];
  if (p.field) {
    problems.push(...validateClutter(p.field, area).map((s) => s.replace(/^clutter:/, 'clutter.field:')));
    if (p.field.tintBase !== undefined && !/^#[0-9a-f]{6}$/i.test(p.field.tintBase)) problems.push('clutter.field: tintBase — цвет #rrggbb');
    if (p.field.field) problems.push('clutter.field: вложенный field не нужен');
  }
  const pos = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (!pos(p.radius) || !pos(p.rebuild) || !pos(p.cell)) problems.push('clutter: radius, rebuild и cell — метры > 0');
  if (!(p.maxSlope > 0 && p.maxSlope <= 90)) problems.push('clutter: maxSlope — градусы от 0 до 90');
  if (!pos(p.clumps?.scale) || !(p.clumps.strength >= 0 && p.clumps.strength < 1)) problems.push('clutter: clumps — scale > 0, strength от 0 до 1');
  for (const [id, k] of Object.entries(p.kinds ?? {})) {
    if (typeof k.modelSet !== 'string' || !/^[\w/-]+$/.test(k.modelSet)) problems.push(`clutter: ${id}.modelSet — путь без расширения`);
    if (!Array.isArray(k.variants) || !k.variants.length || k.variants.some((v) => !Number.isInteger(v) || v < 0 || v > 25)) problems.push(`clutter: ${id}.variants — номера 0…25`);
    if (!(k.scale?.[0] > 0 && k.scale[1] >= k.scale[0])) problems.push(`clutter: ${id}.scale — [мин, макс], мин > 0`);
  }
  if (p.unity !== undefined && !(typeof p.unity.enabled === 'boolean' && pos(p.unity.radius))) problems.push('clutter: unity — enabled (да/нет) и radius > 0');
  const ids = new Set(area.surfaces.map((s) => s.id));
  for (const [s, kinds] of Object.entries(p.surfaces ?? {})) {
    if (!ids.has(s)) problems.push(`clutter: неизвестная поверхность ${s}`);
    let sum = 0;
    for (const [k, v] of Object.entries(kinds)) {
      if (!p.kinds?.[k]) problems.push(`clutter: ${s} → неизвестный вид ${k}`);
      if (!(v >= 0)) problems.push(`clutter: ${s} → ${k} — вероятность ≥ 0`);
      sum += v;
    }
    if (sum > 1) problems.push(`clutter: ${s} — сумма вероятностей ${sum.toFixed(2)} больше 1`);
  }
  return problems;
}
