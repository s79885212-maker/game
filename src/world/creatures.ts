// Где живут существа: стада росоленей у рощиц, мохоспины на нагорье, рои рунных мотыльков у мест руны.
// Логика — docs/world/creatures.md, числа — data/creatures.json. Без зависимостей и без Node API: работает и в
// браузере, и в инструментах. Тот же seed → те же места на любой машине.
// Волки и болотники — враги: их ставят лагеря data/combat.json → camps, здесь их нет.

import type { Area, Vec2 } from './area.ts';
import { inZone } from './area.ts';
import type { Terrain } from './terrain.ts';
import { heightAt, slopeAt, surfaceAt, waterAt, zoneBox } from './terrain.ts';
import type { Box } from './terrain.ts';
import type { Prop, PropsParams } from './props.ts';
import { indexProps } from './props.ts';
import { hash } from './noise.ts';
import type { FaunaParams } from './fauna.ts';

export type Detail = 'full' | 'low';

export interface CreatureLod {
  h: number;
  tris: number;
  detail: Detail;
  distance: number;
  budget: number;
}

export interface SpeciesData {
  name: string;
  file: string;
  /** Вид врага в combat.json, которого модель заменяет; null — мирное существо. */
  enemy: string | null;
  height: number;
  lods: CreatureLod[];
  colors: Record<string, string>;
}

export interface HerdRule {
  species: string;
  surfaces: string[];
  cell: number;
  chance: number;
  size: [number, number];
  spread: number;
  near?: { kinds: string[]; radius: number; min: number };
  water?: number;
  /** Только в кольце [от, до] м вокруг точки области: так стадо пасётся там, где его найдут волки. */
  around?: { point: string; radius: [number, number] };
  avoid?: ({ point: string; radius: number } | { surface: string; radius: number })[];
  minGap: number;
  maxSlope: number;
  max: number;
}

export interface SwarmRule {
  kinds: string[];
  count: [number, number];
  radius: number;
  height: [number, number];
  minGap: number;
  max: number;
}

export interface CreaturesData {
  seed: number;
  species: Record<string, SpeciesData>;
  moth: { file: string; budget: number; colors: Record<string, string> };
  herds: HerdRule[];
  swarms: SwarmRule;
  /** Поведение мирных существ (src/world/fauna.ts, docs/world/creature-behavior.md). */
  behavior?: FaunaParams;
}

/** Существо на карте: вид, место, поворот (рад, 0 — лицом на юг, +z) и номер группы. */
export interface Creature {
  species: string;
  x: number;
  z: number;
  y: number;
  rot: number;
  scale: number;
  herd: number;
}

/** Рой мотыльков: центр (у объекта руны), сколько мотыльков и в каком радиусе кружат. */
export interface Swarm {
  x: number;
  z: number;
  y: number;
  count: number;
  radius: number;
  height: [number, number];
  /** Вид объекта, у которого рой. */
  at: string;
}

// ---------- проверка данных ----------

export function validateCreatures(d: CreaturesData, area: Area, props: PropsParams): string[] {
  const problems: string[] = [];
  const surfaces = new Set(area.surfaces.map((s) => s.id));
  const points = new Set(area.points.map((p) => p.id));
  const kinds = new Set(props.kinds.map((k) => k.id));
  for (const [id, s] of Object.entries(d.species)) {
    if (!s.lods.length) problems.push(`${id}: нет уровней детализации`);
    s.lods.forEach((l, k) => {
      if (k > 0 && l.distance <= s.lods[k - 1].distance) problems.push(`${id}: уровень ${k} включается не дальше предыдущего`);
      if (l.tris > l.budget) problems.push(`${id}: уровень ${k} — тело (${l.tris}) больше бюджета (${l.budget})`);
    });
    for (const [name, c] of Object.entries(s.colors)) if (!/^#[0-9a-f]{6}$/.test(c)) problems.push(`${id}: цвет ${name} не #rrggbb`);
  }
  for (const h of d.herds) {
    if (!d.species[h.species]) problems.push(`herds: нет вида ${h.species}`);
    if (d.species[h.species]?.enemy) problems.push(`herds: ${h.species} — враг, его ставят лагеря combat.json`);
    for (const s of h.surfaces) if (!surfaces.has(s)) problems.push(`herds ${h.species}: нет поверхности ${s}`);
    for (const k of h.near?.kinds ?? []) if (!kinds.has(k)) problems.push(`herds ${h.species}: нет вида объекта ${k}`);
    for (const a of h.avoid ?? []) {
      if ('point' in a && !points.has(a.point)) problems.push(`herds ${h.species}: нет точки ${a.point}`);
      if ('surface' in a && !surfaces.has(a.surface)) problems.push(`herds ${h.species}: нет поверхности ${a.surface}`);
    }
    if (h.around) {
      if (!points.has(h.around.point)) problems.push(`herds ${h.species}: around — нет точки ${h.around.point}`);
      const [from, to] = h.around.radius ?? [];
      if (!(from >= 0 && to > from)) problems.push(`herds ${h.species}: around.radius — [от ≥ 0, до > от]`);
    }
    if (h.size[0] < 1 || h.size[1] < h.size[0]) problems.push(`herds ${h.species}: size — [мин ≥ 1, макс ≥ мин]`);
  }
  for (const k of d.swarms.kinds) if (!kinds.has(k)) problems.push(`swarms: нет вида объекта ${k}`);
  return problems;
}

// ---------- расстановка ----------

/** Случайное 0..1 по номеру клетки, вида и счётчику — без состояния, одинаково везде. */
const rnd = (seed: number, a: number, b: number, k: number) => hash(a * 7 + k * 131, b * 13 - k * 17, seed);

export interface Places {
  creatures: Creature[];
  swarms: Swarm[];
}

export function placeCreatures(area: Area, t: Terrain, props: Prop[], pp: PropsParams, d: CreaturesData): Places {
  const index = indexProps(props, 16);
  const solid = new Map(pp.kinds.map((k) => [k.id, k.radius]));
  const surfaceIds = area.surfaces.map((s) => s.id);
  const pointPos = new Map(area.points.map((p) => [p.id, p.pos]));
  // Тихие места: деревни, лагеря, площади — как у россыпи объектов (props.json → clear).
  const clearZones = area.zones.filter((z) => z.clear || pp.clear.zones.includes(z.id));
  const clearBoxes: Box[] = clearZones.map((z) => zoneBox(z, 10));
  const inClear = (x: number, z: number) =>
    clearZones.some((zone, k) => {
      const b = clearBoxes[k];
      return x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inZone([x, z] as Vec2, zone);
    });
  const nearPoint = (x: number, z: number, r: number) => area.points.some((p) => p.kind !== 'landmark' && Math.hypot(p.pos[0] - x, p.pos[1] - z) < r);
  // Вода или поверхность ближе r: обход по кольцам (8 направлений) — без отдельной карты расстояний.
  const ringFinds = (x: number, z: number, r: number, test: (x: number, z: number) => boolean) => {
    if (test(x, z)) return true;
    for (let d = Math.min(8, r); d <= r; d += Math.max(6, r / 6)) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        if (test(x + Math.cos(a) * d, z + Math.sin(a) * d)) return true;
      }
    }
    return false;
  };
  const inMap = (x: number, z: number) => x > 4 && z > 4 && x < t.size - 4 && z < t.size - 4;
  const freeFromProps = (x: number, z: number, r: number) =>
    !index.near(x, z, r + 3).some((pr) => {
      const sr = (solid.get(pr.kind) ?? 0) * pr.scale;
      return sr > 0 && Math.hypot(pr.x - x, pr.z - z) < sr + r;
    });
  // Место, где существо может стоять: суша, не круто, не в тихой зоне, не в стволе или камне.
  const standable = (x: number, z: number, maxSlope: number, r: number) =>
    inMap(x, z) && waterAt(t, x, z) === null && slopeAt(t, x, z) <= maxSlope && !inClear(x, z) && freeFromProps(x, z, r);

  const creatures: Creature[] = [];
  let herdNo = 0;
  d.herds.forEach((h, ruleNo) => {
    const sp = d.species[h.species];
    const surf = new Set(h.surfaces.map((s) => surfaceIds.indexOf(s)));
    const nearKinds = new Set(h.near?.kinds ?? []);
    const seed = d.seed + ruleNo * 1009;
    const n = Math.floor(t.size / h.cell);
    // Кандидаты: по одному на клетку, порядок — по случайному «весу» клетки, чтобы max не обрезал всё с одного края.
    const cand: { x: number; z: number; w: number }[] = [];
    for (let cz = 0; cz < n; cz++) {
      for (let cx = 0; cx < n; cx++) {
        if (rnd(seed, cx, cz, 0) > h.chance) continue;
        cand.push({ x: (cx + 0.15 + 0.7 * rnd(seed, cx, cz, 1)) * h.cell, z: (cz + 0.15 + 0.7 * rnd(seed, cx, cz, 2)) * h.cell, w: rnd(seed, cx, cz, 3) });
      }
    }
    cand.sort((a, b) => a.w - b.w);
    const centres: Vec2[] = [];
    const ring = h.around ? pointPos.get(h.around.point) : undefined;
    for (const c of cand) {
      if (centres.length >= h.max) break;
      const { x, z } = c;
      if (h.around) {
        const d = ring ? Math.hypot(ring[0] - x, ring[1] - z) : Infinity;
        if (d < h.around.radius[0] || d > h.around.radius[1]) continue;
      }
      if (!standable(x, z, h.maxSlope, 1)) continue;
      if (!surf.has(surfaceAt(t, x, z))) continue;
      if (nearPoint(x, z, 40)) continue;
      if (centres.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < h.minGap)) continue;
      if (h.near) {
        const r = h.near.radius;
        const count = index.near(x, z, r).filter((pr) => nearKinds.has(pr.kind) && Math.hypot(pr.x - x, pr.z - z) < r).length;
        if (count < h.near.min) continue;
      }
      if (h.water !== undefined && !ringFinds(x, z, h.water, (qx, qz) => inMap(qx, qz) && waterAt(t, qx, qz) !== null)) continue;
      const bad = (h.avoid ?? []).some((a) => {
        if ('point' in a) {
          const p = pointPos.get(a.point);
          return !!p && Math.hypot(p[0] - x, p[1] - z) < a.radius;
        }
        const s = surfaceIds.indexOf(a.surface);
        return ringFinds(x, z, a.radius, (qx, qz) => inMap(qx, qz) && surfaceAt(t, qx, qz) === s);
      });
      if (bad) continue;
      // Группа: первая особь в центре, остальные по кругу; место, где стоять нельзя, пропускается.
      const size = h.size[0] + Math.floor(rnd(seed, x, z, 4) * (h.size[1] - h.size[0] + 1));
      const heading = rnd(seed, x, z, 5) * Math.PI * 2;
      const members: Creature[] = [];
      for (let k = 0; k < size * 3 && members.length < size; k++) {
        const a = rnd(seed, x, z, 10 + k) * Math.PI * 2;
        const r = k === 0 ? 0 : h.spread * (0.35 + 0.65 * rnd(seed, x, z, 40 + k));
        const mx = x + Math.cos(a) * r, mz = z + Math.sin(a) * r;
        if (!standable(mx, mz, h.maxSlope, 0.8)) continue;
        if (members.some((m) => Math.hypot(m.x - mx, m.z - mz) < 2.2)) continue;
        // Детёныши мельче: второй и дальше — от 0.7 до 0.95 взрослого.
        const scale = members.length === 0 ? 1 : 0.7 + 0.25 * rnd(seed, x, z, 70 + k);
        members.push({ species: h.species, x: mx, z: mz, y: heightAt(t, mx, mz), rot: heading + (rnd(seed, x, z, 90 + k) - 0.5) * 1.4, scale, herd: herdNo });
      }
      if (!members.length) continue;
      creatures.push(...members);
      centres.push([x, z]);
      herdNo++;
    }
    void sp;
  });

  // Рои мотыльков: у объектов руны, сначала у «главных» (порядок вида в kinds), потом остальные.
  const s = d.swarms;
  const swarms: Swarm[] = [];
  const order = new Map(s.kinds.map((k, i) => [k, i]));
  const at = props.filter((p) => order.has(p.kind)).sort((a, b) => order.get(a.kind)! - order.get(b.kind)! || a.x - b.x || a.z - b.z);
  for (const p of at) {
    if (swarms.length >= s.max) break;
    if (swarms.some((w) => Math.hypot(w.x - p.x, w.z - p.z) < s.minGap)) continue;
    const count = s.count[0] + Math.floor(rnd(d.seed + 77, p.x, p.z, 0) * (s.count[1] - s.count[0] + 1));
    swarms.push({ x: p.x, z: p.z, y: Math.max(heightAt(t, p.x, p.z), waterAt(t, p.x, p.z) ?? -Infinity), count, radius: s.radius, height: s.height, at: p.kind });
  }
  return { creatures, swarms };
}
