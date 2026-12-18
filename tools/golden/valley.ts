// Golden мира и боя: настоящая долина, собранная один раз, — рельеф, объекты, магия, данные боя.

import { generateTerrain } from '../../src/world/terrain.ts';
import { placeProps } from '../../src/world/props.ts';
import { loadArea, loadCombat, loadEffects, loadKnownTags, loadProps, loadTerrainParams, loadWarrior } from '../../src/world/load.ts';
import { loadMagicKit } from '../../src/spell/index.ts';

export function loadValley() {
  const area = loadArea();
  const params = loadTerrainParams();
  const pp = loadProps();
  const terrain = generateTerrain(area, params);
  return {
    kit: loadMagicKit(),
    area,
    params,
    pp,
    terrain,
    props: placeProps(area, terrain, pp),
    effects: loadEffects(),
    combat: loadCombat(),
    warrior: loadWarrior(),
    tags: loadKnownTags(),
  };
}
export type Valley = ReturnType<typeof loadValley>;

/** Входные числа историй — до тысячных: в файл уходит ровно то, что получил эталон. */
export const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Отпечаток последовательности целых чисел (FNV-1a): порядок важен. */
export function digest(xs: Iterable<number>): number {
  let h = 0x811c9dc5;
  for (const x of xs) h = Math.imul(h ^ x, 0x01000193);
  return h >>> 0;
}

/** Map состояний → [[метка, до какого времени], …] по порядку. */
export const statesView = (s: Map<string, number>) => [...s];

/** Заклинания для историй: решения головоломок, враги, все виды явлений. */
export const CHAINS = [
  'FLAME-ORB-THROW-CHOSEN', 'FLAME:40-ORB-THROW-CHOSEN', 'FLAME:20-WOOD-WALL-FORWARD', 'MOIST-WATER-WALL-COOL-FORWARD', 'GUST-WOOD-WALL-FORWARD',
  'MOIST-WATER-ORB-THROW-CHOSEN', 'MOIST-WATER-ORB-COOL-THROW-CHOSEN', 'GUST-STONE-WALL-FORWARD', 'GUST-STONE-ORB-THROW-CHOSEN',
  'GUST:20-STONE-SHARP-THROW-POWER:2-CHOSEN', 'GUST-THING-CHARGE-CHARGE-CHOSEN', 'MOIST-WATER-ORB-CHARGE-THROW-CHOSEN', 'GUST-WOOD-WALL-HOLD-FORWARD',
  'FLAME:60-STONE-ORB-HEAT-POWER:3-THROW-WIDE:2-CHOSEN', 'MOIST:20-WATER-WALL-COOL-WIDE:2-FORWARD', 'GROWTH-WOOD-ORB-SHARP-POISON-THROW-CHOSEN',
];
