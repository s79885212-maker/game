// Вид призванных существ (data/summons.json): какая модель у вещества, из каких поверхностей она сделана,
// свет, частицы, уровни подробности. Это картинка, не правила боя: здоровье и удар — magic/world.json → summon.
// Здесь только проверка файла — числа читает Unity (Core/World/SummonLook.cs, Editor/SummonBuilder.cs).
import { SHAPES } from './props.ts';
import type { PropPart } from './props.ts';

type Pair = [number, number];
type Triple = [number, number, number];
export type FxMoment = 'always' | 'step' | 'strike' | 'spawn' | 'vanish';

export interface SummonFx { effect: string; bone: string; at: Triple; on: FxMoment }
/** Огонёк на кости. beat — имя поверхности с runes: светит в такт её волне. */
export interface SummonLight { bone: string; at: Triple; color: string; intensity: number; range: number; flicker: Triple; beat?: string }
export interface SummonModel {
  file: string;
  scale: number;
  stride: number;
  maxWalk: number;
  hitAt: number;
  steps: number[];
  edge: string;
  /** Материал модели → поверхность. */
  materials: Record<string, string>;
  lights: SummonLight[];
  fx: SummonFx[];
}
export interface SummonSurface {
  kind: 'body' | 'flame' | 'glass';
  glow?: number;
  pulse?: Pair;
  flow?: number[];
  heat?: { center: string; edge: string; power: number };
  gleam?: { color: string; strength: number; power: number };
  runes?: number[];
  rage?: number;
  sway?: number[];
  through?: number;
  distort?: Triple;
  lift?: Pair;
  cover?: number;
  deep?: string;
  edge?: string;
  edgeGlow?: number;
  refract?: number;
  density?: number;
  milk?: number;
  mirror?: number;
  rim?: number;
  rough?: number;
  spark?: number;
  ripple?: Triple;
  wave?: Pair;
  frost?: Triple;
}
export interface SummonEffect {
  look: string;
  cover: number;
  lit: number;
  glow: number;
  soft: number;
  haze?: number;
  color: [string, string];
  opacity: Pair;
  rate?: number;
  burst?: number;
  life: Pair;
  speed: Pair;
  size: Pair;
  grow: number;
  gravity: number;
  shape: string;
  radius: number;
  pull?: number;
  turbulence?: number;
  stretch?: number;
  flat?: boolean;
  max: number;
}
export interface SummonLookData {
  byMaterial: Record<string, string>;
  models: Record<string, SummonModel>;
  surfaces: Record<string, SummonSurface>;
  effects: Record<string, SummonEffect>;
  lod: { mid: number; far: number; cull: number; fxDistance: number; reflect: { size: number; every: number } };
  motion: { blend: number; turn: number; flash: number; appear: number; vanish: number };
  ghost: { enemy: string; ally: string; illusion: string };
  fallback: { heavyTags: string[]; glow: number; clips: Record<string, number>; heavy: PropPart[]; light: PropPart[]; human: PropPart[] };
}

/** Больше огней на существо — дорого: у URP предел на объект (look.json → lights.max). */
const MAX_LIGHTS = 3;
const COLOR = /^#[0-9a-f]{6}$/i;
const MOMENTS: readonly string[] = ['always', 'step', 'strike', 'spawn', 'vanish'];
export const FX_LOOKS: readonly string[] = ['soft_puff', 'spark', 'chunk', 'stone', 'ice'];
const FX_SHAPES: readonly string[] = ['sphere', 'hemisphere', 'cone', 'ring'];
/** Поля поверхности каждого вида: [обязательные, необязательные]. */
const FIELDS: Record<string, [string[], string[]]> = {
  body: [['glow'], ['pulse', 'flow', 'heat', 'gleam', 'runes', 'rage', 'sway', 'through']],
  flame: [['glow', 'distort', 'lift', 'cover', 'heat'], []],
  glass: [['deep', 'edge', 'edgeGlow', 'refract', 'density', 'milk', 'mirror', 'rim', 'rough', 'spark', 'ripple', 'wave', 'frost'], []],
};
/** Сколько чисел в поле-списке. */
const LENGTH: Record<string, number> = { pulse: 2, flow: 4, runes: 4, sway: 4, distort: 3, lift: 2, ripple: 3, wave: 2, frost: 3 };

/** Проверка data/summons.json. Пустой список — всё в порядке. */
export function validateSummonLook(d: SummonLookData, materialIds: Iterable<string>, tags: Iterable<string>): string[] {
  const problems: string[] = [];
  const need = (ok: boolean, msg: string) => {
    if (!ok) problems.push(msg);
  };
  const nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));
  const color = (v: unknown, path: string) => need(typeof v === 'string' && COLOR.test(v), `${path}: цвет в виде #rrggbb`);
  const range = (v: unknown, path: string, min = 0) => need(nums(v, 2) && (v as Pair)[0] >= min && (v as Pair)[0] <= (v as Pair)[1], `${path}: [мин, макс], мин ≤ макс, от ${min}`);
  const known = new Set(materialIds);
  const knownTags = new Set(tags);

  const missing = (['byMaterial', 'models', 'surfaces', 'effects', 'lod', 'motion', 'ghost', 'fallback'] as const).filter((k) => d[k] === undefined);
  for (const k of missing) problems.push(`нет раздела ${k}`);
  if (missing.length) return problems;

  for (const [material, model] of Object.entries(d.byMaterial)) {
    need(known.has(material), `byMaterial.${material}: нет такого вещества в magic/materials.json`);
    need(d.models[model] !== undefined, `byMaterial.${material}: нет модели ${model}`);
  }

  for (const [id, m] of Object.entries(d.models)) {
    const at = `models.${id}`;
    need(typeof m.file === 'string' && m.file.endsWith('.glb'), `${at}.file: путь к .glb`);
    need(m.scale > 0, `${at}.scale: больше 0`);
    need(m.stride >= 0 && m.maxWalk > 0, `${at}: stride ≥ 0, maxWalk > 0`);
    need(m.hitAt >= 0, `${at}.hitAt: ≥ 0`);
    need(Array.isArray(m.steps) && m.steps.every((s) => s >= 0 && s < 1), `${at}.steps: доли шага 0..1`);
    color(m.edge, `${at}.edge`);
    for (const [name, s] of Object.entries(m.materials)) need(d.surfaces[s] !== undefined, `${at}.materials.${name}: нет поверхности ${s}`);
    need(Array.isArray(m.lights) && m.lights.length > 0 && m.lights.length <= MAX_LIGHTS, `${at}.lights: от 1 до ${MAX_LIGHTS} огней`);
    (m.lights ?? []).forEach((l, i) => {
      const where = `${at}.lights[${i}]`;
      color(l.color, `${where}.color`);
      need(l.intensity >= 0 && l.range > 0, `${where}: intensity ≥ 0, range > 0`);
      need(nums(l.at, 3) && nums(l.flicker, 3), `${where}: at и flicker — по три числа`);
      need(l.flicker?.[1] >= 0 && l.flicker?.[1] <= 1, `${where}.flicker: глубина 0..1`);
      if (l.beat !== undefined) need(d.surfaces[l.beat]?.runes !== undefined, `${where}.beat: у поверхности ${l.beat} нет runes`);
    });
    m.fx.forEach((f, i) => {
      const e = d.effects[f.effect];
      need(e !== undefined, `${at}.fx[${i}]: нет эффекта ${f.effect}`);
      need(MOMENTS.includes(f.on), `${at}.fx[${i}].on: ${MOMENTS.join(', ')}`);
      need(nums(f.at, 3), `${at}.fx[${i}].at: три числа`);
      if (e) need(f.on === 'always' ? e.rate !== undefined : e.burst !== undefined, `${at}.fx[${i}]: эффекту ${f.effect} для «${f.on}» нужен ${f.on === 'always' ? 'rate' : 'burst'}`);
    });
  }

  for (const [id, s] of Object.entries(d.surfaces)) {
    const at = `surfaces.${id}`;
    const fields = FIELDS[s.kind];
    if (!fields) {
      problems.push(`${at}.kind: ${Object.keys(FIELDS).join(', ')}`);
      continue;
    }
    const values = s as unknown as Record<string, unknown>;
    for (const k of fields[0]) need(values[k] !== undefined, `${at}: нет поля ${k}`);
    for (const [k, v] of Object.entries(values)) {
      if (k === 'kind') continue;
      if (!fields[0].includes(k) && !fields[1].includes(k)) problems.push(`${at}.${k}: у вида ${s.kind} нет такого поля`);
      else if (k === 'deep' || k === 'edge') color(v, `${at}.${k}`);
      else if (k === 'heat') [s.heat!.center, s.heat!.edge].forEach((c) => color(c, `${at}.heat`));
      else if (k === 'gleam') color(s.gleam!.color, `${at}.gleam.color`);
      else if (LENGTH[k]) need(nums(v, LENGTH[k]!), `${at}.${k}: чисел — ${LENGTH[k]}`);
      else need(typeof v === 'number' && v >= 0, `${at}.${k}: число ≥ 0`);
    }
  }

  for (const [id, s] of Object.entries(d.surfaces)) {
    if (s.runes) need(s.runes[0]! >= s.runes[1]! && s.runes[1]! >= 0, `surfaces.${id}.runes: середина ≥ размах ≥ 0, иначе свечение уходит в минус`);
    if (s.sway) need(s.sway[2]! > 0 && s.sway[3]! > 0, `surfaces.${id}.sway: размер и расстояние больше 0`);
  }

  for (const [id, e] of Object.entries(d.effects)) {
    const at = `effects.${id}`;
    need(FX_LOOKS.includes(e.look), `${at}.look: ${FX_LOOKS.join(', ')}`);
    need(FX_SHAPES.includes(e.shape), `${at}.shape: ${FX_SHAPES.join(', ')}`);
    need(Array.isArray(e.color) && e.color.length === 2, `${at}.color: [в начале, в конце]`);
    for (const c of e.color ?? []) color(c, `${at}.color`);
    need(nums(e.opacity, 2) && e.opacity.every((x) => x >= 0 && x <= 1), `${at}.opacity: два числа 0..1`);
    range(e.life, `${at}.life`, 0.01);
    range(e.speed, `${at}.speed`);
    range(e.size, `${at}.size`, 0.001);
    need((e.rate ?? 0) > 0 !== (e.burst ?? 0) > 0, `${at}: нужно одно из двух — rate или burst`);
    need(Number.isInteger(e.max) && e.max > 0 && e.max <= 200, `${at}.max: целое 1..200`);
    need((e.burst ?? 0) <= e.max, `${at}.burst: не больше max`);
    // Постоянные частицы не должны упираться в предел — иначе струя идёт рывками.
    if (e.rate) need(e.rate * e.life[1] <= e.max * 1.6, `${at}.max: мало для rate ${e.rate} и жизни ${e.life[1]} с`);
    need(e.cover >= 0 && e.cover <= 1 && e.lit >= 0 && e.lit <= 1, `${at}: cover и lit — 0..1`);
    need(e.glow >= 0 && e.grow > 0 && e.radius >= 0 && Number.isFinite(e.gravity), `${at}: glow, radius ≥ 0; grow > 0`);
    need(e.soft > 0, `${at}.soft: больше 0`);
  }

  const l = d.lod;
  need(l.mid <= 1 && l.mid > l.far && l.far > l.cull && l.cull > 0, 'lod: 1 ≥ mid > far > cull > 0');
  need(l.fxDistance > 0, 'lod.fxDistance: больше 0');
  need([32, 64, 128, 256].includes(l.reflect.size) && l.reflect.every > 0, 'lod.reflect: size 32..256 (степень двойки), every > 0');
  const m = d.motion;
  need(m.blend > 0 && m.turn > 0 && m.flash > 0, 'motion: blend, turn, flash больше 0');
  need(m.appear > 0 && m.appear <= 1 && m.vanish > 0 && m.vanish <= 1, 'motion: appear и vanish — доля клипа 0..1');
  for (const k of ['enemy', 'ally', 'illusion'] as const) color(d.ghost[k], `ghost.${k}`);
  for (const t of d.fallback.heavyTags) need(knownTags.has(t), `fallback.heavyTags: нет метки ${t}`);
  for (const k of ['idle', 'walk', 'windup', 'strike', 'vanish', 'spawn']) need((d.fallback.clips[k] ?? 0) > 0, `fallback.clips.${k}: больше 0`);
  for (const k of ['heavy', 'light', 'human'] as const) {
    need(d.fallback[k].length > 0, `fallback.${k}: хотя бы одна фигура`);
    for (const p of d.fallback[k]) need(SHAPES.has(p.shape) && nums(p.size, 3), `fallback.${k}: форма ${p.shape}, размер — три числа`);
  }
  return problems;
}
