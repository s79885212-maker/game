// Рунный мотылёк: маленькое светящееся тельце и две пары крыльев цвета руны (docs/world/creatures.md).
// Без поля расстояний: модель крошечная (размах ~0.14 м), её видно роем. Кости: body и два крыла,
// клип flap — взмахи крыльев (крылья привязаны к своей кости целиком).

import type { Clip, Geo, Model, Vec3 } from './mesh.ts';
import { sphere, transform, translate, scale, compose } from './mesh.ts';
import { doubleSided, rings } from './organic.ts';
import { euler } from './creatures.ts';

export interface MothColors {
  body: string;
  wing: string;
  wingEdge: string;
}

/** Крыло: лепесток от корня (0, 0, 0) наружу по x; верхнее — шире и длиннее. vertex c — светлее к краю. */
function wing(len: number, width: number, back: number, side: 1 | -1): Geo {
  const N = 8;
  const rowsList: Vec3[][] = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const w = width * Math.sin(Math.PI * Math.min(1, t * 1.05)) * (1 - 0.35 * t);
    const x = side * len * t;
    const z = back * t * t;
    rowsList.push([[x, 0, z + w * 0.5], [x, 0, z - w * 0.5]]);
  }
  const g = doubleSided(rings(rowsList, false));
  g.c = [];
  for (let v = 0; v < g.p.length / 3; v++) {
    const t = Math.abs(g.p[v * 3]) / len;
    const k = 0.75 + 0.45 * t * t;
    g.c.push(k, k, k);
  }
  return g;
}

export function moth(col: MothColors, detail: 'full' | 'low' = 'full'): Model {
  const bones = [
    { name: 'body', parent: -1, head: [0, 0, 0] as Vec3 },
    { name: 'wing_l', parent: 0, head: [0.008, 0.004, 0.004] as Vec3 },
    { name: 'wing_r', parent: 0, head: [-0.008, 0.004, 0.004] as Vec3 },
  ];
  const model: Model = { name: 'rune_moth', pieces: [], bones };
  const seg = detail === 'full' ? 8 : 5;
  const add = (g: Geo, color: string, bone: number, wingPiece = false) =>
    model.pieces.push({ ...g, paint: { color, finish: 'glow', twoSided: wingPiece }, bone });
  // Тельце: брюшко-капля и головка с усиками-точками.
  add(transform(sphere(1, seg, seg - 2), compose(translate(0, 0, -0.012), scale(0.008, 0.008, 0.022))), col.body, 0);
  add(transform(sphere(0.0075, seg, seg - 2), translate(0, 0.002, 0.016)), col.body, 0);
  for (const s of [1, -1]) {
    const bone = s > 0 ? 1 : 2;
    const at = bones[bone].head;
    add(transform(wing(0.07, 0.055, -0.012, s as 1 | -1), translate(at[0], at[1], at[2] + 0.006)), col.wing, bone, true);
    add(transform(wing(0.05, 0.032, -0.03, s as 1 | -1), translate(at[0], at[1] - 0.001, at[2] - 0.01)), col.wingEdge, bone, true);
  }
  // Взмах: крылья вверх-вниз вокруг оси z тела, 0.3 с на взмах.
  const times: number[] = [];
  const rl: number[] = [];
  const rr: number[] = [];
  const K = 12;
  for (let k = 0; k <= K; k++) {
    const ph = k / K;
    const a = 0.15 + 0.85 * Math.sin(ph * Math.PI * 2);
    times.push(ph * 0.3);
    rl.push(...euler(0, 0, a));
    rr.push(...euler(0, 0, -a));
  }
  const flap: Clip = { name: 'flap', duration: 0.3, loop: true, tracks: [{ bone: 1, times, rot: rl }, { bone: 2, times, rot: rr }] };
  model.animations = [flap];
  return model;
}
