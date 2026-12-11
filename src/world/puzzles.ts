// Головоломки по-настоящему: npm run walk кастует цепочку из решения (или бьёт оружием) в точку
// головоломки, ведёт время мира (src/world/effects.ts) и ищет путь через проход (passage в area.json).
// Решение работает, если путь from → to открылся и стал не длиннее detour × прямая.
// Без Node API: книгу рун и оружие даёт вызывающий (tools/walk.ts, тесты) через SolutionTools.

import type { Area, AreaPoint, Solution, Vec2 } from './area.ts';
import type { Terrain, TerrainParams } from './terrain.ts';
import type { Prop, PropsParams } from './props.ts';
import type { EffectsParams, FrozenOverlay, React, SpellImpact, StrikeLike, WorldMagic } from './effects.ts';
import { createWorldMagic, snapshotOverlay } from './effects.ts';
import { cellsNear, makeWalker, reach, walkGrid } from './walk.ts';

/** Чем решать: цепочка → след заклинания (строка — почему не сработает), оружие → удар. */
export interface SolutionTools {
  spell(chain: string): SpellImpact | string;
  /** Оружие; enchant — цепочка, которой его зачаровали (руна цели WEAPON), иначе голый клинок. */
  weapon(id: string, enchant?: string): { name: string; swingTime: number; reach: number; arc: number; hit: (tags: string[]) => StrikeLike } | null;
}

export interface SolutionCheck {
  solution: Solution;
  how: 'spell' | 'weapon' | 'walk';
  /** Проход открылся. */
  opened: boolean;
  /** Через сколько секунд после каста (первого удара) открылся. */
  openAt: number;
  /** Сколько секунд держится открытым; Infinity — дольше, чем смотрели. */
  openFor: number;
  /** Путь from → to, пока открыт, м. */
  length: number;
  /** Сколько ударов понадобилось (оружие). */
  hits: number;
  /** Почему не сработало или не проверялось. */
  why: string;
  /** Мир в момент, когда проход открыт, — для квестов (routes.ts). */
  overlay: FrozenOverlay | null;
}

export interface PuzzleCheck {
  puzzle: AreaPoint;
  /** Путь from → to без решения, м; Infinity — не пройти. */
  closedLength: number;
  /** По прямой from → to, м. */
  straight: number;
  solutions: SolutionCheck[];
}

/** Длина пути от from к to при мире overlay (или без магии). */
function passLength(area: Area, t: Terrain, p: TerrainParams, props: Prop[], pp: PropsParams, from: Vec2, to: Vec2, overlay?: WorldMagic | FrozenOverlay): number {
  const g = walkGrid(area, makeWalker(area, t, p, props, pp, overlay), p.walkCheck.step);
  const r = reach(g, [...cellsNear(g, from, 1.5)], { goals: cellsNear(g, to, 1.5) });
  return r.reached < 0 ? Infinity : r.dist[r.reached];
}

export function checkPuzzles(
  area: Area,
  t: Terrain,
  p: TerrainParams,
  props: Prop[],
  pp: PropsParams,
  ep: EffectsParams,
  react: React,
  tools: SolutionTools,
): PuzzleCheck[] {
  const { puzzleDetour, puzzleWatch, maxHits } = p.walkCheck;
  const out: PuzzleCheck[] = [];
  for (const pt of area.points) {
    if (pt.kind !== 'puzzle' || !pt.passage) continue;
    const { from, to } = pt.passage;
    const straight = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const limit = straight * puzzleDetour;
    const closedLength = passLength(area, t, p, props, pp, from, to);
    const dir: Vec2 = [pt.pos[0] - from[0], pt.pos[1] - from[1]];

    const solutions = (pt.solutions ?? []).map((sol): SolutionCheck => {
      const base: SolutionCheck = { solution: sol, how: 'walk', opened: false, openAt: 0, openFor: 0, length: Infinity, hits: 0, why: '', overlay: null };
      if (!sol.chain && !sol.weapon) return { ...base, length: closedLength, why: 'без магии и оружия: это путь без решения' };
      const m = createWorldMagic(area, t, props, pp, ep, react, [p.climb.tag]);
      let lastPass = -1;
      let lastCheck = -Infinity;
      /** Открыт ли проход сейчас; считаем только когда изменилась проходимость (и не чаще раза в секунду). */
      const check = (T: number, force = false): number | null => {
        if (m.passVersion === lastPass || (!force && T - lastCheck < 1)) return null;
        lastPass = m.passVersion;
        lastCheck = T;
        return passLength(area, t, p, props, pp, from, to, m);
      };
      const res = { ...base };
      let T = 0;
      let openedAt = -1;
      const open = (len: number) => {
        openedAt = T;
        res.length = len;
        res.overlay = snapshotOverlay(m);
      };
      if (sol.chain && !sol.weapon) {
        res.how = 'spell';
        const spell = tools.spell(sol.chain);
        if (typeof spell === 'string') return { ...res, why: spell };
        m.cast(spell, pt.pos, dir, 0);
      } else {
        res.how = 'weapon';
        const w = tools.weapon(sol.weapon!, sol.chain);
        if (!w) return { ...res, why: `нет оружия ${sol.weapon}` };
        // Герой подходит к точке вплотную со стороны from и бьёт, пока проход не откроется.
        const solidR = Math.max(0, ...props.filter((pr) => pr.point === pt.id).map((pr) => (pp.kinds.find((q) => q.id === pr.kind)?.radius ?? 0) * pr.scale));
        const back = (solidR + w.reach * 0.6) / Math.max(1, Math.hypot(dir[0], dir[1]));
        const stand: Vec2 = [pt.pos[0] - dir[0] * back, pt.pos[1] - dir[1] * back];
        for (let hit = 1; hit <= maxHits; hit++) {
          T = hit * w.swingTime;
          m.strike(stand, dir, w.reach, w.arc, w.hit, T);
          const len = check(T, true);
          if (len !== null && len <= limit) {
            res.hits = hit;
            open(len);
            break;
          }
        }
        if (!res.hits) return { ...res, why: `не открылось за ${maxHits} ударов (${w.name})` };
      }
      // Время мира: когда проход открылся и сколько держится.
      const start = T;
      for (; T <= start + puzzleWatch; T += ep.tick) {
        m.tick(T);
        const len = check(T);
        if (len === null) continue;
        if (openedAt < 0 && len <= limit) open(len);
        else if (openedAt >= 0 && len > limit) {
          res.openFor = T - openedAt;
          break;
        }
      }
      if (openedAt < 0) return { ...res, why: 'мир изменился, но проход не открылся' };
      return { ...res, opened: true, openAt: openedAt, openFor: res.openFor || Infinity };
    });
    out.push({ puzzle: pt, closedLength, straight, solutions });
  }
  return out;
}

/**
 * Область с решениями одной магии (пока живут обе, до этапа М9):
 *   old — цепочки рун (chain), оружие, пешком; решения только на новой магии убраны;
 *   new — цепочки новой магии (spell → chain), оружие без зачарования, пешком; решения только на старой убраны.
 */
export function withMagic(area: Area, magic: 'old' | 'new'): Area {
  const pick = (s: Solution): Solution | null => {
    if (magic === 'old') return s.spell && !s.chain && !s.weapon ? null : s;
    if (s.spell) return { text: s.text, chain: s.spell };
    if (s.chain) return null;
    return s;
  };
  return {
    ...area,
    points: area.points.map((p) => (p.solutions ? { ...p, solutions: p.solutions.map(pick).filter((s): s is Solution => s !== null) } : p)),
  };
}
