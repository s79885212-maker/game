// Golden: магия на земле и на объектах (src/world/effects.ts) — касты, удары оружием, время, сброс.

import { createWorldMagic } from '../../src/world/effects.ts';
import type { ImpactReport, WorldMagic } from '../../src/world/effects.ts';
import type { Vec2 } from '../../src/world/area.ts';
import { waterAt } from '../../src/world/terrain.ts';
import type { Valley } from './valley.ts';
import { CHAINS, digest, r3 } from './valley.ts';
import { dice } from './stories.ts';

export const reportView = (r: ImpactReport) => ({ ...r, reactions: r.reactions.map((x) => x.id) });

/** Весь изменённый мир коротко: клетки — отпечатком (номер и состояние по порядку), объекты — списком. */
export function groundView(m: WorldMagic) {
  const cells: number[] = [];
  for (const i of m.active) cells.push(i, m.cellState[i]);
  return {
    cells: m.active.size, digest: digest(cells), version: m.version, propVersion: m.propVersion, passVersion: m.passVersion,
    props: [...m.activeProps].map((i) => [i, m.propState(m.props[i])?.id ?? null, m.kindOf(m.props[i])?.id ?? null, m.propTags(m.props[i]).join(' ')]),
  };
}

export function groundStories(v: Valley) {
  const { area, terrain, props, pp, params } = v;
  const weapons = v.kit.weapons.map((w) => w.id);
  const puzzles = area.points.filter((p) => p.passage);
  return Array.from({ length: 12 }, (_, n) => {
    const d = dice(700 + n);
    const m = createWorldMagic(area, terrain, props, pp, v.effects, v.kit.react, n % 2 ? [params.climb.tag] : []);
    // Место истории: головоломка, объект или вода; дальше всё происходит рядом.
    let home: Vec2;
    if (n < puzzles.length) home = puzzles[n].pos;
    else if (n % 2) {
      const pr = d.pick(props.filter((x) => x.from === 'scatter'));
      home = [pr.x, pr.z];
    } else {
      do home = [d.rand() * area.size, d.rand() * area.size]; while (waterAt(terrain, home[0], home[1]) === null);
    }
    let t = 0;
    const steps = Array.from({ length: 60 }, (_, i) => {
      t = r3(t + d.pick([0, 0.1, 0.25, 0.6, 1.3, 4, i % 20 === 19 ? 75 : 9]));
      const at: Vec2 = [r3(home[0] + (d.rand() - 0.5) * 12), r3(home[1] + (d.rand() - 0.5) * 12)];
      const a = d.rand() * Math.PI * 2;
      const dir: Vec2 = d.chance(0.05) ? [0, 0] : [r3(Math.cos(a) * 3), r3(Math.sin(a) * 3)];
      const what = i === 0 ? 0 : d.rand();
      const op: any = { t, at, dir };
      let out: any;
      if (what < 0.3) {
        op.cast = i === 0 && n < puzzles.length ? puzzles[n].solutions!.find((s) => s.chain)!.chain : d.pick(CHAINS);
        if (i === 0) op.at = home;
        const spell = v.kit.impact(op.cast);
        if (typeof spell === 'string') throw new Error(`${op.cast}: ${spell}`);
        out = reportView(m.cast(spell, op.at, dir, t));
      } else if (what < 0.5) {
        op.strike = d.pick(weapons);
        // Чаще — по объекту рядом, чтобы удар во что-то попал.
        const near = props.filter((pr) => Math.hypot(pr.x - home[0], pr.z - home[1]) < 14);
        if (near.length) {
          const pr = d.pick(near);
          op.at = [r3(pr.x - dir[0] * 0.5), r3(pr.z - dir[1] * 0.5)];
        }
        const w = v.kit.weapon(op.strike)!;
        out = reportView(m.strike(op.at, dir, w.reach, w.arc, w.hit, t));
      } else if (what < 0.53) {
        op.reset = true;
        m.reset();
      } else out = m.tick(t);
      const probes = Array.from({ length: 4 }, (_, k) => {
        const x = r3(op.at[0] + (k - 1.5) * 0.9);
        const z = r3(op.at[1] + (k % 2) * 1.1);
        return { x, z, tags: m.tagsAt(x, z), state: m.stateAt(x, z)?.id ?? null, holds: m.holdsAt(x, z), climb: m.hasTag(x, z, params.climb.tag) };
      });
      return { op, out, world: groundView(m), probes };
    });
    return { passTags: n % 2 ? [params.climb.tag] : [], steps };
  });
}
