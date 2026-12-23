// Волк: стройный сизо-серый, пышный воротник-грива, светлая морда и брюхо, янтарные глаза, тёмная полоса
// по спине и кончик хвоста (docs/world/creatures.md). Заменяет фигуры-заглушки волка из data/combat.json.
// Анимации: idle, walk, run (галоп), alert (стойка), attack (прыжок-укус), hurt, death.

import type { Vec3 } from './mesh.ts';
import { transform, translate, compose, rotateX, capsule } from './mesh.ts';
import type { Blob } from './sdf.ts';
import { noise3 } from './sdf.ts';
import type { ClipSpec, Extra, Pose, Species } from './creatures.ts';
import { eye, mix, smooth, stride, tone } from './creatures.ts';

export interface WolfColors {
  fur: string;
  side: string;
  back: string;
  stripe: string;
  belly: string;
  ruff: string;
  nose: string;
  mouth: string;
  tooth: string;
  iris: string;
  irisLight: string;
  pupil: string;
}

export function wolf(col: WolfColors): Species {
  const T = Object.fromEntries(Object.entries(col).map(([k, v]) => [k, tone(v)])) as Record<keyof WolfColors, Vec3>;
  const EYE: Vec3 = [0.052, 0.903, 0.562];

  // Шерсть: бока сизые, спина темнее с полосой, брюхо, горло и внутренняя сторона лап — светлые.
  const fur = (p: Vec3, n: Vec3): Vec3 => {
    const grain = 0.94 + 0.1 * noise3([p[0] * 22, p[1] * 22, p[2] * 22], 5);
    let c = mix(T.side, T.fur, smooth(-0.35, 0.15, n[1]));
    c = mix(c, T.back, smooth(0.45, 0.9, n[1]) * 0.85);
    c = mix(c, T.stripe, smooth(0.05, 0.015, Math.abs(p[0])) * smooth(0.8, 0.98, n[1]) * smooth(0.6, 0.7, p[1]) * 0.8);
    c = mix(c, T.belly, smooth(-0.2, -0.65, n[1]) * smooth(0.3, 0.5, p[1]));
    // Лапы ниже запястья — светлее («носочки»).
    c = mix(c, T.belly, smooth(0.16, 0.08, p[1]) * 0.6);
    return [c[0] * grain, c[1] * grain, c[2] * grain];
  };
  // Воротник: снаружи серый с светлыми кончиками, спереди — светлый.
  const ruff = (p: Vec3, n: Vec3): Vec3 => {
    // Расстояние от оси шеи: кончики прядей светлее.
    const t = Math.max(0, Math.min(1, ((p[1] - 0.72) * 0.13 + (p[2] - 0.24) * 0.2) / (0.13 * 0.13 + 0.2 * 0.2)));
    const d = Math.hypot(p[0], p[1] - (0.72 + 0.13 * t), p[2] - (0.24 + 0.2 * t));
    let c = mix(fur(p, n), T.ruff, smooth(0.1, 0.2, d) * 0.85);
    return mix(c, T.belly, smooth(0.2, 0.8, n[2] - n[1] * 0.5) * 0.6);
  };
  // Морда: светлая снизу, по щекам и над глазами; тёмный нос; тёмная «маска» вокруг глаз.
  const face = (p: Vec3, n: Vec3): Vec3 => {
    let c = mix(T.fur, T.back, smooth(0.5, 0.95, n[1]) * 0.6);
    c = mix(c, T.belly, smooth(0.1, -0.45, n[1]) * smooth(0.5, 0.56, p[2]));
    c = mix(c, T.belly, smooth(0.66, 0.7, p[2]) * 0.4);
    const e = Math.hypot(Math.abs(p[0]) - EYE[0], p[1] - EYE[1], p[2] - EYE[2]);
    c = mix(c, T.stripe, smooth(0.04, 0.026, e) * 0.85);
    // Светлая отметина над глазом — волчья «бровь».
    const brow = Math.hypot(Math.abs(p[0]) - 0.045, p[1] - 0.94, p[2] - 0.555);
    c = mix(c, T.belly, smooth(0.024, 0.012, brow) * 0.85);
    c = mix(c, T.nose, smooth(0.03, 0.022, Math.hypot(p[0], (p[1] - 0.855) * 1.3, p[2] - 0.74)));
    return c;
  };
  const jaw = (p: Vec3, n: Vec3): Vec3 => mix(T.belly, T.fur, smooth(0.2, 0.8, n[1]) * 0.3);
  const ear = (p: Vec3, n: Vec3): Vec3 => {
    let c = mix(T.back, T.belly, smooth(0.2, 0.7, n[2]) * 0.7);
    c = mix(c, T.stripe, smooth(1.02, 1.07, p[1]));
    return c;
  };
  const tail = (p: Vec3, n: Vec3): Vec3 => {
    let c = mix(T.fur, T.back, smooth(0.2, 0.9, n[1]) * 0.7);
    c = mix(c, T.belly, smooth(-0.1, -0.6, n[1]) * 0.6);
    return mix(c, T.stripe, smooth(0.45, 0.36, p[1]));
  };
  const mouth = (): Vec3 => T.mouth;

  const blobs = (b: (name: string) => number): Blob[] => {
    const L: Blob[] = [
      // Корпус: глубокая грудь, поджарый живот, круп.
      { shape: { kind: 'ell', c: [0, 0.66, -0.38], r: [0.13, 0.14, 0.17] }, bone: b('hips'), blend: 0.08, paint: fur },
      { shape: { kind: 'ell', c: [0, 0.67, -0.12], r: [0.122, 0.125, 0.25] }, bone: b('spine'), blend: 0.1, paint: fur },
      { shape: { kind: 'ell', c: [0, 0.64, 0.15], r: [0.145, 0.2, 0.19] }, bone: b('chest'), blend: 0.1, paint: fur },
      // Шея.
      { shape: { kind: 'cap', a: [0, 0.72, 0.24], b: [0, 0.85, 0.44], ra: 0.1, rb: 0.072 }, bone: b('neck'), blend: 0.08, paint: fur },
      // Голова: череп, надбровья, морда, нос; нижняя челюсть — своя кость.
      { shape: { kind: 'ell', c: [0, 0.895, 0.49], r: [0.088, 0.078, 0.098] }, bone: b('head'), blend: 0.04, paint: face },
      { shape: { kind: 'cap', a: [0, 0.875, 0.56], b: [0, 0.85, 0.715], ra: 0.052, rb: 0.034 }, bone: b('head'), blend: 0.04, paint: face },
      { shape: { kind: 'ell', c: [0, 0.856, 0.732], r: [0.026, 0.02, 0.018] }, bone: b('head'), blend: 0.012, paint: face },
      { shape: { kind: 'cap', a: [0, 0.83, 0.5], b: [0, 0.818, 0.68], ra: 0.036, rb: 0.024 }, bone: b('jaw'), blend: 0.012, paint: jaw },
      // Пасть изнутри — тёмная, видна, когда челюсть открыта.
      { shape: { kind: 'cap', a: [0, 0.845, 0.52], b: [0, 0.835, 0.66], ra: 0.03, rb: 0.02 }, bone: b('head'), blend: 0.006, paint: mouth },
      // Хвост — пушистый, двумя костями.
      { shape: { kind: 'cap', a: [0, 0.69, -0.54], b: [0, 0.6, -0.68], ra: 0.04, rb: 0.065 }, bone: b('tail'), blend: 0.05, paint: tail },
      { shape: { kind: 'cap', a: [0, 0.58, -0.71], b: [0, 0.42, -0.86], ra: 0.075, rb: 0.07 }, bone: b('tail2'), blend: 0.05, paint: tail },
      { shape: { kind: 'cap', a: [0, 0.42, -0.86], b: [0, 0.33, -0.94], ra: 0.068, rb: 0.02 }, bone: b('tail2'), blend: 0.04, paint: tail },
    ];
    // Грива: два кольца прядей вокруг шеи, кончиками назад и вниз, ложатся на плечи и загривок.
    for (const [z0, y0, r0, len, n0] of [[0.29, 0.76, 0.1, 0.17, 15], [0.37, 0.82, 0.08, 0.12, 9]] as const) {
      for (let k = 0; k < n0; k++) {
        const a = -1.75 + (3.5 * k) / (n0 - 1);
        const ring: Vec3 = [Math.sin(a) * r0, y0 + Math.cos(a) * r0, z0];
        const dir: Vec3 = [Math.sin(a) * 0.35, Math.cos(a) * 0.3 - 0.25, -0.85];
        const dl = Math.hypot(dir[0], dir[1], dir[2]);
        const l = len * (0.85 + 0.3 * noise3([k * 3.1, z0 * 10, 0], 9));
        const out: Vec3 = [ring[0] + (dir[0] / dl) * l, ring[1] + (dir[1] / dl) * l, ring[2] + (dir[2] / dl) * l];
        L.push({ shape: { kind: 'cap', a: ring, b: out, ra: 0.042, rb: 0.008 }, bone: b('neck'), blend: 0.03, paint: ruff });
      }
    }
    // Шерсть на груди — клинья вниз.
    for (const x of [-0.05, 0, 0.05]) L.push({ shape: { kind: 'cap', a: [x, 0.7, 0.3], b: [x * 1.3, 0.5, 0.31 - Math.abs(x)], ra: 0.05, rb: 0.012 }, bone: b('chest'), blend: 0.04, paint: ruff });
    for (const s of [1, -1]) {
      const side = s > 0 ? 'l' : 'r';
      // Надбровья — взгляд строже.
      L.push({ shape: { kind: 'ell', c: [s * 0.045, 0.935, 0.545], r: [0.034, 0.018, 0.04], rot: [0, 0, -s * 0.35] }, bone: b('head'), blend: 0.02, paint: face });
      // Щёки: пушистые клинья назад.
      L.push({ shape: { kind: 'cap', a: [s * 0.06, 0.87, 0.5], b: [s * 0.135, 0.83, 0.41], ra: 0.04, rb: 0.01 }, bone: b('head'), blend: 0.03, paint: face });
      L.push({ shape: { kind: 'cap', a: [s * 0.05, 0.84, 0.48], b: [s * 0.11, 0.78, 0.4], ra: 0.035, rb: 0.01 }, bone: b('head'), blend: 0.03, paint: face });
      // Уши: острые, торчком.
      L.push({ shape: { kind: 'cap', a: [s * 0.052, 0.95, 0.47], b: [s * 0.088, 1.075, 0.45], ra: 0.038, rb: 0.006 }, bone: b(`ear_${side}`), blend: 0.025, paint: ear });
      // Передняя лапа.
      const fx = s * 0.092;
      L.push({ shape: { kind: 'cap', a: [fx, 0.66, 0.2], b: [fx, 0.4, 0.15], ra: 0.072, rb: 0.048 }, bone: b(`arm_${side}`), blend: 0.07, paint: fur });
      L.push({ shape: { kind: 'cap', a: [fx, 0.4, 0.15], b: [fx, 0.12, 0.185], ra: 0.044, rb: 0.032 }, bone: b(`fore_${side}`), blend: 0.025, paint: fur });
      L.push({ shape: { kind: 'cap', a: [fx, 0.12, 0.185], b: [fx, 0.045, 0.215], ra: 0.033, rb: 0.035 }, bone: b(`paw_${side}`), blend: 0.02, paint: fur });
      L.push({ shape: { kind: 'ell', c: [fx, 0.034, 0.235], r: [0.044, 0.034, 0.058] }, bone: b(`paw_${side}`), blend: 0.02, paint: fur });
      // Задняя лапа.
      const hx = s * 0.096;
      L.push({ shape: { kind: 'ell', c: [hx, 0.57, -0.38], r: [0.078, 0.16, 0.125], rot: [-0.3, 0, 0] }, bone: b(`thigh_${side}`), blend: 0.07, paint: fur });
      L.push({ shape: { kind: 'cap', a: [hx, 0.44, -0.3], b: [hx, 0.22, -0.45], ra: 0.056, rb: 0.034 }, bone: b(`shin_${side}`), blend: 0.03, paint: fur });
      L.push({ shape: { kind: 'cap', a: [hx, 0.22, -0.45], b: [hx, 0.05, -0.4], ra: 0.032, rb: 0.033 }, bone: b(`foot_${side}`), blend: 0.02, paint: fur });
      L.push({ shape: { kind: 'ell', c: [hx, 0.034, -0.37], r: [0.042, 0.034, 0.056] }, bone: b(`foot_${side}`), blend: 0.02, paint: fur });
    }
    return L;
  };

  const extras = (detail: 'full' | 'low'): Extra[] => {
    const out: Extra[] = [];
    for (const s of [1, -1]) {
      out.push(...eye([s * EYE[0], EYE[1], EYE[2]], 0.025, [s * 0.55, 0.0, 0.83], { pupil: T.pupil, iris: T.iris, light: T.irisLight }, detail, 0.38));
      if (detail === 'full') {
        // Клыки: верхние на голове, нижние на челюсти.
        const fang = (x: number, y: number, z: number, down: boolean): Extra => ({
          geo: transform(capsule(0, 0.03, 0.0065, 0.0008, 6, 1), compose(translate(x, y, z), rotateX(down ? Math.PI : 0))),
          paint: { color: '#e8f3fa' },
          bone: down ? 'head' : 'jaw',
        });
        out.push(fang(s * 0.022, 0.842, 0.69, true), fang(s * 0.018, 0.818, 0.665, false));
      }
    }
    return out;
  };

  // ---------- анимации ----------

  const legs = (ph: number, duty: number, amp: number, off: { lh: number; lf: number; rh: number; rf: number }, fold = 1): Pose['rot'] => {
    const r: Pose['rot'] = {};
    for (const [side, h, f] of [['l', off.lh, off.lf], ['r', off.rh, off.rf]] as [string, number, number][]) {
      const [ah, kh] = stride(ph + h, duty, amp);
      r[`thigh_${side}`] = [ah, 0, 0];
      r[`shin_${side}`] = [kh * 0.6 * fold - ah * 0.2, 0, 0];
      r[`foot_${side}`] = [-kh * 0.95 * fold + ah * 0.1, 0, 0];
      const [af, kf] = stride(ph + f, duty, amp * 0.9);
      r[`arm_${side}`] = [af, 0, 0];
      r[`fore_${side}`] = [kf * 0.5 * fold, 0, 0];
      r[`paw_${side}`] = [kf * 1.3 * fold, 0, 0];
    }
    return r;
  };
  const S = (x: number) => Math.sin(x * Math.PI * 2);

  const clips: ClipSpec[] = [
    {
      name: 'idle', duration: 3.2, loop: true,
      pose: (ph) => ({
        rot: {
          chest: [S(ph * 2) * 0.012, 0, 0],
          neck: [0.05 - S(ph * 2) * 0.02, S(ph) * 0.1, 0],
          head: [0.03, S(ph) * 0.15, 0],
          ear_l: [0, 0, S(ph * 3) * 0.05], ear_r: [0, 0, -S(ph * 3) * 0.05],
          tail: [0.05, S(ph) * 0.2, 0], tail2: [0.05, S(ph + 0.15) * 0.25, 0],
        },
      }),
      plant: () => 0,
    },
    {
      name: 'walk', duration: 1.0, loop: true,
      pose: (ph) => {
        const rot = legs(ph, 0.62, 0.32, { lh: 0, lf: 0.25, rh: 0.5, rf: 0.75 }, 0.85);
        rot.neck = [0.12 + S(ph * 2) * 0.03, S(ph) * 0.05, 0];
        rot.head = [0.05, -S(ph) * 0.05, 0];
        rot.hips = [0, S(ph) * 0.05, S(ph) * 0.04];
        rot.tail = [0.15, S(ph) * 0.2, 0];
        rot.tail2 = [0.05, S(ph + 0.2) * 0.25, 0];
        return { rot };
      },
      plant: () => 0,
    },
    {
      name: 'run', duration: 0.5, loop: true,
      pose: (ph) => {
        // Галоп: задние почти вместе, передние — со сдвигом; спина то сжимается, то вытягивается.
        const rot = legs(ph, 0.38, 0.6, { lh: 0, rh: 0.08, lf: 0.45, rf: 0.55 }, 1.1);
        const flex = Math.sin(ph * Math.PI * 2 + 0.6);
        rot.hips = [flex * 0.16, 0, 0];
        rot.chest = [-flex * 0.12, 0, 0];
        rot.neck = [0.2 - flex * 0.08, 0, 0];
        rot.head = [-0.1 + flex * 0.06, 0, 0];
        rot.ear_l = [-0.4, 0, 0]; rot.ear_r = [-0.4, 0, 0];
        rot.tail = [-0.1 + flex * 0.1, 0, 0]; rot.tail2 = [-0.2, 0, 0];
        return { rot };
      },
      plant: (ph) => Math.max(0, Math.sin(Math.PI * 4 * (ph - 0.43))) * 0.1,
    },
    {
      name: 'alert', duration: 1.6, loop: true,
      pose: (ph) => ({
        // Стойка: голова низко и вперёд, загривок поднят, хвост прямо, губа приподнята.
        rot: {
          chest: [0.12, 0, 0], arm_l: [-0.2, 0, 0.05], arm_r: [-0.2, 0, -0.05], fore_l: [0.1, 0, 0], fore_r: [0.1, 0, 0],
          neck: [0.3, S(ph) * 0.06, 0], head: [-0.25, S(ph) * 0.08, 0], jaw: [0.12 + S(ph * 4) * 0.03, 0, 0],
          ear_l: [-0.3, 0, -0.1], ear_r: [-0.3, 0, 0.1],
          tail: [-0.15, 0, 0], tail2: [-0.05, 0, 0],
          spine: [-0.04, 0, 0],
        },
      }),
      plant: () => 0,
    },
    {
      name: 'attack', duration: 0.9, loop: false,
      pose: (ph) => {
        // Замах (присел), прыжок вперёд с открытой пастью, укус и возврат.
        const crouch = smooth(0, 0.35, ph) * (1 - smooth(0.4, 0.5, ph));
        const leap = smooth(0.38, 0.55, ph) * (1 - smooth(0.7, 1, ph));
        const bite = smooth(0.45, 0.55, ph) * (1 - smooth(0.6, 0.72, ph));
        return {
          rot: {
            hips: [0.15 * crouch - 0.15 * leap, 0, 0],
            thigh_l: [-0.15 * crouch + 0.4 * leap, 0, 0], thigh_r: [-0.15 * crouch + 0.45 * leap, 0, 0],
            shin_l: [0.45 * crouch, 0, 0], shin_r: [0.45 * crouch, 0, 0],
            foot_l: [-0.5 * crouch, 0, 0], foot_r: [-0.5 * crouch, 0, 0],
            chest: [0.1 * crouch - 0.2 * leap, 0, 0],
            arm_l: [0.3 * crouch - 0.7 * leap, 0, 0], arm_r: [0.3 * crouch - 0.75 * leap, 0, 0],
            fore_l: [0.4 * crouch + 0.5 * leap, 0, 0], fore_r: [0.4 * crouch + 0.5 * leap, 0, 0],
            paw_l: [0.6 * leap, 0, 0], paw_r: [0.6 * leap, 0, 0],
            neck: [0.3 * crouch - 0.1 * leap, 0, 0],
            head: [-0.2 * crouch + 0.1 * leap - 0.2 * bite, 0, 0],
            jaw: [0.15 * crouch + 0.55 * bite, 0, 0],
            ear_l: [-0.5, 0, 0], ear_r: [-0.5, 0, 0],
            tail: [-0.2, 0, 0],
          },
          root: [0, -0.06 * crouch + 0.12 * leap, 0.45 * leap],
        };
      },
    },
    {
      name: 'hurt', duration: 0.45, loop: false,
      pose: (ph) => {
        const k = Math.sin(Math.PI * Math.min(1, ph * 1.4));
        return { rot: { neck: [-0.3 * k, 0.2 * k, 0], head: [-0.2 * k, 0.2 * k, 0.15 * k], spine: [0, 0, 0.08 * k], ear_l: [0.6 * k, 0, 0.3 * k], ear_r: [0.6 * k, 0, -0.3 * k], tail: [0.6 * k, 0, 0] }, root: [0, 0, -0.12 * k] };
      },
    },
    {
      name: 'death', duration: 1.3, loop: false,
      pose: (ph) => {
        // Подламываются лапы, волк заваливается на бок.
        const fall = smooth(0.1, 0.75, ph);
        const k = smooth(0, 0.35, ph);
        return {
          rot: {
            hips: [0, 0, 1.45 * fall],
            shin_l: [0.6 * k, 0, 0], shin_r: [0.6 * k, 0, 0], foot_l: [-0.7 * k, 0, 0], foot_r: [-0.7 * k, 0, 0],
            fore_l: [0.6 * k, 0, 0], fore_r: [0.6 * k, 0, 0], paw_l: [0.9 * k, 0, 0], paw_r: [0.9 * k, 0, 0],
            thigh_l: [0.3 * fall, 0, -0.3 * fall], arm_l: [-0.3 * fall, 0, -0.3 * fall],
            neck: [0.2 * fall, 0, -0.4 * fall], head: [0.2 * fall, 0, 0], jaw: [0.2 * fall, 0, 0],
            tail: [0.4 * fall, 0, -0.3 * fall], tail2: [0.3 * fall, 0, 0],
            ear_l: [0.5 * fall, 0, 0], ear_r: [0.5 * fall, 0, 0],
          },
          root: [0.32 * fall, -0.5 * fall, 0],
        };
      },
    },
    {
      name: 'eat', duration: 2.4, loop: true,
      pose: (ph) => {
        // Ест у туши: передние шире, морда у земли, рвёт — рывок головой вверх-вбок дважды за круг.
        const tug = Math.max(0, Math.sin(ph * Math.PI * 4)) ** 3;
        const chew = Math.sin(ph * Math.PI * 2 * 6) * 0.12;
        return {
          rot: {
            chest: [0.22, 0, 0],
            arm_l: [-0.3, 0, 0.18], arm_r: [-0.3, 0, -0.18], fore_l: [0.25, 0, 0], fore_r: [0.25, 0, 0],
            neck: [0.95 - tug * 0.35, tug * 0.25, 0], head: [0.35 - tug * 0.2, -tug * 0.2, tug * 0.15],
            jaw: [0.15 + chew + tug * 0.2, 0, 0],
            ear_l: [-0.2, 0, -0.1], ear_r: [-0.2, 0, 0.1],
            tail: [0.2, Math.sin(ph * Math.PI * 2) * 0.25, 0],
          },
          root: [0, -0.03, -tug * 0.06],
        };
      },
    },
  ];

  return {
    name: 'wolf',
    bones: [
      { name: 'hips', parent: null, head: [0, 0.66, -0.38] },
      { name: 'spine', parent: 'hips', head: [0, 0.68, -0.12] },
      { name: 'chest', parent: 'spine', head: [0, 0.7, 0.15] },
      { name: 'neck', parent: 'chest', head: [0, 0.74, 0.27] },
      { name: 'head', parent: 'neck', head: [0, 0.865, 0.46] },
      { name: 'jaw', parent: 'head', head: [0, 0.83, 0.5] },
      { name: 'ear_l', parent: 'head', head: [0.052, 0.95, 0.47] },
      { name: 'ear_r', parent: 'head', head: [-0.052, 0.95, 0.47] },
      { name: 'tail', parent: 'hips', head: [0, 0.7, -0.53] },
      { name: 'tail2', parent: 'tail', head: [0, 0.6, -0.69] },
      { name: 'thigh_l', parent: 'hips', head: [0.096, 0.64, -0.4] },
      { name: 'shin_l', parent: 'thigh_l', head: [0.096, 0.44, -0.3] },
      { name: 'foot_l', parent: 'shin_l', head: [0.096, 0.22, -0.45] },
      { name: 'thigh_r', parent: 'hips', head: [-0.096, 0.64, -0.4] },
      { name: 'shin_r', parent: 'thigh_r', head: [-0.096, 0.44, -0.3] },
      { name: 'foot_r', parent: 'shin_r', head: [-0.096, 0.22, -0.45] },
      { name: 'arm_l', parent: 'chest', head: [0.092, 0.66, 0.2] },
      { name: 'fore_l', parent: 'arm_l', head: [0.092, 0.4, 0.15] },
      { name: 'paw_l', parent: 'fore_l', head: [0.092, 0.12, 0.185] },
      { name: 'arm_r', parent: 'chest', head: [-0.092, 0.66, 0.2] },
      { name: 'fore_r', parent: 'arm_r', head: [-0.092, 0.4, 0.15] },
      { name: 'paw_r', parent: 'fore_r', head: [-0.092, 0.12, 0.185] },
    ],
    blobs,
    extras,
    clips,
    box: [[-0.3, -0.02, -1.05], [0.3, 1.12, 0.8]],
    care: (p) => (p[1] > 0.78 && p[2] > 0.4 ? 6 : 1),
    soft: 0.03,
    feet: ['foot_l', 'foot_r', 'paw_l', 'paw_r'].map((bone) => ({ bone, sole: [bone.endsWith('l') ? 0.094 : -0.094, 0, bone.startsWith('foot') ? -0.37 : 0.235] as Vec3 })),
  };
}
