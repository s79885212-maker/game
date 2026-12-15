// Листва в стиле Genshin: крона — облако «карточек» (квадов) с рисованным пучком листьев
// (tools/models/textures.ts) и прозрачными краями. Чтобы облако светилось как один мягкий объём,
// а не как куча плоскостей, нормали карточек «сферические»: смотрят от центра комка и от центра
// всей кроны, а не по плоскости карточки. Тогда toon-свет даёт на кроне ровные пятна света и тени,
// как на рисованном дереве. Внутри — тёмная сердцевина (без дыр насквозь), цвет вершин темнеет
// к низу и к середине кроны (мягкая тень от самой кроны) и чуть гуляет от карточки к карточке.
//
// Карточки двусторонние за счёт сетки (две копии с разным порядком вершин и одинаковыми нормалями):
// так одинаково выглядит в песочнице, в Unity и в снимках, и свет на изнанке не переворачивается.

import type { Geo, Vec3 } from './mesh.ts';
import { random } from './mesh.ts';
import { add3, cross3, dot3, foliageBlob, merge, mul3, sub3, TAU, unit3, warp, len3 } from './organic.ts';
import type { Region } from './textures.ts';
import { SOLID_UV } from './textures.ts';

/** Цвет тени листвы (множитель к цвету краски): холоднее и темнее, как у рисованной кроны. */
const SHADOW: Vec3 = [0.5, 0.64, 0.7];

/** Крона целиком: от неё считаются сферические нормали и тень внутри. */
export interface CrownFrame {
  c: Vec3;
  /** Полуоси эллипсоида кроны (x, y, z). */
  r: Vec3;
}

/** Комок кроны (облако карточек): центр, радиус, вытянутость по y. */
export interface Clump {
  c: Vec3;
  r: number;
  stretch?: number;
  seed: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Нормаль «облаком»: от центра кроны и от центра комка (доля local), с учётом сплюснутости. */
export function cloudNormal(p: Vec3, frame: CrownFrame, clump?: { c: Vec3; r: number; stretch?: number }, local = 0.45): Vec3 {
  const g = unit3([(p[0] - frame.c[0]) / frame.r[0], (p[1] - frame.c[1]) / frame.r[1], (p[2] - frame.c[2]) / frame.r[2]]);
  if (!clump) return g;
  const s = clump.stretch ?? 1;
  const l = unit3([(p[0] - clump.c[0]) / clump.r, (p[1] - clump.c[1]) / (clump.r * s), (p[2] - clump.c[2]) / clump.r]);
  return unit3(lerpV(g, l, local));
}

/** Множитель цвета листвы в точке: темнее внутри и снизу кроны, светлее и теплее на макушке. */
export function cloudTint(p: Vec3, n: Vec3, frame: CrownFrame, jitter: Vec3 = [1, 1, 1]): Vec3 {
  const q: Vec3 = [(p[0] - frame.c[0]) / frame.r[0], (p[1] - frame.c[1]) / frame.r[1], (p[2] - frame.c[2]) / frame.r[2]];
  const out = clamp01(len3(q)); // 0 — середина, 1 — край
  const up = clamp01(q[1] * 0.5 + 0.5); // 0 — низ кроны, 1 — макушка
  const ao = clamp01(0.25 + 0.45 * out + 0.35 * up + 0.1 * n[1]);
  const c = lerpV(SHADOW, [1, 1, 1], ao);
  // Макушка под солнцем — чуть теплее (желтее), низ — чуть холоднее.
  const warm = clamp01((up - 0.6) / 0.4) * 0.08;
  return [c[0] * jitter[0] * (1 + warm), c[1] * jitter[1] * (1 + warm * 0.4), c[2] * jitter[2] * (1 - warm)];
}

/** Одна карточка: центр, ось «вниз по картинке» (down), ось «вправо» (right), полуразмеры. */
interface Card {
  at: Vec3;
  right: Vec3;
  down: Vec3;
  hw: number;
  hh: number;
  jitter: Vec3;
}

/** Карточки → сетка с uv участка, сферическими нормалями и цветом вершин; две стороны. */
export function cardsGeo(cards: Card[], region: Region, normal: (p: Vec3) => Vec3, tint: (p: Vec3, n: Vec3, j: Vec3) => Vec3): Geo {
  const g: Geo = { p: [], n: [], i: [], uv: [], c: [] };
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const cd of cards) {
    const base = g.p.length / 3;
    for (const [sx, sy] of corners) {
      const p = add3(cd.at, add3(mul3(cd.right, sx * cd.hw), mul3(cd.down, sy * cd.hh)));
      const n = normal(p);
      g.p.push(...p);
      g.n.push(...n);
      g.uv!.push(sx < 0 ? region.u0 : region.u1, sy < 0 ? region.v0 : region.v1);
      g.c!.push(...tint(p, n, cd.jitter));
    }
    g.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  // Изнанка: те же вершины, обратный порядок, те же нормали (свет не переворачивается).
  const front = g.p.length / 3;
  g.p.push(...g.p.slice(0, front * 3));
  g.n.push(...g.n.slice(0, front * 3));
  g.uv!.push(...g.uv!.slice(0, front * 2));
  g.c!.push(...g.c!.slice(0, front * 3));
  const tris = g.i.length;
  for (let t = 0; t < tris; t += 3) g.i.push(front + g.i[t], front + g.i[t + 2], front + g.i[t + 1]);
  return g;
}

/** Случайная тряска оттенка карточки (±5%): крона не выглядит залитой одним цветом. */
const hueJitter = (rand: () => number): Vec3 => {
  const k = (rand() - 0.5) * 0.1;
  const y = (rand() - 0.5) * 0.08;
  return [1 + k + y, 1 + k * 0.6, 1 + k - y];
};

/** Оси карточки: картинка смотрит «вниз» по направлению down, плоскость — с нормалью около face. */
function cardAxes(face: Vec3, want: Vec3, spin: number): { right: Vec3; down: Vec3 } {
  let d = sub3(want, mul3(face, dot3(want, face)));
  if (len3(d) < 0.15) d = sub3([1, 0, 0], mul3(face, face[0]));
  d = unit3(d);
  let r = unit3(cross3(face, d));
  // Поворот в плоскости на spin.
  const cs = Math.cos(spin), sn = Math.sin(spin);
  const down = unit3(add3(mul3(d, cs), mul3(r, sn)));
  r = unit3(cross3(face, down));
  return { right: r, down };
}

export interface CloudOptions {
  /** Сколько карточек на комок. */
  count: number;
  /** Размер карточки (доля радиуса комка). */
  size: number;
  /** Как далеко от центра комка (доля радиуса): от in до out. */
  inner?: number;
  outer?: number;
  /** Отношение высоты к ширине карточки (по участку атласа). */
  aspect?: number;
  /** 0 — листья свисают вниз по миру, 1 — повёрнуты как попало. */
  chaos?: number;
  /** Доля «сферичности» по комку (остальное — по всей кроне). */
  local?: number;
}

/** Облако карточек для одного комка кроны. */
export function clumpCards(cl: Clump, frame: CrownFrame, region: Region, o: CloudOptions): Geo {
  const rand = random(cl.seed);
  const s = cl.stretch ?? 1;
  const cards: Card[] = [];
  const n = o.count;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const off = rand() * TAU;
  for (let k = 0; k < n; k++) {
    // Точки на сфере «подсолнухом» (ровно), с тряской; низ комка реже — снизу листья не видны.
    const y = 1 - (2 * (k + 0.5)) / n;
    const rr = Math.sqrt(1 - y * y);
    const a = off + k * golden;
    let dir: Vec3 = unit3([Math.cos(a) * rr + (rand() - 0.5) * 0.3, y + (rand() - 0.5) * 0.3, Math.sin(a) * rr + (rand() - 0.5) * 0.3]);
    if (dir[1] < -0.55 && rand() < 0.5) dir = unit3([dir[0], -dir[1] * 0.3, dir[2]]);
    const d = (o.inner ?? 0.45) + ((o.outer ?? 0.85) - (o.inner ?? 0.45)) * rand();
    const at: Vec3 = [cl.c[0] + dir[0] * cl.r * d, cl.c[1] + dir[1] * cl.r * d * s, cl.c[2] + dir[2] * cl.r * d];
    // Карточка смотрит наружу (с разбросом), картинка «висит» вниз по миру.
    const face = unit3(add3(dir, [(rand() - 0.5) * 0.9, (rand() - 0.5) * 0.6 + 0.15, (rand() - 0.5) * 0.9]));
    const chaos = o.chaos ?? 0.35;
    const { right, down } = cardAxes(face, [0, -1, 0], (rand() - 0.5) * Math.PI * 2 * chaos);
    const size = cl.r * o.size * (0.8 + rand() * 0.4);
    cards.push({ at, right, down, hw: size / 2, hh: (size / 2) * (o.aspect ?? 1), jitter: hueJitter(rand) });
  }
  return cardsGeo(cards, region, (p) => cloudNormal(p, frame, cl, o.local ?? 0.4), (p, nn, j) => cloudTint(p, nn, frame, j));
}

/**
 * Тёмная сердцевина комка: гладкий низкополигональный ком внутри облака, uv — сплошная полоса атласа
 * (тот же материал, что у листьев). Закрывает просветы насквозь и даёт кроне плотность.
 */
export function clumpCore(cl: Clump, frame: CrownFrame, k: number, segments: number, rows: number): Geo {
  const g = foliageBlob(cl.r * k, segments, rows, random(cl.seed + 5), { lumps: 4, amp: 0.2 });
  const s = cl.stretch ?? 1;
  const placed = warp(g, (v) => [cl.c[0] + v[0], cl.c[1] + v[1] * s, cl.c[2] + v[2]]);
  const n: number[] = [], c: number[] = [], uv: number[] = [];
  for (let v = 0; v < placed.p.length; v += 3) {
    const p: Vec3 = [placed.p[v], placed.p[v + 1], placed.p[v + 2]];
    const nn = cloudNormal(p, frame, cl, 0.4);
    n.push(...nn);
    const t = cloudTint(p, nn, frame);
    c.push(t[0] * 0.75, t[1] * 0.75, t[2] * 0.75);
    uv.push(...SOLID_UV);
  }
  return { p: placed.p, n, i: placed.i, uv, c };
}

/** Рамка кроны по комкам: центр и полуоси охватывающего эллипсоида. */
export function frameOf(clumps: Clump[]): CrownFrame {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const cl of clumps) {
    const r: Vec3 = [cl.r, cl.r * (cl.stretch ?? 1), cl.r];
    for (let a = 0; a < 3; a++) (lo[a] = Math.min(lo[a], cl.c[a] - r[a])), (hi[a] = Math.max(hi[a], cl.c[a] + r[a]));
  }
  return { c: mul3(add3(lo, hi), 0.5), r: [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2] };
}

/** Вся крона: облака карточек и сердцевины комков одним куском (один материал). */
export function cloudCrown(clumps: Clump[], region: Region, o: CloudOptions, core: { k: number; segments: number; rows: number } | null, frame = frameOf(clumps)): Geo {
  const parts: Geo[] = [];
  for (const cl of clumps) {
    if (core) parts.push(clumpCore(cl, frame, core.k, core.segments, core.rows));
    parts.push(clumpCards(cl, frame, region, o));
  }
  return merge(...parts);
}

// ---------- хвоя ----------

/**
 * Ярус сосны: «тарелка» из кистей хвои. Карточки кистей растут от оси наружу и вверх (кончик
 * картинки — наружу), плоскость лежит почти горизонтально — получается пушистая лапа, как в
 * рисованных соснах. Нормали — от сплюснутого эллипсоида яруса: сверху ярус светлый, снизу тёмный.
 */
export function pineTier(c: Vec3, r: number, h: number, count: number, rand: () => number, region: Region, frame: CrownFrame, sizeK = 1): Geo {
  const cards: Card[] = [];
  const tierFrame: CrownFrame = { c: [c[0], c[1] + h * 0.15, c[2]], r: [r, h * 0.6, r] };
  for (let k = 0; k < count; k++) {
    const a = (TAU * k) / count + rand() * 0.5;
    const radial: Vec3 = [Math.cos(a), 0, Math.sin(a)];
    const tang: Vec3 = [-Math.sin(a), 0, Math.cos(a)];
    const ring = k % 3; // три кольца: внутреннее выше и круче, внешнее ниже и положе
    const out = r * (0.32 + 0.24 * ring + rand() * 0.1);
    const tilt = (0.75 - 0.22 * ring) + (rand() - 0.5) * 0.3; // угол кисти вверх
    const upDir = unit3(add3(mul3(radial, Math.cos(tilt)), [0, Math.sin(tilt), 0]));
    const len = r * (0.75 - 0.12 * ring) * (0.85 + rand() * 0.3) * sizeK;
    const at = add3(add3(c, mul3(radial, out)), [0, h * (0.25 - 0.18 * ring) + (rand() - 0.5) * h * 0.2, 0]);
    // Плоскость кисти: вдоль кисти и по касательной, с наклоном вокруг оси кисти.
    const roll = (rand() - 0.5) * 1.2;
    const side = unit3(add3(mul3(tang, Math.cos(roll)), [0, Math.sin(roll) * 0.6, 0]));
    const down = mul3(upDir, -1);
    cards.push({ at: add3(at, mul3(upDir, len * 0.3)), right: side, down, hw: len * 0.42, hh: len / 2, jitter: hueJitter(rand) });
  }
  // Верхняя кисть яруса — торчит вверх.
  for (let k = 0; k < 2; k++) {
    const a = rand() * TAU;
    cards.push({ at: add3(c, [0, h * 0.45, 0]), right: [Math.cos(a), 0, Math.sin(a)], down: [0, -1, 0], hw: r * 0.3 * sizeK, hh: r * 0.38 * sizeK, jitter: hueJitter(rand) });
  }
  return cardsGeo(cards, region, (p) => unit3(lerpV(cloudNormal(p, tierFrame), cloudNormal(p, frame), 0.35)), (p, n, j) => {
    const t = cloudTint(p, n, tierFrame, j);
    const g = cloudTint(p, n, frame);
    return [t[0] * (0.55 + 0.45 * g[0]), t[1] * (0.55 + 0.45 * g[1]), t[2] * (0.55 + 0.45 * g[2])];
  });
}

/**
 * Ярус ели: лапы от оси наружу и чуть вниз (картинка лапы: основание слева, кончик справа).
 * Лапа лежит почти горизонтально, кончик свисает. Нормали — от конуса ели: наружу и вверх.
 */
export function spruceTier(c: Vec3, r: number, h: number, count: number, droop: number, rand: () => number, region: Region, frame: CrownFrame, sizeK = 1): Geo {
  const cards: Card[] = [];
  for (let k = 0; k < count; k++) {
    const a = (TAU * k) / count + rand() * 0.4;
    const radial: Vec3 = [Math.cos(a), 0, Math.sin(a)];
    const tang: Vec3 = [-Math.sin(a), 0, Math.cos(a)];
    const dr = droop + (rand() - 0.5) * 0.25 + (k % 2) * 0.15;
    const along = unit3(add3(mul3(radial, Math.cos(dr)), [0, -Math.sin(dr), 0]));
    const len = r * (0.95 + rand() * 0.2) * sizeK;
    const y = (k % 2) * h * 0.25 + (rand() - 0.5) * h * 0.15;
    const at = add3(add3(c, mul3(along, len * 0.5)), [0, y, 0]);
    const roll = (rand() - 0.5) * 0.5;
    const across = unit3(add3(mul3(tang, Math.cos(roll)), [0, Math.sin(roll), 0]));
    // Картинка: u — вдоль лапы (основание у оси), v — поперёк.
    cards.push({ at, right: along, down: across, hw: len / 2, hh: len * 0.28, jitter: hueJitter(rand) });
  }
  const coneN = (p: Vec3): Vec3 => {
    const d = sub3(p, [frame.c[0], p[1], frame.c[2]]);
    const rad = len3(d) > 1e-6 ? unit3(d) : ([1, 0, 0] as Vec3);
    return unit3(lerpV(unit3(add3(rad, [0, 0.75, 0])), cloudNormal(p, frame), 0.3));
  };
  return cardsGeo(cards, region, coneN, (p, n, j) => {
    const t = cloudTint(p, n, frame, j);
    // Ближе к стволу — темнее (тень от верхних лап).
    const d = Math.hypot(p[0] - c[0], p[2] - c[2]) / (r || 1);
    const k = 0.62 + 0.38 * clamp01(d);
    return [t[0] * k, t[1] * k, t[2] * k];
  });
}

// ---------- трава и низкая зелень ----------

/**
 * Сетка из doubleSided (передняя половина вершин, потом изнанка) → обе стороны с одной нормалью,
 * наклонённой к небу на долю up. Так пучок травы освещён как земля под ним (а не пятнами по
 * травинкам), и стык травы с землёй не виден. tint(p) — цвет вершины.
 */
export function softTwoSided(g: Geo, up: number, tint: (p: Vec3) => Vec3): Geo {
  const half = g.p.length / 6;
  const n = g.n.slice();
  for (let v = 0; v < half; v++) {
    const m = unit3(lerpV([g.n[v * 3], g.n[v * 3 + 1], g.n[v * 3 + 2]], [0, 1, 0], up));
    const flipUp = m[1] < 0 ? -1 : 1; // смотрим в сторону неба
    for (const k of [v, v + half]) (n[k * 3] = m[0] * flipUp), (n[k * 3 + 1] = m[1] * flipUp), (n[k * 3 + 2] = m[2] * flipUp);
  }
  const c: number[] = [];
  for (let v = 0; v < g.p.length; v += 3) c.push(...tint([g.p[v], g.p[v + 1], g.p[v + 2]]));
  return { p: g.p, n, i: g.i, c };
}

/**
 * Цвет травинки по высоте: у корня темнее и холоднее (тень в густой траве), к кончику светлее и
 * теплее — как у рисованной травы. top — высота пучка.
 */
export function grassTint(top: number, low = 0.5, warm = 0.1): (p: Vec3) => Vec3 {
  return (p) => {
    const t = clamp01(p[1] / Math.max(0.01, top));
    const k = low + (1 - low) * Math.pow(t, 0.8);
    return [k * (1 + warm * t * t), k * (1 + warm * 0.35 * t * t), k * (1 - warm * 0.6 * t) * (1 - 0.12 * (1 - t))];
  };
}

// ---------- пышная ель (раунд 3) ----------

/** Нормаль «конусом ели»: наружу от оси и вверх (сверху лапы светлые), с долей общего облака кроны. */
export function coneNormal(p: Vec3, frame: CrownFrame, up = 0.75): Vec3 {
  const d = sub3(p, [frame.c[0], p[1], frame.c[2]]);
  const rad = len3(d) > 1e-6 ? unit3(d) : ([1, 0, 0] as Vec3);
  return unit3(lerpV(unit3(add3(rad, [0, up, 0])), cloudNormal(p, frame), 0.3));
}

/**
 * Сердцевина яруса ели — «юбка» (conTier из organic.ts) с uv сплошной полосы атласа и светотенью:
 * снаружи и сверху светлее, у ствола и снизу — в тени. Даёт ярусу плотный силуэт с рваным краем,
 * поэтому сквозь ель не видно неба и ярусы читаются ступенями, как у рисованных елей.
 */
export function skirtCore(skirt: Geo, at: Vec3, r: number, frame: CrownFrame, dark = 0.8): Geo {
  const n: number[] = [], c: number[] = [], uv: number[] = [], p: number[] = [];
  for (let v = 0; v < skirt.p.length; v += 3) {
    const q: Vec3 = [skirt.p[v] + at[0], skirt.p[v + 1] + at[1], skirt.p[v + 2] + at[2]];
    p.push(...q);
    const nn = coneNormal(q, frame);
    n.push(...nn);
    const t = cloudTint(q, nn, frame);
    // Ближе к оси — темнее (тень верхних ярусов), край юбки — светлее.
    const k = dark * (0.55 + 0.45 * clamp01(Math.hypot(q[0] - at[0], q[2] - at[2]) / (r || 1)));
    c.push(t[0] * k, t[1] * k, t[2] * k);
    uv.push(...SOLID_UV);
  }
  return { p, n, i: skirt.i, uv, c };
}

export interface FirTierOptions {
  /** Лап по краю юбки (самые длинные, свисают). */
  edge: number;
  /** Лап сверху яруса (короче, лежат по склону юбки). */
  top: number;
  /** Насколько свисают кончики лап (радианы вниз от горизонта). */
  droop: number;
  /** Множитель длины лап (дальние уровни — крупнее, чтобы силуэт не редел). */
  sizeK?: number;
}

/**
 * Ярус ели из кистей хвои (участок frond атласа: основание слева, кончик справа). Три слоя:
 * край — длинные лапы веером наружу и вниз, перекрывают край юбки и дают пушистый рваный силуэт;
 * верх — короткие лапы по склону юбки, закрывают сердцевину; подвесы — несколько коротких кистей
 * под краем, вниз. Нормали — конусом ели, цвет — от тени у ствола к светлому кончику.
 */
export function firTier(c: Vec3, r: number, h: number, rand: () => number, region: Region, frame: CrownFrame, o: FirTierOptions): Geo {
  const cards: Card[] = [];
  const sizeK = o.sizeK ?? 1;
  const lay = (a: number, out: number, y: number, len: number, droop: number, width: number, roll: number) => {
    const radial: Vec3 = [Math.cos(a), 0, Math.sin(a)];
    const tang: Vec3 = [-Math.sin(a), 0, Math.cos(a)];
    const along = unit3(add3(mul3(radial, Math.cos(droop)), [0, -Math.sin(droop), 0]));
    const across = unit3(add3(mul3(tang, Math.cos(roll)), [0, Math.sin(roll), 0]));
    const start = add3(c, add3(mul3(radial, out), [0, y, 0]));
    cards.push({ at: add3(start, mul3(along, len * 0.5)), right: along, down: across, hw: len / 2, hh: len * width, jitter: hueJitter(rand) });
  };
  const ph = rand() * TAU;
  // Край юбки: лапы от середины склона наружу, кончик ниже основания.
  for (let k = 0; k < o.edge; k++) {
    const a = ph + (TAU * k) / o.edge + (rand() - 0.5) * (TAU / o.edge) * 0.6;
    const len = r * (0.82 + rand() * 0.26) * sizeK;
    lay(a, r * (0.22 + rand() * 0.12), h * (0.08 + rand() * 0.1), len, o.droop + (rand() - 0.5) * 0.25, 0.34, (rand() - 0.5) * 0.7);
  }
  // Верх яруса: короткие лапы по склону, ближе к оси и выше; круче вверх у оси.
  for (let k = 0; k < o.top; k++) {
    const a = ph + 0.5 + (TAU * k) / o.top + (rand() - 0.5) * 0.5;
    const len = r * (0.6 + rand() * 0.2) * sizeK;
    lay(a, r * (0.04 + rand() * 0.1), h * (0.32 + rand() * 0.16), len, o.droop * 0.35 - 0.12 + (rand() - 0.5) * 0.2, 0.34, (rand() - 0.5) * 0.9);
  }
  // Подвесы: под краем, круто вниз — у ели свисают «серёжки» веточек.
  const hang = Math.max(0, Math.round(o.edge / 4));
  for (let k = 0; k < hang; k++) {
    const a = rand() * TAU;
    const len = r * (0.28 + rand() * 0.12) * sizeK;
    lay(a, r * (0.72 + rand() * 0.12), -h * 0.02, len, 1.05 + rand() * 0.3, 0.26, (rand() - 0.5) * 0.6);
  }
  return cardsGeo(cards, region, (p) => coneNormal(p, frame), (p, n, j) => {
    const t = cloudTint(p, n, frame, j);
    const d = Math.hypot(p[0] - c[0], p[2] - c[2]) / (r || 1);
    const k = 0.58 + 0.42 * clamp01(d * 1.1);
    return [t[0] * k, t[1] * k, t[2] * k];
  });
}
