// Снимки мира без браузера и видеокарты: простой программный растеризатор (рельеф, вода, объекты-фигуры).
//   npm run shots [-- папка [часть имени файла…]]   → по умолчанию build/shots/*.png, все ракурсы
//   npm run shots -- build/shots world   — только ракурсы, в имени файла которых есть «world»
// Зачем: посмотреть город и карту там, где нет ни Unity, ни браузера (облако, слабый ноутбук).
// Это не игровая картинка: без теней и моделей (дома — фигуры из props.json), свет — плоский по граням.
// Ракурсы — список VIEWS ниже (координаты области: x — восток, z — юг, (0,0) — северо-запад).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateTerrain } from '../src/world/terrain.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import type { Prop, PropKind } from '../src/world/props.ts';
import { loadArea, loadProps, loadSettlements, loadTerrainParams } from '../src/world/load.ts';
import { settlementLots } from '../src/world/settlement.ts';
import { encodePng } from './png.ts';
import { hexToRgb } from './preview.ts';

type V3 = [number, number, number];
interface View {
  file: string;
  name: string;
  eye: V3; // x, высота, z
  at: V3;
  fov?: number;
  far?: number;
  lots?: boolean; // обвести участки города (свободные — жёлтым, с домом — белым)
}

const VIEWS: View[] = [
  { file: 'city-overview.png', name: 'Рунгард сверху с юго-востока', eye: [1120, 230, 1420], at: [870, 25, 1150], fov: 50, lots: true },
  { file: 'city-castle-hill.png', name: 'Замковый холм и Верхний город', eye: [700, 60, 1040], at: [800, 25, 1080], fov: 60 },
  { file: 'city-market.png', name: 'Рынок и Речные ворота с моста', eye: [1100, 22, 1176], at: [930, 14, 1150], fov: 60 },
  { file: 'city-north-gate.png', name: 'Северные ворота с тракта', eye: [835, 18, 960], at: [850, 14, 1010], fov: 60 },
  { file: 'city-bird.png', name: 'Рунгард с птичьего полёта: кварталы и дворы', eye: [950, 140, 1345], at: [875, 16, 1150], fov: 55 },
  { file: 'city-street-south.png', name: 'Южная улица от Южных ворот к рынку', eye: [904, 17.8, 1294], at: [884, 18, 1185], fov: 65 },
  { file: 'city-market-square.png', name: 'Рыночная площадь, вид на ратушу', eye: [858, 19, 1182], at: [895, 19, 1138], fov: 65 },
  { file: 'world-from-south.png', name: 'Весь мир с юга', eye: [1024, 900, 2900], at: [1024, 0, 900], fov: 55, far: 4000 },
  { file: 'world-from-north.png', name: 'Весь мир с севера, из-за хребта', eye: [1024, 760, -700], at: [1024, 0, 1200], fov: 55, far: 4000 },
  { file: 'world-valley-spur.png', name: 'Отрог с плато, водопад и деревня из долины Руни', eye: [900, 70, 760], at: [920, 40, 300], fov: 60, far: 1600 },
  { file: 'world-plateau.png', name: 'Плато руин и хребет за ним', eye: [1010, 110, 470], at: [900, 50, 200], fov: 60, far: 1500 },
  { file: 'world-trakt-city.png', name: 'Северный тракт: вид на Рунгард от деревни', eye: [800, 40, 600], at: [870, 15, 1100], fov: 60, far: 1600 },
  { file: 'world-zarechye.png', name: 'Заречье и Восточный тракт', eye: [1180, 45, 1120], at: [1330, 18, 1250], fov: 60, far: 1400 },
  { file: 'world-polevoe.png', name: 'Полевое с мельницей и Западная дорога', eye: [640, 40, 1060], at: [500, 20, 1220], fov: 60, far: 1400 },
  { file: 'world-lake-gorge.png', name: 'Озеро Светлое и ущелье Руни', eye: [1380, 90, 1350], at: [1580, 20, 1800], fov: 60, far: 1600 },
  { file: 'world-fort.png', name: 'Старый форт на холме за рекой', eye: [1380, 50, 900], at: [1540, 30, 1010], fov: 55, far: 1400 },
  { file: 'old-valley.png', name: 'Верхняя долина Руни под отрогом', eye: [760, 120, 760], at: [900, 30, 390], fov: 60, far: 1200 },
];

const W = 1280;
const H = 720;
const SKY: V3 = [178, 205, 228];
const SUN = norm([-0.45, 0.8, -0.35]);

const area = loadArea();
const params = loadTerrainParams();
const propsParams = loadProps();
const t = generateTerrain(area, params);
const props = placeProps(area, t, propsParams);
const kinds = new Map(propsParams.kinds.map((k) => [k.id, k]));
const lots = (() => {
  const s = loadSettlements();
  return s ? settlementLots(s) : [];
})();
const outDir = process.argv[2] ?? join(import.meta.dirname, '..', 'build', 'shots');
mkdirSync(outDir, { recursive: true });


function render(v: View): Uint8Array {
  const far = v.far ?? 900;
  const fov = ((v.fov ?? 60) * Math.PI) / 180;
  const f = 1 / Math.tan(fov / 2);
  const aspect = W / H;
  const fwd = norm(sub(v.at, v.eye));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const color = new Float32Array(W * H * 3);
  const depth = new Float32Array(W * H).fill(Infinity);
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W) / H;
    const k = 0.75 + 0.25 * y; // небо светлее к горизонту
    color[i * 3] = SKY[0] * k;
    color[i * 3 + 1] = SKY[1] * k;
    color[i * 3 + 2] = SKY[2] * k;
  }
  const fogNear = far * 0.35;

  // Точка мира → [px, py, глубина] или null (за камерой).
  const project = (p: V3): V3 | null => {
    const d = sub(p, v.eye);
    const z = dot(d, fwd);
    if (z < 0.3) return null;
    const x = dot(d, right);
    const y = dot(d, up);
    return [((x * f) / aspect / z + 1) * 0.5 * W, (1 - (y * f) / z) * 0.5 * H, z];
  };

  /** Треугольник с плоским светом; alpha < 1 — полупрозрачный (вода), без записи глубины. */
  const tri = (a: V3, b: V3, c: V3, rgb: V3, alpha = 1, light = true) => {
    const pa = project(a);
    const pb = project(b);
    const pc = project(c);
    if (!pa || !pb || !pc) return;
    const n = norm(cross(sub(b, a), sub(c, a)));
    let shade = 1;
    if (light) {
      const nl = Math.abs(dot(n, SUN));
      shade = 0.45 + 0.6 * nl;
    }
    const dist = (pa[2] + pb[2] + pc[2]) / 3;
    const fog = Math.min(1, Math.max(0, (dist - fogNear) / (far - fogNear)));
    const r = mix(rgb[0] * shade, SKY[0], fog);
    const g = mix(rgb[1] * shade, SKY[1], fog);
    const bl = mix(rgb[2] * shade, SKY[2], fog);
    raster(pa, pb, pc, r, g, bl, alpha);
  };

  const raster = (a: V3, b: V3, c: V3, r: number, g: number, bl: number, alpha: number) => {
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    const area2 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area2) < 1e-9) return;
    const ia = 1 / a[2];
    const ib = 1 / b[2];
    const ic = 1 / c[2];
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area2;
        const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area2;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = 1 / (w0 * ia + w1 * ib + w2 * ic);
        const i = x + y * W;
        if (z >= depth[i]) continue;
        if (alpha >= 1) {
          depth[i] = z;
          color[i * 3] = r;
          color[i * 3 + 1] = g;
          color[i * 3 + 2] = bl;
        } else {
          color[i * 3] = mix(color[i * 3], r, alpha);
          color[i * 3 + 1] = mix(color[i * 3 + 1], g, alpha);
          color[i * 3 + 2] = mix(color[i * 3 + 2], bl, alpha);
        }
      }
    }
  };

  drawTerrain(t, v, far, tri);
  drawProps(v, far, tri);
  drawWater(t, v, far, tri);
  if (v.lots) drawLots(v, tri);

  const img = new Uint8Array(W * H * 3);
  for (let i = 0; i < img.length; i++) img[i] = Math.max(0, Math.min(255, Math.round(color[i])));
  return img;
}

type Tri = (a: V3, b: V3, c: V3, rgb: V3, alpha?: number, light?: boolean) => void;

/** Земля квадратами по 16 клеток: ближние — каждая клетка, дальние — реже (щели закрывает цвет неба в тумане). */
function drawTerrain(t: Terrain, v: View, far: number, tri: Tri) {
  const { res, cell, heights, surface } = t;
  const colors = area.surfaces.map((s) => hexToRgb(s.color) as V3);
  const T = 16;
  for (let z0 = 0; z0 < res - 1; z0 += T) {
    for (let x0 = 0; x0 < res - 1; x0 += T) {
      const cx = (x0 + T / 2) * cell;
      const cz = (z0 + T / 2) * cell;
      const d = Math.hypot(cx - v.eye[0], cz - v.eye[2]);
      if (d > far + T * cell) continue;
      const step = d < 250 ? 1 : d < 600 ? 2 : d < 1400 ? 4 : 8;
      for (let iz = z0; iz < Math.min(z0 + T, res - 1); iz += step) {
        for (let ix = x0; ix < Math.min(x0 + T, res - 1); ix += step) {
          const jx = Math.min(ix + step, res - 1);
          const jz = Math.min(iz + step, res - 1);
          const p = (x: number, z: number): V3 => [x * cell, heights[x + z * res], z * cell];
          const s = colors[surface[ix + iz * res]];
          const k = 0.92 + 0.12 * speckle(ix, iz);
          const c: V3 = [s[0] * k, s[1] * k, s[2] * k];
          tri(p(ix, iz), p(ix, jz), p(jx, iz), c);
          tri(p(jx, iz), p(ix, jz), p(jx, jz), c);
        }
      }
    }
  }
}

function drawWater(t: Terrain, v: View, far: number, tri: Tri) {
  const { res, cell, water } = t;
  const rgb = hexToRgb(area.surfaces.find((s) => s.id === 'water')?.color ?? '#3d7fc0') as V3;
  for (let iz = 0; iz < res - 1; iz += 2) {
    for (let ix = 0; ix < res - 1; ix += 2) {
      const w = water[ix + iz * res];
      if (Number.isNaN(w)) continue;
      if (Math.hypot(ix * cell - v.eye[0], iz * cell - v.eye[2]) > far) continue;
      const x0 = ix * cell;
      const z0 = iz * cell;
      const s = 2 * cell;
      tri([x0, w, z0], [x0, w, z0 + s], [x0 + s, w, z0], rgb, 0.78, false);
      tri([x0 + s, w, z0], [x0, w, z0 + s], [x0 + s, w, z0 + s], rgb, 0.78, false);
    }
  }
}

function drawProps(v: View, far: number, tri: Tri) {
  for (const p of props) {
    const kind = kinds.get(p.kind);
    if (!kind) continue;
    const d = Math.hypot(p.x - v.eye[0], p.z - v.eye[2]);
    const small = kindTop(kind) * p.scale < 1.5;
    if (d > (small ? 150 : far * 0.8)) continue;
    drawProp(p, kind, tri);
  }
}

/** Фигуры вида — как в песочнице: x, y (низ), z — смещение части; size — [x, высота, z]; поворот вида вокруг основания. */
function drawProp(p: Prop, kind: PropKind, tri: Tri) {
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const s = p.scale;
  const world = (lx: number, ly: number, lz: number): V3 => [
    p.x + (lx * cos + lz * sin) * s,
    p.y + ly * s,
    p.z + (-lx * sin + lz * cos) * s,
  ];
  for (const part of kind.parts ?? []) {
    const [sx, sy, sz] = part.size;
    const ox = part.x ?? 0;
    const oy = part.y ?? 0;
    const oz = part.z ?? 0;
    const rgb = hexToRgb(part.color) as V3;
    const at = (ux: number, uy: number, uz: number) => world(ox + ux * sx, oy + uy * sy, oz + uz * sz);
    for (const [a, b, c] of shapeTris(part.shape)) tri(at(...a), at(...b), at(...c), rgb);
  }
}

/** Обводка участков: свободные (под будущую постройку) — жёлтым, с домом — белым. Чуть над землёй. */
function drawLots(v: View, tri: Tri) {
  for (const lot of lots) {
    const rgb: V3 = lot.status === 'reserved' ? [250, 205, 60] : [245, 245, 240];
    const c = lot.corners;
    for (let i = 0; i < c.length; i++) {
      const a = c[i];
      const b = c[(i + 1) % c.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (-(b[1] - a[1]) / len) * 0.6;
      const nz = ((b[0] - a[0]) / len) * 0.6;
      const n = Math.max(1, Math.ceil(len / 4));
      for (let k = 0; k < n; k++) {
        const p0: [number, number] = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        const p1: [number, number] = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
        const y0 = groundAt(p0[0], p0[1]) + 0.4;
        const y1 = groundAt(p1[0], p1[1]) + 0.4;
        tri([p0[0] - nx, y0, p0[1] - nz], [p0[0] + nx, y0, p0[1] + nz], [p1[0] - nx, y1, p1[1] - nz], rgb, 1, false);
        tri([p1[0] - nx, y1, p1[1] - nz], [p0[0] + nx, y0, p0[1] + nz], [p1[0] + nx, y1, p1[1] + nz], rgb, 1, false);
      }
    }
  }
}

function groundAt(x: number, z: number): number {
  const { res, cell, heights } = t;
  const ix = Math.max(0, Math.min(res - 1, Math.round(x / cell)));
  const iz = Math.max(0, Math.min(res - 1, Math.round(z / cell)));
  return heights[ix + iz * res];
}

function kindTop(kind: PropKind): number {
  return Math.max(0.1, ...(kind.parts ?? []).map((pt) => (pt.y ?? 0) + pt.size[1]));
}

// ---------- фигуры в единичном размере: x, z от −0.5 до 0.5, y от 0 до 1 ----------
const shapeCache = new Map<string, [V3, V3, V3][]>();
function shapeTris(shape: string): [V3, V3, V3][] {
  const cached = shapeCache.get(shape);
  if (cached) return cached;
  const out: [V3, V3, V3][] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3) => out.push([a, b, c], [a, c, d]);
  const ring = (n: number, y: number, r: number) =>
    Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, y, Math.sin((i / n) * Math.PI * 2) * r] as V3);
  if (shape === 'box') {
    const c = (x: number, y: number, z: number): V3 => [x - 0.5, y, z - 0.5];
    quad(c(0, 0, 0), c(1, 0, 0), c(1, 1, 0), c(0, 1, 0));
    quad(c(0, 0, 1), c(0, 1, 1), c(1, 1, 1), c(1, 0, 1));
    quad(c(0, 0, 0), c(0, 1, 0), c(0, 1, 1), c(0, 0, 1));
    quad(c(1, 0, 0), c(1, 0, 1), c(1, 1, 1), c(1, 1, 0));
    quad(c(0, 1, 0), c(1, 1, 0), c(1, 1, 1), c(0, 1, 1));
  } else if (shape === 'roof') {
    // Двускатная крыша: конёк вдоль x.
    const a: V3 = [-0.5, 0, -0.5];
    const b: V3 = [0.5, 0, -0.5];
    const c: V3 = [0.5, 0, 0.5];
    const d: V3 = [-0.5, 0, 0.5];
    const e: V3 = [-0.5, 1, 0];
    const g: V3 = [0.5, 1, 0];
    quad(a, b, g, e);
    quad(d, e, g, c);
    out.push([a, e, d], [b, c, g]);
  } else if (shape === 'cylinder' || shape === 'cone') {
    const n = 8;
    const bottom = ring(n, 0, 0.5);
    const top = shape === 'cone' ? null : ring(n, 1, 0.5);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (top) {
        quad(bottom[i], bottom[j], top[j], top[i]);
        out.push([[0, 1, 0], top[i], top[j]]);
      } else out.push([bottom[i], bottom[j], [0, 1, 0]]);
    }
  } else {
    // sphere и rock: восьмигранник, разбитый один раз, — «шар» в 32 грани.
    const pts: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const faces = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [0, 4, 3], [4, 1, 3], [1, 5, 3], [5, 0, 3]];
    const toUnit = (p: V3): V3 => {
      const q = norm(p);
      return [q[0] * 0.5, q[1] * 0.5 + 0.5, q[2] * 0.5];
    };
    for (const [i, j, k] of faces) {
      const a = pts[i];
      const b = pts[j];
      const c = pts[k];
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      for (const f of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as V3[][]) out.push([toUnit(f[0]), toUnit(f[1]), toUnit(f[2])]);
    }
  }
  shapeCache.set(shape, out);
  return out;
}

// ---------- мелочи ----------
function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function mid(a: V3, b: V3): V3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}
function mix(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}
function speckle(ix: number, iz: number): number {
  const s = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

// ---------- снимки (в конце файла: функциям выше нужны их константы) ----------
const only = process.argv.slice(3);
for (const v of VIEWS) {
  if (only.length && !only.some((part) => v.file.includes(part))) continue;
  const started = performance.now();
  const img = render(v);
  writeFileSync(join(outDir, v.file), encodePng(W, H, 'rgb8', img));
  console.log(`${v.file} — ${v.name}, ${Math.round(performance.now() - started)} мс`);
}
