// Снимки природы вблизи без браузера и видеокарты: рельеф, тропинки-ленты, деревья, камни, кусты и
// мелочь под ногами — модели природы из data/models.json (строятся в памяти, файлы art/models не нужны),
// свет как в игре (tools/render/raster.ts: мягкие ступени, голубая тень, контур). Остальное (дома, заборы)
// — фигурами из props.json, как в npm run shots.
//   npm run shots:nature [-- папка [часть имени…]]   → по умолчанию build/shots/nature-*.png
// Ракурсы — VIEWS ниже: точка на тропе (road + номер сэмпла, по 0,8 м) или явные eye/at в координатах области.
//   npm run shots:day — места day-* утром, днём, вечером и ночью (data/daycycle.json) → build/shots/day/;
//     --hours=7.5,23 у любого ракурса — снять в эти часы, к имени файла добавляется час.
// Работает и на ветке без моделей природы (тогда всё фигурами, тропы — цветом земли): так снимаются «до» и «после».

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateTerrain, heightAt } from '../src/world/terrain.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import type { Prop, PropKind, PropPart } from '../src/world/props.ts';
import { loadArea, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { hash } from '../src/world/noise.ts';
import { createCanvas, createShadowMap, DEFAULT_LIGHT, cross, norm, rgb255, sub, drawPieces } from './render/raster.ts';
import type { Canvas, MeshPiece, V3 } from './render/raster.ts';
import { encodePng } from './png.ts';

const ROOT = join(import.meta.dirname, '..');
const DATA = join(ROOT, 'data');
const readData = (f: string) => (existsSync(join(DATA, f)) ? JSON.parse(readFileSync(join(DATA, f), 'utf8')) : null);

interface View {
  file: string;
  name: string;
  /** Стоять на тропе road в сэмпле at и смотреть на сэмпл at + ahead (вперёд по тропе). */
  road?: string;
  at?: number;
  ahead?: number;
  /** Сдвиг вбок от середины тропы, м (плюс — вправо по ходу), и высота глаз над землёй. */
  side?: number;
  height?: number;
  /** Точка взгляда: высота над землёй, м (без неё 1,2) и сдвиг вбок, как side. */
  lookUp?: number;
  lookSide?: number;
  /** Или явно: глаз и точка взгляда (x, высота над землёй, z). */
  eye?: V3;
  look?: V3;
  fov?: number;
  far?: number;
}

const VIEWS: View[] = [
  { file: 'nature-forest-path.png', name: 'Лесная тропа на нагорье (Верхняя тропа)', road: 'upland_trail', at: 505, ahead: 60, height: 1.7, side: 0.4 },
  { file: 'nature-saddle-wood.png', name: 'Хвойный лес на тропе к седловине', road: 'saddle_trail', at: 95, ahead: 55, height: 1.7, side: -0.3 },
  { file: 'nature-trakt.png', name: 'Южный тракт с колеями через луг и перелесок', road: 'south_trakt', at: 520, ahead: 70, height: 2.2, side: 0.6 },
  { file: 'nature-meadow.png', name: 'Луг у дороги к шахте: дубы, берёзы, кусты', road: 'mine_path', at: 290, ahead: 60, height: 1.8, side: 1.5 },
  { file: 'nature-highland.png', name: 'Нагорье: тропа к седловине', road: 'saddle_trail', at: 400, ahead: 70, height: 2.0 },
  { file: 'nature-crags.png', name: 'Скалы, валуны и ели на южном нагорье', eye: [404, 2.2, 1952], look: [432, 1.5, 1956], fov: 58 },
  { file: 'nature-marsh.png', name: 'Тростник на болоте', eye: [1238, 2, 1572], look: [1264, 0.5, 1594] },
  { file: 'nature-meadow-groves.png', name: 'Луга к северу от тракта сверху: рощицы, кустарники, одинокие дубы', eye: [860, 14, 560], look: [960, 0, 670], fov: 62 },
  { file: 'nature-meadow-ground.png', name: 'Луг между рощицами, взгляд героя', eye: [905, 1.8, 600], look: [960, 1.5, 660] },
  { file: 'nature-meadow-birch.png', name: 'Березняк у воды', eye: [915, 2, 560], look: [939, 1.5, 587] },
  { file: 'day-city.png', name: 'Рунгард: улица с фонарём у рынка', eye: [782, 1.8, 1130], look: [812, 4, 1112], fov: 62, far: 420 },
  { file: 'day-square.png', name: 'Рунгард: рыночная площадь', eye: [866, 1.8, 1150], look: [900, 3, 1172], fov: 62, far: 420 },
  { file: 'day-lake.png', name: 'Озеро Светлое у пристани', eye: [1472, 2.4, 1408], look: [1520, 1, 1470], fov: 62, far: 600 },
  { file: 'day-west.png', name: 'Луг с рощицами, взгляд на запад', eye: [1010, 2.2, 660], look: [950, 5, 655], far: 600 },
  { file: 'day-moon.png', name: 'Луг, взгляд на восток: там встают солнце и луна', eye: [1010, 2.2, 660], look: [1060, 14, 684], fov: 62, far: 600 },
  { file: 'nature-forest-edge.png', name: 'Опушка сверху: тропа уходит в лес', road: 'forest_path', at: 120, ahead: 120, height: 22, side: -8, fov: 55 },
  { file: 'ground-road.png', name: 'Земля: тракт через луг с высоты глаз', road: 'south_trakt', at: 700, ahead: 22, height: 1.7, lookUp: 0.1, side: 0.3, fov: 58 },
  { file: 'ground-feet.png', name: 'Земля: под ногами, колея и камешки', road: 'south_trakt', at: 700, ahead: 3, height: 1.7, lookUp: 0, side: 0.9, fov: 55 },
  { file: 'ground-edge.png', name: 'Земля: край дороги и трава', road: 'south_trakt', at: 706, ahead: 6, height: 1.2, lookUp: 0, side: 0.6, lookSide: 2.2, fov: 50 },
  { file: 'ground-forest.png', name: 'Земля: лесная подстилка', eye: [1548, 1.6, 424], look: [1552, 0, 419], fov: 58 },
  { file: 'ground-highland.png', name: 'Земля: горный луг', eye: [1392, 1.6, 88], look: [1396, 0, 83], fov: 58 },
  { file: 'ground-field.png', name: 'Земля: пашня', eye: [648, 1.7, 1050], look: [651, 0, 1043], fov: 58 },
  { file: 'ground-sand.png', name: 'Земля: песок у воды', eye: [1524, 1.6, 1442], look: [1520, 0, 1437], fov: 58 },
  { file: 'ground-marsh.png', name: 'Земля: болото', eye: [1260, 1.6, 1596], look: [1264, 0, 1592], fov: 58 },
  { file: 'ground-rock.png', name: 'Земля: скала и крутой склон', eye: [1400, 1.7, 40], look: [1408, 5, 12], fov: 62 },
  { file: 'ground-cobble.png', name: 'Земля: мостовая у рынка Рунгарда', eye: [876, 1.7, 1176], look: [874, 0, 1168], fov: 60 },
  { file: 'ground-lane.png', name: 'Земля: переулок и мостовая', eye: [852, 1.7, 1190], look: [853, 0, 1181], fov: 60 },
  { file: 'ground-ruins.png', name: 'Земля: плиты руин', eye: [1536, 1.7, 1008], look: [1540, 0, 1002], fov: 60 },
];

const W = 1280, H = 720;
const area = loadArea();
const t: Terrain = generateTerrain(area, loadTerrainParams());
const propsParams = loadProps();
const props = placeProps(area, t, propsParams);
const kinds = new Map(propsParams.kinds.map((k) => [k.id, k]));
const pathParams = readData('paths.json');
const clutterParams = readData('clutter.json');
const modelsData = readData('models.json');

// Модели природы — в памяти. На ветке без них (main) — пусто, всё рисуется фигурами.
const nature = new Map<string, MeshPiece[]>();
try {
  const build = await import('./models/build.ts');
  if (build.buildNature && modelsData?.nature) {
    // Листва с рисованным атласом, цвета вершин (tools/render/pieces.ts); на старой ветке — плоский цвет.
    const pieces = await import('./render/pieces.ts').catch(() => null);
    for (const b of build.buildNature(modelsData.nature)) {
      nature.set(b.file, pieces ? pieces.modelPieces(b.model) : b.model.pieces.map((p: any) => ({ p: p.p, n: p.n, i: p.i, color: rgb255(p.paint.color), glow: p.paint.finish === 'glow' })));
    }
  }
} catch {
  // нет генератора природы — снимаем «до»
}
// Земля вблизи (data/ground.json): рисунок луга и дороги в каждой точке. На старой ветке — гладкая заливка.
const groundParams = readData('ground.json');
const groundMod = groundParams ? await import('../src/world/ground-shade.ts') : null;
const groundTex = groundParams ? await import('../src/world/ground-textures.ts') : null;
const paths = pathParams && nature.size ? await import('../src/world/paths.ts') : null;
const lookSurface = paths ? paths.pathGround(area, t, pathParams).surface : t.surface;
const layersMod = groundMod ? await import('./render/ground-layers.ts') : null;
const turfAt = paths?.grassyGround ? paths.grassyGround(area, t, lookSurface) : () => 1;
const ground = groundMod && layersMod && groundTex && pathParams
  ? groundMod.createGroundShader(groundParams, {
      layers: (await layersMod.drawGroundLayers(groundParams, groundParams.textures.size)).map((l: any) => groundMod.mipTexture(l)),
      noise: groundMod.mipTexture(groundTex.noiseTexture(groundParams.textures.seed)),
      map: { data: groundMod.groundMap(groundParams, area, lookSurface), res: t.res, cell: t.cell },
    }, pathParams.colors, pathParams.ruts.width)
  : null;
const clutterMod = clutterParams && nature.size ? await import('../src/world/clutter.ts') : null;

/** Уровни модели вида (как kindModelVariants в src/world/props.ts; своя копия — чтобы работало и на main). */
function variantsOf(kind: any): { file: string; from: number }[][] {
  if (!kind.modelSet || kind.modelFar === 'own') return []; // дома (.glb с атласом) здесь — фигурами
  const lods: number[] = kind.modelLods ?? [];
  return Array.from({ length: kind.modelVariants ?? 1 }, (_, v) => {
    const l = String.fromCharCode(97 + v);
    const out = [{ file: `${kind.modelSet}_${l}_lod0`, from: 0 }];
    if (lods.length >= 2) out.push({ file: `${kind.modelSet}_${l}_lod1`, from: lods[0] });
    if (lods.length >= 1) out.push({ file: `${kind.modelSet}_far`, from: lods[lods.length - 1] });
    return out;
  });
}
const variantOf = (p: { x: number; z: number }, n: number) => (n <= 1 ? 0 : Math.floor(hash(Math.round(p.x * 10), Math.round(p.z * 10), 7177) * n) % n);

// ---------- фигуры (части вида) ----------
type Tri = [V3, V3, V3];
function unitShape(shape: string): Tri[] {
  const out: Tri[] = [];
  const ring = (n: number, r: number, y: number, rot = 0): V3[] => Array.from({ length: n }, (_, i) => [Math.cos(rot + (i / n) * Math.PI * 2) * r, y, Math.sin(rot + (i / n) * Math.PI * 2) * r] as V3);
  if (shape === 'cylinder' || shape === 'cone' || shape === 'roof') {
    const n = shape === 'roof' ? 4 : 8;
    const rot = shape === 'roof' ? Math.PI / 4 : 0;
    const r = shape === 'roof' ? Math.SQRT1_2 : 0.5;
    const lo = ring(n, r, 0, rot), hi = shape === 'cylinder' ? ring(n, r, 1, rot) : null;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (hi) out.push([lo[i], hi[i], hi[j]], [lo[i], hi[j], lo[j]], [[0, 1, 0], hi[j], hi[i]]);
      else out.push([lo[i], [0, 1, 0], lo[j]]);
      out.push([[0, 0, 0], lo[i], lo[j]]);
    }
  } else if (shape === 'box') {
    const c = (x: number, y: number, z: number): V3 => [x - 0.5, y, z - 0.5];
    const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    const v = [c(0, 0, 0), c(0, 0, 1), c(0, 1, 0), c(0, 1, 1), c(1, 0, 0), c(1, 0, 1), c(1, 1, 0), c(1, 1, 1)];
    for (const q of f) out.push([v[q[0]], v[q[1]], v[q[2]]], [v[q[0]], v[q[2]], v[q[3]]]);
  } else {
    // sphere, rock — икосаэдр (у web: икосаэдр и додекаэдр без деления)
    const g = (1 + Math.sqrt(5)) / 2;
    const raw: V3[] = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]];
    const v = raw.map((p) => norm(p).map((c, i) => c * 0.5 + (i === 1 ? 0.5 : 0)) as V3);
    const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (const q of f) out.push([v[q[0]], v[q[1]], v[q[2]]]);
  }
  return out;
}
const units = new Map<string, Tri[]>();
function drawParts(cv: Pick<Canvas, 'tri'>, parts: PropPart[], at: V3, rot: number, s: number) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  for (const part of parts) {
    if (!units.has(part.shape)) units.set(part.shape, unitShape(part.shape));
    const col = rgb255(part.color);
    const tp = (p: V3): V3 => {
      const x = p[0] * part.size[0] + (part.x ?? 0), y = p[1] * part.size[1] + (part.y ?? 0), z = p[2] * part.size[2] + (part.z ?? 0);
      return [at[0] + (x * c + z * sn) * s, at[1] + y * s, at[2] + (-x * sn + z * c) * s];
    };
    for (const tr of units.get(part.shape)!) cv.tri(tp(tr[0]), tp(tr[1]), tp(tr[2]), col, null, { glow: (part.glow ?? 0) > 0.3 });
  }
}

// ---------- кадр ----------
function cameraFor(v: View): { eye: V3; at: V3 } {
  if (v.road) {
    const trail = (paths ? paths.naturalPaths(area, pathParams, propsParams.seed) : []).find((p: any) => p.road === v.road);
    const pts: [number, number][] = trail ? trail.samples.map((s: any) => [s.x, s.z]) : smoothRoad(v.road);
    const a = pts[Math.min(pts.length - 1, v.at!)], b = pts[Math.min(pts.length - 1, v.at! + (v.ahead ?? 50))];
    const d = norm([b[0] - a[0], 0, b[1] - a[1]]);
    const side = v.side ?? 0;
    const ex = a[0] - d[2] * side, ez = a[1] + d[0] * side;
    const bx = b[0] - d[2] * (v.lookSide ?? 0), bz = b[1] + d[0] * (v.lookSide ?? 0);
    return { eye: [ex, heightAt(t, ex, ez) + (v.height ?? 1.7), ez], at: [bx, heightAt(t, bx, bz) + (v.lookUp ?? 1.2), bz] };
  }
  return { eye: [v.eye![0], heightAt(t, v.eye![0], v.eye![2]) + v.eye![1], v.eye![2]], at: [v.look![0], heightAt(t, v.look![0], v.look![2]) + v.look![1], v.look![2]] };
}

/** На ветке без троп — равномерные точки дороги (шаг 0,8 м), чтобы ракурсы совпали. */
function smoothRoad(id: string): [number, number][] {
  const r = area.roads.find((q) => q.id === id)!;
  const out: [number, number][] = [];
  for (let k = 1; k < r.points.length; k++) {
    const [ax, az] = r.points[k - 1], [bx, bz] = r.points[k];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.8));
    for (let j = 0; j < n; j++) out.push([ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n]);
  }
  out.push(r.points[r.points.length - 1] as [number, number]);
  return out;
}

// Солнце — как в Unity (data/look.json): высота и азимут (0 — с севера, 90 — с востока; x — восток, z — юг).
const sunAt = readData('look.json')?.sun ?? { elevation: 42, azimuth: 135 };
const [se, sa] = [sunAt.elevation, sunAt.azimuth].map((v: number) => (v * Math.PI) / 180);
const LOOK_SUN = norm([Math.sin(sa) * Math.cos(se), Math.sin(se), -Math.cos(sa) * Math.cos(se)]);
/** Докуда считаем тени от деревьев и домов, м. */
const SHADOW_REACH = 70;

const speckle = (ix: number, iz: number) => {
  const s = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// Время суток (data/daycycle.json): --hours=7.5,23 снимает каждый ракурс в эти часы; без него — ясный день, как раньше.
const hoursArg = process.argv.find((a) => a.startsWith('--hours='));
const hours: (number | null)[] = hoursArg ? hoursArg.slice(8).split(',').map(Number) : [null];
const dayMod = hoursArg ? await import('../src/world/daycycle.ts') : null;
const dayPaintMod = hoursArg ? await import('./render/day-light.ts') : null;
const waterMod = hoursArg ? await import('./render/water.ts') : null;
const cycle = dayMod ? dayMod.createDayCycle(readData('daycycle.json'), readData('look.json')) : null;

function render(v: View, hour: number | null = null): Uint8Array {
  const far = v.far ?? 300;
  const { eye, at } = cameraFor(v);
  const day = cycle && hour !== null ? cycle.at(hour) : null;
  const SUN: V3 = day ? day.light.dir : LOOK_SUN;
  const lampKinds = cycle?.params.lamps.kinds ?? {};
  const lampsNear = day ? (props as Prop[]).filter((p) => p.kind in lampKinds && Math.hypot(p.x - eye[0], p.z - eye[2]) < 90) : [];
  const light = day && dayPaintMod && cycle ? { ...DEFAULT_LIGHT, sun: SUN, day: dayPaintMod.dayPaint(cycle, readData('look.json'), day, lampsNear) } : { ...DEFAULT_LIGHT, sun: SUN };
  const cv = createCanvas(W, H, { eye, at, fov: v.fov ?? 62, far, fogNear: Math.min(110, far * 0.4) }, light);
  const fwd = norm(sub(at, eye));
  const inView = (x: number, z: number, r: number) => {
    const dx = x - eye[0], dz = z - eye[2];
    const d = Math.hypot(dx, dz);
    if (d > far + r) return false;
    // грубо: не за спиной (с запасом на ширину кадра)
    return d < r + 4 || (dx * fwd[0] + dz * fwd[2]) / (d || 1) > -0.15;
  };

  // Тени от всего, что рядом: одна карта на кадр (мелочь и трава тень не бросают, как в игре).
  const mid: V3 = [eye[0] + fwd[0] * SHADOW_REACH * 0.6, eye[1], eye[2] + fwd[2] * SHADOW_REACH * 0.6];
  cv.shadows = createShadowMap(mid, SUN, SHADOW_REACH, 4096);
  for (const p of props as Prop[]) {
    if (Math.hypot(p.x - mid[0], p.z - mid[2]) > SHADOW_REACH * 1.3) continue;
    const kind = kinds.get(p.kind) as PropKind & Record<string, any>;
    const vars = variantsOf(kind).filter((lv) => nature.has(lv[0].file));
    if (vars.length) drawPieces(cv.shadows, nature.get(vars[variantOf(p, vars.length)][0].file)!, [p.x, p.y, p.z], p.rot, p.scale);
    else drawParts(cv.shadows, kind.parts, [p.x, p.y, p.z], p.rot, p.scale);
  }

  // Земля: под тропами — цвет соседней травы (как в песочнице), где тропы нет — как было.
  const surfaceForColor = lookSurface;
  const cols = area.surfaces.map((s) => rgb255(s.color));
  const { res, cell } = t;
  const R = far;
  const i0 = Math.max(0, Math.floor((eye[0] - R) / cell)), i1 = Math.min(res - 2, Math.ceil((eye[0] + R) / cell));
  const j0 = Math.max(0, Math.floor((eye[2] - R) / cell)), j1 = Math.min(res - 2, Math.ceil((eye[2] + R) / cell));
  const node = (ix: number, iz: number): V3 => [ix * cell, t.heights[ix + iz * res], iz * cell];
  const nrm = (ix: number, iz: number): V3 => {
    const h = t.heights;
    const dx = h[Math.max(0, ix - 1) + iz * res] - h[Math.min(res - 1, ix + 1) + iz * res];
    const dz = h[ix + Math.max(0, iz - 1) * res] - h[ix + Math.min(res - 1, iz + 1) * res];
    return norm([dx, 2 * cell, dz]);
  };
  const colAt = (ix: number, iz: number): V3 => {
    const c = cols[surfaceForColor[ix + iz * res]];
    const k = 0.9 + speckle(ix, iz) * 0.16;
    return [c[0] * k, c[1] * k, c[2] * k];
  };
  const to255 = (c: V3): V3 => [c[0] * 255, c[1] * 255, c[2] * 255];
  const sun = cv.light.sun;
  const groundPixel = ground
    ? (p: V3, n: V3, _rgb: V3, _k: number[], px: number, view: V3, dist: number) => ({ rgb: to255(ground.ground(p[0], p[1], p[2], n, sun, px, view, dist)), alpha: 1 })
    : undefined;
  for (let iz = j0; iz <= j1; iz++) {
    for (let ix = i0; ix <= i1; ix++) {
      if (!inView(ix * cell, iz * cell, 4)) continue;
      const px = groundPixel ? { pixel: groundPixel, solid: true } : {};
      const a = node(ix, iz), b = node(ix + 1, iz), c = node(ix + 1, iz + 1), d = node(ix, iz + 1);
      cv.tri(a, c, b, [colAt(ix, iz), colAt(ix + 1, iz + 1), colAt(ix + 1, iz)], [nrm(ix, iz), nrm(ix + 1, iz + 1), nrm(ix + 1, iz)], px);
      cv.tri(a, d, c, [colAt(ix, iz), colAt(ix, iz + 1), colAt(ix + 1, iz + 1)], [nrm(ix, iz), nrm(ix, iz + 1), nrm(ix + 1, iz + 1)], px);
    }
  }

  // Объекты: модели природы по расстоянию (уровни как в песочнице), остальное — фигуры.
  let drawn = 0;
  for (const p of props as Prop[]) {
    const kind = kinds.get(p.kind) as PropKind & Record<string, any>;
    if (!inView(p.x, p.z, 8 * p.scale)) continue;
    const dist = Math.hypot(p.x - eye[0], p.z - eye[2]);
    const vars = variantsOf(kind).filter((lv) => nature.has(lv[0].file));
    const at3: V3 = [p.x, p.y, p.z];
    if (vars.length) {
      const levels = vars[variantOf(p, vars.length)];
      let file = levels[0].file;
      for (const l of levels) if (dist >= l.from && nature.has(l.file)) file = l.file;
      drawPieces(cv, nature.get(file)!, at3, p.rot, p.scale);
    } else {
      if (dist > 160 && kind.radius < 0.5) continue;
      drawParts(cv, kind.parts, at3, p.rot, p.scale);
    }
    drawn++;
  }

  // Мелочь под ногами и камешки у троп — только рядом, как в песочнице.
  let small = 0;
  if (clutterMod && paths) {
    const pg = paths.pathGround(area, t, pathParams);
    const items = clutterMod.clutterAround(area, t, clutterParams, eye[0], eye[2], clutterParams.radius, (i: number) => pg.onPath[i] === 1);
    const trails = paths.naturalPaths(area, pathParams, propsParams.seed);
    const peb = paths.pathPebbles(trails, pathParams, propsParams.seed);
    const R2 = clutterParams.radius ** 2;
    peb.forEach((p: any, i: number) => {
      if ((p.x - eye[0]) ** 2 + (p.z - eye[2]) ** 2 < R2) items.push({ kind: 'pebbles', variant: clutterParams.kinds.pebbles.variants[i % clutterParams.kinds.pebbles.variants.length], ...p });
    });
    // Ковёр травы (clutter.json → field): густые площадки травы, подкрашенные под цвет земли.
    const field = clutterParams.field;
    const tinted = new Map<string, MeshPiece[]>();
    if (field) {
      const fitems = clutterMod.clutterAround(area, t, field, eye[0], eye[2], field.radius, (i: number) => pg.onPath[i] === 1);
      for (const it of fitems) {
        if (!inView(it.x, it.z, 1)) continue;
        const file = clutterMod.clutterModel(field.kinds[it.kind], it.variant);
        const base = nature.get(file);
        if (!base) continue;
        const node = Math.round(it.x / t.cell) + Math.round(it.z / t.cell) * t.res;
        const sid = surfaceForColor[node];
        const key = `${file}|${sid}`;
        if (!tinted.has(key)) {
          const tint = clutterMod.groundTint(area.surfaces[sid].color, field.tintBase ?? '#7fb058');
          tinted.set(key, base.map((pc) => ({ ...pc, color: [pc.color[0] * tint[0], pc.color[1] * tint[1], pc.color[2] * tint[2]] as V3 })));
        }
        const d = Math.sqrt((it.x - eye[0]) ** 2 + (it.z - eye[2]) ** 2) / field.radius;
        const fade = d < 0.75 ? 1 : Math.max(0, (1 - d) / 0.25);
        if (fade < 0.02) continue;
        drawPieces(cv, tinted.get(key)!, [it.x, heightAt(t, it.x, it.z) - 0.02, it.z], it.rot, it.scale * fade);
        small++;
      }
    }
    // Живая трава на клочьях у дороги и между колеями (ground.json → tufts).
    if (ground && field) {
      const reach = field.radius;
      const tufts = paths.pathTufts(trails, pathParams, groundParams.tufts, propsParams.seed, (x, z, e, q) => ground.grass(x, z, e, q), (x, z, r) => (x - eye[0]) ** 2 + (z - eye[2]) ** 2 < (reach + r) ** 2, turfAt);
      for (const it of tufts) {
        if (!inView(it.x, it.z, 1) || !Number.isNaN(t.water[Math.round(it.x / cell) + Math.round(it.z / cell) * res])) continue;
        const kind = field.kinds[it.dry ? 'dry' : 'lush'];
        const base = nature.get(clutterMod.clutterModel(kind, kind.variants[0]));
        const fade = Math.min(1, Math.max(0, (1 - Math.hypot(it.x - eye[0], it.z - eye[2]) / reach) / 0.25));
        if (!base || fade < 0.02) continue;
        // В тон земле вокруг — как у ковра травы.
        const sid = surfaceForColor[Math.round(it.x / cell) + Math.round(it.z / cell) * res];
        const key = `tuft:${it.dry}:${sid}`;
        if (!tinted.has(key)) {
          const tint = clutterMod.groundTint(area.surfaces[sid].color, field.tintBase ?? '#7fb058');
          tinted.set(key, base.map((pc) => ({ ...pc, color: [pc.color[0] * tint[0], pc.color[1] * tint[1], pc.color[2] * tint[2]] as V3 })));
        }
        drawPieces(cv, tinted.get(key)!, [it.x, heightAt(t, it.x, it.z) + 0.05, it.z], it.rot, it.scale * fade);
        small++;
      }
    }
    for (const it of items) {
      if (!inView(it.x, it.z, 1)) continue;
      const k = clutterParams.kinds[it.kind];
      const file = clutterMod.clutterModel(k, it.variant);
      const m = nature.get(file);
      if (!m) continue;
      const d = Math.sqrt((it.x - eye[0]) ** 2 + (it.z - eye[2]) ** 2) / clutterParams.radius;
      const fade = d < 0.7 ? 1 : Math.max(0, (1 - d) / 0.3);
      if (fade < 0.02) continue;
      drawPieces(cv, m, [it.x, heightAt(t, it.x, it.z) - 0.03, it.z], it.rot, it.scale * fade);
      small++;
    }
  }

  // Тропы — полупрозрачная лента поверх земли (после объектов: глубина уже есть).
  if (paths) {
    const trails = paths.naturalPaths(area, pathParams, propsParams.seed);
    const wet = (x: number, z: number) => !Number.isNaN(t.water[Math.round(x / cell) + Math.round(z / cell) * res]);
    trails.forEach((trail: any, k: number) => {
      if (!trail.samples.some((s: any) => inView(s.x, s.z, 3))) return;
      const r = paths.pathRibbon(trail, k, pathParams, propsParams.seed, (x: number, z: number) => heightAt(t, x, z), wet, turfAt);
      const P = (i: number): V3 => [r.pos[i * 3], r.pos[i * 3 + 1], r.pos[i * 3 + 2]];
      const C = (i: number): V3 => [r.rgba[i * 4] * 255, r.rgba[i * 4 + 1] * 255, r.rgba[i * 4 + 2] * 255];
      const A = (i: number) => r.rgba[i * 4 + 3];
      const up: [V3, V3, V3] = [[0, 1, 0], [0, 1, 0], [0, 1, 0]];
      for (let row = 0; row < r.rows - 1; row++) {
        const s = trail.samples[row];
        if (!inView(s.x, s.z, 4)) continue;
        for (let c = 0; c < r.across - 1; c++) {
          const a = row * r.across + c, b = a + 1, d = a + r.across, e = d + 1;
          for (const [x, y, z] of [[a, b, d], [b, e, d]]) {
            if (ground && r.road) {
              const K = (i: number) => [...r.road.subarray(i * 4, i * 4 + 4), r.turf[i]];
              if (Math.min(K(x)[0], K(y)[0], K(z)[0]) > pathParams.edge) continue;
              cv.tri(P(x), P(y), P(z), C(x), up, {
                bias: 0.3,
                attrs: [K(x), K(y), K(z)],
                pixel: (p, n, _rgb, k, px, view, dist) => {
                  const s = ground.road(p[0], p[2], { e: k[0], q: k[1], ax: k[2], az: k[3], turf: k[4] }, n, sun, px, view, dist);
                  return { rgb: to255(s.rgb), alpha: s.alpha };
                },
              });
              continue;
            }
            if (A(x) + A(y) + A(z) <= 0) continue;
            cv.tri(P(x), P(y), P(z), [C(x), C(y), C(z)], up, { alphas: [A(x), A(y), A(z)], bias: 0.3 });
          }
        }
      }
    });
  }

  // Вода — полупрозрачная гладь.
  const water = rgb255('#3d7fc0');
  // В снимках по часам — по формулам игры (tools/render/water.ts): видно, какой вода станет ночью.
  const wet = day && waterMod ? waterMod.waterShade(readData('look.json'), day) : null;
  const waterOpts = wet
    ? { light: false, pixel: (p: V3, _n: V3, _rgb: V3, _k: number[], _px: number, view: V3, dist: number) => wet(p, view, p[1] - heightAt(t, p[0], p[2]), dist) }
    : { alpha: 0.78 };
  for (let iz = j0; iz <= j1; iz++) {
    for (let ix = i0; ix <= i1; ix++) {
      const w = [t.water[ix + iz * res], t.water[ix + 1 + iz * res], t.water[ix + 1 + (iz + 1) * res], t.water[ix + (iz + 1) * res]];
      if (w.some((q) => Number.isNaN(q)) || !inView(ix * cell, iz * cell, 4)) continue;
      const q = (dx: number, dz: number, k: number): V3 => [(ix + dx) * cell, w[k], (iz + dz) * cell];
      cv.tri(q(0, 0, 0), q(1, 1, 2), q(1, 0, 1), water, null, waterOpts);
      cv.tri(q(0, 0, 0), q(0, 1, 3), q(1, 1, 2), water, null, waterOpts);
    }
  }
  console.log(`  объектов ${drawn}, мелочи ${small}`);
  return cv.finish();
}

void cross;
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const outDir = args[0] ?? join(ROOT, 'build', 'shots');
const filter = args.slice(1);
mkdirSync(outDir, { recursive: true });
console.log(nature.size ? `Моделей природы: ${nature.size}` : 'Моделей природы нет — объекты фигурами');
for (const v of VIEWS) {
  if (filter.length && !filter.some((f) => v.file.includes(f))) continue;
  for (const hour of hours) {
    const started = Date.now();
    const file = hour === null ? v.file : v.file.replace('.png', `-${String(hour).replace('.', '_')}.png`);
    writeFileSync(join(outDir, file), encodePng(W, H, 'rgb8', render(v, hour)));
    console.log(`${join(outDir, file)} — ${v.name} (${((Date.now() - started) / 1000).toFixed(1)} с)`);
  }
}
