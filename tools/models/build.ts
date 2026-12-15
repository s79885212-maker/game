// Рецепт из data/models.json → модель. Общее для npm run models и тестов (tests/models.test.ts).

import type { Model } from './mesh.ts';
import { centerOnGround } from './mesh.ts';
import { barrel, bench, lantern, mannequin, pathTile } from './recipes.ts';

/** Какой функцией строится запись data/models.json → models. */
const BUILDERS: Record<string, (r: any) => Model> = {
  barrel,
  lantern,
  path: pathTile,
  bench,
  mannequin: (r) => mannequin(r, { rig: false }),
  mannequin_rig: (r) => mannequin(r, { rig: true }),
};

export interface Built {
  id: string;
  file: string;
  budget: number;
  model: Model;
}

export function buildModels(recipes: Record<string, { file: string; budget: number }>): Built[] {
  return Object.entries(recipes).map(([id, r]) => {
    const build = BUILDERS[id];
    if (!build) throw new Error(`data/models.json: нет рецепта для ${id} (есть: ${Object.keys(BUILDERS).join(', ')})`);
    return { id, file: r.file, budget: r.budget, model: centerOnGround(build(r)) };
  });
}

// ---------- природа (data/models.json → nature) ----------

import { NATURE_SHAPES } from './nature.ts';
import type { Lod, NatureRecipe } from './nature.ts';

/** Буква варианта: 0 → a, 1 → b… (файлы nature/pine_a_lod0, nature/pine_b_lod0…). */
export const variantLetter = (k: number) => String.fromCharCode(97 + k);

/** Файлы вида природы по уровням: для каждого варианта lod0 (и lod1 при levels 3), общий дальний _far при levels ≥ 2. */
export function natureFiles(r: { file: string; levels: number; variants: unknown[] }): { variant: number; level: number; file: string }[] {
  const out: { variant: number; level: number; file: string }[] = [];
  r.variants.forEach((_, v) => {
    out.push({ variant: v, level: 0, file: `${r.file}_${variantLetter(v)}_lod0` });
    if (r.levels >= 3) out.push({ variant: v, level: 1, file: `${r.file}_${variantLetter(v)}_lod1` });
  });
  if (r.levels >= 2) out.push({ variant: 0, level: r.levels - 1, file: `${r.file}_far` });
  return out;
}

export interface BuiltNature extends Built {
  /** Вид природы (ключ в nature), вариант и уровень (0 — ближний, последний — дальний). */
  kind: string;
  variant: number;
  level: number;
  /** Высота модели по рецепту варианта (м), если задана. */
  height?: number;
}

/** Строит все модели природы. Ноль не сдвигается: точка (0, 0, 0) — земля под стволом. */
export function buildNature(recipes: Record<string, NatureRecipe>): BuiltNature[] {
  const out: BuiltNature[] = [];
  for (const [id, r] of Object.entries(recipes)) {
    const shape = NATURE_SHAPES[r.shape];
    if (!shape) throw new Error(`data/models.json → nature.${id}: нет формы ${r.shape} (есть: ${Object.keys(NATURE_SHAPES).join(', ')})`);
    for (const f of natureFiles(r as any)) {
      // Уровень сетки: при levels 2 дальний строится как LOD2 (самый грубый), при 3 — по порядку.
      const lod = (f.level === 0 ? 0 : f.level === (r as any).levels - 1 ? 2 : 1) as Lod;
      const v = { ...r.variants[f.variant], letter: variantLetter(f.variant) };
      out.push({ id: f.file.endsWith('_far') ? `${id}_far` : `${id}_${variantLetter(f.variant)}_lod${f.level}`, kind: id, variant: f.variant, level: f.level, file: f.file, budget: r.budget[f.level], model: shape(r, v, lod), height: v.height as number | undefined });
    }
  }
  return out;
}

// ---------- существа (data/creatures.json) ----------

import type { Species } from './creatures.ts';
import { buildCreature } from './creatures.ts';
import { deer } from './creature-deer.ts';
import { wolf } from './creature-wolf.ts';
import { mossback } from './creature-mossback.ts';
import { bogThing } from './creature-bog.ts';
import { moth } from './creature-moth.ts';

/** Вид существа (ключ в data/creatures.json → species) → его форма, скелет и анимации. */
export const SPECIES: Record<string, (colors: any) => Species> = { deer, wolf, mossback, bog_thing: bogThing };

export interface BuiltCreature extends Built {
  kind: 'creature';
  species: string;
  level: number;
}

/**
 * Существа по уровням: <file>_lod<N>. Строятся долго (поле расстояний и упрощение сетки, секунды на уровень),
 * поэтому only — список видов, которые нужны (нет — все).
 */
export function buildCreatures(data: { species: Record<string, any>; moth: any }, only?: string[]): BuiltCreature[] {
  const out: BuiltCreature[] = [];
  for (const [id, s] of Object.entries(data.species)) {
    if (only && !only.includes(id)) continue;
    const make = SPECIES[id];
    if (!make) throw new Error(`data/creatures.json: нет формы для ${id} (есть: ${Object.keys(SPECIES).join(', ')})`);
    const sp = make(s.colors);
    s.lods.forEach((l: any, level: number) => {
      out.push({ id: `${id}_lod${level}`, file: `${s.file}_lod${level}`, budget: l.budget, model: buildCreature(sp, l), kind: 'creature', species: id, level });
    });
  }
  if (!only || only.includes('moth')) {
    out.push({ id: 'rune_moth', file: data.moth.file, budget: data.moth.budget, model: moth(data.moth.colors), kind: 'creature', species: 'moth', level: 0 });
  }
  return out;
}
