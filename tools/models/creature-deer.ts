// Росолень: небольшой луговой олень (docs/world/creatures.md). Тело — поле из эллипсоидов и капсул,
// глаза и рога с листочками — отдельные детали. Анимации: idle, graze, walk, run (прыжки), alert.
// Размеры — в метрах, холка ~0,95 м (по пояс герою), голова ~1,35 м.

import type { Geo, Vec3 } from './mesh.ts';
import { sphere, transform, translate } from './mesh.ts';
import { doubleSided, rings, spline, tube, unit3, cross3, add3, mul3, sub3 } from './organic.ts';
import type { Blob } from './sdf.ts';
import { noise3 } from './sdf.ts';
import type { ClipSpec, Extra, Pose, Species } from './creatures.ts';
import { lift, mix, smooth, tone, wave } from './creatures.ts';

export interface DeerColors {
  coat: string;
  back: string;
  belly: string;
  spot: string;
  dark: string;
  hoof: string;
  nose: string;
  antler: string;
  antlerTip: string;
  leaf: string;
  leafDark: string;
  /** Внутренняя сторона ушей. */
  inner: string;
  iris: string;
  pupil: string;
}

export function deer(col: DeerColors): Species {
  const T = Object.fromEntries(Object.entries(col).map(([k, v]) => [k, tone(v)])) as Record<keyof DeerColors, Vec3>;
  /** Голова крупнее натуральной (стилизация): всё, что на голове, растянуто от её центра HC в HK раз. */
  const HC: Vec3 = [0, 1.32, 0.57];
  const HK = 1.22;
  /** Шея длиннее натуральной на ND: голова выше и дальше — изящнее и достаёт до травы. */
  const ND: Vec3 = [0, 0.05, 0.045];
  const H = (p: Vec3): Vec3 => [HC[0] + ND[0] + (p[0] - HC[0]) * HK, HC[1] + ND[1] + (p[1] - HC[1]) * HK, HC[2] + ND[2] + (p[2] - HC[2]) * HK];
  const HR = (r: Vec3): Vec3 => [r[0] * HK, r[1] * HK, r[2] * HK];
  const EYE: Vec3 = H([0.058, 1.348, 0.612]);

  // Шерсть тела: бока тёплые, спина темнее, брюхо и горло кремовые, по спине — светлые пятнышки.
  const coat = (p: Vec3, n: Vec3): Vec3 => {
    const grain = 0.95 + 0.08 * noise3([p[0] * 18, p[1] * 18, p[2] * 18], 3);
    let c = mix(mix(T.coat, T.belly, 0.1), T.back, smooth(0.6, 0.98, n[1]) * 0.4);
    // Тёмная полоса вдоль хребта.
    c = mix(c, T.dark, smooth(0.035, 0.01, Math.abs(p[0])) * smooth(0.85, 0.97, n[1]) * smooth(0.95, 1.0, p[1]) * 0.55);
    // Брюхо и внутренняя сторона ног — светлые.
    c = mix(c, T.belly, smooth(-0.15, -0.6, n[1]) * smooth(0.55, 0.7, p[1]));
    // Ноги ниже колена — чуть темнее, копыта — тёмные.
    c = mix(c, T.dark, smooth(0.4, 0.15, p[1]) * 0.35);
    c = mix(c, T.hoof, smooth(0.062, 0.045, p[1]));
    return [c[0] * grain, c[1] * grain, c[2] * grain];
  };
  // Шея: светлое горло спереди-снизу.
  const neck = (p: Vec3, n: Vec3): Vec3 => {
    const c = coat(p, n);
    return mix(c, T.belly, smooth(0.1, 0.6, -n[1] * 0.6 + n[2] * 0.8) * 0.85);
  };
  // Морда: светлая снизу и вокруг носа, тёмный нос, тёмная обводка глаз.
  const face = (p: Vec3, n: Vec3): Vec3 => {
    let c = mix(T.coat, T.back, smooth(0.5, 0.95, n[1]) * 0.5);
    c = mix(c, T.belly, smooth(-0.05, -0.5, n[1]));
    c = mix(c, T.belly, smooth(0.69, 0.73, p[2]) * 0.8);
    const eye = Math.hypot(Math.abs(p[0]) - EYE[0], p[1] - EYE[1], p[2] - EYE[2]);
    c = mix(c, T.dark, smooth(0.042, 0.03, eye) * 0.85);
    // Светлое пятнышко над глазом — «бровь».
    const browC = H([0.05, 1.392, 0.6]);
    const brow = Math.hypot(Math.abs(p[0]) - browC[0], p[1] - browC[1], p[2] - browC[2]);
    c = mix(c, T.belly, smooth(0.026, 0.014, brow) * 0.7);
    // Нос — тёмный и блестящий на вид, с чёткой границей.
    const noseC = H([0, 1.278, 0.738]);
    c = mix(c, T.nose, smooth(0.036, 0.026, Math.hypot(p[0] - noseC[0], (p[1] - noseC[1]) * 1.3, p[2] - noseC[2])));
    return c;
  };
  const nose = (): Vec3 => T.nose;
  // Ухо: снаружи шерсть, внутри (спереди) светлое, кончик тёмный.
  const ear = (p: Vec3, n: Vec3): Vec3 => {
    let c = mix(mix(T.coat, T.back, 0.3), T.inner, smooth(0.1, 0.55, n[2]) * 0.9);
    c = mix(c, T.dark, smooth(0.17, 0.23, Math.abs(p[0])) * 0.85);
    return c;
  };
  const ruff = (p: Vec3, n: Vec3): Vec3 => mix(neck(p, n), T.belly, 0.75);
  const tail = (_p: Vec3, n: Vec3): Vec3 => mix(T.coat, T.spot, smooth(0.2, -0.4, n[1] - n[2] * 0.5));

  const blobs = (b: (name: string) => number): Blob[] => {
    const L: Blob[] = [
      // Корпус: круп, бочка, грудь и холка — округлее натурального.
      { shape: { kind: 'ell', c: [0, 0.9, -0.3], r: [0.15, 0.168, 0.19] }, bone: b('hips'), blend: 0.08, paint: coat },
      { shape: { kind: 'ell', c: [0, 0.875, -0.04], r: [0.148, 0.162, 0.28] }, bone: b('spine'), blend: 0.1, paint: coat },
      { shape: { kind: 'ell', c: [0, 0.885, 0.2], r: [0.138, 0.178, 0.17] }, bone: b('chest'), blend: 0.1, paint: coat },
      { shape: { kind: 'ell', c: [0, 0.975, 0.19], r: [0.085, 0.075, 0.14] }, bone: b('chest'), blend: 0.08, paint: coat },
      // Пушистая манишка на груди: несколько светлых пучков.
      ...[[0, 0.93, 0.34, 0.07], [0.045, 0.88, 0.33, 0.055], [-0.045, 0.88, 0.33, 0.055], [0, 0.84, 0.31, 0.05], [0.03, 1.0, 0.34, 0.05], [-0.03, 1.0, 0.34, 0.05]].map(
        ([x, y, z, r]): Blob => ({ shape: { kind: 'ell', c: [x, y, z], r: [r * 0.9, r * 1.05, r * 0.75] }, bone: b('chest'), blend: 0.035, paint: ruff }),
      ),
      // Шея — к голове тоньше, чуть вперёд.
      { shape: { kind: 'cap', a: [0, 0.97, 0.29], b: [0, 1.13, 0.43], ra: 0.098, rb: 0.078 }, bone: b('neck'), blend: 0.08, paint: neck },
      { shape: { kind: 'cap', a: [0, 1.13, 0.43], b: [0, 1.29, 0.565], ra: 0.078, rb: 0.062 }, bone: b('neck2'), blend: 0.08, paint: neck },
      // Голова: череп, щёки, морда (короче натуральной), нос.
      { shape: { kind: 'ell', c: H([0, 1.338, 0.565]), r: HR([0.076, 0.076, 0.085]) }, bone: b('head'), blend: 0.045, paint: face },
      { shape: { kind: 'ell', c: H([0, 1.298, 0.59]), r: HR([0.064, 0.05, 0.068]) }, bone: b('head'), blend: 0.04, paint: face },
      { shape: { kind: 'cap', a: H([0, 1.316, 0.61]), b: H([0, 1.276, 0.7]), ra: 0.054 * HK, rb: 0.037 * HK }, bone: b('head'), blend: 0.04, paint: face },
      { shape: { kind: 'ell', c: H([0, 1.276, 0.727]), r: HR([0.028, 0.021, 0.019]) }, bone: b('head'), blend: 0.014, paint: nose },
      // Хвост-пуховка.
      { shape: { kind: 'ell', c: [0, 0.94, -0.49], r: [0.046, 0.074, 0.04], rot: [0.55, 0, 0] }, bone: b('tail'), blend: 0.03, paint: tail },
    ];
    for (const s of [1, -1]) {
      const side = s > 0 ? 'l' : 'r';
      // Щёчный пушок под ухом.
      L.push({ shape: { kind: 'ell', c: H([s * 0.06, 1.3, 0.54]), r: HR([0.03, 0.032, 0.036]) }, bone: b('head'), blend: 0.03, paint: face });
      // Ухо: длинный лист, внутри — неглубокая выемка.
      L.push({ shape: { kind: 'ell', c: H([s * 0.118, 1.418, 0.535]), r: HR([0.086, 0.038, 0.019]), rot: [0.15, s * 0.25, s * 0.42] }, bone: b(`ear_${side}`), blend: 0.025, paint: ear });
      L.push({ shape: { kind: 'ell', c: H([s * 0.124, 1.421, 0.551]), r: HR([0.06, 0.022, 0.01]), rot: [0.15, s * 0.25, s * 0.42] }, bone: b(`ear_${side}`), blend: 0.01, paint: ear, carve: true });
      // Передняя нога: плечо сливается с грудью, дальше тонкая нога, бабка, копыто.
      const fx = s * 0.09;
      L.push({ shape: { kind: 'cap', a: [fx, 0.86, 0.24], b: [fx, 0.56, 0.235], ra: 0.066, rb: 0.04 }, bone: b(`arm_${side}`), blend: 0.07, paint: coat });
      L.push({ shape: { kind: 'cap', a: [fx, 0.56, 0.235], b: [fx * 1.02, 0.31, 0.245], ra: 0.036, rb: 0.026 }, bone: b(`fore_${side}`), blend: 0.025, paint: coat });
      L.push({ shape: { kind: 'ell', c: [fx * 1.02, 0.305, 0.25], r: [0.028, 0.032, 0.029] }, bone: b(`cannon_${side}`), blend: 0.015, paint: coat });
      L.push({ shape: { kind: 'cap', a: [fx * 1.02, 0.3, 0.248], b: [fx * 1.02, 0.07, 0.252], ra: 0.022, rb: 0.019 }, bone: b(`cannon_${side}`), blend: 0.014, paint: coat });
      L.push({ shape: { kind: 'ell', c: [fx * 1.02, 0.03, 0.26], r: [0.022, 0.03, 0.027], rot: [-0.2, 0, 0] }, bone: b(`cannon_${side}`), blend: 0.012, paint: coat });
      // Задняя нога: мощное бедро, голень назад к скакательному суставу, плюсна, копыто.
      const hx = s * 0.098;
      L.push({ shape: { kind: 'ell', c: [hx, 0.8, -0.3], r: [0.074, 0.152, 0.12], rot: [-0.32, 0, 0] }, bone: b(`thigh_${side}`), blend: 0.07, paint: coat });
      L.push({ shape: { kind: 'cap', a: [hx, 0.63, -0.24], b: [hx, 0.36, -0.42], ra: 0.048, rb: 0.027 }, bone: b(`shin_${side}`), blend: 0.035, paint: coat });
      L.push({ shape: { kind: 'ell', c: [hx, 0.355, -0.425], r: [0.025, 0.03, 0.032] }, bone: b(`foot_${side}`), blend: 0.015, paint: coat });
      L.push({ shape: { kind: 'cap', a: [hx, 0.35, -0.425], b: [hx, 0.07, -0.37], ra: 0.022, rb: 0.019 }, bone: b(`foot_${side}`), blend: 0.014, paint: coat });
      L.push({ shape: { kind: 'ell', c: [hx, 0.03, -0.358], r: [0.022, 0.03, 0.027], rot: [-0.2, 0, 0] }, bone: b(`foot_${side}`), blend: 0.012, paint: coat });
    }
    return L;
  };

  // ---------- глаза и рога ----------

  const eyeGeo = (s: number, detail: 'full' | 'low'): Geo[] => {
    const r = 0.025 * HK * 1.08;
    const c: Vec3 = [s * EYE[0], EYE[1], EYE[2]];
    const look = unit3([s * 0.62, 0.06, 0.78]);
    const ball = transform(sphere(r, detail === 'full' ? 16 : 8, detail === 'full' ? 10 : 6), translate(c[0], c[1], c[2]));
    // Цвет глазного яблока: зрачок по взгляду, вокруг — тёплая радужка, внизу светлее.
    ball.c = [];
    for (let k = 0; k < ball.p.length / 3; k++) {
      const d = unit3([ball.p[k * 3] - c[0], ball.p[k * 3 + 1] - c[1], ball.p[k * 3 + 2] - c[2]]);
      const t = d[0] * look[0] + d[1] * look[1] + d[2] * look[2];
      let col = mix(T.pupil, T.iris, smooth(0.86, 0.7, t) * smooth(0.25, 0.45, t));
      col = mix(col, mix(T.iris, T.spot, 0.35), smooth(0, -0.6, d[1]) * smooth(0.3, 0.6, t) * smooth(0.86, 0.75, t));
      ball.c.push(...col);
    }
    const parts: Geo[] = [ball];
    if (detail === 'full') {
      // Блики: крупный сверху-спереди и маленький снизу — глаза «живые».
      const up = unit3(add3(look, [0, 0.55, 0.1]));
      const lo = unit3(add3(look, [s * -0.1, -0.5, 0]));
      parts.push(transform(sphere(0.0085, 8, 5), translate(c[0] + up[0] * r * 0.97, c[1] + up[1] * r * 0.97, c[2] + up[2] * r * 0.97)));
      parts.push(transform(sphere(0.0035, 6, 4), translate(c[0] + lo[0] * r * 0.99, c[1] + lo[1] * r * 0.99, c[2] + lo[2] * r * 0.99)));
    }
    return parts;
  };

  /** Листочек: лента с шириной по синусу, слегка выгнута. */
  const leaf = (base: Vec3, dir: Vec3, side: Vec3, len: number, width: number): Geo => {
    const d = unit3(dir), sd = unit3(side), out = unit3(cross3(sd, d));
    const rs: Vec3[][] = [];
    const steps = 5;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const ctr = add3(add3(base, mul3(d, len * t)), mul3(out, 0.25 * len * t * (1 - t)));
      const w = (width / 2) * Math.pow(Math.sin(Math.PI * Math.min(t, 0.999)), 0.75);
      rs.push([add3(ctr, mul3(sd, -w)), ctr, add3(ctr, mul3(sd, w))]);
    }
    const g = rings(rs.map((r) => [r[0], add3(r[1], mul3(out, 0.004)), r[2]]), false);
    return doubleSided(g);
  };

  const antlers = (s: number, detail: 'full' | 'low'): { bone: Geo[]; leaves: Geo[] } => {
    const seg = detail === 'full' ? 7 : 4;
    const root: Vec3 = H([s * 0.036, 1.39, 0.55]);
    const beam = spline([root, [s * 0.065, 1.5, 0.535], [s * 0.115, 1.585, 0.5], [s * 0.15, 1.655, 0.475], [s * 0.16, 1.71, 0.49]], detail === 'full' ? 4 : 2);
    const radii = beam.map((_, k) => 0.014 - (0.0085 * k) / (beam.length - 1));
    const fork = beam[Math.floor(beam.length * 0.42)];
    const tine = spline([fork, add3(fork, [s * 0.015, 0.035, 0.035]), add3(fork, [s * 0.02, 0.075, 0.06])], detail === 'full' ? 3 : 2);
    const tineR = tine.map((_, k) => 0.009 - (0.0045 * k) / (tine.length - 1));
    const g1 = tube(beam, radii, seg, { capEnd: true, capStart: true });
    const g2 = tube(tine, tineR, seg, { capEnd: true });
    // Бархат рогов: светлее к кончикам.
    for (const g of [g1, g2]) {
      g.c = [];
      for (let k = 0; k < g.p.length / 3; k++) g.c.push(...mix(T.antler, T.antlerTip, smooth(1.5, 1.68, g.p[k * 3 + 1])));
    }
    const leaves: Geo[] = [];
    if (detail === 'full') {
      const tip = beam[beam.length - 1], ttip = tine[tine.length - 1];
      const L1 = leaf(tip, [s * 0.5, 0.75, -0.25], [0.3, 0, s * 0.9], 0.075, 0.034);
      const L2 = leaf(sub3(tip, [s * 0.004, 0.012, -0.004]), [s * 0.85, 0.35, 0.3], [0, 0.6, -0.7], 0.06, 0.028);
      const L3 = leaf(ttip, [s * 0.2, 0.6, 0.75], [1, 0, -0.2], 0.055, 0.026);
      for (const [g, k] of [[L1, 0], [L2, 1], [L3, 2]] as [Geo, number][]) {
        g.c = [];
        for (let v = 0; v < g.p.length / 3; v++) {
          const along = Math.hypot(g.p[v * 3] - (k === 2 ? ttip : tip)[0], g.p[v * 3 + 1] - (k === 2 ? ttip : tip)[1], g.p[v * 3 + 2] - (k === 2 ? ttip : tip)[2]);
          g.c.push(...mix(T.leafDark, T.leaf, smooth(0, 0.05, along)));
        }
        leaves.push(g);
      }
    }
    return { bone: [g1, g2], leaves };
  };

  const extras = (detail: 'full' | 'low'): Extra[] => {
    const out: Extra[] = [];
    for (const s of [1, -1]) {
      const [ball, ...shine] = eyeGeo(s, detail);
      out.push({ geo: ball, paint: { color: '#e8f3fa', finish: 'gloss' }, bone: 'head' });
      for (const g of shine) out.push({ geo: g, paint: { color: '#e8f3fa', finish: 'glow' }, bone: 'head' });
      const a = antlers(s, detail);
      for (const g of a.bone) out.push({ geo: g, paint: { color: '#e8f3fa' }, bone: 'head' });
      for (const g of a.leaves) out.push({ geo: g, paint: { color: '#e8f3fa', twoSided: true }, bone: 'head' });
    }
    return out;
  };

  // ---------- анимации ----------

  const breathe = (ph: number, k = 1) => Math.sin(ph * Math.PI * 2) * 0.012 * k;

  /**
   * Цикл одной ноги по её фазе u (0..1): опора (нога на земле, едет назад) — доля duty круга,
   * потом перенос (нога сгибается и выносится вперёд). Возвращает угол качания и силу сгиба 0..1.
   */
  const stride = (u: number, duty: number, amp: number): [number, number] => {
    const t = ((u % 1) + 1) % 1;
    if (t < duty) return [-amp + (2 * amp * t) / duty, 0];
    const s = (t - duty) / (1 - duty);
    const e = s * s * (3 - 2 * s);
    return [amp - 2 * amp * e, Math.sin(Math.PI * s)];
  };

  /** Ноги в цикле: фазы ног (лз, лп, пз, пп), доля опоры, размах, сгиб. */
  const legs = (ph: number, duty: number, amp: number, offsets: { lh: number; lf: number; rh: number; rf: number }, fold = 1): Pose['rot'] => {
    const r: Pose['rot'] = {};
    for (const [side, h, f] of [['l', offsets.lh, offsets.lf], ['r', offsets.rh, offsets.rf]] as [string, number, number][]) {
      // Задняя: бедро качается, в переносе голень уходит назад, плюсна подгибается вперёд.
      const [ah, kh] = stride(ph + h, duty, amp);
      r[`thigh_${side}`] = [ah, 0, 0];
      r[`shin_${side}`] = [kh * 0.6 * fold - ah * 0.25, 0, 0];
      r[`foot_${side}`] = [-kh * 1.0 * fold + ah * 0.1, 0, 0];
      // Передняя: плечо качается, в переносе запястье подгибается назад.
      const [af, kf] = stride(ph + f, duty, amp * 0.9);
      r[`arm_${side}`] = [af, 0, 0];
      r[`fore_${side}`] = [kf * 0.45 * fold, 0, 0];
      r[`cannon_${side}`] = [kf * 1.5 * fold, 0, 0];
    }
    return r;
  };

  const clips: ClipSpec[] = [
    {
      name: 'idle',
      duration: 4,
      loop: true,
      pose: (ph) => {
        // Дыхание, лёгкий поворот головы, уши вздрагивают дважды за круг, хвост дёргается.
        const flick = Math.exp(-Math.pow((ph - 0.3) * 18, 2)) + Math.exp(-Math.pow((ph - 0.72) * 18, 2));
        const tailFlick = Math.exp(-Math.pow((ph - 0.55) * 14, 2));
        return {
          rot: {
            chest: [breathe(ph * 2), 0, 0],
            neck: [-breathe(ph * 2) * 1.5, Math.sin(ph * Math.PI * 2) * 0.12, 0],
            head: [0.04 * Math.sin(ph * Math.PI * 4), Math.sin(ph * Math.PI * 2) * 0.18, Math.sin(ph * Math.PI * 2) * 0.06],
            ear_l: [flick * 0.35, 0, -flick * 0.25],
            ear_r: [0, 0, 0.05 * Math.sin(ph * Math.PI * 2)],
            tail: [-tailFlick * 0.6, tailFlick * 0.3, 0],
          },
          root: [0, breathe(ph * 2) * 0.3, 0],
        };
      },
    },
    {
      name: 'graze',
      duration: 3,
      loop: true,
      pose: (ph) => {
        // Шея к земле, морда к траве; голова жуёт и чуть ходит из стороны в сторону, передние ноги шире.
        const chew = Math.sin(ph * Math.PI * 2 * 3) * 0.05;
        const sway = Math.sin(ph * Math.PI * 2) * 0.12;
        return {
          rot: {
            chest: [0.24, 0, 0],
            arm_l: [-0.34, 0, 0.2],
            arm_r: [-0.34, 0, -0.2],
            fore_l: [0.18, 0, 0],
            fore_r: [0.18, 0, 0],
            cannon_l: [-0.2, 0, -0.08],
            cannon_r: [-0.2, 0, 0.08],
            neck: [1.22, sway * 0.5, 0],
            neck2: [0.62, sway * 0.5, 0],
            head: [-0.62 + chew, sway * 0.4, 0],
            ear_l: [0.3, 0, 0.25],
            ear_r: [0.3, 0, -0.25],
            tail: [-0.15 + Math.sin(ph * Math.PI * 4) * 0.12, 0, 0],
            spine: [0.05, 0, 0],
          },
        };
      },
      plant: () => 0,
    },
    {
      name: 'walk',
      duration: 1.15,
      loop: true,
      pose: (ph) => {
        const rot = legs(ph, 0.64, 0.3, { lh: 0, lf: 0.25, rh: 0.5, rf: 0.75 }, 0.8);
        rot.neck = [0.12 + Math.sin(ph * Math.PI * 4) * 0.05, 0, 0];
        rot.head = [-0.08 - Math.sin(ph * Math.PI * 4) * 0.05, 0, 0];
        rot.hips = [0, 0, Math.sin(ph * Math.PI * 2) * 0.04];
        rot.chest = [0, 0, -Math.sin(ph * Math.PI * 2) * 0.03];
        rot.tail = [-0.1, Math.sin(ph * Math.PI * 2) * 0.15, 0];
        return { rot };
      },
      plant: () => 0,
    },
    {
      name: 'run',
      duration: 0.62,
      loop: true,
      pose: (ph) => {
        // Прыжки: обе задние толкают вместе, корпус в полёте вытянут, при приземлении — сжат.
        const rot = legs(ph, 0.34, 0.5, { lh: 0, lf: 0.5, rh: 0.06, rf: 0.56 }, 1.15);
        // Корпус: при толчке задними вытягивается, перед приземлением передних — сгибается.
        const flex = Math.sin(ph * Math.PI * 2 + 0.8);
        rot.hips = [flex * 0.18, 0, 0];
        rot.chest = [-flex * 0.14, 0, 0];
        rot.neck = [-0.05 - flex * 0.1, 0, 0];
        rot.neck2 = [-0.05 - flex * 0.06, 0, 0];
        rot.head = [0.12 + flex * 0.08, 0, 0];
        rot.ear_l = [-0.35, 0, -0.35];
        rot.ear_r = [-0.35, 0, 0.35];
        rot.tail = [-0.9, 0, 0];
        // Полёт: между опорой задних (0..0.34) и передних (0.5..0.84) — выше всего в середине пролётов.
        return { rot };
      },
      // Опора задних — 0..0.4 круга, передних — 0.5..0.9; между ними — прыжок.
      plant: (ph) => Math.max(0, Math.sin(Math.PI * 4 * (ph - 0.4))) * 0.12,
    },
    {
      name: 'alert',
      duration: 2.5,
      loop: true,
      pose: (ph) => {
        // Голова высоко, уши вперёд и поворачиваются, хвост поднят — «кто тут?»
        const look = Math.sin(ph * Math.PI * 2);
        return {
          rot: {
            chest: [-0.06, 0, 0],
            neck: [-0.28, look * 0.25, 0],
            head: [0.12, look * 0.2, 0],
            ear_l: [-0.4, 0.2 + look * 0.25, -0.25],
            ear_r: [-0.4, -0.2 + look * 0.25, 0.25],
            tail: [-0.75, 0, 0],
          },
          root: [0, 0.01, 0],
        };
      },
    },
    {
      name: 'hurt',
      duration: 0.45,
      loop: false,
      pose: (ph) => {
        // Вздрагивает: голова вверх и в сторону, уши назад, круп поджат, хвост вверх.
        const k = Math.sin(Math.PI * Math.min(1, ph * 1.4));
        return {
          rot: {
            neck: [-0.35 * k, 0.25 * k, 0], head: [-0.15 * k, 0.2 * k, 0.1 * k],
            ear_l: [0.6 * k, 0, 0.35 * k], ear_r: [0.6 * k, 0, -0.35 * k],
            hips: [-0.12 * k, 0, 0.06 * k], tail: [-0.8 * k, 0, 0],
          },
          root: [0, -0.03 * k, -0.1 * k],
        };
      },
    },
    {
      name: 'death',
      duration: 1.4,
      loop: false,
      pose: (ph) => {
        // Подгибаются ноги, олень заваливается на бок, шея ложится на траву.
        const fall = smooth(0.12, 0.8, ph);
        const k = smooth(0, 0.35, ph);
        return {
          rot: {
            hips: [0, 0, 1.4 * fall],
            shin_l: [0.5 * k, 0, 0], shin_r: [0.5 * k, 0, 0], foot_l: [-0.6 * k, 0, 0], foot_r: [-0.6 * k, 0, 0],
            fore_l: [0.5 * k, 0, 0], fore_r: [0.5 * k, 0, 0], cannon_l: [0.6 * k, 0, 0], cannon_r: [0.6 * k, 0, 0],
            thigh_l: [0.25 * fall, 0, -0.3 * fall], arm_l: [-0.25 * fall, 0, -0.3 * fall],
            neck: [0.35 * fall, 0, -0.5 * fall], neck2: [0.2 * fall, 0, 0], head: [0.1 * fall, 0, 0.2 * fall],
            ear_l: [0.5 * fall, 0, 0], ear_r: [0.5 * fall, 0, 0], tail: [0.3 * fall, 0, 0],
          },
          root: [0.42 * fall, -0.66 * fall, 0],
        };
      },
    },
    {
      name: 'rest',
      duration: 1.6,
      loop: false,
      pose: (ph) => {
        // Ложится на ночь: ноги подогнуты под себя, корпус на земле, шея поднята, уши в стороны.
        const k = smooth(0, 0.85, ph);
        return {
          rot: {
            thigh_l: [-0.75 * k, 0, 0], thigh_r: [-0.75 * k, 0, 0], shin_l: [1.9 * k, 0, 0], shin_r: [1.9 * k, 0, 0],
            foot_l: [-1.5 * k, 0, 0], foot_r: [-1.5 * k, 0, 0],
            arm_l: [-0.9 * k, 0, 0.1 * k], arm_r: [-0.9 * k, 0, -0.1 * k], fore_l: [-0.2 * k, 0, 0], fore_r: [-0.2 * k, 0, 0],
            cannon_l: [2.7 * k, 0, 0], cannon_r: [2.7 * k, 0, 0],
            neck: [-0.15 * k, 0, 0], head: [0.15 * k, 0, 0], ear_l: [0.2 * k, 0, 0.4 * k], ear_r: [0.2 * k, 0, -0.4 * k],
            tail: [0.2 * k, 0, 0],
          },
          root: [0, -0.64 * k, 0],
        };
      },
    },
  ];

  /**
   * Пятна-«капли росы»: три ряда вдоль хребта по обе стороны, ряды со сдвигом, места чуть сбиты шумом.
   * Мельче к крупу и к холке. Точка ставится снаружи тела по углу от верха и ложится на кожу.
   */
  const decals = () => {
    const out: { at: Vec3; r: number; color: Vec3; stretch: number }[] = [];
    const rows = [0.42, 0.78, 1.12];
    for (const s of [1, -1]) rows.forEach((a0, r) => {
      const step = 0.07 + r * 0.008;
      for (let z = -0.42 + (r % 2) * step * 0.5; z < 0.24; z += step) {
        const jz = (noise3([z * 31, r * 5.1, s * 2.3], 21) - 0.5) * 0.026;
        const ja = (noise3([z * 17, r * 2.9, s * 7.7], 22) - 0.5) * 0.16;
        const zz = z + jz, a = a0 + ja;
        const fade = 1 - 0.4 * smooth(0.12, 0.34, Math.abs(zz + 0.08));
        const rad = (0.0175 - r * 0.0022) * fade;
        if (rad < 0.008) continue;
        out.push({ at: [s * Math.sin(a) * 0.3, 0.87 + Math.cos(a) * 0.3, zz], r: rad, color: mix(T.spot, T.belly, noise3([zz * 40, r, s], 23) * 0.4), stretch: 1.15 });
      }
    });
    return out;
  };

  const sp: Species = {
    name: 'deer',
    bones: [
      { name: 'hips', parent: null, head: [0, 0.88, -0.3] },
      { name: 'spine', parent: 'hips', head: [0, 0.9, -0.02] },
      { name: 'chest', parent: 'spine', head: [0, 0.9, 0.22] },
      { name: 'neck', parent: 'chest', head: [0, 0.98, 0.33] },
      { name: 'neck2', parent: 'neck', head: [0, 1.13, 0.43] },
      { name: 'head', parent: 'neck2', head: [0, 1.34, 0.585] },
      { name: 'ear_l', parent: 'head', head: H([0.065, 1.405, 0.535]) },
      { name: 'ear_r', parent: 'head', head: H([-0.065, 1.405, 0.535]) },
      { name: 'tail', parent: 'hips', head: [0, 0.97, -0.47] },
      { name: 'thigh_l', parent: 'hips', head: [0.096, 0.88, -0.32] },
      { name: 'shin_l', parent: 'thigh_l', head: [0.096, 0.62, -0.25] },
      { name: 'foot_l', parent: 'shin_l', head: [0.098, 0.355, -0.425] },
      { name: 'thigh_r', parent: 'hips', head: [-0.096, 0.88, -0.32] },
      { name: 'shin_r', parent: 'thigh_r', head: [-0.096, 0.62, -0.25] },
      { name: 'foot_r', parent: 'shin_r', head: [-0.098, 0.355, -0.425] },
      { name: 'arm_l', parent: 'chest', head: [0.088, 0.86, 0.24] },
      { name: 'fore_l', parent: 'arm_l', head: [0.088, 0.56, 0.235] },
      { name: 'cannon_l', parent: 'fore_l', head: [0.09, 0.31, 0.247] },
      { name: 'arm_r', parent: 'chest', head: [-0.088, 0.86, 0.24] },
      { name: 'fore_r', parent: 'arm_r', head: [-0.088, 0.56, 0.235] },
      { name: 'cannon_r', parent: 'fore_r', head: [-0.09, 0.31, 0.247] },
    ],
    blobs,
    extras,
    clips,
    box: [[-0.3, -0.02, -0.6], [0.3, 1.64, 0.88]],
    // Морда и уши: ошибка упрощения там дороже — черты лица остаются чёткими.
    care: (p) => (p[1] > 1.25 && p[2] > 0.48 ? 6 : p[1] < 0.4 ? 2 : 1),
    soft: 0.035,
    decals,
    feet: ['foot_l', 'foot_r', 'cannon_l', 'cannon_r'].map((bone) => ({ bone, sole: [bone.endsWith('l') ? 0.096 : -0.096, 0, bone.startsWith('foot') ? -0.358 : 0.262] as Vec3 })),
  };
  return sp;
}
