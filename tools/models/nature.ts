// Модели природы: деревья (сосна, ель, дуб, берёза, сухое дерево), пень, бревно, кусты, тростник,
// камни (камень, валун, скальный выступ), заросли и изгородь, мелочь под ногами (трава, цветы,
// папоротник, грибы, галька). Числа и цвета — data/models.json → nature, здесь — форма.
//
// У каждого вида несколько вариантов (seed и свои числа) и уровни подробности (lod 0, 1, 2):
// сначала по seed строится «план» (где ветки, ярусы, бугры — от уровня не зависит), потом сетка
// с числом граней по уровню. Поэтому LOD1 и LOD2 — тот же силуэт, только грубее, и смена уровня
// вдали не бросается в глаза.
//
// Ноль модели — точка на земле под стволом (modelFit "origin" в props.json): коллайдер вида стоит
// у ствола, а не по середине кроны. Низ ствола и камней уходит в землю на sink — на склоне не видно щели.

import type { Geo, Mat4, Model, Paint, Vec3 } from './mesh.ts';
import { compose, createModel, hexToRgb, random, rotateY, rotateZ, rotateX, scale, translate, sphere, lathe } from './mesh.ts';
import { topCover } from './organic.ts';
import { clumpCards, clumpCore, frameOf, grassTint, pineTier, softTwoSided, spruceTier } from './foliage.ts';
import type { Clump, CrownFrame } from './foliage.ts';
import { ATLAS_FILE, REGIONS, SOLID_UV } from './textures.ts';
import type { RegionName } from './textures.ts';
import { add3, blade, chiseledRock, cross3, sub3, conTier, foliageBlob, frond, lerp3, merge, mul3, petalDisc, rockGeo, spline, TAU, tube, unit3, warp, smoothNormals } from './organic.ts';

/** Уровень подробности: 0 — вблизи, 1 — средний план, 2 — вдали (общий на все варианты вида). */
export type Lod = 0 | 1 | 2;

/** Общие поля рецепта вида природы (data/models.json → nature). Остальные числа — свои у каждой формы. */
export interface NatureRecipe {
  name: string;
  /** Путь без расширения внутри art/models: nature/pine → nature/pine_a_lod0.glb, …, nature/pine_far.glb. */
  file: string;
  /** Какой функцией строится (pine, spruce, oak…). */
  shape: string;
  /** С каких расстояний (м) включаются LOD1 и дальний уровень; [] — один уровень (мелочь под ногами). */
  lods: number[];
  /** Предел треугольников по уровням: [LOD0, LOD1, дальний]. */
  budget: number[];
  colors: Record<string, string | string[]>;
  /** Варианты: seed и числа, которые меняются от варианта к варианту (высота, наклон…). */
  variants: Record<string, number | string | boolean>[];
  [k: string]: unknown;
}

type R = Record<string, any>;
const pick = <T>(rand: () => number, list: T[]) => list[Math.floor(rand() * list.length) % list.length];
const pal = (c: string | string[], k = 0): string => (Array.isArray(c) ? c[k % c.length] : c);
const by = <T>(lod: Lod, near: T, mid: T, far: T) => (lod === 0 ? near : lod === 1 ? mid : far);

/**
 * Краска листвы и хвои: рисованный атлас (tools/models/textures.ts), вырезание по прозрачности,
 * ветер. Все кроны вида делят один материал — одна отрисовка листвы на дерево.
 */
const leafPaint = (color: string): Paint => ({ color, texture: ATLAS_FILE, cutout: true, wind: true });

// ---------- деревья ----------

/** Ствол вдоль изогнутой оси: от −sink до top, с корневым наплывом и сужением к вершине. */
function trunkPath(rand: () => number, top: number, lean: number, curve: number, sink: number): Vec3[] {
  const dir = rand() * TAU;
  const bend = rand() * TAU;
  const ctrl: Vec3[] = [];
  for (let k = 0; k <= 4; k++) {
    const t = k / 4;
    const off = lean * t * t + curve * Math.sin(Math.PI * t);
    ctrl.push([Math.cos(dir) * lean * t * t + Math.cos(bend) * curve * Math.sin(Math.PI * t), -sink + (top + sink) * t, Math.sin(dir) * lean * t * t + Math.sin(bend) * curve * Math.sin(Math.PI * t)]);
    void off;
  }
  return ctrl;
}

/** Точка на оси ствола на высоте y (ось задана ломаной снизу вверх). */
function axisAt(path: Vec3[], y: number): Vec3 {
  for (let k = 1; k < path.length; k++) {
    if (path[k][1] >= y || k === path.length - 1) {
      const t = Math.min(1, Math.max(0, (y - path[k - 1][1]) / (path[k][1] - path[k - 1][1] || 1)));
      return lerp3(path[k - 1], path[k], t);
    }
  }
  return path[path.length - 1];
}

/** Радиусы ствола по точкам оси: наплыв у земли, сужение к вершине до доли tip. */
function trunkRadii(path: Vec3[], r: number, tip: number, flare = 1.45): number[] {
  const y0 = path[0][1], y1 = path[path.length - 1][1];
  return path.map((p) => {
    const t = (p[1] - y0) / (y1 - y0 || 1);
    return r * (1 - (1 - tip) * t) * (1 + (flare - 1) * Math.pow(Math.max(0, 1 - t * 6), 2));
  });
}

/** Корни: радиус ствола внизу выпирает пятью-шестью буграми. */
const roots = (rand: () => number, n: number, rowsBelow: number) => {
  const ph = rand() * TAU;
  return (k: number, ang: number) => (k < rowsBelow ? 1 + 0.32 * Math.pow(Math.max(0, Math.cos(n * ang + ph)), 3) * (1 - k / rowsBelow) : 1);
};

/**
 * Сосна: прямой рыжий ствол, внизу голый, сверху 3–5 ярусов хвои; нижний ярус шире.
 * Варианты: высокая, кривая (наклон и изгиб), молодая (ниже, крона от земли).
 */
export function pine(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`pine_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const path = trunkPath(rand, H * 0.96, v.lean ?? 0, v.curve ?? 0.08, 0.3);
  const axis = spline(path, by(lod, 3, 2, 1));
  const radii = trunkRadii(axis, v.trunk ?? 0.2, 0.25);
  add(tube(axis, radii, by(lod, 9, 6, 5), { wobble: lod === 0 ? roots(random(v.seed + 7), 5, 2) : undefined }), { color: pal(r.colors.bark) });
  // Верх ствола (под кроной) — светлее: у сосны кора там тонкая и рыжая.
  const crown0 = H * (v.crownStart ?? 0.45);
  if (lod < 2) {
    const upper = axis.filter((p) => p[1] >= crown0 - 0.8);
    if (upper.length >= 2) add(tube(upper, trunkRadii(upper, (v.trunk ?? 0.2) * 0.82, 0.3, 1), by(lod, 8, 6, 5)), { color: pal(r.colors.barkTop) });
  }
  // Сучки ниже кроны — коротыши с острыми концами.
  const stubs = v.stubs ?? 3;
  for (let s = 0; s < stubs; s++) {
    const y = crown0 * (0.45 + rand() * 0.5);
    const a = rand() * TAU;
    const base = axisAt(axis, y);
    const tip = add3(base, [Math.cos(a) * 0.55, 0.18 + rand() * 0.15, Math.sin(a) * 0.55]);
    if (lod === 0) add(tube([base, lerp3(base, tip, 0.5), tip], [0.05, 0.035, 0], 4), { color: pal(r.colors.bark) });
  }
  // Ярусы хвои: от crown0 до верхушки, нижний шире; у дальнего уровня — два конуса.
  const tiers = v.tiers ?? 4;
  const maxR = v.crown ?? H * 0.24;
  const span = H - crown0;
  const tierRand = random(v.seed + 101);
  const plan = Array.from({ length: tiers }, (_, i) => {
    const t = i / Math.max(1, tiers - 1);
    return {
      y: crown0 + span * (0.0 + t * 0.78),
      r: maxR * (1 - 0.62 * t) * (0.9 + tierRand() * 0.2),
      h: (span / tiers) * 1.9 * (1 - 0.25 * t),
      spin: tierRand() * TAU,
      seed: v.seed * 13 + i,
      color: pal(r.colors.needles, i + (v.colorShift ?? 0)),
    };
  });
  // Ярусы — плоские пушистые «облака» хвои (как рисованные сосны): на ярус — облако посередине и
  // два-три облака поменьше по краям, из карточек с кистями хвои, повёрнутыми во все стороны.
  // Свет и тень — по всей кроне: верхние ярусы светлее, нижние в тени верхних.
  const clumps: (Clump & { color: string })[] = [];
  plan.forEach((tr) => {
    const c = axisAt(axis, tr.y);
    const sr = random(tr.seed + 3);
    clumps.push({ c: [c[0], c[1] + tr.h * 0.12, c[2]], r: tr.r * 0.78, stretch: 0.42, seed: tr.seed, color: tr.color });
    const side = tr.r > maxR * 0.45 ? 3 : 2;
    for (let k = 0; k < side; k++) {
      const a = tr.spin + (TAU * k) / side + (sr() - 0.5) * 0.8;
      const d = tr.r * (0.42 + sr() * 0.12);
      clumps.push({ c: [c[0] + Math.cos(a) * d, c[1] + tr.h * (0.02 + sr() * 0.1), c[2] + Math.sin(a) * d], r: tr.r * (0.5 + sr() * 0.1), stretch: 0.5, seed: tr.seed * 7 + k, color: pal(r.colors.needles, k + 1) });
    }
  });
  // Макушка — небольшое облако на верху ствола (ствол не торчит над кроной).
  const tipC = axis[axis.length - 1];
  clumps.push({ c: [tipC[0], tipC[1] - maxR * 0.12, tipC[2]], r: maxR * 0.36, stretch: 0.75, seed: v.seed * 19, color: pal(r.colors.needles, 0) });
  const frame = frameOf(clumps);
  const count = by(lod, 22, 10, 4);
  for (const cl of clumps) {
    if (lod === 2 && cl.r < maxR * 0.35) continue;
    const paint = leafPaint(cl.color);
    add(clumpCore(cl, frame, 0.55, by(lod, 8, 6, 5), by(lod, 4, 3, 3)), paint);
    add(clumpCards(cl, frame, REGIONS.pine, { count, size: by(lod, 1.05, 1.35, 1.9), chaos: 0.9, inner: 0.3, outer: 0.8, local: 0.5 }), paint);
  }
  return model;
}

/** Ель: тёмный узкий конус ярусов почти от земли, ствол виден только внизу. */
export function spruce(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`spruce_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const path = trunkPath(rand, H * 0.95, v.lean ?? 0, 0.05, 0.3);
  const axis = spline(path, by(lod, 2, 1, 1));
  add(tube(axis, trunkRadii(axis, v.trunk ?? 0.22, 0.2), by(lod, 8, 6, 5), { wobble: lod === 0 ? roots(random(v.seed + 7), 6, 2) : undefined }), { color: pal(r.colors.bark) });
  const tiers = v.tiers ?? 7;
  const maxR = v.crown ?? H * 0.2;
  const y0 = H * (v.crownStart ?? 0.12);
  const span = H - y0;
  const tr = random(v.seed + 55);
  const plan = Array.from({ length: tiers }, (_, i) => {
    const t = i / (tiers - 1);
    return { y: y0 + span * t * 0.86, r: maxR * (1 - 0.82 * t) * (0.92 + tr() * 0.16), h: (span / tiers) * 2.1 * (1 - 0.3 * t), seed: v.seed * 17 + i, color: pal(r.colors.needles, i) };
  });
  // Ель — конус: рамка кроны по всем ярусам (нормали наружу и вверх, низ в тени).
  const frame = frameOf(plan.map((p) => ({ c: axisAt(axis, p.y), r: p.r, stretch: 0.5, seed: p.seed })));
  plan.forEach((p, i) => {
    // Дальний уровень — каждый второй ярус (лапы крупнее): силуэт тот же.
    if (lod === 2 && i % 2 === 1 && i !== tiers - 1) return;
    const c = axisAt(axis, p.y);
    const paint = leafPaint(p.color);
    add(clumpCore({ c: [c[0], c[1] + p.h * 0.2, c[2]], r: p.r * 0.55, stretch: (p.h * 0.5) / (p.r * 0.55), seed: p.seed }, frame, 1, by(lod, 9, 7, 5), by(lod, 4, 3, 3)), paint);
    const n = Math.max(5, Math.round(by(lod, 15, 8, 6) * (0.55 + 0.45 * (p.r / maxR))));
    add(spruceTier([c[0], c[1] + p.h * 0.35, c[2]], p.r, p.h, n, 0.32, random(p.seed + 9), REGIONS.frond, frame, by(lod, 1, 1.1, 1.25)), paint);
  });
  // Макушка — две кисти вверх.
  const tip = axis[axis.length - 1];
  add(pineTier([tip[0], tip[1] - 0.35, tip[2]], maxR * 0.22, 0.6, by(lod, 6, 4, 3), random(v.seed + 99), REGIONS.pine, frame), leafPaint(pal(r.colors.needles, 2)));
  return model;
}

/** Комок кроны в плане: центр, радиус, вытянутость, цвет листвы. */
type Blob = { c: Vec3; r: number; seed: number; color: string; stretch?: number };

/**
 * Крона из облаков листвы (стиль Genshin): на каждый комок — облако карточек с рисованным пучком
 * листьев и тёмная сердцевина. Свет и тень считаются по всей кроне (frame), поэтому крона читается
 * одним мягким объёмом. Чем дальше уровень, тем меньше карточек и тем они крупнее — силуэт тот же.
 * small — кусты и заросли (комки меньше, карточек меньше).
 */
function crown(add: (g: any, p: Paint, m?: Mat4) => void, blobs: Blob[], lod: Lod, small = false, region: RegionName = 'broad', o: { aspect?: number; chaos?: number; frame?: CrownFrame; density?: number; sizeK?: number } = {}) {
  const clumps: Clump[] = blobs.map((b) => ({ c: b.c, r: b.r, stretch: b.stretch, seed: b.seed }));
  const frame = o.frame ?? frameOf(clumps);
  const dens = o.density ?? 1;
  const count = Math.round((small ? by(lod, 20, 9, 4) : by(lod, 34, 15, 6)) * dens);
  const size = by(lod, 1.25, 1.6, 2.1) * (o.sizeK ?? 1);
  clumps.forEach((cl, k) => {
    const paint = leafPaint(blobs[k].color);
    add(clumpCore(cl, frame, 0.6, small ? by(lod, 7, 6, 5) : by(lod, 9, 7, 5), by(lod, 5, 4, 3)), paint);
    const cards = clumpCards(cl, frame, REGIONS[region], { count, size, aspect: o.aspect ?? 1, chaos: o.chaos ?? 0.35, inner: 0.4, outer: 0.82 });
    // Низкий куст: нижние карточки не уходят глубоко в землю (иначе сквозь склон видны листья снизу).
    for (let i = 1; i < cards.p.length; i += 3) cards.p[i] = Math.max(cards.p[i], -0.12);
    add(cards, paint);
  });
}

/** Тонкие веточки внутри кроны (ближний уровень): от развилки к комкам, чтобы в просветах было дерево. */
function twigsTo(add: (g: any, p: Paint, m?: Mat4) => void, from: Vec3, blobs: Blob[], r0: number, bark: string, rand: () => number, per = 2) {
  for (const b of blobs) {
    for (let k = 0; k < per; k++) {
      const a = rand() * TAU;
      const end = add3(b.c, [Math.cos(a) * b.r * 0.5, (rand() - 0.3) * b.r * 0.5, Math.sin(a) * b.r * 0.5]);
      const mid = add3(lerp3(from, end, 0.5), [0, 0.2, 0]);
      add(tube([from, mid, end], [r0, r0 * 0.55, r0 * 0.15], 4), { color: bark });
    }
  }
}

/**
 * Тень у земли на коре и камне: цвет вершин темнеет к низу (от земли отражается мало света) —
 * ствол «стоит» на земле, а не висит. from..to — высоты, где тень сходит на нет.
 */
function groundShade(g: Geo, from = -0.3, to = 1.6, low = 0.58): Geo {
  const c: number[] = [];
  for (let v = 0; v < g.p.length; v += 3) {
    const k = low + (1 - low) * Math.min(1, Math.max(0, (g.p[v + 1] - from) / (to - from)));
    c.push(k, k, k * 0.97);
  }
  return { ...g, c };
}

/** Дуб (лиственное дерево): толстый ствол с корнями, 2–3 главные ветки, большая крона из 7–9 облаков листвы. */
export function oak(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`oak_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const fork = H * (v.fork ?? 0.42);
  const path = trunkPath(rand, fork, v.lean ?? 0.15, 0.1, 0.3);
  const axis = spline(path, by(lod, 3, 2, 1));
  const tr = v.trunk ?? 0.32;
  const bark = pal(r.colors.bark);
  add(groundShade(tube(axis, trunkRadii(axis, tr, 0.62, 1.6), by(lod, 12, 8, 5), { wobble: lod < 2 ? roots(random(v.seed + 7), 5, 2) : undefined, capEnd: true })), { color: bark });
  // Ветки растут чуть ниже верха ствола — без «манжеты» на развилке.
  const top = axisAt(axis, fork - tr * 0.6);
  // План кроны (от уровня не зависит): главные ветки к большим облакам, у каждого — облако поменьше
  // ниже и снаружи; сверху — шапка, по бокам — 1–2 облака для неровного силуэта.
  const nb = v.branches ?? 3;
  const blobs: Blob[] = [];
  const crownR = v.crown ?? 1.5;
  const ends: Vec3[] = [];
  const light = pal(r.colors.leaves, 2), mid = pal(r.colors.leaves, 0), deep = pal(r.colors.leaves, 1);
  for (let b = 0; b < nb; b++) {
    const a = (TAU * b) / nb + rand() * 0.8;
    const out = crownR * (0.85 + rand() * 0.35);
    const end: Vec3 = [top[0] + Math.cos(a) * out, H * (0.64 + rand() * 0.1), top[2] + Math.sin(a) * out];
    ends.push(end);
    const midp = add3(lerp3(top, end, 0.5), [0, 0.3, 0]);
    if (lod < 2) {
      const pts = spline([top, midp, end], by(lod, 3, 2, 1));
      const rr = pts.map((_, k) => tr * 0.6 * Math.pow(1 - k / pts.length, 1.3) + tr * 0.05);
      add(tube(pts, rr, by(lod, 7, 5, 4)), { color: bark });
    }
    blobs.push({ c: add3(end, [0, crownR * 0.32, 0]), r: crownR * (0.74 + rand() * 0.16), seed: v.seed * 31 + b, color: mid, stretch: 0.86 });
    const a2 = a + (rand() - 0.5) * 1.2;
    blobs.push({ c: add3(end, [Math.cos(a2) * crownR * 0.6, -crownR * 0.12, Math.sin(a2) * crownR * 0.6]), r: crownR * (0.52 + rand() * 0.12), seed: v.seed * 31 + 40 + b, color: deep, stretch: 0.82 });
  }
  blobs.push({ c: [top[0], H - crownR * 0.95, top[2]], r: crownR * 1.08, seed: v.seed * 31 + 9, color: light, stretch: 0.9 });
  const extra = v.extra ?? 1;
  for (let e = 0; e < extra; e++) {
    const a = rand() * TAU;
    blobs.push({ c: [top[0] + Math.cos(a) * crownR * 0.75, H - crownR * (0.6 + rand() * 0.3), top[2] + Math.sin(a) * crownR * 0.75], r: crownR * 0.58, seed: v.seed * 31 + 20 + e, color: light, stretch: 0.9 });
  }
  if (lod === 0) ends.forEach((e, k) => twigsTo(add, e, blobs.filter((_, j) => j === k * 2 || j === k * 2 + 1), tr * 0.12, bark, random(v.seed + 70 + k), 2));
  const frame = frameOf(blobs.map((b) => ({ c: b.c, r: b.r, stretch: b.stretch, seed: b.seed })));
  // Дальний уровень — без мелких облаков (их закрывают соседние), силуэт держат крупные.
  crown(add, lod === 2 ? blobs.filter((b) => b.r >= crownR * 0.58) : blobs, lod, false, 'broad', { frame });
  return model;
}

/** Берёза: тонкий светлый ствол с тёмными пятнами, ветки вверх, лёгкая вытянутая крона. */
export function birch(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`birch_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const path = trunkPath(rand, H * 0.9, v.lean ?? 0.3, v.curve ?? 0.15, 0.25);
  const axis = spline(path, by(lod, 3, 2, 1));
  const tr = v.trunk ?? 0.16;
  add(groundShade(tube(axis, trunkRadii(axis, tr, 0.35, 1.3), by(lod, 8, 6, 5))), { color: pal(r.colors.bark) });
  // Тёмные «чечевички» на коре — короткие кольца чуть толще ствола.
  if (lod === 0) {
    const marks = random(v.seed + 3);
    const ys = Array.from({ length: v.marks ?? 7 }, () => 0.3 + marks() * H * 0.55).sort((a, b) => a - b);
    for (const y of ys) {
      const c = axisAt(axis, y), c2 = axisAt(axis, y + 0.07 + marks() * 0.08);
      const rr = tr * (1 - (0.65 * y) / H) * 1.06;
      add(tube([c, c2], [rr, rr], 8), { color: pal(r.colors.marks) });
    }
  }
  const crownStart = H * (v.crownStart ?? 0.45);
  const blobs: { c: Vec3; r: number; seed: number; color: string; stretch?: number }[] = [];
  const nb = v.blobs ?? 5;
  for (let b = 0; b < nb; b++) {
    const t = b / (nb - 1);
    const y = crownStart + (H - crownStart) * (0.2 + 0.62 * t);
    const c = axisAt(axis, Math.min(y, H * 0.9));
    const a = rand() * TAU;
    const out = (1 - t) * (v.crown ?? 1.1) * 0.7;
    blobs.push({ c: [c[0] + Math.cos(a) * out, y, c[2] + Math.sin(a) * out], r: (v.crown ?? 1.1) * (0.75 - 0.3 * t), seed: v.seed * 37 + b, color: pal(r.colors.leaves, b), stretch: 1.35 });
    // Тонкая ветка от ствола к комку.
    if (lod === 0 && t < 0.8) {
      const from = axisAt(axis, y - 0.6);
      add(tube([from, lerp3(from, blobs[b].c, 0.7)], [tr * 0.3, tr * 0.1], 4), { color: pal(r.colors.bark) });
    }
  }
  // Берёза — мелкие листья на свисающих веточках: карточки висят вниз почти без поворота.
  const frame = frameOf(blobs.map((b) => ({ c: b.c, r: b.r, stretch: b.stretch, seed: b.seed })));
  crown(add, lod === 2 ? blobs.filter((_, k) => k % 2 === 0) : blobs, lod, false, 'small', { frame, chaos: 0.12, density: 0.9, sizeK: 1.25 });
  return model;
}

/** Сухое дерево: серо-бурый ствол без листьев, 3 острые ветки, каждая раздваивается; обломанная верхушка. */
export function deadTree(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`dead_tree_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const path = trunkPath(rand, H * 0.82, v.lean ?? 0.3, 0.2, 0.25);
  const axis = spline(path, by(lod, 2, 1, 1));
  const tr = v.trunk ?? 0.22;
  add(tube(axis, trunkRadii(axis, tr, 0.45, 1.5), by(lod, 8, 6, 5), { wobble: lod === 0 ? roots(random(v.seed + 7), 4, 2) : undefined, capEnd: true }), { color: pal(r.colors.bark) });
  const nb = v.branches ?? 3;
  for (let b = 0; b < nb; b++) {
    const y = H * (0.45 + (0.35 * b) / Math.max(1, nb - 1)) + rand() * 0.3;
    const base = axisAt(axis, Math.min(y, H * 0.8));
    const a = (TAU * b) / nb + rand();
    const len = H * (0.42 + rand() * 0.14);
    const end = add3(base, [Math.cos(a) * len * 0.75, len * (0.55 + rand() * 0.3), Math.sin(a) * len * 0.75]);
    const mid = add3(lerp3(base, end, 0.5), [Math.cos(a + 1.3) * 0.15, -0.1, Math.sin(a + 1.3) * 0.15]);
    const br = tr * 0.45;
    add(tube(spline([base, mid, end], by(lod, 2, 1, 1)), lod === 0 ? [br, br * 0.7, br * 0.45, br * 0.25, 0] : [br, br * 0.4, 0], by(lod, 5, 4, 3)), { color: pal(r.colors.branch, b) });
    // Острые сучья на ветке: по два вблизи, по одному на среднем плане.
    for (let tw = 0; tw < by(lod, 2, 1, 0); tw++) {
      const twigBase = lerp3(base, end, 0.45 + tw * 0.25);
      const ta = a + (tw ? 1 : -1) * (0.7 + rand() * 0.8);
      const tEnd = add3(twigBase, [Math.cos(ta) * len * 0.3, len * (0.2 + rand() * 0.2), Math.sin(ta) * len * 0.3]);
      add(tube([twigBase, tEnd], [br * 0.35, 0], 4), { color: pal(r.colors.branch, b + 1) });
    }
  }
  return model;
}

/** Обгоревший пень: корни, остатки коры, чёрный верх и тлеющие угли по краю. */
export function stump(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`stump_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const R0 = v.radius as number;
  const seg = by(lod, 12, 8, 6);
  const wob = roots(rand, 5, 3);
  const prof = [-0.15, 0.0, 0.1, 0.25, H * 0.75, H].map((y, k) => ({ r: R0 * [1.25, 1.18, 1.0, 0.92, 0.9, 0.86][k], y }));
  const g = tube(prof.map((p) => [0, p.y, 0] as Vec3), prof.map((p) => p.r), seg, { wobble: (k, a) => wob(k, a) * (k === prof.length - 1 ? 0.92 + 0.12 * Math.sin(a * 3 + 1) : 1) });
  add(g, { color: pal(r.colors.bark) });
  // Верх — неровный обугленный срез.
  const topRand = random(v.seed + 3);
  const top = lathe([{ r: R0 * 0.86, y: H }, { r: R0 * 0.5, y: H + 0.05 + topRand() * 0.04 }, { r: 0, y: H + 0.02 }], seg);
  add(top, { color: pal(r.colors.char) });
  if (lod === 0) {
    // Угли: тонкое светящееся кольцо по краю среза.
    const ring: Vec3[] = [];
    for (let s = 0; s <= 10; s++) {
      const a = (TAU * s) / 10;
      ring.push([Math.cos(a) * R0 * 0.8, H + 0.015, Math.sin(a) * R0 * 0.8]);
    }
    add(tube(ring, ring.map(() => 0.025), 4), { color: pal(r.colors.ember), finish: 'glow' });
  }
  return model;
}

/** Упавшее бревно: лежит вдоль x, светлые срезы на торцах, мох сверху, обломок сучка. */
export function log(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`log_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const L = v.length as number, R0 = v.radius as number;
  const sink = 0.08;
  const n = by(lod, 6, 3, 2);
  const pts: Vec3[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    pts.push([-L / 2 + L * t, R0 - sink + Math.sin(Math.PI * t) * 0.04, Math.sin(Math.PI * t) * (v.bend ?? 0.12)]);
  }
  const radii = pts.map((_, k) => R0 * (1.08 - (0.16 * k) / n));
  const wob = random(v.seed + 9);
  const bumps = Array.from({ length: 40 }, () => 0.93 + wob() * 0.12);
  add(tube(pts, radii, by(lod, 10, 7, 5), { wobble: (k, a) => bumps[(k * 7 + Math.round(a * 3)) % bumps.length] }), { color: pal(r.colors.bark) });
  // Торцы — светлое дерево.
  const capSeg = by(lod, 10, 7, 5);
  for (const end of [0, pts.length - 1]) {
    const c = pts[end];
    const rr = radii[end] * 0.92;
    const dir = end === 0 ? -1 : 1;
    add(lathe([{ r: 0, y: 0 }, { r: rr, y: 0 }].reverse(), capSeg), { color: pal(r.colors.cut) }, compose(translate(c[0] + dir * 0.005, c[1], c[2]), rotateZ((-dir * Math.PI) / 2)));
  }
  if (lod < 2) {
    // Мох — приплюснутые комки по верху.
    const moss = v.moss ?? 2;
    for (let m = 0; m < moss; m++) {
      const t = 0.25 + rand() * 0.5;
      const c = lerp3(pts[0], pts[pts.length - 1], t);
      const g = foliageBlob(R0 * 0.9, by(lod, 8, 6, 5), 4, random(v.seed + 40 + m), { lumps: 3, amp: 0.2 });
      add(g, { color: pal(r.colors.moss, m) }, compose(translate(c[0], c[1] + R0 * 0.72, c[2] + Math.sin(Math.PI * t) * (v.bend ?? 0.12)), scale(1.4, 0.32, 0.95)));
    }
    // Сучок.
    const t = 0.6;
    const c = lerp3(pts[0], pts[pts.length - 1], t);
    add(tube([add3(c, [0, R0 * 0.6, 0]), add3(c, [0.25, R0 + 0.45, -0.2])], [R0 * 0.3, 0.02], 5), { color: pal(r.colors.bark) });
  }
  return model;
}

// ---------- кусты и тростник ----------

/** Куст: 3–5 комков листвы на коротких стеблях; ягодный — с красными ягодами. */
export function bush(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`bush_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const n = v.blobs ?? 4;
  const W = v.width ?? 1.4, H = v.height ?? 1.0;
  const blobs: { c: Vec3; r: number; seed: number; color: string; stretch?: number }[] = [];
  for (let b = 0; b < n; b++) {
    const a = (TAU * b) / n + rand() * 0.9;
    const d = b === 0 ? 0 : W * 0.28 * (0.7 + rand() * 0.5);
    const rr = (b === 0 ? 0.5 : 0.38 + rand() * 0.1) * W;
    blobs.push({ c: [Math.cos(a) * d, rr * 0.55 + (b === 0 ? H * 0.2 : 0), Math.sin(a) * d], r: rr, seed: v.seed * 41 + b, color: pal(r.colors.leaves, b), stretch: (H / W) * 1.35 });
  }
  if (lod === 0 && v.stems) {
    for (let s = 0; s < 4; s++) {
      const a = rand() * TAU;
      add(tube([[0, -0.1, 0], [Math.cos(a) * W * 0.3, H * 0.6, Math.sin(a) * W * 0.3]], [0.04, 0.015], 4), { color: pal(r.colors.stem) });
    }
  }
  crown(add, lod === 2 ? blobs.slice(0, 2) : blobs, lod, true);
  if (lod === 0 && v.berries) {
    const br = random(v.seed + 5);
    for (let k = 0; k < (v.berries as number); k++) {
      const b = pick(br, blobs);
      const a = br() * TAU, y = br() * 0.8 - 0.1;
      const d = unit3([Math.cos(a), y, Math.sin(a)]);
      const p = add3(b.c, [d[0] * b.r * 0.95, d[1] * b.r * (b.stretch ?? 1) * 0.95, d[2] * b.r * 0.95]);
      add(sphere(0.06, 4, 2), { color: pal(r.colors.berry) }, translate(p[0], p[1], p[2]));
    }
  }
  return model;
}

/** Тростник: пучок узких листьев-лент и стебли с бурыми початками. */
export function reed(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`reed_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const leaves = by(lod, v.leaves ?? 8, Math.ceil((v.leaves ?? 8) / 2), 3);
  for (let k = 0; k < leaves; k++) {
    const a = rand() * TAU;
    const tilt = 0.15 + rand() * 0.25;
    const base: Vec3 = [Math.cos(a) * 0.12 * rand(), -0.05, Math.sin(a) * 0.12 * rand()];
    const dir: Vec3 = [Math.cos(a) * tilt, 1, Math.sin(a) * tilt];
    add(softTwoSided(blade(base, dir, [-Math.sin(a), 0, Math.cos(a)], H * (0.6 + rand() * 0.35), 0.07, H * 0.12, by(lod, 3, 2, 1)), 0.5, grassTint(H, 0.55, 0.06)), { color: pal(r.colors.leaves, k), wind: true });
  }
  const heads = lod === 2 ? 1 : v.heads ?? 2;
  for (let k = 0; k < heads; k++) {
    const a = rand() * TAU;
    const top: Vec3 = [Math.cos(a) * 0.12, H * (0.85 + rand() * 0.15), Math.sin(a) * 0.12];
    add(tube([[0, -0.05, 0], top], [0.018, 0.012], 3), { color: pal(r.colors.leaves, 1) });
    const h0 = add3(top, [0, -0.32, 0]);
    add(tube([h0, lerp3(h0, top, 0.5), add3(top, [0, -0.02, 0])], [0.045, 0.05, 0.035], by(lod, 5, 4, 3), { capStart: true, capEnd: true }), { color: pal(r.colors.head) });
  }
  return model;
}

// ---------- камни ----------

/**
 * Раскраска камня по граням (стиль Genshin: крупные чистые плоскости, каждая чуть своего тона):
 * низ темнее (тень у земли), грани, смотрящие вверх, — под мхом (цвет мха вместо камня, по граням,
 * без лишней сетки). Множитель цвета вершин = нужный цвет / цвет краски.
 */
const frac = (x: number) => x - Math.floor(x);
function paintRock(g: Geo, stone: string, moss: string | null, mossFrom: number, rand: () => number, top: number): Geo {
  void rand;
  const sc = hexToRgb(stone), mc = moss ? hexToRgb(moss) : null;
  const c: number[] = [];
  for (let t = 0; t < g.i.length; t += 3) {
    const ids = [g.i[t], g.i[t + 1], g.i[t + 2]];
    const P = (k: number): Vec3 => [g.p[k * 3], g.p[k * 3 + 1], g.p[k * 3 + 2]];
    const fn = unit3(cross3(sub3(P(ids[1]), P(ids[0])), sub3(P(ids[2]), P(ids[0]))));
    const ny = fn[1];
    // Свой тон у каждого скола (плоские грани с одной нормалью), гладкие места — без пятен.
    const flat = [1, 2].every((j) => Math.abs(g.n[ids[j] * 3] - g.n[ids[0] * 3]) + Math.abs(g.n[ids[j] * 3 + 1] - g.n[ids[0] * 3 + 1]) + Math.abs(g.n[ids[j] * 3 + 2] - g.n[ids[0] * 3 + 2]) < 1e-4);
    const face = flat ? 0.93 + 0.13 * frac(Math.sin(fn[0] * 91.7 + fn[1] * 47.3 + fn[2] * 13.1) * 4375.5) : 1;
    const yMid = (g.p[ids[0] * 3 + 1] + g.p[ids[1] * 3 + 1] + g.p[ids[2] * 3 + 1]) / 3;
    const m = mc ? Math.min(1, Math.max(0, (ny - mossFrom) / 0.18)) * Math.min(1, Math.max(0, (yMid / Math.max(0.01, top) - 0.25) / 0.3)) : 0;
    for (const id of ids) {
      const y = g.p[id * 3 + 1];
      const ao = 0.62 + 0.38 * Math.min(1, Math.max(0, (y + 0.1) / Math.max(0.3, top * 0.55)));
      for (let a = 0; a < 3; a++) {
        const want = sc[a] * (1 - m) + (mc ? mc[a] * m : 0);
        // Свет тёплый, тень холодная: грани вверх чуть желтее, вниз — синее.
        const temp = a === 0 ? 1 + 0.04 * ny : a === 2 ? 1 - 0.05 * ny : 1;
        c[id * 3 + a] = (want / Math.max(0.01, sc[a])) * face * ao * temp;
      }
    }
  }
  return { ...g, c };
}

/** Камень или валун: рубленые грани (срезы плоскостями), сидит в земле; у мшистого — мох на верхних гранях. */
export function rock(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`${r.kind ?? 'rock'}_${v.letter}_lod${lod}`);
  const size = v.size as Vec3;
  const pieces = (v.pieces as { at: Vec3; size: Vec3; seed: number; color?: number; tilt?: number }[] | undefined) ?? [{ at: [0, 0, 0], size, seed: v.seed }];
  pieces.forEach((pc, k) => {
    // Срезов больше, чем сегментов на них: камень читается крупными плоскостями, а не «картошкой».
    const g = chiseledRock(pc.size, random(pc.seed), { segments: by(lod, (v.segments ?? 10) + 2, 8, 6), rowsN: by(lod, (v.rows ?? 6) + 1, 5, 4), cuts: by(lod, (v.cuts ?? 5) + 3, (v.cuts ?? 5) + 1, 4), sink: v.sink ?? 0.15, round: 0.05, boxy: v.boxy ?? 0.6 });
    const m = compose(translate(pc.at[0], pc.at[1], pc.at[2]), rotateY(random(pc.seed + 1)() * TAU), rotateZ(pc.tilt ?? 0));
    const stone = pal(r.colors.stone, (pc.color ?? k) + (v.colorShift ?? 0));
    const moss = v.moss && r.colors.moss ? pal(r.colors.moss) : null;
    add(paintRock(g, stone, moss, k === 0 ? 0.5 : 0.62, random(pc.seed + 77), pc.size[1]), { color: stone }, m);
  });
  return model;
}

// ---------- заросли и изгородь (головоломки «сжечь» и «прорубить») ----------

/** Колючие заросли: плотный клубок тёмных ветвей и листвы, сухие жёлтые концы и шипы — видно, что горит. */
export function thicket(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`thicket_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const W = v.width as number, H = v.height as number;
  const blobs = Array.from({ length: 4 }, (_, b) => {
    const a = (TAU * b) / 4 + rand() * 0.6;
    const d = b === 0 ? 0 : W * 0.26;
    return { c: [Math.cos(a) * d, H * 0.38, Math.sin(a) * d] as Vec3, r: W * (b === 0 ? 0.3 : 0.24), seed: v.seed * 3 + b, color: pal(r.colors.leaves, b), stretch: (H / W) * 1.9 };
  });
  crown(add, lod === 2 ? blobs.slice(0, 2) : blobs, lod, true);
  const twigs = by(lod, v.twigs ?? 26, 10, 0);
  for (let k = 0; k < twigs; k++) {
    const a = rand() * TAU, d = W * 0.15 * rand();
    const base: Vec3 = [Math.cos(a) * d, -0.1, Math.sin(a) * d];
    const out = W * (0.38 + rand() * 0.2);
    const end: Vec3 = [Math.cos(a) * out, H * (0.5 + rand() * 0.55), Math.sin(a) * out];
    const mid = add3(lerp3(base, end, 0.55), [(rand() - 0.5) * 0.5, 0.2, (rand() - 0.5) * 0.5]);
    add(tube([base, mid, end], [0.05, 0.03, 0], lod === 0 ? 4 : 3), { color: pal(r.colors.branch, k) });
    // Сухой жёлтый кончик и шип.
    if (lod === 0 && k % 2 === 0) {
      const tipDir = unit3([end[0] - mid[0], end[1] - mid[1], end[2] - mid[2]]);
      add(tube([end, add3(end, mul3(tipDir, 0.35))], [0.04, 0], 4), { color: pal(r.colors.dry, k) });
      const thorn = lerp3(mid, end, 0.5);
      add(tube([thorn, add3(thorn, [Math.cos(a + 1.6) * 0.14, 0.08, Math.sin(a + 1.6) * 0.14])], [0.02, 0], 3), { color: pal(r.colors.dry, 0) });
    }
  }
  return model;
}

/** Колючая изгородь: секция вдоль x (length м): колья, переплетённые жерди, колючие ветки между ними. */
export function hedge(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`hedge_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const L = v.length as number, H = v.height as number;
  const stakes = 3;
  for (let s = 0; s < stakes; s++) {
    const x = -L / 2 + (L * (s + 0.5)) / stakes;
    add(tube([[x, -0.2, 0], [x + (rand() - 0.5) * 0.1, H * 1.05, 0]], [0.07, 0.05], by(lod, 6, 5, 4), { capEnd: true }), { color: pal(r.colors.stake) });
  }
  for (const y of [H * 0.35, H * 0.7]) {
    const pts: Vec3[] = [];
    for (let k = 0; k <= 6; k++) pts.push([-L / 2 + (L * k) / 6, y + Math.sin(k * 1.7) * 0.05, (k % 2 ? 1 : -1) * 0.08]);
    if (lod < 2) add(tube(pts, pts.map(() => 0.035), 4), { color: pal(r.colors.stake, 1) });
  }
  const blobs = [-0.3, 0.32].map((x, b) => ({ c: [x * L, H * 0.42, (rand() - 0.5) * 0.2] as Vec3, r: L * 0.3, seed: v.seed * 5 + b, color: pal(r.colors.leaves, b), stretch: 0.85 }));
  crown(add, blobs, lod, true);
  const twigs = by(lod, 16, 6, 0);
  for (let k = 0; k < twigs; k++) {
    const x = (rand() - 0.5) * L;
    const a = rand() * TAU;
    const base: Vec3 = [x, H * (0.2 + rand() * 0.6), 0];
    const end = add3(base, [Math.cos(a) * 0.4, 0.2 + rand() * 0.4, Math.sin(a) * 0.45]);
    add(tube([base, end], [0.03, 0], 3), { color: pal(k % 3 === 0 ? r.colors.dry : r.colors.branch, k) });
  }
  return model;
}

// ---------- мелочь под ногами ----------

/**
 * Травинки пучка: тонкие изогнутые ленты веером от одной точки (или по площадке radius), у корня
 * темнее, к кончику светлее; нормали смотрят в небо — пучок освещён как земля под ним.
 */
function blades(add: (g: any, p: Paint, m?: Mat4) => void, rand: () => number, o: { n: number; H: number; width: number; colors: string[]; radius: number; steps: number; lean: number; low?: number }) {
  for (let k = 0; k < o.n; k++) {
    const a = rand() * TAU;
    const d = o.radius * Math.sqrt(rand());
    const base: Vec3 = [Math.cos(a) * d, -0.03, Math.sin(a) * d];
    // Травинки клонятся наружу от середины пучка и немного в случайную сторону.
    const out = Math.atan2(base[2], base[0]) + (rand() - 0.5) * 1.4;
    const tilt = o.lean * (0.4 + rand() * 0.8);
    const h = o.H * (0.55 + rand() * 0.45);
    const dir: Vec3 = [Math.cos(out) * tilt, 1, Math.sin(out) * tilt];
    const side: Vec3 = [-Math.sin(out + 0.6), 0, Math.cos(out + 0.6)];
    const g = blade(base, dir, side, h, o.width * (0.8 + rand() * 0.4), h * (0.15 + rand() * 0.25), o.steps);
    add(softTwoSided(g, 0.75, grassTint(o.H, o.low ?? 0.62, 0.14)), { color: pal(o.colors, k), wind: true });
  }
}

/** Пучок травы: травинки веером, у лугового — метёлки, у сухого — светлый цвет. */
export function grass(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`grass_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const H = v.height as number;
  const colors = (v.colors ?? r.colors.blades) as string[];
  blades(add, rand, { n: v.blades ?? 9, H, width: v.width ?? 0.06, colors, radius: 0.08, steps: 3, lean: 0.45 });
  for (let k = 0; k < (v.seedHeads ?? 0); k++) {
    const a = rand() * TAU;
    const top: Vec3 = [Math.cos(a) * 0.1, H * (1.1 + rand() * 0.25), Math.sin(a) * 0.1];
    add(tube([[0, -0.03, 0], top], [0.008, 0.006], 3), { color: pal(colors, 0) });
    add(tube([top, add3(top, [Math.cos(a) * 0.03, 0.14, Math.sin(a) * 0.03])], [0.022, 0], 4), { color: pal(r.colors.seed) });
  }
  return model;
}

/**
 * Ковёр травы (стиль Genshin): площадка radius с густой травой — из таких площадок сплошь
 * сложен луг вокруг героя (data/clutter.json → field). Цвет пучка подкрашивается под землю.
 */
export function grassPatch(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`grass_patch_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const colors = (v.colors ?? r.colors.blades) as string[];
  blades(add, rand, { n: by(lod, v.blades ?? 30, Math.round((v.blades ?? 30) * 0.45), 8), H: v.height as number, width: (v.width ?? 0.05) * by(lod, 1, 1.4, 1.9), colors, radius: v.radius ?? 0.38, steps: by(lod, 2, 2, 1), lean: 0.55, low: 0.8 });
  if (lod === 0) {
    for (let k = 0; k < (v.flowers ?? 0); k++) {
      const a = rand() * TAU, d = (v.radius ?? 0.38) * Math.sqrt(rand());
      const top: Vec3 = [Math.cos(a) * d, (v.height as number) * (0.8 + rand() * 0.3), Math.sin(a) * d];
      add(tube([[top[0], -0.02, top[2]], top], [0.006, 0.005], 3), { color: pal(colors, 0) });
      add(petalDisc(0.035, 5), { color: pal(r.colors.petal, k) }, compose(translate(top[0], top[1], top[2]), rotateX((rand() - 0.5) * 0.5), rotateY(rand() * TAU)));
    }
  }
  return model;
}

/** Цветы: несколько стеблей с плоскими звёздочками-цветками над пучком листьев. */
export function flowers(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`flowers_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const n = v.count ?? 4;
  for (let k = 0; k < 3; k++) {
    const a = rand() * TAU;
    add(blade([0, -0.02, 0], [Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6], [-Math.sin(a), 0, Math.cos(a)], 0.18, 0.05, 0.05, 1), { color: pal(r.colors.leaves, k) });
  }
  for (let k = 0; k < n; k++) {
    const a = rand() * TAU, d = 0.06 + rand() * 0.12;
    const top: Vec3 = [Math.cos(a) * d, (v.height as number) * (0.7 + rand() * 0.3), Math.sin(a) * d];
    add(tube([[0, -0.02, 0], top], [0.01, 0.007], 3), { color: pal(r.colors.leaves, 0) });
    add(petalDisc(v.petal ?? 0.045, v.petals ?? 6), { color: pal(v.petalColor ?? r.colors.petal) }, compose(translate(top[0], top[1], top[2]), rotateX((rand() - 0.5) * 0.6), rotateY(rand() * TAU)));
    add(sphere(0.018, 4, 2), { color: pal(v.centerColor ?? r.colors.center) }, translate(top[0], top[1] + 0.012, top[2]));
  }
  return model;
}

/** Папоротник: 5–7 перистых листьев дугой от центра. */
export function fern(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`fern_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  const n = v.fronds ?? 6;
  const L = v.length as number;
  for (let k = 0; k < n; k++) {
    const a = (TAU * k) / n + rand() * 0.6;
    const rise = 0.55 + rand() * 0.4;
    const pts: Vec3[] = [];
    // Вайя поднимается круто и свисает к концу: дуга, а не звезда на земле.
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const out = L * t * (0.55 + 0.45 * t);
      pts.push([Math.cos(a) * out, L * rise * (1.6 * t - 1.2 * t * t) + 0.02, Math.sin(a) * out]);
    }
    // Лист папоротника темнее к середине куста, светлее к кончику; свет — «как у земли».
    add(softTwoSided(frond(pts, [0, 1, 0], v.width ?? 0.22, v.teeth ?? 4), 0.45, (p) => {
      const t = Math.min(1, Math.hypot(p[0], p[2]) / L);
      const k = 0.68 + 0.4 * t;
      return [k * (1 + 0.06 * t), k, k * (1 - 0.05 * t)];
    }), { color: pal(r.colors.leaves, k), wind: true });
  }
  return model;
}

/** Грибы: 2–3 гриба разной высоты; красный — с белыми точками. */
export function mushroom(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`mushroom_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  for (let k = 0; k < (v.count ?? 2); k++) {
    const a = rand() * TAU, d = k === 0 ? 0 : 0.08 + rand() * 0.06;
    const h = (v.height as number) * (k === 0 ? 1 : 0.55 + rand() * 0.3);
    const cr = h * (v.cap ?? 0.7);
    const at: Vec3 = [Math.cos(a) * d, 0, Math.sin(a) * d];
    add(lathe([{ r: 0, y: -0.02 }, { r: h * 0.16, y: -0.02 }, { r: h * 0.12, y: h * 0.8 }], 5), { color: pal(r.colors.stem) }, translate(at[0], at[1], at[2]));
    add(lathe([{ r: 0, y: h * 0.7 }, { r: cr, y: h * 0.72 }, { r: cr * 0.85, y: h * 0.9 }, { r: 0, y: h * 1.08 }], 7), { color: pal(v.capColor ?? r.colors.cap) }, translate(at[0], at[1], at[2]));
    if (v.dots) {
      for (let s = 0; s < 3; s++) {
        const b = s * 2.1 + rand();
        add(sphere(cr * 0.14, 4, 2), { color: pal(r.colors.stem) }, compose(translate(at[0] + Math.cos(b) * cr * 0.55, h * 0.99, at[2] + Math.sin(b) * cr * 0.55), scale(1, 0.4, 1)));
      }
    }
  }
  return model;
}

/** Галька: 4–6 мелких камешков кучкой (у края троп и у воды). */
export function pebbles(r: R, v: R, lod: Lod): Model {
  const { model, add } = createModel(`pebbles_${v.letter}_lod${lod}`);
  const rand = random(v.seed);
  for (let k = 0; k < (v.count ?? 5); k++) {
    const a = rand() * TAU, d = k === 0 ? 0 : 0.12 + rand() * 0.22;
    const s = 0.08 + rand() * 0.12;
    const g = rockGeo([s * 1.4, s * 0.8, s * 1.1], random(v.seed + k * 7), { segments: 5, rowsN: 3, cuts: 2, sink: s * 0.25, round: 0.15 });
    add(g, { color: pal(r.colors.stone, k) }, compose(translate(Math.cos(a) * d, 0, Math.sin(a) * d), rotateY(rand() * TAU)));
  }
  return model;
}

/** Функции форм по полю shape рецепта. */
export const NATURE_SHAPES: Record<string, (r: R, v: R, lod: Lod) => Model> = {
  pine, spruce, oak, birch, dead_tree: deadTree, stump, log, bush, reed, rock, thicket, hedge, grass, grass_patch: grassPatch, flowers, fern, mushroom, pebbles,
};

void merge;
void warp;
void smoothNormals;
