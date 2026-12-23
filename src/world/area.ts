// Схема области: типы, геометрия и проверка data/area.json.
// Без зависимостей и без Node API — работает и в браузере, и в инструментах.
// Координаты в метрах: x — на восток, z — на юг, (0,0) — северо-западный угол карты.

export type Vec2 = [number, number];
/** mountains — горы: гребни (ridged-шум), острые хребты и долины между ними; остальное — как раньше. */
export type Relief = 'flat' | 'gentle' | 'hills' | 'mountains' | 'plateau' | 'water' | 'keep';

export interface Surface {
  id: string;
  name: string;
  tags: string[];
  color: string;
}

export interface Zone {
  id: string;
  name: string;
  surface: string;
  relief: Relief;
  /** [мин, макс] высота в метрах; для relief "keep" не нужна. */
  height?: [number, number];
  polygon?: Vec2[];
  circle?: { center: Vec2; radius: number };
  /** Где подписать зону на карте-превью, если центр занят точками. */
  labelAt?: Vec2;
  /** Своя ширина перехода от края внутрь, м (иначе terrain.json → blend по relief): маленькой зоне — короткий. */
  blend?: number;
  /** Россыпь (деревья, камни) сюда не ставится: улицы, площади, участки города (как props.json → clear.zones). */
  clear?: boolean;
}

export interface River {
  id: string;
  name: string;
  width: number;
  depth: number;
  points: Vec2[];
  shallows?: Vec2[];
  /** Уровень воды в этом русле; по умолчанию — waterLevel области (ручей на плато выше долины). */
  waterLevel?: number;
}

export interface Cliff {
  id: string;
  name: string;
  height: number;
  points: Vec2[];
}

export interface Road {
  id: string;
  name: string;
  width: number;
  points: Vec2[];
  /** Чем покрыта (id из surfaces); по умолчанию — утоптанная земля earth. Улицы города — мостовая. */
  surface?: string;
  /**
   * Мост: там, где дорога пересекает реку, русло под полотном не прорезается — получается насыпь-настил
   * на высоте дороги, а вода обтекает её с двух сторон. Сверху ставится модель моста (placed).
   */
  bridge?: boolean;
}

export interface Solution {
  text: string;
  /** Заклинание (блоки src/spell/), если решение магическое. npm run walk кастует его в точку головоломки. */
  chain?: string;
  /** Оружие из data/weapons.json, если решение — бить (прорубить заросли). npm run walk считает удары. */
  weapon?: string;
}

/**
 * Проход, который закрывает головоломка: откуда герой подходит (from) и куда должен открыться путь (to).
 * npm run walk проверяет решения по-настоящему: кастует цепочку, ждёт, пока мир изменится, и ищет путь from → to.
 */
export interface Passage {
  from: Vec2;
  to: Vec2;
}

export type PointKind = 'start' | 'npc' | 'enemy' | 'puzzle' | 'landmark';

export interface AreaPoint {
  id: string;
  kind: PointKind;
  name: string;
  pos: Vec2;
  note?: string;
  quest?: string;
  solutions?: Solution[];
  passage?: Passage;
  /** Точка нарочно стоит на обрыве или в воде — тесты не требуют, чтобы туда можно было дойти пешком. */
  on?: 'cliff' | 'water';
  /** Объект из data/props.json на месте точки (мост, дверь, печать…). */
  model?: string;
  /** Поворот объекта в градусах против часовой стрелки; 0 — лицом на юг. */
  rot?: number;
  /** Своя высота основания объекта (м), если не по земле/воде — например, низ водопада. */
  y?: number;
}

/**
 * Объект, поставленный руками: дом, шатёр, костёр (pos) — или ряд одинаковых объектов вдоль ломаной
 * (along + spacing): изгородь, частокол. В ряду объекты повёрнуты вдоль линии.
 */
export interface Placed {
  kind: string;
  pos?: Vec2;
  rot?: number;
  along?: Vec2[];
  /** Шаг ряда вдоль линии, м. */
  spacing?: number;
}

export interface Quest {
  id: string;
  name: string;
  steps: string[];
  note?: string;
}

export interface Area {
  id: string;
  name: string;
  size: number;
  waterLevel: number;
  /** id точки, где в веб-песочнице стоит полигон с манекенами. */
  arena?: string;
  surfaces: Surface[];
  base: { surface: string; relief: Relief; height: [number, number] };
  border: { width: number; surface: string; height: [number, number] };
  zones: Zone[];
  rivers: River[];
  cliffs: Cliff[];
  roads: Road[];
  points: AreaPoint[];
  quests: Quest[];
  /** Объекты, расставленные руками; виды — в data/props.json. */
  placed?: Placed[];
}

const RELIEFS: ReadonlySet<string> = new Set(['flat', 'gentle', 'hills', 'mountains', 'plateau', 'water', 'keep']);
const POINT_KINDS: ReadonlySet<string> = new Set(['start', 'npc', 'enemy', 'puzzle', 'landmark']);
/** Сколько решений должно быть у головоломки (docs/ideas.md: «3+ решения у каждой»). */
export const MIN_PUZZLE_SOLUTIONS = 3;

// ---------- геометрия ----------

/**
 * Рёбра многоугольника по горизонтальным полосам: луч из точки пересекают только рёбра её полосы.
 * Для рваных контуров (лес, озеро — сотни вершин) это в десятки раз быстрее, ответ тот же.
 */
interface PolygonBands {
  z0: number;
  h: number;
  bands: number[][];
}
const bandCache = new WeakMap<Vec2[], PolygonBands>();

function polygonBands(poly: Vec2[]): PolygonBands {
  let b = bandCache.get(poly);
  if (b) return b;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const [, z] of poly) {
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const count = Math.max(1, Math.min(256, poly.length));
  const h = Math.max((z1 - z0) / count, 1e-6);
  const bands: number[][] = Array.from({ length: count }, () => []);
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const lo = Math.min(poly[i][1], poly[j][1]);
    const hi = Math.max(poly[i][1], poly[j][1]);
    const a = Math.max(0, Math.floor((lo - z0) / h));
    const c = Math.min(count - 1, Math.floor((hi - z0) / h));
    for (let k = a; k <= c; k++) bands[k].push(i);
  }
  b = { z0, h, bands };
  bandCache.set(poly, b);
  return b;
}

/** Точка внутри многоугольника (правило чётности пересечений). */
export function pointInPolygon([x, z]: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  if (poly.length > 16) {
    const { z0, h, bands } = polygonBands(poly);
    const k = Math.floor((z - z0) / h);
    if (k < 0 || k >= bands.length) return false;
    const band = bands[k];
    for (let e = 0; e < band.length; e++) {
      const i = band[e];
      const a = poly[i];
      const b = poly[i === 0 ? poly.length - 1 : i - 1];
      const xi = a[0], zi = a[1], xj = b[0], zj = b[1];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function inZone(p: Vec2, zone: Zone): boolean {
  if (zone.polygon) return pointInPolygon(p, zone.polygon);
  if (zone.circle) return Math.hypot(p[0] - zone.circle.center[0], p[1] - zone.circle.center[1]) <= zone.circle.radius;
  return false;
}

/** Верхняя зона в точке (зоны перекрывают друг друга по порядку) или null — тогда действует base. */
export function zoneAt(area: Area, p: Vec2): Zone | null {
  for (let i = area.zones.length - 1; i >= 0; i--) if (inZone(p, area.zones[i])) return area.zones[i];
  return null;
}

/** Точка в полосе гор по краю карты. */
export function inBorder(area: Area, [x, z]: Vec2): boolean {
  const w = area.border.width;
  return x < w || z < w || x > area.size - w || z > area.size - w;
}

/** Длина ломаной в метрах — для оценки времени пути. */
export function pathLength(points: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return len;
}

// ---------- проверка данных ----------

/**
 * Проверяет схему области и возвращает список понятных проблем (пустой — всё хорошо).
 * knownTags — метки из data/tags.json: поверхность с неизвестной меткой не будет реагировать на магию.
 */
export function validateArea(area: Area, knownTags: Iterable<string>): string[] {
  const problems: string[] = [];
  const tags = new Set(knownTags);
  const size = area.size;
  const inMap = (p: Vec2) => p[0] >= 0 && p[1] >= 0 && p[0] <= size && p[1] <= size;
  const checkPoints = (where: string, pts: Vec2[]) => {
    for (const p of pts) if (!inMap(p)) problems.push(`${where}: точка [${p}] за пределами карты 0..${size}`);
  };
  const unique = (what: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`${what}: id «${id}» повторяется`);
      seen.add(id);
    }
  };

  if (!(size > 0)) problems.push('size должен быть больше нуля');

  // Поверхности и их метки.
  unique('Поверхности', area.surfaces.map((s) => s.id));
  const surfaceIds = new Set(area.surfaces.map((s) => s.id));
  for (const s of area.surfaces) {
    for (const t of s.tags) if (!tags.has(t)) problems.push(`Поверхность «${s.id}»: метки «${t}» нет в data/tags.json`);
  }
  const needSurface = (where: string, id: string) => {
    if (!surfaceIds.has(id)) problems.push(`${where}: нет поверхности «${id}» в surfaces`);
  };
  needSurface('base', area.base.surface);
  needSurface('border', area.border.surface);

  // Зоны.
  unique('Зоны', area.zones.map((z) => z.id));
  for (const z of area.zones) {
    const where = `Зона «${z.id}»`;
    needSurface(where, z.surface);
    if (!RELIEFS.has(z.relief)) problems.push(`${where}: неизвестный relief «${z.relief}»`);
    if (z.relief !== 'keep' && (!z.height || z.height[0] > z.height[1])) problems.push(`${where}: нужна height [мин, макс]`);
    if (!!z.polygon === !!z.circle) problems.push(`${where}: нужен ровно один из polygon или circle`);
    if (z.blend !== undefined && !(z.blend > 0)) problems.push(`${where}: blend — ширина перехода в метрах, больше 0`);
    if (z.polygon) {
      if (z.polygon.length < 3) problems.push(`${where}: в polygon меньше 3 точек`);
      checkPoints(where, z.polygon);
    }
    if (z.circle) {
      if (!(z.circle.radius > 0)) problems.push(`${where}: radius должен быть больше нуля`);
      checkPoints(where, [z.circle.center]);
    }
    if (z.labelAt) checkPoints(`${where}, labelAt`, [z.labelAt]);
  }

  // Линии: реки, обрывы, тропы.
  for (const r of area.rivers) {
    if (r.points.length < 2) problems.push(`Река «${r.id}»: меньше 2 точек`);
    if (!(r.width > 0 && r.depth > 0)) problems.push(`Река «${r.id}»: width и depth должны быть больше нуля`);
    checkPoints(`Река «${r.id}»`, [...r.points, ...(r.shallows ?? [])]);
  }
  for (const c of area.cliffs) {
    if (c.points.length < 2) problems.push(`Обрыв «${c.id}»: меньше 2 точек`);
    checkPoints(`Обрыв «${c.id}»`, c.points);
  }
  unique('Тропы', area.roads.map((r) => r.id));
  for (const r of area.roads) {
    if (r.points.length < 2) problems.push(`Тропа «${r.id}»: меньше 2 точек`);
    if (!(r.width > 0)) problems.push(`Тропа «${r.id}»: width должна быть больше нуля`);
    if (r.surface !== undefined) needSurface(`Тропа «${r.id}»`, r.surface);
    checkPoints(`Тропа «${r.id}»`, r.points);
  }

  // Точки: внутри играбельной части, у головоломок 3+ решения.
  unique('Точки', area.points.map((p) => p.id));
  const questIds = new Set(area.quests.map((q) => q.id));
  for (const p of area.points) {
    const where = `Точка «${p.id}»`;
    if (!POINT_KINDS.has(p.kind)) problems.push(`${where}: неизвестный kind «${p.kind}»`);
    if (!inMap(p.pos)) problems.push(`${where}: за пределами карты`);
    else if (inBorder(area, p.pos)) problems.push(`${where}: стоит в горах по краю, игрок туда не дойдёт`);
    if (p.quest && !questIds.has(p.quest)) problems.push(`${where}: нет квеста «${p.quest}»`);
    if (p.on !== undefined && p.on !== 'cliff' && p.on !== 'water') problems.push(`${where}: on может быть только "cliff" или "water"`);
    if (p.kind === 'puzzle' && (p.solutions?.length ?? 0) < MIN_PUZZLE_SOLUTIONS) {
      problems.push(`${where}: у головоломки меньше ${MIN_PUZZLE_SOLUTIONS} решений`);
    }
    if (p.passage) {
      if (p.kind !== 'puzzle') problems.push(`${where}: passage бывает только у головоломки`);
      if (!Array.isArray(p.passage.from) || !Array.isArray(p.passage.to)) problems.push(`${where}: passage — { from: [x, z], to: [x, z] }`);
      else checkPoints(`${where}, passage`, [p.passage.from, p.passage.to]);
    }
  }
  if (area.points.filter((p) => p.kind === 'start').length !== 1) problems.push('Нужна ровно одна точка kind "start"');
  if (area.arena && !area.points.some((p) => p.id === area.arena)) problems.push(`arena: нет точки «${area.arena}»`);

  // Квесты ссылаются на существующие точки.
  unique('Квесты', area.quests.map((q) => q.id));
  const pointIds = new Set(area.points.map((p) => p.id));
  for (const q of area.quests) {
    for (const s of q.steps) if (!pointIds.has(s)) problems.push(`Квест «${q.id}»: нет точки «${s}»`);
  }

  return problems;
}
