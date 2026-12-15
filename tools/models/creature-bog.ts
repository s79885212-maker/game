// Болотник: круглое существо из торфа и мха, с камышом на спине, длинными руками до земли и двумя болотными
// огоньками вместо глаз (docs/world/creatures.md). Заменяет фигуры-заглушки bog_thing из data/combat.json.
// Анимации: idle (покачивание), walk (переваливается), attack (удар руками сверху), hurt, death.

import type { Geo, Vec3 } from './mesh.ts';
import { random, sphere, translate, transform } from './mesh.ts';
import { blade, tube } from './organic.ts';
import type { Blob } from './sdf.ts';
import { noise3 } from './sdf.ts';
import type { ClipSpec, Extra, Species } from './creatures.ts';
import { mix, smooth, stride, tone, TAU } from './creatures.ts';

export interface BogColors {
  peat: string;
  peatDark: string;
  mud: string;
  moss: string;
  mossLight: string;
  socket: string;
  glow: string;
  reed: string;
  reedDry: string;
  cattail: string;
}

export function bogThing(col: BogColors): Species {
  const T = Object.fromEntries(Object.entries(col).map(([k, v]) => [k, tone(v)])) as Record<keyof BogColors, Vec3>;
  const EYES: Vec3[] = [[0.17, 1.08, 0.4], [-0.15, 1.1, 0.41]];

  // Торф: тёмный, с прожилками; низ мокрый и грязный; сверху — шапки мха.
  const peat = (p: Vec3, n: Vec3): Vec3 => {
    const k = noise3([p[0] * 5, p[1] * 5, p[2] * 5], 21);
    const fib = 0.5 + 0.5 * Math.sin(p[1] * 40 + k * 6);
    let c = mix(T.peat, T.peatDark, fib * 0.45);
    c = mix(c, T.mud, smooth(0.45, 0.1, p[1]) * 0.7);
    const mossy = smooth(0.35, 0.7, n[1] + k * 0.6) * smooth(0.8, 1.05, p[1] + k * 0.15);
    c = mix(c, mix(T.moss, T.mossLight, smooth(0.1, 0.6, noise3([p[0] * 13, p[1] * 13, p[2] * 13], 22))), mossy);
    return c;
  };
  // Глазницы и пасть — глубоко тёмные, у края огоньков — тёплый отсвет.
  const socket = (p: Vec3): Vec3 => {
    const d = Math.min(...EYES.map((e) => Math.hypot(p[0] - e[0], p[1] - e[1], p[2] - e[2])));
    return mix(T.socket, T.glow, smooth(0.11, 0.05, d) * 0.35);
  };
  const lump = (p: Vec3) => 0.025 * noise3([p[0] * 6, p[1] * 6, p[2] * 6], 23);

  const blobs = (b: (name: string) => number): Blob[] => {
    const L: Blob[] = [
      // Тело-кочка: широкий низ, горб, нависающий «лоб» с глазницами.
      { shape: { kind: 'ell', c: [0, 0.6, 0], r: [0.56, 0.5, 0.48] }, bone: b('hips'), blend: 0.15, paint: peat, bump: lump },
      { shape: { kind: 'ell', c: [0, 0.92, -0.04], r: [0.5, 0.42, 0.44] }, bone: b('body'), blend: 0.18, paint: peat, bump: lump },
      { shape: { kind: 'ell', c: [0, 1.12, 0.16], r: [0.38, 0.24, 0.3] }, bone: b('head'), blend: 0.14, paint: peat, bump: lump },
      { shape: { kind: 'ell', c: [0.12, 1.22, -0.18], r: [0.24, 0.18, 0.22] }, bone: b('body'), blend: 0.14, paint: peat, bump: lump },
      // Глазницы и рот — вырезы.
      { shape: { kind: 'ell', c: [0.17, 1.07, 0.49], r: [0.1, 0.085, 0.11] }, bone: b('head'), blend: 0.035, paint: socket, carve: true },
      { shape: { kind: 'ell', c: [-0.15, 1.09, 0.5], r: [0.09, 0.078, 0.1] }, bone: b('head'), blend: 0.035, paint: socket, carve: true },
      { shape: { kind: 'ell', c: [0.01, 0.86, 0.52], r: [0.2, 0.045, 0.12], rot: [0, 0, 0.08] }, bone: b('jaw'), blend: 0.03, paint: socket, carve: true },
      // Дно глазниц и пасти — тёмное (чтобы вырез был не сквозной и окрашенный).
      { shape: { kind: 'ell', c: [0.17, 1.08, 0.38], r: [0.07, 0.06, 0.05] }, bone: b('head'), blend: 0.02, paint: socket },
      { shape: { kind: 'ell', c: [-0.15, 1.1, 0.39], r: [0.065, 0.055, 0.05] }, bone: b('head'), blend: 0.02, paint: socket },
      { shape: { kind: 'ell', c: [0.01, 0.86, 0.42], r: [0.15, 0.03, 0.05] }, bone: b('jaw'), blend: 0.02, paint: socket },
    ];
    for (const s of [1, -1]) {
      const side = s > 0 ? 'l' : 'r';
      // Плечо-ком, длинная рука до земли, тяжёлая кисть с тремя пальцами-корнями.
      L.push({ shape: { kind: 'ell', c: [s * 0.48, 1.0, 0.05], r: [0.2, 0.18, 0.2] }, bone: b(`arm_${side}`), blend: 0.12, paint: peat, bump: lump });
      L.push({ shape: { kind: 'cap', a: [s * 0.55, 0.98, 0.08], b: [s * 0.7, 0.58, 0.18], ra: 0.13, rb: 0.095 }, bone: b(`arm_${side}`), blend: 0.07, paint: peat, bump: lump });
      L.push({ shape: { kind: 'cap', a: [s * 0.7, 0.58, 0.18], b: [s * 0.72, 0.2, 0.26], ra: 0.095, rb: 0.11 }, bone: b(`fore_${side}`), blend: 0.05, paint: peat, bump: lump });
      L.push({ shape: { kind: 'ell', c: [s * 0.73, 0.13, 0.3], r: [0.13, 0.1, 0.14] }, bone: b(`hand_${side}`), blend: 0.05, paint: peat, bump: lump });
      for (const t of [-1, 0, 1]) {
        const a = t * 0.55;
        L.push({ shape: { kind: 'cap', a: [s * 0.73 + Math.sin(a) * 0.06, 0.1, 0.34], b: [s * 0.73 + Math.sin(a) * 0.15, 0.03, 0.34 + Math.cos(a) * 0.14], ra: 0.045, rb: 0.022 }, bone: b(`hand_${side}`), blend: 0.03, paint: peat });
      }
      // Короткие толстые ноги.
      L.push({ shape: { kind: 'cap', a: [s * 0.24, 0.4, 0], b: [s * 0.27, 0.07, 0.04], ra: 0.15, rb: 0.14 }, bone: b(`leg_${side}`), blend: 0.1, paint: peat, bump: lump });
      L.push({ shape: { kind: 'ell', c: [s * 0.28, 0.06, 0.1], r: [0.16, 0.07, 0.19] }, bone: b(`leg_${side}`), blend: 0.05, paint: peat });
    }
    return L;
  };

  const extras = (detail: 'full' | 'low'): Extra[] => {
    const out: Extra[] = [];
    // Огоньки-глаза: светящееся ядро и вокруг — шар чуть больше, тоже светящийся (мягкий ореол).
    EYES.forEach((e, k) => {
      const r = k === 0 ? 0.05 : 0.044;
      out.push({ geo: transform(sphere(r, 12, 8), translate(e[0], e[1], e[2] + 0.03)), paint: { color: col.glow, finish: 'glow' }, bone: 'head' });
      if (detail === 'full') out.push({ geo: transform(sphere(r * 0.45, 8, 5), translate(e[0] + 0.01, e[1] + 0.012, e[2] + 0.068)), paint: { color: '#ffe08a', finish: 'glow' }, bone: 'head' });
    });
    const rand = random(31);
    // Камыш на спине: стебли с рогозом и листья-ленты.
    const top = (x: number, z: number) => 0.92 + 0.42 * Math.sqrt(Math.max(0, 1 - (x / 0.5) ** 2 - ((z + 0.04) / 0.44) ** 2)) - 0.06;
    const nReeds = detail === 'full' ? 9 : 4;
    for (let k = 0; k < nReeds; k++) {
      const a = -0.6 + rand() * 2.4 + Math.PI, d = 0.12 + rand() * 0.25;
      const x = Math.sin(a) * d, z = -0.06 + Math.cos(a) * d;
      const y = top(x, z);
      const h = 0.5 + rand() * 0.45, lean = 0.12 + rand() * 0.15;
      const tip: Vec3 = [x + Math.sin(a) * lean, y + h, z + Math.cos(a) * lean];
      const mid: Vec3 = [x + Math.sin(a) * lean * 0.3, y + h * 0.5, z + Math.cos(a) * lean * 0.3];
      if (k % 3 === 0) {
        out.push({ geo: tube([[x, y, z], mid, tip], [0.012, 0.009, 0.006], 5), paint: { color: col.reed, wind: true }, bone: 'body' });
        const g = tube([tip, [tip[0], tip[1] + 0.16, tip[2]]], [0.034, 0.03], 6, { capStart: true, capEnd: true });
        out.push({ geo: g, paint: { color: col.cattail, wind: true }, bone: 'body' });
      } else {
        const g: Geo = blade([x, y, z], [Math.sin(a) * 0.25, 1, Math.cos(a) * 0.25], [Math.cos(a), 0, -Math.sin(a)], h, 0.05, 0.12 + rand() * 0.1, 4);
        g.c = [];
        for (let v = 0; v < g.p.length / 3; v++) { const t = (g.p[v * 3 + 1] - y) / h; g.c.push(...mix([1, 1, 1], tone(col.reedDry).map((q, i) => q / tone(col.reed)[i]) as Vec3, smooth(0.5, 1, t))); }
        out.push({ geo: g, paint: { color: col.reed, twoSided: true, wind: true }, bone: 'body' });
      }
    }
    // Свисающие пряди мха с плеч, лба и рук.
    if (detail === 'full' && false) {
      const hang: [Vec3, string][] = [[[0.3, 1.2, 0.3], 'head'], [[-0.28, 1.22, 0.28], 'head'], [[0.05, 1.28, 0.3], 'head'], [[0.6, 1.08, 0.15], 'arm_l'], [[-0.6, 1.08, 0.15], 'arm_r'], [[0.68, 0.7, 0.22], 'arm_l'], [[-0.68, 0.7, 0.22], 'arm_r'], [[0.42, 0.75, 0.38], 'body'], [[-0.4, 0.78, 0.38], 'body']];
      for (const [at, bone] of hang) {
        const len = 0.14 + rand() * 0.14;
        const out0: Vec3 = [Math.sign(at[0]) * 0.3, 0, 0.6];
        const ol = Math.hypot(out0[0], out0[2]);
        const g: Geo = blade(at, [out0[0] / ol * 0.25, -1, out0[2] / ol * 0.25], [out0[2] / ol, 0, -out0[0] / ol], len, 0.07, 0.03, 3);
        out.push({ geo: g, paint: { color: col.mossLight, twoSided: true, wind: true }, bone });
      }
    }
    return out;
  };

  // ---------- анимации ----------
  const S = (x: number) => Math.sin(x * TAU);
  const clips: ClipSpec[] = [
    {
      name: 'idle', duration: 3, loop: true,
      pose: (ph) => ({
        rot: {
          hips: [0, 0, S(ph) * 0.04],
          body: [0.03 + S(ph * 2) * 0.03, S(ph) * 0.05, -S(ph) * 0.03],
          head: [S(ph * 2 + 0.2) * 0.04, -S(ph) * 0.08, 0],
          arm_l: [S(ph + 0.1) * 0.06, 0, S(ph) * 0.05], arm_r: [S(ph + 0.6) * 0.06, 0, S(ph) * 0.05],
          fore_l: [-0.05, 0, 0], fore_r: [-0.05, 0, 0],
          jaw: [Math.max(0, S(ph * 2)) * 0.08, 0, 0],
        },
      }),
      plant: () => 0,
    },
    {
      name: 'walk', duration: 1.5, loop: true,
      pose: (ph) => {
        // Переваливается с ноги на ногу, руки волочатся, чуть отставая.
        const [al, kl] = stride(ph, 0.6, 0.35);
        const [ar, kr] = stride(ph + 0.5, 0.6, 0.35);
        return {
          rot: {
            leg_l: [al - kl * 0.2, 0, 0], leg_r: [ar - kr * 0.2, 0, 0],
            hips: [0.06, S(ph) * 0.12, S(ph) * 0.12],
            body: [0.1, -S(ph) * 0.06, -S(ph) * 0.06],
            head: [-0.05, S(ph) * 0.05, 0],
            arm_l: [-0.15 - S(ph + 0.15) * 0.18, 0, 0.05], arm_r: [-0.15 + S(ph + 0.15) * 0.18, 0, -0.05],
            fore_l: [0.15, 0, 0], fore_r: [0.15, 0, 0],
            hand_l: [0.1, 0, 0], hand_r: [0.1, 0, 0],
          },
        };
      },
      plant: () => 0.04,
    },
    {
      name: 'attack', duration: 1.1, loop: false,
      pose: (ph) => {
        // Замах обеими руками вверх-назад, удар вниз перед собой, тяжёлый возврат.
        const up = smooth(0, 0.4, ph) * (1 - smooth(0.45, 0.55, ph));
        const slam = smooth(0.45, 0.58, ph) * (1 - smooth(0.75, 1, ph));
        return {
          rot: {
            body: [-0.25 * up + 0.35 * slam, 0, 0],
            head: [-0.15 * up + 0.1 * slam, 0, 0],
            jaw: [0.2 * up + 0.3 * slam, 0, 0],
            arm_l: [-2.4 * up - 0.9 * slam, 0, -0.25 * up], arm_r: [-2.4 * up - 0.9 * slam, 0, 0.25 * up],
            fore_l: [-0.5 * up + 0.2 * slam, 0, 0], fore_r: [-0.5 * up + 0.2 * slam, 0, 0],
            hand_l: [-0.3 * up, 0, 0], hand_r: [-0.3 * up, 0, 0],
          },
        };
      },
      plant: () => 0,
    },
    {
      name: 'hurt', duration: 0.5, loop: false,
      pose: (ph) => {
        const k = Math.sin(Math.PI * Math.min(1, ph * 1.3));
        return { rot: { body: [-0.3 * k, 0.15 * k, 0.1 * k], head: [-0.2 * k, 0, 0], arm_l: [0.3 * k, 0, 0.3 * k], arm_r: [0.3 * k, 0, -0.3 * k], jaw: [0.25 * k, 0, 0] } };
      },
      plant: () => 0,
    },
    {
      name: 'death', duration: 1.6, loop: false,
      pose: (ph) => {
        // Оседает в кочку: заваливается вперёд, руки раскидываются по земле, огоньки остаются (гаснут в шейдере).
        const k = smooth(0, 0.8, ph);
        return {
          rot: {
            hips: [0.35 * k, 0, 0], body: [0.55 * k, 0, 0.1 * k], head: [0.3 * k, 0, 0],
            arm_l: [-0.9 * k, 0, -0.9 * k], arm_r: [-0.9 * k, 0, 0.9 * k], fore_l: [0.4 * k, 0, 0], fore_r: [0.4 * k, 0, 0],
            leg_l: [-0.5 * k, 0, -0.3 * k], leg_r: [-0.5 * k, 0, 0.3 * k],
          },
          root: [0, -0.32 * k, 0.1 * k],
        };
      },
    },
  ];

  return {
    name: 'bog_thing',
    bones: [
      { name: 'hips', parent: null, head: [0, 0.45, 0] },
      { name: 'body', parent: 'hips', head: [0, 0.78, 0] },
      { name: 'head', parent: 'body', head: [0, 1.0, 0.1] },
      { name: 'jaw', parent: 'body', head: [0, 0.88, 0.3] },
      { name: 'arm_l', parent: 'body', head: [0.5, 1.0, 0.06] },
      { name: 'fore_l', parent: 'arm_l', head: [0.7, 0.58, 0.18] },
      { name: 'hand_l', parent: 'fore_l', head: [0.72, 0.2, 0.26] },
      { name: 'arm_r', parent: 'body', head: [-0.5, 1.0, 0.06] },
      { name: 'fore_r', parent: 'arm_r', head: [-0.7, 0.58, 0.18] },
      { name: 'hand_r', parent: 'fore_r', head: [-0.72, 0.2, 0.26] },
      { name: 'leg_l', parent: 'hips', head: [0.24, 0.42, 0] },
      { name: 'leg_r', parent: 'hips', head: [-0.24, 0.42, 0] },
    ],
    blobs,
    extras,
    clips,
    box: [[-1.0, -0.02, -0.65], [1.0, 1.5, 0.75]],
    care: (p) => (p[2] > 0.3 && p[1] > 0.8 ? 4 : 1),
    soft: 0.06,
    feet: [
      { bone: 'leg_l', sole: [0.28, 0, 0.1] }, { bone: 'leg_r', sole: [-0.28, 0, 0.1] },
      { bone: 'hand_l', sole: [0.73, 0.02, 0.32] }, { bone: 'hand_r', sole: [-0.73, 0.02, 0.32] },
    ],
  };
}
