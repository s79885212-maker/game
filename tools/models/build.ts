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
