// Golden: правило шага и поиск путей (src/world/walk.ts) — без магии и в мире, который магия изменила.

import { createWorldMagic, snapshotOverlay } from '../../src/world/effects.ts';
import { cellOf, cellsNear, makeWalker, pathTo, reach, walkGrid } from '../../src/world/walk.ts';
import { waterAt } from '../../src/world/terrain.ts';
import type { Valley } from './valley.ts';
import { digest, r3 } from './valley.ts';
import { dice } from './stories.ts';

/** Чем магия изменила мир перед запросами: цепочки в точки головоломок, потом время t. */
export const WORLD_CASTS = [
  { point: 'p1_bridge', chain: 'MOIST-WATER-WALL-COOL-FORWARD' },
  { point: 'p2_ledge', chain: 'GUST-WOOD-WALL-HOLD-FORWARD' },
  { point: 'p3_thicket', chain: 'FLAME-ORB-THROW-CHOSEN' },
  { point: 'p4_ore_door', chain: 'GUST-THING-CHARGE-CHARGE-CHOSEN' },
  { point: 'p6_marsh', chain: 'GUST-STONE-WALL-FORWARD' },
];
const WORLD_TIME = 12;

export function walkingCases(v: Valley) {
  const { area, terrain, params, props, pp } = v;
  const magic = createWorldMagic(area, terrain, props, pp, v.effects, v.kit.react, [params.climb.tag]);
  for (const c of WORLD_CASTS) {
    const p = area.points.find((x) => x.id === c.point)!;
    const spell = v.kit.impact(c.chain);
    if (typeof spell === 'string') throw new Error(`${c.chain}: ${spell}`);
    magic.cast(spell, p.pos, [p.pos[0] - p.passage!.from[0], p.pos[1] - p.passage!.from[1]], 0);
  }
  magic.tick(WORLD_TIME);
  const worlds = { plain: undefined, live: magic, frozen: snapshotOverlay(magic) };

  // Места для запросов: у головоломок, у объектов, у воды, где попало.
  const d = dice(501);
  const spots: [number, number][] = [];
  const puzzles = area.points.filter((p) => p.kind === 'puzzle');
  for (let i = 0; i < 500; i++) spots.push([d.pick(puzzles).pos[0] + (d.rand() - 0.5) * 24, d.pick(puzzles).pos[1]]);
  for (let i = 0; i < 900; i++) {
    const p = d.pick(puzzles);
    spots.push([p.pos[0] + (d.rand() - 0.5) * 24, p.pos[1] + (d.rand() - 0.5) * 24]);
  }
  for (let i = 0; i < 500; i++) {
    const pr = d.pick(props);
    spots.push([pr.x + (d.rand() - 0.5) * 4, pr.z + (d.rand() - 0.5) * 4]);
  }
  for (let wet = 0; wet < 300; ) {
    const x = d.rand() * area.size;
    const z = d.rand() * area.size;
    if (waterAt(terrain, x, z) === null) continue;
    spots.push([x, z]);
    wet++;
  }
  for (let i = 0; i < 300; i++) spots.push([d.rand() * (area.size + 20) - 10, d.rand() * (area.size + 20) - 10]);

  const steps = spots.map(([x, z]) => {
    const a = d.rand() * Math.PI * 2;
    const len = d.pick([0, 0.05, 0.3, 0.5, 1, 1, 1.4]);
    return [r3(x), r3(z), r3(x + Math.cos(a) * len), r3(z + Math.sin(a) * len)] as const;
  });

  // Прыжок у предела: места, где ответ зависит от высоты уступа, — чуть ниже jump.height и чуть выше.
  const higher = { ...params, jump: { ...params.jump, height: params.jump.height * 1.1 } };
  const lower = { ...params, jump: { ...params.jump, height: params.jump.height * 0.9 } };
  const [low, real, high] = [lower, params, higher].map((p) => makeWalker(area, terrain, p, props, pp));
  let [under, over] = [0, 0];
  for (let i = 0; i < 2e6 && (under < 40 || over < 40); i++) {
    const [x, z, a] = [d.rand() * area.size, d.rand() * area.size, d.rand() * Math.PI * 2];
    const s = [r3(x), r3(z), r3(x + Math.cos(a) * 0.5), r3(z + Math.sin(a) * 0.5)] as const;
    const ok = real.canStep(...s, true, true);
    if (ok && under < 40 && !low.canStep(...s, true, true)) under++;
    else if (!ok && over < 40 && high.canStep(...s, true, true)) over++;
    else continue;
    steps.push(s);
  }
  if (!under || !over) throw new Error(`walking: мест для прыжка у предела нет (${under}, ${over})`);
  console.log(`прыжок у предела: ниже ${under}, выше ${over}`);

  const out = Object.entries(worlds).map(([name, overlay]) => {
    const w = makeWalker(area, terrain, params, props, pp, overlay);
    // Ответ — биты: враг, герой, герой в прыжке, лазание, можно стоять.
    const bits = steps.map(([fx, fz, tx, tz]) =>
      (w.canStep(fx, fz, tx, tz) ? 1 : 0) | (w.canStep(fx, fz, tx, tz, true) ? 2 : 0) | (w.canStep(fx, fz, tx, tz, true, true) ? 4 : 0) |
      (w.climbable(fx, fz) ? 8 : 0) | (w.canStand(fx, fz) ? 16 : 0));
    const g = walkGrid(area, w, params.walkCheck.step);
    const paths = puzzles.filter((p) => p.passage).flatMap((p) => [false, true].map((reverse) => {
      const from = [...cellsNear(g, p.passage!.from, 1.5)];
      const goals = cellsNear(g, p.passage!.to, 1.5);
      const r = reach(g, from, { goals, maxDist: 60, reverse });
      const seen: number[] = [];
      for (let i = 0; i < r.dist.length; i++) if (r.dist[i] < Infinity) seen.push(i);
      return {
        point: p.id, reverse, from, goals: [...goals], reached: r.reached,
        length: r.reached < 0 ? null : r.dist[r.reached],
        cells: seen.length, digest: digest(seen), sum: seen.reduce((s, i) => s + r.dist[i], 0),
        path: r.reached < 0 ? [] : pathTo(g, r, r.reached).map((c) => cellOf(g, c)),
      };
    }));
    return { name, min: w.min, max: w.max, bits, paths };
  });
  return { casts: WORLD_CASTS, time: WORLD_TIME, steps, worlds: out };
}
