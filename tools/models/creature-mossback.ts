// Мохоспин: медлительный житель нагорья, похожий на черепаху с длинной шеей. Панцирь — поросший мхом
// холмик с папоротником и камешками, по краю — кора. Кожа глинисто-оливковая, морда добрая, глаза сонные
// (docs/world/creatures.md). Анимации: idle, walk, graze (жуёт мох у земли), hide (прячет голову).

import type { Geo, Vec3 } from './mesh.ts';
import { random, translate, transform, compose, rotateY } from './mesh.ts';
import { frond, rockGeo, blade } from './organic.ts';
import type { Blob } from './sdf.ts';
import { noise3 } from './sdf.ts';
import type { ClipSpec, Extra, Pose, Species } from './creatures.ts';
import { eye, mix, smooth, stride, tone, TAU } from './creatures.ts';

export interface MossbackColors {
  skin: string;
  skinDark: string;
  belly: string;
  muzzle: string;
  mouth: string;
  bark: string;
  barkDark: string;
  moss: string;
  mossDark: string;
  mossLight: string;
  fern: string;
  stone: string;
  iris: string;
  pupil: string;
}

/** Высота края панциря: выше — мох, полоса ниже — кора. */
const RIM = 0.9;

export function mossback(col: MossbackColors): Species {
  const T = Object.fromEntries(Object.entries(col).map(([k, v]) => [k, tone(v)])) as Record<keyof MossbackColors, Vec3>;
  const EYE: Vec3 = [0.128, 1.28, 1.545];

  // Кожа: тёплая, к лапам темнее, крупные мягкие пятна-чешуйки.
  const skin = (p: Vec3, n: Vec3): Vec3 => {
    const blot = smooth(0.15, 0.45, noise3([p[0] * 9, p[1] * 9, p[2] * 9], 3));
    let c = mix(T.skin, T.skinDark, blot * 0.35);
    c = mix(c, T.belly, smooth(-0.2, -0.7, n[1]) * 0.7);
    c = mix(c, T.skinDark, smooth(0.35, 0.08, p[1]) * 0.5);
    return c;
  };
  // Панцирь: мох сверху пятнами трёх оттенков, по краю кора полосами.
  const shell = (p: Vec3, n: Vec3): Vec3 => {
    const k = noise3([p[0] * 4, p[1] * 4, p[2] * 4], 11);
    const k2 = noise3([p[0] * 13, p[1] * 13, p[2] * 13], 12);
    let moss = mix(T.mossDark, T.moss, smooth(-0.3, 0.3, k));
    moss = mix(moss, T.mossLight, smooth(0.15, 0.55, k2) * smooth(0.2, 0.9, n[1]) * 0.9);
    moss = mix(moss, T.mossDark, smooth(0.1, -0.4, n[1]) * 0.6);
    const stripes = 0.5 + 0.5 * Math.sin(Math.atan2(p[0], p[2]) * 26 + k * 3);
    const bark = mix(T.bark, T.barkDark, stripes * 0.6);
    const top = smooth(RIM - 0.015, RIM + 0.025, p[1] + k * 0.035);
    let c = mix(bark, moss, top);
    // Низ панциря (брюшной щит) — светлый.
    c = mix(c, T.belly, smooth(0.66, 0.6, p[1]) * smooth(-0.3, -0.7, n[1]));
    return c;
  };
  const face = (p: Vec3, n: Vec3): Vec3 => {
    let c = skin(p, n);
    c = mix(c, T.muzzle, smooth(1.56, 1.64, p[2]) * 0.8 + smooth(-0.1, -0.6, n[1]) * 0.5);
    // Рот — мягкая тёмная линия с улыбкой (уголки чуть выше).
    const mouthY = 1.155 + 0.3 * p[0] * p[0];
    c = mix(c, T.mouth, smooth(0.007, 0.002, Math.abs(p[1] - mouthY)) * smooth(1.52, 1.57, p[2]) * smooth(0.1, 0.07, Math.abs(p[0])));
    // Ноздри.
    const nos = Math.min(Math.hypot(p[0] - 0.03, p[1] - 1.235, p[2] - 1.66), Math.hypot(p[0] + 0.03, p[1] - 1.235, p[2] - 1.66));
    c = mix(c, T.mouth, smooth(0.012, 0.006, nos));
    // Румянец под глазами.
    const ch = Math.hypot(Math.abs(p[0]) - 0.11, p[1] - 1.215, p[2] - 1.53);
    c = mix(c, tone('#c9824a'), smooth(0.05, 0.015, ch) * 0.35);
    return c;
  };
  const mossBump = (p: Vec3) => (p[1] > RIM ? (0.014 + 0.014 * noise3([p[0] * 6, p[1] * 6, p[2] * 6], 13)) * smooth(RIM, RIM + 0.1, p[1]) : 0);

  const blobs = (b: (name: string) => number): Blob[] => {
    const L: Blob[] = [
      // Панцирь: купол, нависающий край, брюшной щит.
      { shape: { kind: 'ell', c: [0, 0.98, -0.05], r: [0.78, 0.6, 1.02] }, bone: b('body'), blend: 0.1, paint: shell, bump: mossBump },
      { shape: { kind: 'ell', c: [0, 0.82, -0.05], r: [0.9, 0.12, 1.14] }, bone: b('body'), blend: 0.07, paint: shell },
      { shape: { kind: 'ell', c: [0, 0.7, -0.03], r: [0.62, 0.2, 0.86] }, bone: b('body'), blend: 0.1, paint: shell },
      // Шея: толстая, морщинистая у основания.
      { shape: { kind: 'cap', a: [0, 0.82, 0.78], b: [0, 1.0, 1.12], ra: 0.22, rb: 0.15 }, bone: b('neck'), blend: 0.1, paint: skin },
      { shape: { kind: 'cap', a: [0, 1.0, 1.12], b: [0, 1.18, 1.36], ra: 0.15, rb: 0.13 }, bone: b('neck2'), blend: 0.08, paint: skin },
      // Голова: лоб, щёки, широкая морда, подбородок.
      { shape: { kind: 'ell', c: [0, 1.26, 1.45], r: [0.17, 0.155, 0.19] }, bone: b('head'), blend: 0.05, paint: face },
      { shape: { kind: 'ell', c: [0, 1.215, 1.585], r: [0.135, 0.095, 0.1] }, bone: b('head'), blend: 0.05, paint: face },
      { shape: { kind: 'ell', c: [0, 1.125, 1.51], r: [0.12, 0.055, 0.12] }, bone: b('jaw'), blend: 0.035, paint: face },
      // Короткий хвост.
      { shape: { kind: 'cap', a: [0, 0.68, -0.95], b: [0, 0.55, -1.18], ra: 0.1, rb: 0.03 }, bone: b('tail'), blend: 0.07, paint: skin },
    ];
    // Холмики мха на куполе — панцирь становится «кочкой», а не яйцом.
    const rand = random(41);
    for (let k = 0; k < 9; k++) {
      const a = rand() * TAU, d = 0.25 + rand() * 0.5;
      const x = Math.sin(a) * d * 0.7, z = -0.05 + Math.cos(a) * d * 0.95;
      const y = 0.98 + 0.6 * Math.sqrt(Math.max(0, 1 - (x / 0.78) ** 2 - ((z + 0.05) / 1.02) ** 2)) - 0.12;
      const r = 0.2 + rand() * 0.15;
      L.push({ shape: { kind: 'ell', c: [x, y, z], r: [r, r * 0.5, r * 1.1] }, bone: b('body'), blend: 0.16, paint: shell, bump: mossBump });
    }
    for (const s of [1, -1]) {
      const side = s > 0 ? 'l' : 'r';
      // Сонное веко: накрывает верх глаза.
      L.push({ shape: { kind: 'ell', c: [s * (EYE[0] + 0.004), EYE[1] + 0.026, EYE[2] - 0.004], r: [0.036, 0.018, 0.04], rot: [0.1, 0, -s * 0.2] }, bone: b('head'), blend: 0.012, paint: face });
      // Лапы-тумбы со «ступнёй» и тремя пальцами-бугорками.
      for (const [up, low, fz] of [[`arm_${side}`, `fore_${side}`, 0.58], [`thigh_${side}`, `shin_${side}`, -0.58]] as const) {
        const x = s * 0.52;
        L.push({ shape: { kind: 'cap', a: [x * 0.9, 0.78, fz], b: [x, 0.42, fz + 0.04], ra: 0.19, rb: 0.15 }, bone: b(up), blend: 0.1, paint: skin });
        L.push({ shape: { kind: 'cap', a: [x, 0.42, fz + 0.04], b: [x, 0.1, fz + 0.05], ra: 0.15, rb: 0.16 }, bone: b(low), blend: 0.05, paint: skin });
        L.push({ shape: { kind: 'ell', c: [x, 0.07, fz + 0.08], r: [0.18, 0.075, 0.2] }, bone: b(low), blend: 0.05, paint: skin });
        for (const t of [-1, 0, 1]) L.push({ shape: { kind: 'ell', c: [x + t * 0.085, 0.045, fz + 0.23 - Math.abs(t) * 0.03], r: [0.045, 0.04, 0.045] }, bone: b(low), blend: 0.02, paint: (p, n) => mix(skin(p, n), T.belly, 0.6) });
      }
    }
    return L;
  };

  const extras = (detail: 'full' | 'low'): Extra[] => {
    const out: Extra[] = [];
    for (const s of [1, -1]) out.push(...eye([s * EYE[0], EYE[1], EYE[2]], 0.033, [s * 0.6, -0.1, 0.8], { pupil: T.pupil, iris: T.iris, light: mix(T.iris, [1.1, 1.05, 0.9], 0.4) }, detail, 0.55));
    const rand = random(7);
    const onShell = (x: number, z: number) => 0.98 + 0.6 * Math.sqrt(Math.max(0, 1 - (x / 0.78) ** 2 - ((z + 0.05) / 1.02) ** 2)) + 0.03;
    // Камешки, вросшие в мох.
    for (const [x, z, sz] of [[0.3, -0.3, 0.24], [0.05, -0.62, 0.16], [-0.42, 0.05, 0.14], [0.45, 0.35, 0.1]] as const) {
      const g = rockGeo([sz * 1.3, sz * 0.8, sz], random(Math.round(x * 100) + 50), { segments: detail === 'full' ? 7 : 5, rowsN: detail === 'full' ? 5 : 3, cuts: 3, sink: sz * 0.3, round: 0.15 });
      g.c = g.p.length ? Array.from({ length: g.p.length / 3 }, (_, k) => { const t = 0.85 + 0.25 * noise3([g.p[k * 3] * 8, g.p[k * 3 + 1] * 8, g.p[k * 3 + 2] * 8], 3); return [t, t, t]; }).flat() : undefined;
      out.push({ geo: transform(g, compose(translate(x, onShell(x, z) - sz * 0.25, z), rotateY(x * 7))), paint: { color: col.stone }, bone: 'body' });
    }
    // Папоротник: два куста на спине, листья дугой.
    for (const [cx, cz, n0, L0] of [[-0.2, -0.2, 7, 0.5], [0.22, 0.32, 5, 0.38], [-0.45, -0.6, 4, 0.3]] as const) {
      const base: Vec3 = [cx, onShell(cx, cz) - 0.02, cz];
      for (let k = 0; k < (detail === 'full' ? n0 : 3); k++) {
        const a = (TAU * k) / n0 + rand() * 0.6, rise = 0.6 + rand() * 0.4;
        const pts: Vec3[] = [];
        for (let q = 0; q <= 4; q++) {
          const t = q / 4, o = L0 * t * (0.55 + 0.45 * t);
          pts.push([base[0] + Math.cos(a) * o, base[1] + L0 * rise * (1.6 * t - 1.2 * t * t), base[2] + Math.sin(a) * o]);
        }
        const g: Geo = frond(pts, [0, 1, 0], 0.16, detail === 'full' ? 5 : 3);
        g.c = [];
        for (let v = 0; v < g.p.length / 3; v++) {
          const t = Math.min(1, Math.hypot(g.p[v * 3] - base[0], g.p[v * 3 + 2] - base[2]) / L0);
          const kk = 0.8 + 0.45 * t;
          g.c.push(kk, kk * 1.02, kk * 0.92);
        }
        out.push({ geo: g, paint: { color: col.fern, twoSided: true, wind: true }, bone: 'body' });
      }
    }
    // Травинки по краю мха.
    if (detail === 'full') {
      const blades: Geo[] = [];
      for (let k = 0; k < 28; k++) {
        const a = rand() * TAU, d = 0.55 + rand() * 0.3;
        const x = Math.sin(a) * d * 0.78, z = -0.05 + Math.cos(a) * d * 1.02;
        const y = onShell(x, z) - 0.04;
        const g = blade([x, y, z], [Math.sin(a) * 0.4, 1, Math.cos(a) * 0.4], [Math.cos(a), 0, -Math.sin(a)], 0.1 + rand() * 0.1, 0.04, 0.04);
        g.c = Array(g.p.length).fill(0).map((_, q) => (q % 3 === 1 ? 1.15 : 1.1));
        blades.push(g);
      }
      for (const g of blades) out.push({ geo: g, paint: { color: col.mossLight, twoSided: true, wind: true }, bone: 'body' });
    }
    return out;
  };

  // ---------- анимации ----------

  const S = (x: number) => Math.sin(x * TAU);
  const legs = (ph: number, amp: number): Pose['rot'] => {
    const r: Pose['rot'] = {};
    // Медленная «диагональная» ходьба: нога в опоре 3/4 круга, лапу поднимает невысоко.
    for (const [side, h, f] of [['l', 0, 0.5], ['r', 0.5, 0]] as [string, number, number][]) {
      const [ah, kh] = stride(ph + h, 0.72, amp);
      r[`thigh_${side}`] = [ah, 0, 0];
      r[`shin_${side}`] = [kh * 0.5, 0, 0];
      const [af, kf] = stride(ph + f, 0.72, amp);
      r[`arm_${side}`] = [af, 0, 0];
      r[`fore_${side}`] = [-kf * 0.45, 0, 0];
    }
    return r;
  };

  const clips: ClipSpec[] = [
    {
      name: 'idle', duration: 6, loop: true,
      pose: (ph) => ({
        rot: {
          body: [S(ph * 2) * 0.008, 0, 0],
          neck: [S(ph) * 0.05, S(ph) * 0.06, 0],
          neck2: [-S(ph) * 0.04, S(ph + 0.1) * 0.08, 0],
          head: [0.05 + S(ph * 2) * 0.03, S(ph + 0.2) * 0.12, S(ph) * 0.05],
          tail: [0, S(ph) * 0.15, 0],
        },
      }),
      plant: () => 0,
    },
    {
      name: 'walk', duration: 2.6, loop: true,
      pose: (ph) => {
        const rot = legs(ph, 0.24);
        rot.body = [0, S(ph) * 0.03, S(ph) * 0.035];
        rot.neck = [S(ph * 2) * 0.04, -S(ph) * 0.06, 0];
        rot.head = [0.04, S(ph) * 0.05, 0];
        rot.tail = [0, S(ph) * 0.2, 0];
        return { rot };
      },
      plant: () => 0.025,
    },
    {
      name: 'graze', duration: 4, loop: true,
      pose: (ph) => {
        // Шея опущена к земле, голова щиплет мох: короткие рывки и жевание.
        const chew = Math.max(0, S(ph * 4)) * 0.12;
        return {
          rot: {
            body: [0.08, 0, 0], arm_l: [-0.08, 0, 0], arm_r: [-0.08, 0, 0],
            neck: [0.62, S(ph) * 0.08, 0], neck2: [0.42, 0, 0],
            head: [-0.2 + S(ph * 4) * 0.05, S(ph) * 0.1, 0], jaw: [chew, 0, 0],
            tail: [0, S(ph) * 0.1, 0],
          },
        };
      },
      plant: () => 0,
    },
    {
      name: 'hide', duration: 3, loop: false,
      pose: (ph) => {
        // Голову и шею прячет под край панциря, лапы подгибает, ложится на брюхо; потом выглядывает обратно.
        const k = smooth(0, 0.18, ph) * (1 - smooth(0.78, 1, ph));
        return {
          rot: {
            neck: [1.15 * k, 0, 0], neck2: [0.45 * k, 0, 0], head: [0.5 * k, 0, 0],
            arm_l: [0.6 * k, 0, -0.5 * k], arm_r: [0.6 * k, 0, 0.5 * k], fore_l: [-0.9 * k, 0, 0], fore_r: [-0.9 * k, 0, 0],
            thigh_l: [-0.6 * k, 0, -0.5 * k], thigh_r: [-0.6 * k, 0, 0.5 * k], shin_l: [0.9 * k, 0, 0], shin_r: [0.9 * k, 0, 0],
            tail: [-0.6 * k, 0, 0],
          },
          root: [0, 0, -0.05 * k],
        };
      },
      plant: () => 0,
    },
    {
      name: 'hurt', duration: 0.5, loop: false,
      pose: (ph) => {
        // Вздрагивает панцирем, голова дёргается назад.
        const k = Math.sin(Math.PI * Math.min(1, ph * 1.3));
        return { rot: { body: [-0.06 * k, 0, 0.05 * k], neck: [-0.4 * k, 0.15 * k, 0], head: [-0.25 * k, 0, 0], jaw: [0.3 * k, 0, 0], tail: [-0.3 * k, 0, 0] }, root: [0, 0.04 * k, -0.06 * k] };
      },
      plant: () => 0,
    },
    {
      name: 'death', duration: 1.8, loop: false,
      pose: (ph) => {
        // Оседает на брюхо: лапы разъезжаются, шея вытягивается и ложится на землю, панцирь кренится.
        const k = smooth(0, 0.8, ph);
        return {
          rot: {
            body: [0.05 * k, 0, 0.22 * k],
            neck: [0.75 * k, 0, 0.1 * k], neck2: [0.3 * k, 0, 0], head: [0.2 * k, 0, 0.2 * k], jaw: [0.15 * k, 0, 0],
            arm_l: [0, 0, -0.9 * k], arm_r: [0, 0, 0.9 * k], thigh_l: [0, 0, -0.9 * k], thigh_r: [0, 0, 0.9 * k],
            tail: [0.3 * k, 0, 0],
          },
          root: [0, -0.32 * k, 0],
        };
      },
    },
  ];

  return {
    name: 'mossback',
    bones: [
      { name: 'body', parent: null, head: [0, 0.95, 0] },
      { name: 'neck', parent: 'body', head: [0, 0.84, 0.8] },
      { name: 'neck2', parent: 'neck', head: [0, 1.0, 1.12] },
      { name: 'head', parent: 'neck2', head: [0, 1.2, 1.38] },
      { name: 'jaw', parent: 'head', head: [0, 1.17, 1.42] },
      { name: 'tail', parent: 'body', head: [0, 0.7, -0.92] },
      { name: 'arm_l', parent: 'body', head: [0.47, 0.78, 0.58] },
      { name: 'fore_l', parent: 'arm_l', head: [0.52, 0.42, 0.62] },
      { name: 'arm_r', parent: 'body', head: [-0.47, 0.78, 0.58] },
      { name: 'fore_r', parent: 'arm_r', head: [-0.52, 0.42, 0.62] },
      { name: 'thigh_l', parent: 'body', head: [0.47, 0.78, -0.58] },
      { name: 'shin_l', parent: 'thigh_l', head: [0.52, 0.42, -0.54] },
      { name: 'thigh_r', parent: 'body', head: [-0.47, 0.78, -0.58] },
      { name: 'shin_r', parent: 'thigh_r', head: [-0.52, 0.42, -0.54] },
    ],
    blobs,
    extras,
    clips,
    box: [[-1.05, -0.02, -1.3], [1.05, 1.75, 1.78]],
    care: (p) => (p[2] > 1.3 && p[1] > 1.05 ? 6 : 1),
    soft: 0.07,
    feet: ['fore_l', 'fore_r', 'shin_l', 'shin_r'].map((bone) => ({ bone, sole: [bone.endsWith('l') ? 0.52 : -0.52, 0, bone.startsWith('fore') ? 0.66 : -0.5] as Vec3 })),
  };
}
