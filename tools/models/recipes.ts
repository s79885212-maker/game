// Рецепты моделей окружения: бочка дёгтя, фонарь на столбе, плитка каменной дорожки, скамейка,
// манекен (на подставке и в T-позе со скелетом). Числа — в data/models.json, здесь — форма деталей.
// Все модели: основание в y = 0, центр над (0, 0), «лицо» — на юг (+z).

import type { Bone, Geo, Mat4, Model, Paint, ProfilePoint, Vec3 } from './mesh.ts';
import { box, capsule, compose, createModel, identity, lathe, random, ribbon, rotateX, rotateY, rotateZ, scale, slab, sphere, translate } from './mesh.ts';

const DEG = Math.PI / 180;

// ---------- бочка дёгтя ----------

export interface BarrelRecipe {
  height: number;
  radius: number;
  bulge: number;
  staves: number;
  hoops: number[];
  drips: number;
  seed: number;
  colors: { staves: string[]; rim: string; hoop: string; tar: string };
}

/**
 * Бочка: клёпки разного тёмного дерева (каждая — своя дуга тела вращения), два железных обруча,
 * дно-крышка утоплено и залито глянцевым дёгтем, по бокам — потёки (метки flammable + liquid видно глазами).
 */
export function barrel(r: BarrelRecipe): Model {
  const { model, add } = createModel('barrel');
  const h = r.height;
  const rand = random(r.seed);
  const radiusAt = (y: number) => r.radius + r.bulge * Math.sin((Math.PI * y) / h);
  const chime = 0.012; // скос на торце клёпок
  // Профиль клёпки снизу вверх: скошенный низ, пузо, скошенный верх.
  const ys = [0, 0.03, 0.25, 0.5, 0.75, 0.97, 1].map((k) => k * h);
  const stave: ProfilePoint[] = ys.map((y, k) => ({ r: radiusAt(y) - (k === 0 || k === ys.length - 1 ? chime : 0), y, hard: k === 1 || k === ys.length - 2 }));
  const arc = (Math.PI * 2) / r.staves;
  for (let s = 0; s < r.staves; s++) {
    // Цвет клёпки — по кругу из списка, с редкой случайной заменой: доски не одинаковые.
    const list = r.colors.staves;
    const color = rand() < 0.25 ? list[Math.floor(rand() * list.length)] : list[s % list.length];
    add(lathe(stave, 1, { from: s * arc, to: (s + 1) * arc }), { color });
  }
  // Край сверху, внутренняя стенка и залитая дёгтем крышка (низ не виден — дна нет).
  const top = radiusAt(h) - chime;
  const lid = h - 0.035;
  // Профиль идёт от края внутрь и вниз: верх смотрит вверх, стенка — к оси.
  add(lathe([{ r: top, y: h }, { r: top - 0.03, y: h, hard: true }, { r: top - 0.03, y: lid, hard: true }], r.staves), { color: r.colors.rim });
  add(lathe([{ r: 0, y: lid }, { r: top - 0.03, y: lid }].reverse(), r.staves), { color: r.colors.tar, finish: 'gloss' });
  // Обручи: выпуклая полоса с фасками сверху и снизу.
  for (const k of r.hoops) {
    const y0 = k * h - 0.025, y1 = k * h + 0.025, t = 0.012;
    add(
      lathe([
        { r: radiusAt(y0) - 0.003, y: y0 - 0.002 },
        { r: radiusAt(y0) + t, y: y0 + 0.004, hard: true },
        { r: radiusAt(y1) + t, y: y1 - 0.004, hard: true },
        { r: radiusAt(y1) - 0.003, y: y1 + 0.002 },
      ], r.staves),
      { color: r.colors.hoop, finish: 'metal' },
    );
  }
  // Потёки дёгтя: от края вниз по боку, сужаются к концу.
  for (let d = 0; d < r.drips; d++) {
    const ang = rand() * Math.PI * 2;
    const len = 0.12 + rand() * 0.22;
    const path: Vec3[] = [], side: Vec3[] = [], width: number[] = [], normal: Vec3[] = [];
    const rows = 5;
    for (let k = 0; k <= rows; k++) {
      const y = h - 0.005 - (len * k) / rows;
      // Над обручем потёк идёт поверх железа.
      const onHoop = r.hoops.some((hk) => Math.abs(y - hk * h) < 0.03);
      const rr = radiusAt(y) + 0.004 + (onHoop ? 0.013 : 0);
      path.push([Math.cos(ang) * rr, y, Math.sin(ang) * rr]);
      side.push([-Math.sin(ang), 0, Math.cos(ang)]);
      width.push(0.042 * (1 - (0.55 * k) / rows));
      normal.push([Math.cos(ang), 0, Math.sin(ang)]);
    }
    add(ribbon(path, side, width, normal), { color: r.colors.tar, finish: 'gloss' });
  }
  return model;
}

// ---------- фонарь на столбе ----------

export interface LanternRecipe {
  height: number;
  reach: number;
  lampBottom: number;
  colors: { base: string; post: string; metal: string; frame: string; light: string };
}

/**
 * Фонарь: каменная тумба, деревянный столб, кронштейн с подкосом на юг (+z), на нём висит
 * железный фонарь со светящимся стеклом (клетка «огонь» палитры), крыша-пирамидка и кольцо.
 */
export function lantern(r: LanternRecipe): Model {
  const { model, add } = createModel('lantern');
  const H = r.height;
  const wood: Paint = { color: r.colors.post };
  const metal: Paint = { color: r.colors.metal, finish: 'metal' };
  const frame: Paint = { color: r.colors.frame, finish: 'metal' };
  add(box(0.32, 0.14, 0.32, 0.025), { color: r.colors.base }, translate(0, 0.07, 0));
  const postTop = H - 0.05;
  add(box(0.12, postTop - 0.12, 0.12, 0.014), wood, translate(0, (0.12 + postTop) / 2, 0));
  add(box(0.17, 0.05, 0.17, 0.012), metal, translate(0, H - 0.025, 0));
  // Кронштейн и подкос.
  const armY = H - 0.16;
  add(box(0.065, 0.065, r.reach + 0.06, 0.012), wood, translate(0, armY, (r.reach + 0.06) / 2));
  // Подкос под 45°: от столба вверх к кронштейну.
  const brace = 0.3, leg = brace / Math.SQRT2;
  add(box(0.04, 0.04, brace, 0), wood, compose(translate(0, armY - 0.0325 - leg / 2, 0.06 + leg / 2), rotateX(-Math.PI / 4)));
  // Крюк и фонарь.
  const lb = r.lampBottom;
  const bodyH = 0.24;
  const lt = lb + 0.03 + bodyH; // верх стенок фонаря
  const hookTop = armY - 0.0325, hookBottom = lt + 0.14 + 0.025;
  add(box(0.016, hookTop - hookBottom, 0.016, 0), frame, translate(0, (hookTop + hookBottom) / 2, r.reach));
  add(box(0.2, 0.03, 0.2, 0.008), metal, translate(0, lb + 0.015, r.reach));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add(box(0.024, bodyH, 0.024, 0), frame, translate(sx * 0.085, lb + 0.03 + bodyH / 2, r.reach + sz * 0.085));
  }
  add(box(0.15, bodyH - 0.02, 0.15, 0), { color: r.colors.light, finish: 'glow' }, translate(0, lb + 0.03 + bodyH / 2, r.reach));
  add(lathe([{ r: 0.135, y: 0, hard: true }, { r: 0.135, y: 0.02, hard: true }, { r: 0, y: 0.12 }], 4, { from: Math.PI / 4, to: Math.PI / 4 + Math.PI * 2 }), metal, translate(0, lt, r.reach));
  add(sphere(0.028, 6, 4), frame, translate(0, lt + 0.14, r.reach));
  return model;
}

// ---------- плитка каменной дорожки ----------

export interface PathRecipe {
  length: number;
  width: number;
  height: number;
  gap: number;
  seed: number;
  colors: string[];
}

type P2 = [number, number];

/** Отступ выпуклого многоугольника внутрь на d (пересечение сдвинутых сторон). */
function insetPolygon(poly: P2[], d: number): P2[] {
  // Обход против часовой (площадь > 0) — внутренняя нормаль стороны (−dz, dx).
  const area = poly.reduce((s, q, k) => {
    const r = poly[(k + 1) % poly.length];
    return s + (q[0] * r[1] - r[0] * q[1]);
  }, 0);
  const pts = area > 0 ? poly : [...poly].reverse();
  const lines = pts.map((a, k) => {
    const b = pts[(k + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    const nx = -dz / l, nz = dx / l;
    return { p: [a[0] + nx * d, a[1] + nz * d] as P2, v: [dx, dz] as P2 };
  });
  return lines.map((cur, k) => {
    const prev = lines[(k - 1 + lines.length) % lines.length];
    // prev.p + t·prev.v = cur.p + s·cur.v
    const den = prev.v[0] * cur.v[1] - prev.v[1] * cur.v[0];
    const t = ((cur.p[0] - prev.p[0]) * cur.v[1] - (cur.p[1] - prev.p[1]) * cur.v[0]) / den;
    return [prev.p[0] + t * prev.v[0], prev.p[1] + t * prev.v[1]];
  });
}

/** Срезает углы многоугольника на c (камень без острых углов). */
function chamferPolygon(poly: P2[], c: number): P2[] {
  const out: P2[] = [];
  poly.forEach((q, k) => {
    const a = poly[(k - 1 + poly.length) % poly.length], b = poly[(k + 1) % poly.length];
    const toward = (t: P2) => {
      const l = Math.hypot(t[0] - q[0], t[1] - q[1]);
      const s = Math.min(c, l * 0.3) / l;
      return [q[0] + (t[0] - q[0]) * s, q[1] + (t[1] - q[1]) * s] as P2;
    };
    out.push(toward(a), toward(b));
  });
  return out;
}

/**
 * Плитка дорожки length × width (длина — по x: так она ложится рядом along в area.json).
 * Пять тёсаных камней в два столбца (2 + 3), между ними щели; на стыке плиток камни не совпадают
 * по высоте и цвету, поэтому ряд не выглядит повтором. Края дорожки — неровные.
 */
export function pathTile(r: PathRecipe): Model {
  const { model, add } = createModel('path');
  const rand = random(r.seed);
  const L = r.length / 2, W = r.width / 2;
  const j = (a: number) => (rand() - 0.5) * 2 * a;
  // Граница столбцов — ломаная по z (x в трёх точках: север, середина, юг).
  const mid = [j(0.08), j(0.08), j(0.08)];
  const midAt = (z: number) => (z < 0 ? mid[0] + (mid[1] - mid[0]) * ((z + W) / W) : mid[1] + (mid[2] - mid[1]) * (z / W));
  // Неровный край дорожки: z у северного и южного концов каждой границы (общие для соседних камней).
  const n = [-W + j(0.04), -W + j(0.04), -W + j(0.04)]; // x = −L, граница, x = L
  const so = [W + j(0.04), W + j(0.04), W + j(0.04)];
  // Стыки внутри столбцов: у левого края, на границе, у правого края.
  const zA = j(0.12) - 0.05, zAL = zA + j(0.03);
  const zB1 = -0.25 + j(0.07), zB1R = zB1 + j(0.03);
  const zB2 = 0.25 + j(0.07), zB2R = zB2 + j(0.03);
  const stones: P2[][] = [
    // Левый столбец: два камня.
    [[-L, n[0]], [midAt(n[1]), n[1]], [midAt(zA), zA], [-L, zAL]],
    [[-L, zAL], [midAt(zA), zA], [midAt(so[1]), so[1]], [-L, so[0]]],
    // Правый столбец: три камня.
    [[midAt(n[1]), n[1]], [L, n[2]], [L, zB1R], [midAt(zB1), zB1]],
    [[midAt(zB1), zB1], [L, zB1R], [L, zB2R], [midAt(zB2), zB2]],
    [[midAt(zB2), zB2], [L, zB2R], [L, so[2]], [midAt(so[1]), so[1]]],
  ];
  stones.forEach((poly, k) => {
    const shape = chamferPolygon(insetPolygon(poly, r.gap / 2), 0.05);
    // Самый высокий камень задаёт высоту плитки (по ней Unity и песочница ставят модель).
    const top = k === 0 ? r.height : r.height - 0.025 * rand();
    add(slab(shape, top, 0.018), { color: r.colors[(k + Math.floor(rand() * 2)) % r.colors.length] });
  });
  return model;
}

// ---------- скамейка ----------

export interface BenchRecipe {
  length: number;
  seat: number;
  depth: number;
  height: number;
  seed: number;
  colors: { legs: string; planks: string[] };
}

/** Скамейка: две боковые рамы, царги, нижняя перемычка, три доски сиденья и две — спинки (спинка на севере, −z). */
export function bench(r: BenchRecipe): Model {
  const { model, add } = createModel('bench');
  const rand = random(r.seed);
  const legs: Paint = { color: r.colors.legs };
  const plankT = 0.04;
  const legH = r.seat - plankT;
  const sx = r.length / 2 - 0.13;
  const zf = r.depth / 2 - 0.06, zb = -r.depth / 2 + 0.05;
  for (const s of [-1, 1]) {
    add(box(0.065, legH, 0.065), legs, translate(s * sx, legH / 2, zf));
    add(box(0.065, r.height, 0.065, 0.01), legs, translate(s * sx, r.height / 2, zb));
    add(box(0.05, 0.06, zf - zb + 0.04), legs, translate(s * sx, legH - 0.05, (zf + zb) / 2));
  }
  add(box(sx * 2, 0.05, 0.05), legs, translate(0, 0.13, (zf + zb) / 2));
  // Сиденье: доски с щелями, каждая чуть сдвинута — ручная работа.
  const n = 3;
  const w = (r.depth - 0.02 * (n - 1)) / n;
  for (let k = 0; k < n; k++) {
    const z = r.depth / 2 - w / 2 - k * (w + 0.02);
    add(box(r.length + j(rand, 0.02), plankT, w, 0.012), { color: r.colors.planks[k % r.colors.planks.length] }, compose(translate(j(rand, 0.015), r.seat - plankT / 2, z), rotateY(j(rand, 0.015))));
  }
  // Спинка: две доски на задних стойках, верхняя кромка — на полной высоте.
  for (const [k, y] of [r.height - 0.05, r.height - 0.21].entries()) {
    add(box(r.length - 0.06, 0.1, 0.03, 0.01), { color: r.colors.planks[(k + 1) % r.colors.planks.length] }, compose(translate(0, y, zb - 0.045), rotateZ(j(rand, 0.012))));
  }
  return model;
}

const j = (rand: () => number, a: number) => (rand() - 0.5) * 2 * a;

// ---------- манекен ----------

export interface MannequinRecipe {
  height: number;
  plinth?: number;
  armDown?: number;
  colors: { body: string; joint: string; plinth?: string };
}

/** Скелет манекена в T-позе (рост 1,75 м). Левая рука — по +x: манекен смотрит на +z. Имена — как у гуманоида Unity и Mixamo, без приставок. */
export function mannequinBones(): Bone[] {
  const b = (name: string, parent: number, head: Vec3): Bone => ({ name, parent, head });
  const bones: Bone[] = [
    b('Hips', -1, [0, 0.95, 0]),
    b('Spine', 0, [0, 1.06, 0]),
    b('Chest', 1, [0, 1.18, 0]),
    b('Neck', 2, [0, 1.45, 0]),
    b('Head', 3, [0, 1.52, 0]),
  ];
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const arm = bones.push(b(`${side}Arm`, 2, [s * 0.19, 1.38, 0])) - 1;
    const fore = bones.push(b(`${side}ForeArm`, arm, [s * 0.47, 1.38, 0])) - 1;
    bones.push(b(`${side}Hand`, fore, [s * 0.725, 1.38, 0]));
  }
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const up = bones.push(b(`${side}UpLeg`, 0, [s * 0.1, 0.905, 0])) - 1;
    const leg = bones.push(b(`${side}Leg`, up, [s * 0.1, 0.49, 0])) - 1;
    bones.push(b(`${side}Foot`, leg, [s * 0.1, 0.085, 0]));
  }
  return bones;
}

/**
 * Манекен в духе Y-bot: гладкие светлые сегменты тела и тёмные шаровые суставы, лицо без черт.
 * Свой, нарисованный кодом (файлы Mixamo не использованы). rig: true — T-поза со скелетом (каждый
 * кусок жёстко привязан к своей кости: готов для Mixamo, Blender и Unity Humanoid); иначе — статуя на
 * подставке с опущенными руками (для долины).
 */
export function mannequin(r: MannequinRecipe, { rig }: { rig: boolean }): Model {
  const bones = mannequinBones();
  const idx = (name: string) => bones.findIndex((b) => b.name === name);
  const parts: { g: Geo; m: Mat4; bone: number; paint: Paint }[] = [];
  const body: Paint = { color: r.colors.body };
  const joint: Paint = { color: r.colors.joint, finish: 'metal' };
  const put = (bone: string, g: Geo, paint: Paint, m: Mat4 = identity()) => parts.push({ g, m, bone: idx(bone), paint });
  const SEG = 12;

  // Таз, талия-шарнир, грудь.
  put('Hips', lathe([{ r: 0, y: 0.83 }, { r: 0.085, y: 0.845 }, { r: 0.13, y: 0.885 }, { r: 0.145, y: 0.935 }, { r: 0.13, y: 0.985 }, { r: 0.095, y: 1.01 }, { r: 0, y: 1.015 }], SEG), body, scale(1, 1, 0.72));
  put('Spine', sphere(0.085, SEG, 6), joint, compose(translate(0, 1.045, 0), scale(1.2, 0.75, 0.85)));
  put('Chest', lathe([{ r: 0, y: 1.075 }, { r: 0.1, y: 1.09 }, { r: 0.13, y: 1.17 }, { r: 0.155, y: 1.27 }, { r: 0.16, y: 1.33 }, { r: 0.14, y: 1.39 }, { r: 0.08, y: 1.43 }, { r: 0, y: 1.435 }], 14), body, scale(1.15, 1, 0.68));
  // Шея и голова-яйцо (без лица, как у манекена).
  put('Neck', sphere(0.042, 10, 6), joint, translate(0, 1.45, 0));
  put('Neck', capsule(1.46, 1.52, 0.038, 0.036, 10, 2), body);
  put('Head', lathe([{ r: 0, y: 1.515 }, { r: 0.055, y: 1.53 }, { r: 0.085, y: 1.57 }, { r: 0.098, y: 1.62 }, { r: 0.096, y: 1.665 }, { r: 0.082, y: 1.708 }, { r: 0.052, y: 1.738 }, { r: 0, y: 1.75 }], 14), body, compose(translate(0, 0, 0.008), scale(0.92, 1, 1.1)));

  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    // Рука строится вдоль y и укладывается на ось ±x поворотом вокруг z.
    const along = (y: number) => compose(translate(0, y, 0), rotateZ(-s * Math.PI / 2));
    const armY = 1.38;
    put(`${side}Arm`, sphere(0.058, 10, 6), joint, translate(s * 0.19, armY, 0));
    put(`${side}Arm`, capsule(0.235, 0.43, 0.052, 0.043, SEG, 3), body, along(armY));
    put(`${side}ForeArm`, sphere(0.043, 10, 6), joint, translate(s * 0.47, armY, 0));
    put(`${side}ForeArm`, capsule(0.505, 0.69, 0.041, 0.032, SEG, 3), body, along(armY));
    put(`${side}Hand`, sphere(0.031, 8, 5), joint, translate(s * 0.725, armY, 0));
    // Кисть-варежка: сплющена по высоте (ладонь вниз в T-позе), большой палец — вперёд (+z).
    put(`${side}Hand`, capsule(0.755, 0.87, 0.036, 0.03, 10, 3), body, compose(along(armY), scale(0.55, 1, 1.05)));
    put(`${side}Hand`, capsule(0, 0.055, 0.017, 0.014, 8, 2), body, compose(translate(s * 0.775, armY - 0.004, 0.022), rotateY(s * 0.5), rotateX(Math.PI / 2)));
    // Нога: бедро, колено, голень, лодыжка, стопа носком на +z.
    const x = s * 0.1;
    put(`${side}UpLeg`, sphere(0.066, 10, 6), joint, translate(x, 0.905, 0));
    put(`${side}UpLeg`, capsule(0.53, 0.86, 0.056, 0.078, SEG, 3), body, translate(x, 0, 0));
    put(`${side}Leg`, sphere(0.053, 10, 6), joint, translate(x, 0.49, 0));
    put(`${side}Leg`, capsule(0.125, 0.455, 0.038, 0.054, SEG, 3), body, translate(x, 0, 0));
    put(`${side}Foot`, sphere(0.036, 8, 5), joint, translate(x, 0.085, 0));
    put(`${side}Foot`, box(0.088, 0.066, 0.245, 0.026), body, translate(x, 0.033, 0.045));
  }

  if (rig) {
    const { model, add } = createModel('mannequin_tpose', bones);
    for (const p of parts) add(p.g, p.paint, p.m, p.bone);
    return model;
  }

  // Статуя: поза из поворотов костей (прямая кинематика), всё поднято на подставку.
  const pose = new Map<string, Mat4>();
  const down = (r.armDown ?? 68) * DEG;
  pose.set('LeftArm', compose(rotateZ(-down), rotateY(-0.12)));
  pose.set('RightArm', compose(rotateZ(down), rotateY(0.12)));
  pose.set('LeftForeArm', rotateY(-0.25));
  pose.set('RightForeArm', rotateY(0.25));
  pose.set('Head', rotateX(0.06)); // чуть склонена — не «солдатик»
  const lift = r.plinth ?? 0;
  const world: Mat4[] = [];
  bones.forEach((b, k) => {
    const ph = b.parent >= 0 ? bones[b.parent].head : [0, -lift, 0];
    const local = compose(translate(b.head[0] - ph[0], b.head[1] - ph[1], b.head[2] - ph[2]), pose.get(b.name) ?? identity());
    world.push(b.parent >= 0 ? compose(world[b.parent], local) : local);
  });
  const { model, add } = createModel('mannequin');
  for (const p of parts) {
    const h = bones[p.bone].head;
    add(p.g, p.paint, compose(world[p.bone], translate(-h[0], -h[1], -h[2]), p.m));
  }
  if (lift > 0) {
    add(lathe([{ r: 0.27, y: 0, hard: true }, { r: 0.27, y: lift - 0.012, hard: true }, { r: 0.258, y: lift, hard: true }, { r: 0, y: lift }], 16), { color: r.colors.plinth ?? r.colors.body });
  }
  return model;
}
