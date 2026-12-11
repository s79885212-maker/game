// Магия в мире: заклинания и удары меняют землю и объекты долины по меткам — огонь поджигает лес,
// лёд сковывает реку, корни ложатся мостом, заросли сгорают. Все числа — data/effects.json.
// Без зависимостей и без Node API: одно ядро для песочницы (web/valley.js) и проверки пешком
// (npm run walk). Время — секунды, его передаёт тот, кто вызывает (cast, tick).
//
// Как устроено:
//   • Земля — сетка клеток cell×cell м. У клетки может быть одно состояние (горит, лёд, пепелище…)
//     и время его окончания. Метки клетки = метки поверхности − remove + add состояния.
//   • У объекта (дерево, заросли) — то же самое, плюс прочность hp из data/props.json.
//   • Состояние появляется из реакции (states[].from) — реакции заклинания с метками места или
//     реакции внутри самого заклинания: FROST + WATER дают лёд там, куда попали, даже на сухом.
//   • Всё временно: состояние кончается и переходит в then (горит → пепелище) или исчезает.
//   • spread — состояние ползёт к соседним клеткам с нужными метками, но не дальше steps клеток
//     от места попадания: огонь пятном растёт и гаснет, а не выжигает весь лес.
//   • Объект в состоянии может стать другим видом (props.json → becomes): дерево — пнём,
//     заросли — ничем (путь свободен). Ходьба это видит через WalkOverlay (holdsAt, hasTag, kindOf):
//     лёд и корни держат над водой, по лозе и груде камней можно лезть (метка climb.tag из terrain.json).
//
// Случайность (куда перекинется огонь) — из hash(клетка, шаг, seed): та же игра → тот же пожар,
// поэтому тесты и npm run walk повторяемы.

import type { Area, Vec2 } from './area.ts';
import type { Terrain } from './terrain.ts';
import { surfaceAt } from './terrain.ts';
import type { Prop, PropKind, PropsParams } from './props.ts';
import { indexProps, maxSolidRadius, solidAt } from './props.ts';
import { hash } from './noise.ts';

// ---------- данные ----------

/** Реакция из data/reactions.json — то, что нужно миру (ядро магии отдаёт её целиком). */
export interface WorldReaction {
  id: string;
  name: string;
  fx?: string;
}

/** Реакции между двумя наборами меток (в песочнице — findReactions ядра с книгой рун). */
export type React = (a: Iterable<string>, b: Iterable<string>) => WorldReaction[];

export interface Spread {
  /** Куда ползёт: клетки и объекты хотя бы с одной из этих меток. */
  into: string[];
  /** Как часто пробует, с. */
  every: number;
  /** Вероятность перейти на соседа за одну попытку. */
  chance: number;
  /** На сколько клеток дальше места попадания может уйти. */
  steps: number;
}

export interface WorldStateDef {
  id: string;
  name: string;
  from?: string[];
  add?: string[];
  remove?: string[];
  duration: number;
  then?: string | null;
  endsWith?: string[];
  blockedBy?: string[];
  holds?: boolean;
  spread?: Spread;
  /** Что место делает с тем, кто на нём стоит: урон в секунду и состояние (бой, combat.ts). */
  harm?: Harm;
  color: string;
  glow?: boolean;
}

export interface Harm {
  dps: number;
  adds?: string;
}

export interface ShapeDef {
  radius?: number;
  length?: number;
  width?: number;
}

export interface EffectsParams {
  cell: number;
  seed: number;
  tick: number;
  shapes: Record<string, ShapeDef>;
  broken: string;
  states: WorldStateDef[];
}

/** Что заклинание приносит в мир: всё берётся из CastResult ядра (impactFromCast). */
export interface SpellImpact {
  tags: string[];
  /** Реакции внутри самого заклинания — тоже меняют место попадания. */
  reactions: WorldReaction[];
  /** Форма (visual.geometry) — по ней берётся shapes[…]. */
  geometry: string;
  /** Урон объектам с прочностью; 0 — заклинание не вредит. */
  power: number;
  /**
   * Новая магия: сколько секунд живёт то, что заклинание само ставит на место (reactions), — «пока держится
   * энергия». Нет — по effects.json. Реакции с местом (пожар леса) всегда живут по effects.json.
   */
  lasts?: number;
}

/** Минимум из CastResult ядра, нужный миру (тип ядра сюда не тянем). */
export interface CastLike {
  tags: string[];
  reactions: WorldReaction[];
  visual: { geometry: string } | null;
  powerPerTarget: number;
  empty: boolean;
}

/** Заклинание → след в мире. harm — есть ли среди действий вред (урон объектам). null — пустое или развалилось. */
export function impactFromCast(result: CastLike, harm: boolean): SpellImpact | null {
  if (!result.visual || result.empty) return null;
  return { tags: result.tags, reactions: result.reactions, geometry: result.visual.geometry, power: harm ? result.powerPerTarget : 0 };
}

/** Проверка data/effects.json. Пустой список — всё в порядке. */
export function validateEffects(e: EffectsParams, reactionIds: Iterable<string>, knownTags: Iterable<string>, pp?: PropsParams): string[] {
  const problems: string[] = [];
  const reactions = new Set(reactionIds);
  const tags = new Set(knownTags);
  const ids = new Set(e.states.map((s) => s.id));
  const pos = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (!pos(e.cell)) problems.push('cell должен быть > 0');
  if (!pos(e.tick)) problems.push('tick должен быть > 0');
  if (!e.shapes?.default) problems.push('shapes: нужна строка default');
  for (const [id, s] of Object.entries(e.shapes ?? {})) {
    if (id.startsWith('_')) continue;
    const strip = s.length !== undefined || s.width !== undefined;
    if (strip ? !(pos(s.length) && pos(s.width)) : !pos(s.radius)) problems.push(`shapes.${id}: нужен radius > 0 или length и width > 0`);
  }
  if (!ids.has(e.broken)) problems.push(`broken: нет состояния ${e.broken}`);
  const seen = new Set<string>();
  const fromSeen = new Map<string, string>();
  for (const s of e.states) {
    const where = `состояние ${s.id}`;
    if (seen.has(s.id)) problems.push(`${where}: id повторяется`);
    seen.add(s.id);
    if (!s.name) problems.push(`${where}: нет name`);
    if (!pos(s.duration)) problems.push(`${where}: duration должен быть > 0`);
    if (s.then && !ids.has(s.then)) problems.push(`${where}: then — нет состояния ${s.then}`);
    if (!/^#[0-9a-f]{6}$/i.test(s.color ?? '')) problems.push(`${where}: цвет в виде #rrggbb`);
    for (const r of s.from ?? []) {
      if (!reactions.has(r)) problems.push(`${where}: from — нет реакции ${r} в reactions.json`);
      if (fromSeen.has(r)) problems.push(`${where}: реакция ${r} уже даёт состояние ${fromSeen.get(r)}`);
      fromSeen.set(r, s.id);
    }
    if (s.harm && !(s.harm.dps >= 0)) problems.push(`${where}: harm.dps должен быть ≥ 0`);
    const allTags = [
      ...(s.add ?? []), ...(s.remove ?? []), ...(s.endsWith ?? []), ...(s.blockedBy ?? []), ...(s.spread?.into ?? []),
      ...(s.harm?.adds ? [s.harm.adds] : []),
    ];
    for (const t of allTags) if (!tags.has(t)) problems.push(`${where}: неизвестная метка ${t} (нет в tags.json)`);
    if (s.spread) {
      const sp = s.spread;
      if (!pos(sp.every) || !(sp.chance >= 0 && sp.chance <= 1) || !(Number.isInteger(sp.steps) && sp.steps >= 0)) {
        problems.push(`${where}: spread — every > 0, chance 0..1, steps — целое ≥ 0`);
      }
    }
  }
  for (const k of pp?.kinds ?? []) {
    for (const state of Object.keys(k.becomes ?? {})) if (!ids.has(state)) problems.push(`вид ${k.id}: becomes — нет состояния ${state} в effects.json`);
  }
  return problems;
}

// ---------- мир ----------

/** Удар по объекту с метками (в песочнице — strike ядра): урон, все метки удара и реакции. */
export interface StrikeLike {
  damage: number;
  tags: string[];
  reactions: WorldReaction[];
}

export interface ImpactReport {
  /** Во что попали в центре: имя объекта или поверхности. */
  surface: string;
  /** Метки места в центре (до изменения). */
  tags: string[];
  object: boolean;
  /** Реакции заклинания (удара) с местом и объектами, без повторов. */
  reactions: WorldReaction[];
  /** Что изменилось: «Лес — Горит: 12 клеток», «Колючие заросли — Расколото». */
  changes: { what: string; state: string; count: number }[];
}

export interface WorldMagic {
  readonly params: EffectsParams;
  /** Клеток по стороне: сетка n×n, клетка i — (i % n, ⌊i / n⌋). */
  readonly n: number;
  /** Номер состояния клетки: 0 — нет, k — params.states[k − 1]. */
  readonly cellState: Uint8Array;
  /** Клетки с состоянием (для отрисовки). */
  readonly active: ReadonlySet<number>;
  /** Растёт при любом изменении земли — песочница перерисовывает пятна. */
  readonly version: number;
  /** Растёт при изменении объектов (состояние, вид). */
  readonly propVersion: number;
  /** Растёт, когда меняется проходимость (лёд, корни, исчезнувший объект) — для npm run walk. */
  readonly passVersion: number;
  /** Заклинание попало в точку at; dir — направление от мага (для полосы «стены»). */
  cast(spell: SpellImpact, at: Vec2, dir: Vec2, now: number): ImpactReport;
  /**
   * Удар оружием по объектам перед героем: в пределах reach и arc (градусы) от направления dir.
   * hit(метки объекта) → урон и реакции удара (в песочнице — strike ядра).
   */
  strike(at: Vec2, dir: Vec2, reach: number, arcDeg: number, hit: (tags: string[]) => StrikeLike, now: number): ImpactReport;
  /** Время вперёд: окончания состояний и распространение. true — что-то изменилось. */
  tick(now: number): boolean;
  tagsAt(x: number, z: number): string[];
  stateAt(x: number, z: number): WorldStateDef | null;
  holdsAt(x: number, z: number): boolean;
  /** Есть ли у места метка (поверхность + состояние). */
  hasTag(x: number, z: number, tag: string): boolean;
  /** Текущий вид объекта (null — объекта нет); undefined — объект не из этого мира. */
  kindOf(pr: Prop): PropKind | null | undefined;
  propState(pr: Prop): WorldStateDef | null;
  /** Метки объекта сейчас (вид + состояние). */
  propTags(pr: Prop): string[];
  /** Объекты в состоянии (для отрисовки и искр). */
  readonly activeProps: ReadonlySet<number>;
  readonly props: readonly Prop[];
  /** Всё как было. */
  reset(): void;
}

/**
 * passTags — метки, от которых зависит ходьба (terrain.json → climb.tag): когда состояние с такой меткой
 * появляется или уходит, растёт passVersion, и проверка пешком пересчитывает путь.
 */
export function createWorldMagic(
  area: Area,
  t: Terrain,
  props: Prop[],
  pp: PropsParams,
  ep: EffectsParams,
  react: React,
  passTags: readonly string[] = [],
): WorldMagic {
  const cell = ep.cell;
  const n = Math.ceil(area.size / cell);
  const states = ep.states;
  const stateNo = new Map(states.map((s, k) => [s.id, k + 1]));
  /** Реакция → номер состояния, которое она создаёт. */
  const byReaction = new Map<string, number>();
  states.forEach((s, k) => s.from?.forEach((r) => byReaction.set(r, k + 1)));
  const holds = states.map((s) => !!s.holds);
  /** Меняет ли состояние ходьбу: держит над водой или даёт метку из passTags (лазание). */
  const passKey = states.map((s) => (s.holds ? 'h' : '') + passTags.filter((tag) => s.add?.includes(tag)).join(','));
  const addSets = states.map((s) => new Set(s.add ?? []));
  const removeSets = states.map((s) => new Set(s.remove ?? []));

  // Земля.
  const cellState = new Uint8Array(n * n);
  const cellUntil = new Float64Array(n * n);
  const cellNext = new Float64Array(n * n);
  const cellLeft = new Uint8Array(n * n);
  const active = new Set<number>();
  /** Поверхность клетки — по её центру. */
  const cellSurface = new Uint8Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) cellSurface[ix + iz * n] = surfaceAt(t, (ix + 0.5) * cell, (iz + 0.5) * cell);
  }
  const surfaceTags = area.surfaces.map((s) => s.tags);

  // Объекты.
  const kinds = new Map(pp.kinds.map((k) => [k.id, k]));
  const propNo = new Map(props.map((pr, i) => [pr, i]));
  const propState = new Uint8Array(props.length);
  const propUntil = new Float64Array(props.length);
  /** Сколько ещё клеток может пройти огонь от этого объекта (как cellLeft у земли). */
  const propLeft = new Uint8Array(props.length);
  const propHp = Float64Array.from(props, (pr) => kinds.get(pr.kind)?.hp ?? Infinity);
  const activeProps = new Set<number>();
  const index = indexProps(props);
  const reach = maxSolidRadius(pp);

  let version = 0;
  let propVersion = 0;
  let passVersion = 0;
  let lastTick = 0;
  let step = 0;

  // ---------- метки ----------
  const withState = (base: readonly string[], s: number): string[] => {
    if (!s) return [...base];
    const out = base.filter((tag) => !removeSets[s - 1].has(tag));
    for (const tag of addSets[s - 1]) if (!out.includes(tag)) out.push(tag);
    return out;
  };
  const cellTags = (i: number) => withState(surfaceTags[cellSurface[i]], cellState[i]);
  /** Есть ли у клетки хотя бы одна из меток — без создания массивов (горячий путь распространения). */
  const cellHasAny = (i: number, list: readonly string[]) => {
    const s = cellState[i];
    const base = surfaceTags[cellSurface[i]];
    for (const tag of list) {
      if (s && addSets[s - 1].has(tag)) return true;
      if (base.includes(tag) && !(s && removeSets[s - 1].has(tag))) return true;
    }
    return false;
  };
  const baseKind = (i: number) => kinds.get(props[i].kind)!;
  const kindNow = (i: number): PropKind | null => {
    const s = propState[i];
    const base = baseKind(i);
    if (!s) return base;
    const to = base.becomes?.[states[s - 1].id];
    if (to === undefined) return base;
    return to === '' ? null : (kinds.get(to) ?? base);
  };
  const propTagsOf = (i: number) => withState(kindNow(i)?.tags ?? [], propState[i]);
  const cellOf = (x: number, z: number) => {
    const ix = Math.floor(x / cell);
    const iz = Math.floor(z / cell);
    return ix < 0 || iz < 0 || ix >= n || iz >= n ? -1 : ix + iz * n;
  };

  // ---------- состояния ----------
  function setCell(i: number, s: number, now: number, left: number) {
    const before = cellState[i];
    cellState[i] = s;
    if (s) {
      const def = states[s - 1];
      cellUntil[i] = now + def.duration;
      cellNext[i] = now + (def.spread?.every ?? 0);
      cellLeft[i] = left;
      active.add(i);
    } else active.delete(i);
    version++;
    if ((passKey[before - 1] ?? '') !== (passKey[s - 1] ?? '')) passVersion++;
  }

  /**
   * Состояние объекта. left — запас распространения: горящее дерево поджигает землю под собой
   * с тем же запасом, поэтому пожар не уходит через лес дальше steps клеток от попадания.
   */
  function setProp(i: number, s: number, now: number, left = 0) {
    const before = kindNow(i);
    propState[i] = s;
    if (s) {
      const def = states[s - 1];
      propUntil[i] = now + def.duration;
      propLeft[i] = left;
      activeProps.add(i);
      // Горящий объект поджигает землю под собой и вокруг ствола — так огонь с зарослей уходит в лес.
      const sp = def.spread;
      if (sp && left > 0) {
        const pr = props[i];
        const r = baseKind(i).radius * pr.scale + cell;
        for (let z = pr.z - r; z <= pr.z + r; z += cell) {
          for (let x = pr.x - r; x <= pr.x + r; x += cell) {
            const c = cellOf(x, z);
            if (c < 0 || cellState[c] || Math.hypot(x - pr.x, z - pr.z) > r) continue;
            if (cellHasAny(c, sp.into) && !cellHasAny(c, def.blockedBy ?? [])) setCell(c, s, now, left);
          }
        }
      }
    } else {
      activeProps.delete(i);
      propHp[i] = baseKind(i).hp ?? Infinity; // вернулся — с полной прочностью
    }
    propVersion++;
    if (kindNow(i) !== before) passVersion++;
  }

  /** Метки заклинания снимают состояние (вода тушит огонь)? */
  const ends = (s: number, tags: readonly string[]) => !!s && (states[s - 1].endsWith ?? []).some((tag) => tags.includes(tag));
  /** Состояние из реакций: первое, которое не запрещено метками места и ещё не стоит. */
  function stateFrom(reactions: readonly WorldReaction[], placeTags: readonly string[], current: number): number {
    for (const r of reactions) {
      const s = byReaction.get(r.id);
      if (!s || s === current) continue;
      if ((states[s - 1].blockedBy ?? []).some((tag) => placeTags.includes(tag))) continue;
      return s;
    }
    return 0;
  }

  // ---------- форма попадания ----------
  function shapeOf(geometry: string) {
    return ep.shapes[geometry] ?? ep.shapes.default;
  }
  /** Проверка «точка в форме» и её габарит (для перебора клеток и объектов). */
  function inShape(shape: ShapeDef, at: Vec2, dir: Vec2) {
    const len = Math.hypot(dir[0], dir[1]);
    const [ux, uz] = len > 1e-6 ? [dir[0] / len, dir[1] / len] : [0, 1];
    if (shape.length !== undefined) {
      const hl = shape.length / 2;
      const hw = (shape.width ?? 1) / 2;
      return {
        extent: Math.hypot(hl, hw),
        has: (x: number, z: number, margin = 0) => {
          const dx = x - at[0];
          const dz = z - at[1];
          return Math.abs(dx * ux + dz * uz) <= hl + margin && Math.abs(-dx * uz + dz * ux) <= hw + margin;
        },
      };
    }
    const r = shape.radius ?? 1;
    return { extent: r, has: (x: number, z: number, margin = 0) => Math.hypot(x - at[0], z - at[1]) <= r + margin };
  }

  // ---------- объект под действием ----------
  /**
   * Заклинание или удар по объекту: до двух проходов. Первый — реакции с метками объекта (+ реакции
   * внутри заклинания); если объект получил состояние, второй — с новыми метками: FROST + WATER
   * замораживают заросли (хрупкие), а SHATTER в том же заклинании их раскалывает.
   */
  function hitProp(
    i: number,
    tags: readonly string[],
    reactionsWith: (tags: string[]) => WorldReaction[],
    own: readonly WorldReaction[],
    damage: number,
    now: number,
    seen: Map<string, WorldReaction>,
    changes: Map<string, number>,
  ) {
    for (let pass = 0; pass < 2; pass++) {
      if (!kindNow(i)) return;
      if (ends(propState[i], tags)) setProp(i, 0, now);
      const ptags = propTagsOf(i);
      const cross = reactionsWith(ptags);
      for (const r of cross) seen.set(r.id, r);
      const s = stateFrom(pass === 0 ? [...cross, ...own] : cross, ptags, propState[i]);
      if (!s) break;
      const name = kindNow(i)!.name;
      setProp(i, s, now, states[s - 1].spread?.steps ?? 0);
      const key = `${name}\u0000${states[s - 1].name}`;
      changes.set(key, (changes.get(key) ?? 0) + 1);
    }
    if (damage > 0 && kindNow(i) && propHp[i] < Infinity) {
      propHp[i] -= damage;
      if (propHp[i] <= 0) {
        const name = kindNow(i)!.name;
        setProp(i, stateNo.get(ep.broken) ?? 0, now);
        const key = `${name}\u0000${states[propState[i] - 1]?.name ?? ''}`;
        changes.set(key, (changes.get(key) ?? 0) + 1);
      }
    }
  }

  function report(at: Vec2, seen: Map<string, WorldReaction>, changes: Map<string, number>, centerTags: string[], centerName: string, object: boolean): ImpactReport {
    return {
      surface: centerName,
      tags: centerTags,
      object,
      reactions: [...seen.values()],
      changes: [...changes].map(([key, count]) => {
        const [what, state] = key.split('\u0000');
        return { what, state, count };
      }),
    };
  }

  /** Во что попали в центре: «твёрдый» объект рядом или земля. */
  function centerOf(at: Vec2) {
    const pr = solidAt(index, kinds, at[0], at[1], 0.6, reach, (p) => kindNow(propNo.get(p)!));
    if (pr) {
      const i = propNo.get(pr)!;
      return { name: kindNow(i)!.name, tags: propTagsOf(i), object: true };
    }
    const c = cellOf(at[0], at[1]);
    const surface = area.surfaces[c < 0 ? 0 : cellSurface[c]];
    return { name: surface.name, tags: c < 0 ? [...surface.tags] : cellTags(c), object: false };
  }

  function cast(spell: SpellImpact, at: Vec2, dir: Vec2, now: number): ImpactReport {
    tick(now);
    const shape = inShape(shapeOf(spell.geometry), at, dir);
    const seen = new Map<string, WorldReaction>();
    const changes = new Map<string, number>();
    const center = centerOf(at);
    const react1 = (tags: string[]) => react(spell.tags, tags);

    // Земля: каждая клетка формы.
    const r = shape.extent;
    const x0 = Math.max(0, Math.floor((at[0] - r) / cell));
    const x1 = Math.min(n - 1, Math.floor((at[0] + r) / cell));
    const z0 = Math.max(0, Math.floor((at[1] - r) / cell));
    const z1 = Math.min(n - 1, Math.floor((at[1] + r) / cell));
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        if (!shape.has((ix + 0.5) * cell, (iz + 0.5) * cell)) continue;
        const i = ix + iz * n;
        if (ends(cellState[i], spell.tags)) setCell(i, 0, now, 0);
        const tags = cellTags(i);
        const cross = react1(tags);
        for (const x of cross) seen.set(x.id, x);
        const before = cellState[i];
        const s = stateFrom([...cross, ...spell.reactions], tags, cellState[i]);
        if (!s) continue;
        setCell(i, s, now, states[s - 1].spread?.steps ?? 0);
        // Своё вещество заклинания (а не реакция с местом) живёт, пока держится энергия.
        if (spell.lasts !== undefined && s !== stateFrom(cross, tags, before)) cellUntil[i] = now + spell.lasts;
        const key = `${area.surfaces[cellSurface[i]].name}\u0000${states[s - 1].name}`;
        changes.set(key, (changes.get(key) ?? 0) + 1);
      }
    }

    // Объекты: центр внутри формы (с запасом на толщину ствола).
    for (const pr of index.near(at[0], at[1], r + reach)) {
      const i = propNo.get(pr)!;
      const k = kindNow(i);
      if (!k || !shape.has(pr.x, pr.z, k.radius * pr.scale)) continue;
      hitProp(i, spell.tags, react1, spell.reactions, spell.power, now, seen, changes);
    }
    return report(at, seen, changes, center.tags, center.name, center.object);
  }

  function strike(at: Vec2, dir: Vec2, reachM: number, arcDeg: number, hit: (tags: string[]) => StrikeLike, now: number): ImpactReport {
    tick(now);
    const seen = new Map<string, WorldReaction>();
    const changes = new Map<string, number>();
    const len = Math.hypot(dir[0], dir[1]) || 1;
    const half = ((arcDeg / 2) * Math.PI) / 180;
    let first: { name: string; tags: string[] } | null = null;
    for (const pr of index.near(at[0], at[1], reachM + reach)) {
      const i = propNo.get(pr)!;
      const k = kindNow(i);
      if (!k || k.radius <= 0) continue;
      const dx = pr.x - at[0];
      const dz = pr.z - at[1];
      const d = Math.hypot(dx, dz);
      if (d - k.radius * pr.scale > reachM) continue;
      // Ствол толще, чем угол удара: проверяем ближайший край, а не центр.
      const slack = Math.atan2(k.radius * pr.scale, Math.max(d, 0.01));
      if (d > 0.3 && Math.acos(Math.max(-1, Math.min(1, (dx * dir[0] + dz * dir[1]) / (d * len)))) > half + slack) continue;
      const tags = propTagsOf(i);
      first ??= { name: k.name, tags };
      const res = hit(tags);
      hitProp(i, res.tags, (t) => hit(t).reactions, [], res.damage, now, seen, changes);
    }
    return report(at, seen, changes, first?.tags ?? [], first?.name ?? '', !!first);
  }

  // ---------- время ----------
  const work: number[] = [];
  const DIRS = [1, -1, n, -n];

  function stepAt(T: number): boolean {
    let changed = false;
    work.length = 0;
    for (const i of active) work.push(i);
    for (const i of work) {
      const s = cellState[i];
      if (!s) continue;
      const def = states[s - 1];
      if (cellUntil[i] <= T) {
        const then = def.then ? stateNo.get(def.then)! : 0;
        setCell(i, then, T, 0);
        changed = true;
        continue;
      }
      const sp = def.spread;
      if (!sp || cellLeft[i] === 0 || T < cellNext[i]) continue;
      cellNext[i] += sp.every;
      const ix = i % n;
      for (const d of DIRS) {
        const j = i + d;
        if (j < 0 || j >= n * n || (d === 1 && ix === n - 1) || (d === -1 && ix === 0)) continue;
        if (cellState[j] || !cellHasAny(j, sp.into)) continue;
        if ((def.blockedBy ?? []).length && cellHasAny(j, def.blockedBy!)) continue;
        if (hash(j, step, ep.seed) >= sp.chance) continue;
        setCell(j, s, T, cellLeft[i] - 1);
        changed = true;
      }
      // Огонь с земли перекидывается на деревья и заросли в клетке.
      if (cellLeft[i] < 1) continue;
      const cx = (ix + 0.5) * cell;
      const cz = (Math.floor(i / n) + 0.5) * cell;
      for (const pr of index.near(cx, cz, cell)) {
        const p = propNo.get(pr)!;
        if (propState[p] || Math.abs(pr.x - cx) > cell / 2 || Math.abs(pr.z - cz) > cell / 2) continue;
        const k = kindNow(p);
        if (!k || !sp.into.some((tag) => k.tags.includes(tag))) continue;
        setProp(p, s, T, cellLeft[i] - 1);
        changed = true;
      }
    }
    work.length = 0;
    for (const i of activeProps) work.push(i);
    for (const i of work) {
      if (propUntil[i] > T) continue;
      const def = states[propState[i] - 1];
      setProp(i, def.then ? stateNo.get(def.then)! : 0, T);
      changed = true;
    }
    return changed;
  }

  function tick(now: number): boolean {
    // Долгий перерыв (вкладка была скрыта) — догоняем не больше минуты, чтобы не подвиснуть.
    if (now - lastTick > 60) lastTick = now - 60;
    let changed = false;
    while (lastTick + ep.tick <= now) {
      lastTick += ep.tick;
      step++;
      if (active.size || activeProps.size) changed = stepAt(lastTick) || changed;
    }
    return changed;
  }

  return {
    params: ep,
    n,
    cellState,
    active,
    get version() {
      return version;
    },
    get propVersion() {
      return propVersion;
    },
    get passVersion() {
      return passVersion;
    },
    cast,
    strike,
    tick,
    tagsAt(x, z) {
      const c = cellOf(x, z);
      return c < 0 ? [] : cellTags(c);
    },
    stateAt(x, z) {
      const c = cellOf(x, z);
      return c < 0 || !cellState[c] ? null : states[cellState[c] - 1];
    },
    holdsAt(x, z) {
      const c = cellOf(x, z);
      return c >= 0 && cellState[c] > 0 && holds[cellState[c] - 1];
    },
    hasTag(x, z, tag) {
      const c = cellOf(x, z);
      return c >= 0 && cellHasAny(c, [tag]);
    },
    kindOf(pr) {
      const i = propNo.get(pr);
      return i === undefined ? undefined : kindNow(i);
    },
    propState(pr) {
      const i = propNo.get(pr);
      return i === undefined || !propState[i] ? null : states[propState[i] - 1];
    },
    propTags(pr) {
      const i = propNo.get(pr);
      return i === undefined ? [] : propTagsOf(i);
    },
    activeProps,
    props,
    reset() {
      for (const i of [...active]) setCell(i, 0, lastTick, 0);
      for (const i of [...activeProps]) setProp(i, 0, lastTick);
    },
  };
}

// ---------- снимки для проверки пешком ----------

/** Что держит героя, где можно лезть и какие объекты изменились — копия на момент вызова (мир дальше живёт сам). */
export interface FrozenOverlay {
  holdsAt(x: number, z: number): boolean;
  /** Метка от состояния места (лоза, груда камней); метки поверхности walker смотрит сам. */
  hasTag(x: number, z: number, tag: string): boolean;
  kindOf(pr: Prop): PropKind | null | undefined;
}

export function snapshotOverlay(m: WorldMagic): FrozenOverlay {
  const cell = m.params.cell;
  const n = m.n;
  const states = m.params.states;
  /** Номер состояния клетки на момент снимка (0 — нет). */
  const state = new Uint8Array(n * n);
  for (const i of m.active) state[i] = m.cellState[i];
  const at = (x: number, z: number) => {
    const ix = Math.floor(x / cell);
    const iz = Math.floor(z / cell);
    return ix >= 0 && iz >= 0 && ix < n && iz < n ? state[ix + iz * n] : 0;
  };
  const kinds = new Map<Prop, PropKind | null>();
  for (const i of m.activeProps) kinds.set(m.props[i], m.kindOf(m.props[i]) ?? null);
  return {
    holdsAt(x, z) {
      const s = at(x, z);
      return s > 0 && !!states[s - 1].holds;
    },
    hasTag(x, z, tag) {
      const s = at(x, z);
      return s > 0 && !!states[s - 1].add?.includes(tag);
    },
    kindOf: (pr) => (kinds.has(pr) ? kinds.get(pr) : undefined),
  };
}

/** Несколько снимков вместе: держит, если держит хоть один; вид — из первого, где объект изменён. */
export function mergeOverlays(list: FrozenOverlay[]): FrozenOverlay {
  return {
    holdsAt: (x, z) => list.some((o) => o.holdsAt(x, z)),
    hasTag: (x, z, tag) => list.some((o) => o.hasTag(x, z, tag)),
    kindOf(pr) {
      for (const o of list) {
        const k = o.kindOf(pr);
        if (k !== undefined) return k;
      }
      return undefined;
    },
  };
}
