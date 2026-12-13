// Поселения (город, деревни) — данные data/settlements.json. Без зависимостей и без Node API.
//
// Поселение описано в своих, локальных координатах от точки at: перенесли at — переехал весь город
// со стенами, улицами, домами, участками и жителями (идея из docs/art/building-kit.md, раздел 5).
// expandSettlements превращает поселения в обычные части области — зоны, тропы, placed и точки, —
// поэтому генератор рельефа, россыпь, ходьба, песочница и выгрузка в Unity работают с городом так же,
// как со всем остальным. План города и зачем он такой — docs/world/city-plan.md.
//
// Что есть у поселения:
//   zones   — кварталы, площади, холм замка (как зоны area.json, но в локальных координатах);
//   roads   — улицы (surface: мостовая), мосты (bridge);
//   walls   — стены: отрезки стены (runs) рядами объектов, башни на каждом углу, ворота с башнями по бокам;
//   lots    — участки: "built" — на участке стоит готовый дом (building — вид из props.json),
//             "reserved" — место под будущую постройку (замок, лечебница, гильдия…): колышки по углам
//             и табличка у входа; размер и назначение — для геймдизайнера и для Unity;
//   placed  — мелочь, поставленная руками (фонари, скамейки, лавки рынка, колодцы);
//   points  — жители (NPC) и ориентиры города — как точки area.json.

import type { AreaPoint, Area, Placed, Road, Vec2, Zone } from './area.ts';

/** Назначение участка: что там будет стоять и какого он обычно размера. */
export interface LotUse {
  id: string;
  name: string;
  /** Группа для легенды и отчёта: власть, вера, ремесло, торговля, жильё… */
  group: string;
  /** Обычный размер участка [ширина по фасаду, глубина], м — подсказка для новых участков. */
  size: [number, number];
  note?: string;
}

export interface Lot {
  id: string;
  use: string;
  name?: string;
  /** Середина участка (локальные координаты поселения). */
  center: Vec2;
  /** [ширина вдоль фасада, глубина], м. */
  size: [number, number];
  /** Поворот, градусы против часовой; 0 — фасад (вход) смотрит на юг (+z). */
  rot?: number;
  status: 'built' | 'reserved';
  /** Вид из props.json, который стоит на построенном участке. */
  building?: string;
  /** Квартал (id зоны поселения) — для легенды. */
  district?: string;
  note?: string;
}

export interface Gate {
  id: string;
  name: string;
  pos: Vec2;
  /** Поворот, градусы против часовой; 0 — стена идёт вдоль x, проезд — на юг и север. */
  rot?: number;
  /** Ширина проезда между башнями, м. */
  width: number;
}

export interface Wall {
  id: string;
  name: string;
  /** Вид отрезка стены (props.json): ставится рядом вдоль каждого run. */
  kind: string;
  /** Шаг ряда, м: меньше двух радиусов вида, чтобы между отрезками не было щелей. */
  spacing: number;
  /** Вид башни: на каждом углу стены и по бокам ворот. */
  tower: string;
  /** Вид надвратной арки над проездом (не твёрдая — под ней ходят). */
  gateKind: string;
  /** Отрезки стены (ломаные). Ворота — разрывы между отрезками. */
  runs: Vec2[][];
  gates: Gate[];
}

export interface Settlement {
  id: string;
  name: string;
  /** Мировая точка, от которой отсчитываются локальные координаты поселения. */
  at: Vec2;
  /** Поворот всего плана, градусы против часовой. */
  rot?: number;
  note?: string;
  zones?: Zone[];
  roads?: Road[];
  walls?: Wall[];
  lots?: Lot[];
  placed?: Placed[];
  points?: AreaPoint[];
}

export interface SettlementsData {
  /** Каталог назначений участков. */
  uses: LotUse[];
  /** Чем отмечать свободный участок: колышек на углах, табличка у входа (виды props.json). */
  marker: { stake: string; sign: string };
  /** Поверхность участка (земля под будущую постройку), id из area.surfaces. */
  lotSurface: string;
  settlements: Settlement[];
}

/** Участок в мировых координатах — для выгрузки в Unity, карт и отчёта. */
export interface WorldLot {
  settlement: string;
  id: string;
  use: string;
  useName: string;
  group: string;
  name: string;
  status: 'built' | 'reserved';
  building?: string;
  district?: string;
  center: Vec2;
  size: [number, number];
  /** Поворот, градусы против часовой (вместе с поворотом поселения). */
  rot: number;
  /** Углы участка по часовой, начиная с левого переднего (если смотреть на фасад). */
  corners: Vec2[];
  note?: string;
}

const DEG = Math.PI / 180;

/** Перевод из локальных координат поселения в мировые (поворот как у объектов: против часовой сверху). */
export function settlementTransform(s: Settlement): (p: Vec2) => Vec2 {
  const a = (s.rot ?? 0) * DEG;
  const c = Math.cos(a);
  const n = Math.sin(a);
  const [ox, oz] = s.at;
  // Ось x поворачивается в (cos, −sin), ось z — в (sin, cos): так же поворачивает three.js и Unity (вокруг y).
  return ([x, z]) => [round3(ox + x * c + z * n), round3(oz - x * n + z * c)];
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Углы прямоугольника участка (локально): левый передний, правый передний, правый задний, левый задний. */
export function lotCorners(lot: Lot): Vec2[] {
  const [w, d] = lot.size;
  const a = (lot.rot ?? 0) * DEG;
  const c = Math.cos(a);
  const n = Math.sin(a);
  const local: Vec2[] = [
    [-w / 2, d / 2],
    [w / 2, d / 2],
    [w / 2, -d / 2],
    [-w / 2, -d / 2],
  ];
  return local.map(([x, z]) => [lot.center[0] + x * c + z * n, lot.center[1] - x * n + z * c]);
}

/** Середина переднего края участка (там вход и табличка). */
function lotFront(lot: Lot): Vec2 {
  const a = (lot.rot ?? 0) * DEG;
  const d = lot.size[1] / 2;
  return [lot.center[0] + d * Math.sin(a), lot.center[1] + d * Math.cos(a)];
}

/** Проверка data/settlements.json. kinds — виды из props.json, surfaces — id поверхностей. Пустой список — всё хорошо. */
export function validateSettlements(data: SettlementsData, kinds: Iterable<string>, surfaces: Iterable<string>): string[] {
  const problems: string[] = [];
  const kindSet = new Set(kinds);
  const surfaceSet = new Set(surfaces);
  const uses = new Map((data.uses ?? []).map((u) => [u.id, u]));
  const needKind = (where: string, k: string | undefined) => {
    if (!k || !kindSet.has(k)) problems.push(`${where}: нет вида «${k}» в props.json`);
  };
  if (uses.size !== (data.uses ?? []).length) problems.push('uses: id назначений повторяются');
  for (const u of data.uses ?? []) {
    if (!(u.size?.[0] > 0 && u.size?.[1] > 0)) problems.push(`Назначение «${u.id}»: size — [ширина, глубина] больше нуля`);
  }
  needKind('marker.stake', data.marker?.stake);
  needKind('marker.sign', data.marker?.sign);
  if (!surfaceSet.has(data.lotSurface)) problems.push(`lotSurface: нет поверхности «${data.lotSurface}»`);

  const ids = new Set<string>();
  for (const s of data.settlements ?? []) {
    const where = `Поселение «${s.id}»`;
    if (ids.has(s.id)) problems.push(`${where}: id повторяется`);
    ids.add(s.id);
    if (!Array.isArray(s.at) || s.at.length !== 2) problems.push(`${where}: at — [x, z]`);

    for (const w of s.walls ?? []) {
      const ww = `${where}, стена «${w.id}»`;
      needKind(ww, w.kind);
      needKind(`${ww}, башня`, w.tower);
      needKind(`${ww}, арка ворот`, w.gateKind);
      if (!(w.spacing > 0)) problems.push(`${ww}: spacing больше нуля`);
      for (const run of w.runs ?? []) if (!(run.length >= 2)) problems.push(`${ww}: в отрезке стены нужно хотя бы две точки`);
      for (const g of w.gates ?? []) if (!(g.width > 0)) problems.push(`${ww}, ворота «${g.id}»: width больше нуля`);
    }

    const lotIds = new Set<string>();
    const lots = s.lots ?? [];
    for (const lot of lots) {
      const lw = `${where}, участок «${lot.id}»`;
      if (lotIds.has(lot.id)) problems.push(`${lw}: id повторяется`);
      lotIds.add(lot.id);
      if (!uses.has(lot.use)) problems.push(`${lw}: нет назначения «${lot.use}» в uses`);
      if (!(lot.size?.[0] > 0 && lot.size?.[1] > 0)) problems.push(`${lw}: size — [ширина, глубина] больше нуля`);
      if (lot.status !== 'built' && lot.status !== 'reserved') problems.push(`${lw}: status — "built" или "reserved"`);
      if (lot.status === 'built') needKind(lw, lot.building);
      if (lot.district && !(s.zones ?? []).some((z) => z.id === lot.district)) problems.push(`${lw}: нет квартала «${lot.district}»`);
    }
    // Участки не налезают друг на друга (проверка по описанным окружностям — грубо, но без ложных «всё хорошо»
    // для соседей через улицу: сравниваем по прямоугольникам через разделяющие оси).
    for (let i = 0; i < lots.length; i++) {
      for (let j = i + 1; j < lots.length; j++) {
        if (rectsOverlap(lotCorners(lots[i]), lotCorners(lots[j]))) problems.push(`${where}: участки «${lots[i].id}» и «${lots[j].id}» налезают друг на друга`);
      }
    }
  }
  return problems;
}

/** Пересекаются ли два выпуклых четырёхугольника (теорема о разделяющей оси), с допуском 0,05 м. */
function rectsOverlap(a: Vec2[], b: Vec2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[(i + 1) % poly.length];
      const nx = z2 - z1;
      const nz = x1 - x2;
      const proj = (pts: Vec2[]) => pts.map(([x, z]) => x * nx + z * nz);
      const pa = proj(a);
      const pb = proj(b);
      const len = Math.hypot(nx, nz) || 1;
      if (Math.max(...pa) - 0.05 * len <= Math.min(...pb) || Math.max(...pb) - 0.05 * len <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** Участки всех поселений в мировых координатах. */
export function settlementLots(data: SettlementsData): WorldLot[] {
  const uses = new Map(data.uses.map((u) => [u.id, u]));
  const out: WorldLot[] = [];
  for (const s of data.settlements) {
    const tf = settlementTransform(s);
    for (const lot of s.lots ?? []) {
      const use = uses.get(lot.use);
      out.push({
        settlement: s.id,
        id: lot.id,
        use: lot.use,
        useName: use?.name ?? lot.use,
        group: use?.group ?? '',
        name: lot.name ?? use?.name ?? lot.id,
        status: lot.status,
        ...(lot.building ? { building: lot.building } : {}),
        ...(lot.district ? { district: lot.district } : {}),
        center: tf(lot.center),
        size: lot.size,
        rot: (lot.rot ?? 0) + (s.rot ?? 0),
        corners: lotCorners(lot).map(tf),
        ...(lot.note ? { note: lot.note } : {}),
      });
    }
  }
  return out;
}

/**
 * Область вместе с поселениями: зоны, тропы, placed и точки поселений переведены в мировые координаты
 * и добавлены в конец списков (зоны поселения ложатся поверх природных). Исходная область не меняется.
 */
export function expandSettlements(area: Area, data: SettlementsData | null | undefined): Area {
  if (!data?.settlements?.length) return area;
  const out: Area = {
    ...area,
    zones: [...area.zones],
    roads: [...area.roads],
    points: [...area.points],
    placed: [...(area.placed ?? [])],
  };
  for (const s of data.settlements) {
    const tf = settlementTransform(s);
    const turn = s.rot ?? 0;
    const turnPos = (p: Vec2) => tf(p);

    for (const z of s.zones ?? []) {
      out.zones.push({
        ...z,
        ...(z.polygon ? { polygon: z.polygon.map(turnPos) } : {}),
        ...(z.circle ? { circle: { center: turnPos(z.circle.center), radius: z.circle.radius } } : {}),
        ...(z.labelAt ? { labelAt: turnPos(z.labelAt) } : {}),
      });
    }
    // Участки — зоны «как есть по высоте» (keep) без россыпи: свободный — голая земля под стройку,
    // построенный — без поверхности поверх квартала (рисуется кварталом), только чистый от деревьев.
    for (const lot of s.lots ?? []) {
      const corners = lotCorners(lot).map(tf);
      if (lot.status === 'reserved') {
        out.zones.push({ id: `lot_${s.id}_${lot.id}`, name: lot.name ?? lot.id, surface: data.lotSurface, relief: 'keep', polygon: corners, clear: true });
      }
    }
    for (const r of s.roads ?? []) out.roads.push({ ...r, points: r.points.map(turnPos) });

    const placed = out.placed!;
    for (const pl of s.placed ?? []) {
      placed.push({
        ...pl,
        ...(pl.pos ? { pos: turnPos(pl.pos), rot: (pl.rot ?? 0) + turn } : {}),
        ...(pl.along ? { along: pl.along.map(turnPos) } : {}),
      });
    }
    for (const w of s.walls ?? []) {
      for (const run of w.runs) placed.push({ kind: w.kind, along: run.map(turnPos), spacing: w.spacing });
      // Башни на каждом углу всех отрезков (общие углы — одна башня).
      const towers: Vec2[] = [];
      for (const run of w.runs) {
        for (const p of run) if (!towers.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1)) towers.push(p);
      }
      for (const p of towers) placed.push({ kind: w.tower, pos: turnPos(p), rot: turn });
      for (const g of w.gates) {
        const a = (g.rot ?? 0) * DEG;
        const off = g.width / 2 + 2.5; // башня шириной ~5 м стоит сразу за краем проезда
        const along: Vec2 = [Math.cos(a), -Math.sin(a)];
        placed.push({ kind: w.gateKind, pos: turnPos(g.pos), rot: (g.rot ?? 0) + turn });
        for (const sgn of [-1, 1]) {
          const at: Vec2 = [g.pos[0] + along[0] * off * sgn, g.pos[1] + along[1] * off * sgn];
          // Конец отрезка стены у ворот уже дал башню — вторую на то же место не ставим.
          if (towers.some((q) => Math.hypot(q[0] - at[0], q[1] - at[1]) < 1.5)) continue;
          towers.push(at);
          placed.push({ kind: w.tower, pos: turnPos(at), rot: (g.rot ?? 0) + turn });
        }
      }
    }
    for (const lot of s.lots ?? []) {
      const rot = (lot.rot ?? 0) + turn;
      if (lot.status === 'built' && lot.building) {
        placed.push({ kind: lot.building, pos: tf(lot.center), rot });
      } else if (lot.status === 'reserved') {
        for (const c of lotCorners(lot)) placed.push({ kind: data.marker.stake, pos: tf(c), rot });
        placed.push({ kind: data.marker.sign, pos: tf(lotFront(lot)), rot });
      }
    }
    for (const p of s.points ?? []) {
      out.points.push({
        ...p,
        pos: turnPos(p.pos),
        ...(p.rot !== undefined ? { rot: p.rot + turn } : {}),
        ...(p.passage ? { passage: { from: turnPos(p.passage.from), to: turnPos(p.passage.to) } } : {}),
      });
    }
  }
  return out;
}
