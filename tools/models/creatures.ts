// Существа: общий сборщик. Вид описывает скелет (кости в позе привязки), гладкое тело (фигуры поля
// расстояний, tools/models/sdf.ts), отдельные детали (глаза, рога) и анимации — функции позы от фазы.
// Отсюда — модель с плавной привязкой к костям и клипами glTF, по уровням подробности.
// Лицо существа — на юг (+z), y — вверх, земля — y = 0.

import type { Bone, Clip, Geo, Model, Paint, Track, Vec3 } from './mesh.ts';
import { hexToRgb, sphere, transform, translate } from './mesh.ts';
import { field, fieldNormal, polygonize, projectTo, skin } from './sdf.ts';
import type { Blob } from './sdf.ts';

export const TAU = Math.PI * 2;

/** Краска тела существа: самый светлый цвет палитры, оттенки — множителем в цвете вершин. */
export const SKIN_BASE = '#e8f3fa';
const BASE = hexToRgb(SKIN_BASE);

/** Цвет #rrggbb → множитель к SKIN_BASE (как цвет вершины). */
export const tone = (hex: string): Vec3 => {
  const c = hexToRgb(hex);
  return [c[0] / BASE[0], c[1] / BASE[1], c[2] / BASE[2]];
};
export const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// ---------- кватернионы ----------

export type Quat = [number, number, number, number];
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (ax: 0 | 1 | 2, a: number): Quat => {
  const q: Quat = [0, 0, 0, Math.cos(a / 2)];
  q[ax] = Math.sin(a / 2);
  return q;
};
/** Поворот из углов: сначала крен z, потом кивок x, потом поворот y (как голова: повернуть, кивнуть). */
export const euler = (x: number, y = 0, z = 0): Quat => qmul(qaxis(1, y), qmul(qaxis(0, x), qaxis(2, z)));
export function qrot(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

// ---------- вид ----------

/** Поза в момент клипа: повороты костей (углы x, y, z) и сдвиг корня от позы привязки. */
export interface Pose {
  rot: Record<string, [number, number, number]>;
  root?: Vec3;
}

export interface ClipSpec {
  name: string;
  duration: number;
  loop: boolean;
  /** Поза по фазе 0..1. У повторяющегося клипа поза в 0 и в 1 должна совпадать. */
  pose: (phase: number) => Pose;
  /**
   * Высота самого низкого копыта (лапы) над землёй по фазе: корпус сдвигается по высоте так, чтобы
   * ноги стояли на земле (0) или были в прыжке (больше 0). Нет — сдвиг корня берётся из позы как есть.
   */
  plant?: (phase: number) => number;
}

/** Деталь вне поля: сетка с краской, привязанная к одной кости (глаза, рога, листья). */
export interface Extra {
  geo: Geo;
  paint: Paint;
  bone: string;
}

export interface CreatureLevel {
  /** Шаг решётки поля, м (меньше — точнее мелкие формы до упрощения). */
  h: number;
  /** Сколько треугольников у тела после упрощения. */
  tris: number;
  /** Детали этого уровня: на дальнем — без мелочи. */
  detail: 'full' | 'low';
}

export interface Species {
  name: string;
  bones: { name: string; parent: string | null; head: Vec3 }[];
  blobs: (bone: (name: string) => number) => Blob[];
  extras: (detail: 'full' | 'low') => Extra[];
  clips: ClipSpec[];
  /** Где искать поверхность: коробка вокруг тела. */
  box: [Vec3, Vec3];
  /** Где ошибка упрощения дороже (морда, глаза): точка → множитель. */
  care?: (p: Vec3) => number;
  /** Ширина, на которой соседние кости делят вес вершины, м. */
  soft?: number;
  /** Опоры: кость и точка подошвы в позе привязки (для plant у клипов). */
  feet?: { bone: string; sole: Vec3 }[];
  /**
   * Наклейки: круглые пятна, лежащие на коже (пятнышки оленёнка, полосы). Чёткие при любом числе
   * треугольников тела, в отличие от цвета вершин. at — точка рядом с телом, она ложится на поверхность.
   */
  decals?: () => Decal[];
}

export interface Decal {
  at: Vec3;
  r: number;
  color: Vec3;
  /** Вытянутость вдоль оси z тела (1 — круг). */
  stretch?: number;
}

export function boneIndex(sp: Species) {
  const idx = new Map(sp.bones.map((b, k) => [b.name, k]));
  return (name: string) => {
    const k = idx.get(name);
    if (k === undefined) throw new Error(`${sp.name}: нет кости ${name}`);
    return k;
  };
}

export function bonesOf(sp: Species): Bone[] {
  const bi = boneIndex(sp);
  return sp.bones.map((b) => ({ name: b.name, parent: b.parent ? bi(b.parent) : -1, head: b.head }));
}

/** Поза клипа с поправкой высоты корпуса по plant: самая низкая подошва — на заданной высоте. */
export function clipPose(sp: Species, clip: ClipSpec, phase: number): Pose {
  const pose = clip.pose(phase);
  if (!clip.plant || !sp.feet?.length) return pose;
  const bones = bonesOf(sp);
  const names = sp.bones.map((b) => b.name);
  const fr = boneFrames(bones, pose, names);
  let low = Infinity;
  for (const f of sp.feet) {
    const k = names.indexOf(f.bone);
    const h = bones[k].head;
    const r = qrot(fr[k].q, [f.sole[0] - h[0], f.sole[1] - h[1], f.sole[2] - h[2]]);
    low = Math.min(low, r[1] + fr[k].at[1]);
  }
  const root = pose.root ?? [0, 0, 0];
  return { ...pose, root: [root[0], root[1] + clip.plant(phase) - low, root[2]] };
}

/** Клипы → дорожки glTF: ключи через равные доли длины (keys на клип), повороты — от позы привязки. */
export function clipsOf(sp: Species, keysPerSecond = 20): Clip[] {
  const bi = boneIndex(sp);
  const bones = sp.bones;
  return sp.clips.map((c) => {
    const n = Math.max(4, Math.round(c.duration * keysPerSecond));
    const times: number[] = [];
    const poses: Pose[] = [];
    for (let k = 0; k <= n; k++) {
      times.push((c.duration * k) / n);
      poses.push(clipPose(sp, c, k / n));
    }
    // Дорожка на каждую кость, которую клип хоть раз двигает (остальные стоят в позе привязки).
    const moved = new Set<string>();
    for (const p of poses) for (const name of Object.keys(p.rot)) moved.add(name);
    const tracks: Track[] = [];
    for (const name of moved) {
      const rot: number[] = [];
      let prev: Quat | null = null;
      for (const p of poses) {
        const e = p.rot[name] ?? [0, 0, 0];
        let q = euler(e[0], e[1], e[2]);
        // Соседние ключи — в одном полушарии, иначе интерполяция крутит кость «длинным путём».
        if (prev && prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3] < 0) q = q.map((v) => -v) as Quat;
        rot.push(...q);
        prev = q;
      }
      tracks.push({ bone: bi(name), times, rot });
    }
    // Сдвиг корня — translation в glTF: от родителя (у корня — от начала координат), то есть head + сдвиг.
    if (poses.some((p) => p.root)) {
      const root = bones.findIndex((b) => !b.parent);
      const head = bones[root].head;
      const pos: number[] = [];
      for (const p of poses) {
        const o = p.root ?? [0, 0, 0];
        pos.push(head[0] + o[0], head[1] + o[1], head[2] + o[2]);
      }
      const t = tracks.find((tr) => tr.bone === root);
      if (t) t.pos = pos;
      else tracks.push({ bone: root, times, pos });
    }
    return { name: c.name, duration: c.duration, loop: c.loop, tracks };
  });
}

/** Модель вида на уровне подробности: тело — одна сетка с весами костей, детали — по своей кости. */
export function buildCreature(sp: Species, level: CreatureLevel): Model {
  const bi = boneIndex(sp);
  const blobs = sp.blobs(bi);
  const body = polygonize(blobs, sp.box[0], sp.box[1], level.h, level.tris, sp.soft ?? 0.05, sp.care);
  const model: Model = { name: sp.name, pieces: [], bones: bonesOf(sp), animations: clipsOf(sp) };
  model.pieces.push({ p: body.p, n: body.n, i: body.i, c: body.c, joints: body.joints, weights: body.weights, paint: { color: SKIN_BASE }, bone: 0 });
  if (sp.decals && level.detail === 'full') model.pieces.push(decalPiece(blobs, sp.decals(), sp.soft ?? 0.05));
  for (const e of sp.extras(level.detail)) {
    const b = bi(e.bone);
    const count = e.geo.p.length / 3;
    model.pieces.push({
      ...e.geo,
      paint: e.paint,
      bone: b,
      joints: new Array(count).fill(0).flatMap(() => [b, 0, 0, 0]),
      weights: new Array(count).fill(0).flatMap(() => [1, 0, 0, 0]),
    });
  }
  return model;
}

/** Наклейки → один кусок: диск из сегментов, каждая вершина прижата к поверхности и чуть поднята над ней. */
function decalPiece(blobs: Blob[], decals: Decal[], soft: number): Model['pieces'][number] {
  const f = (p: Vec3) => field(blobs, p);
  const e = 0.003;
  const out = { p: [] as number[], n: [] as number[], i: [] as number[], c: [] as number[], joints: [] as number[], weights: [] as number[] };
  const SEG = 10;
  for (const d of decals) {
    let c = d.at;
    for (let k = 0; k < 4; k++) c = projectTo(f, c, e);
    const n = fieldNormal(f, c, e);
    // Касательные: «вдоль тела» — проекция оси z на плоскость, вторая — поперёк.
    let u: Vec3 = [-n[0] * n[2], -n[1] * n[2], 1 - n[2] * n[2]];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u = ul < 1e-3 ? [1, 0, 0] : [u[0] / ul, u[1] / ul, u[2] / ul];
    const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const ring: Vec3[] = [c];
    for (let s = 0; s < SEG; s++) {
      const a = (TAU * s) / SEG;
      const x = Math.cos(a) * d.r * (d.stretch ?? 1), y = Math.sin(a) * d.r;
      ring.push([c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y]);
    }
    const base = out.p.length / 3;
    const pts = ring.map((q) => projectTo(f, q, e));
    const sk = skin(blobs, pts, [], e, soft);
    pts.forEach((q, k) => {
      const nn: Vec3 = [sk.n[k * 3], sk.n[k * 3 + 1], sk.n[k * 3 + 2]];
      out.p.push(q[0] + nn[0] * 0.0022, q[1] + nn[1] * 0.0022, q[2] + nn[2] * 0.0022);
      out.n.push(...nn);
      out.c.push(...d.color);
      out.joints.push(...sk.joints.slice(k * 4, k * 4 + 4));
      out.weights.push(...sk.weights.slice(k * 4, k * 4 + 4));
    });
    for (let s = 0; s < SEG; s++) out.i.push(base, base + 1 + s, base + 1 + ((s + 1) % SEG));
    // Обход — наружу по нормали.
    const P = (k: number): Vec3 => [out.p[k * 3], out.p[k * 3 + 1], out.p[k * 3 + 2]];
    const [a, b2, c2] = [base, base + 1, base + 2].map(P);
    const fn: Vec3 = [
      (b2[1] - a[1]) * (c2[2] - a[2]) - (b2[2] - a[2]) * (c2[1] - a[1]),
      (b2[2] - a[2]) * (c2[0] - a[0]) - (b2[0] - a[0]) * (c2[2] - a[2]),
      (b2[0] - a[0]) * (c2[1] - a[1]) - (b2[1] - a[1]) * (c2[0] - a[0]),
    ];
    if (fn[0] * n[0] + fn[1] * n[1] + fn[2] * n[2] < 0) for (let t = out.i.length - SEG * 3; t < out.i.length; t += 3) [out.i[t + 1], out.i[t + 2]] = [out.i[t + 2], out.i[t + 1]];
  }
  return { ...out, paint: { color: SKIN_BASE }, bone: 0 };
}

// ---------- поза на процессоре (снимки, проверки) ----------

/** Матрицы костей для позы: поворот (кватернион) и начало каждой кости в мире модели. */
export function boneFrames(bones: Bone[], pose: Pose, names: string[]): { q: Quat; at: Vec3 }[] {
  const out: { q: Quat; at: Vec3 }[] = [];
  bones.forEach((b, k) => {
    const e = pose.rot[names[k]] ?? [0, 0, 0];
    const local = euler(e[0], e[1], e[2]);
    if (b.parent < 0) {
      const o = pose.root ?? [0, 0, 0];
      out.push({ q: local, at: [b.head[0] + o[0], b.head[1] + o[1], b.head[2] + o[2]] });
    } else {
      const p = out[b.parent];
      const off = qrot(p.q, [b.head[0] - bones[b.parent].head[0], b.head[1] - bones[b.parent].head[1], b.head[2] - bones[b.parent].head[2]]);
      out.push({ q: qmul(p.q, local), at: [p.at[0] + off[0], p.at[1] + off[1], p.at[2] + off[2]] });
    }
  });
  return out;
}

/** Модель в позе клипа (фаза 0..1): вершины и нормали смешаны по весам костей. */
export function posed(model: Model, sp: Species, clip: string, phase: number): Model {
  const c = sp.clips.find((x) => x.name === clip);
  if (!c) throw new Error(`${sp.name}: нет клипа ${clip}`);
  const bones = model.bones!;
  const fr = boneFrames(bones, clipPose(sp, c, phase), sp.bones.map((b) => b.name));
  const move = (v: Vec3, k: number): Vec3 => {
    const h = bones[k].head;
    const r = qrot(fr[k].q, [v[0] - h[0], v[1] - h[1], v[2] - h[2]]);
    return [r[0] + fr[k].at[0], r[1] + fr[k].at[1], r[2] + fr[k].at[2]];
  };
  return {
    ...model,
    pieces: model.pieces.map((pc) => {
      const p: number[] = [], n: number[] = [];
      for (let v = 0; v < pc.p.length / 3; v++) {
        const pv: Vec3 = [pc.p[v * 3], pc.p[v * 3 + 1], pc.p[v * 3 + 2]];
        const nv: Vec3 = [pc.n[v * 3], pc.n[v * 3 + 1], pc.n[v * 3 + 2]];
        const acc: Vec3 = [0, 0, 0], accN: Vec3 = [0, 0, 0];
        for (let q = 0; q < 4; q++) {
          const w = pc.weights ? pc.weights[v * 4 + q] : q === 0 ? 1 : 0;
          if (!w) continue;
          const k = pc.joints ? pc.joints[v * 4 + q] : pc.bone;
          const m = move(pv, k);
          const r = qrot(fr[k].q, nv);
          for (let a = 0; a < 3; a++) {
            acc[a] += m[a] * w;
            accN[a] += r[a] * w;
          }
        }
        const l = Math.hypot(accN[0], accN[1], accN[2]) || 1;
        p.push(...acc);
        n.push(accN[0] / l, accN[1] / l, accN[2] / l);
      }
      return { ...pc, p, n };
    }),
  };
}

// ---------- помощники для походки ----------

/** Волна шага: sin фазы со сдвигом (доля круга). */
export const wave = (phase: number, offset = 0) => Math.sin(TAU * (phase + offset));
/** Подъём ноги: положителен только половину круга (нога в воздухе), 0 — на земле. */
export const lift = (phase: number, offset = 0) => Math.max(0, Math.sin(TAU * (phase + offset)));

/** Цикл одной ноги: опора (доля duty круга, нога едет назад) и перенос. → [угол качания, сгиб 0..1]. */
export function stride(u: number, duty: number, amp: number): [number, number] {
  const t = ((u % 1) + 1) % 1;
  if (t < duty) return [-amp + (2 * amp * t) / duty, 0];
  const s = (t - duty) / (1 - duty);
  const e = s * s * (3 - 2 * s);
  return [amp - 2 * amp * e, Math.sin(Math.PI * s)];
}

export interface EyeColors {
  pupil: Vec3;
  iris: Vec3;
  /** Светлая нижняя часть радужки. */
  light: Vec3;
}

/**
 * Глаз: шар с зрачком по взгляду и радужкой вокруг (низ светлее), блики — крупный сверху и маленький
 * снизу. pupil — размер зрачка (0..1, доля радужки). Шар — глянцевый, блики светятся.
 */
export function eye(c: Vec3, r: number, look: Vec3, col: EyeColors, detail: 'full' | 'low', pupil = 0.5, bone = 'head'): Extra[] {
  const l = Math.hypot(look[0], look[1], look[2]);
  const L: Vec3 = [look[0] / l, look[1] / l, look[2] / l];
  const ball = transform(sphere(r, detail === 'full' ? 16 : 8, detail === 'full' ? 10 : 6), translate(c[0], c[1], c[2]));
  ball.c = [];
  const edgeP = 1 - 0.32 * pupil;
  for (let k = 0; k < ball.p.length / 3; k++) {
    const d: Vec3 = [(ball.p[k * 3] - c[0]) / r, (ball.p[k * 3 + 1] - c[1]) / r, (ball.p[k * 3 + 2] - c[2]) / r];
    const t = d[0] * L[0] + d[1] * L[1] + d[2] * L[2];
    let col0 = mix(col.pupil, col.iris, smooth(edgeP + 0.04, edgeP - 0.06, t) * smooth(0.25, 0.45, t));
    col0 = mix(col0, col.light, smooth(0, -0.6, d[1]) * smooth(0.3, 0.6, t) * smooth(edgeP + 0.02, edgeP - 0.08, t));
    ball.c.push(...col0);
  }
  const out: Extra[] = [{ geo: ball, paint: { color: SKIN_BASE, finish: 'gloss' }, bone }];
  if (detail === 'full') {
    const norm = (v: Vec3): Vec3 => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
    const up = norm([L[0], L[1] + 0.55, L[2] + 0.1]);
    const lo = norm([L[0] - 0.1 * Math.sign(L[0]), L[1] - 0.5, L[2]]);
    out.push({ geo: transform(sphere(r * 0.3, 8, 5), translate(c[0] + up[0] * r * 0.97, c[1] + up[1] * r * 0.97, c[2] + up[2] * r * 0.97)), paint: { color: SKIN_BASE, finish: 'glow' }, bone });
    out.push({ geo: transform(sphere(r * 0.14, 6, 4), translate(c[0] + lo[0] * r * 0.99, c[1] + lo[1] * r * 0.99, c[2] + lo[2] * r * 0.99)), paint: { color: SKIN_BASE, finish: 'glow' }, bone });
  }
  return out;
}
