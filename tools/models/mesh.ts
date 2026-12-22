// Ядро генератора моделей: простые формы (тело вращения, брусок со скошенными рёбрами, плита
// из многоугольника, лента по поверхности) и модель — набор кусков с цветом и отделкой.
// Без зависимостей: только числа. Единицы — метры, y — вверх, «лицо» модели — на юг (+z).

export type Vec3 = [number, number, number];
/** Матрица 4×4 по столбцам (как в glTF и three.js). */
export type Mat4 = number[];

/** Отделка: matte — матовое (дерево, ткань), gloss — блестит (дёготь, мокрое), metal — металл, glow — светится. */
export type Finish = 'matte' | 'gloss' | 'metal' | 'glow';

export interface Paint {
  /** Цвет #rrggbb из палитры (docs/art/style-guide.md, раздел 4). */
  color: string;
  finish?: Finish;
  /**
   * Текстура рядом с моделью (путь от папки модели: textures/foliage.png). Серая с прозрачностью:
   * цвет даёт краска и цвета вершин, текстура — силуэт листьев и светотень внутри пучка.
   */
  texture?: string;
  /** Прозрачные места текстуры вырезаются (листва, трава) — без сортировки прозрачного. */
  cutout?: boolean;
  /** Видна с обеих сторон (карточки листвы): нормали у них свои, сторона не важна. */
  twoSided?: boolean;
  /** Качается ветром (листва, хвоя, трава): шейдер гнёт по высоте и по весу в цвете вершины. */
  wind?: boolean;
}

/**
 * Кусок сетки: вершины, нормали, треугольники (индексы). Необязательно: uv — координаты текстуры
 * (как в glTF: v сверху вниз), c — цвет вершин rgb 0..1, множитель к цвету краски (светотень, мох, градиент).
 */
export interface Geo {
  p: number[];
  n: number[];
  i: number[];
  uv?: number[];
  c?: number[];
}

/** Кусок модели: сетка в координатах модели, краска и кость (для модели со скелетом). */
export interface Piece extends Geo {
  paint: Paint;
  bone: number;
  /**
   * Плавная привязка к костям (существа): по 4 кости и 4 веса на вершину, сумма весов 1.
   * Без них весь кусок привязан к одной кости bone (манекен).
   */
  joints?: number[];
  weights?: number[];
}

export interface Bone {
  name: string;
  /** Номер родителя в списке костей, −1 — корень. */
  parent: number;
  /** Начало кости в позе привязки (T-поза), координаты модели. */
  head: Vec3;
}

/** Дорожка анимации одной кости: время ключей (с), повороты (кватернионы xyzw) и, у корня, сдвиг. */
export interface Track {
  bone: number;
  times: number[];
  /** Поворот кости относительно родителя: по 4 числа на ключ. */
  rot?: number[];
  /** Сдвиг кости относительно родителя (как translation в glTF): по 3 числа на ключ. */
  pos?: number[];
}

export interface Clip {
  name: string;
  /** Длина, с. */
  duration: number;
  /** Повторяется по кругу (шаг, бег) или играется один раз (атака, смерть). */
  loop: boolean;
  tracks: Track[];
}

export interface Model {
  name: string;
  pieces: Piece[];
  /** Скелет: есть только у моделей для анимации (манекен в T-позе, существа). */
  bones?: Bone[];
  /** Анимации скелета (существа). */
  animations?: Clip[];
}

// ---------- матрицы ----------

export const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

/** Произведение матриц слева направо: compose(T, R, S) = T·R·S (сначала S). */
export const compose = (...ms: Mat4[]): Mat4 => ms.reduce((a, b) => multiply(a, b), identity());

export const translate = (x: number, y: number, z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale = (x: number, y = x, z = x): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];

export function rotateX(a: number): Mat4 {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
}
export function rotateY(a: number): Mat4 {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}
export function rotateZ(a: number): Mat4 {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export function apply(m: Mat4, v: Vec3, w = 1): Vec3 {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w,
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w,
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w,
  ];
}

/** Обратная к матрице «поворот + сдвиг + масштаб» общего вида (через алгебраические дополнения 3×3). */
export function invertAffine(m: Mat4): Mat4 {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const inv3 = [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
  // inv3 записана по столбцам: столбец k — inv3[3k..3k+2].
  const t: Vec3 = [m[12], m[13], m[14]];
  const out: Mat4 = [inv3[0], inv3[1], inv3[2], 0, inv3[3], inv3[4], inv3[5], 0, inv3[6], inv3[7], inv3[8], 0, 0, 0, 0, 1];
  const ti = apply(out, t, 1);
  out[12] = -ti[0];
  out[13] = -ti[1];
  out[14] = -ti[2];
  return out;
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Переносит кусок сетки матрицей. Нормали — обратной транспонированной (верно и при неравном масштабе). */
export function transform(g: Geo, m: Mat4): Geo {
  const inv = invertAffine(m);
  const p: number[] = [];
  const n: number[] = [];
  for (let k = 0; k < g.p.length; k += 3) {
    p.push(...apply(m, [g.p[k], g.p[k + 1], g.p[k + 2]]));
    // (M⁻¹)ᵀ·n: строки inv — это столбцы транспонированной.
    const [x, y, z] = [g.n[k], g.n[k + 1], g.n[k + 2]];
    n.push(...norm([inv[0] * x + inv[1] * y + inv[2] * z, inv[4] * x + inv[5] * y + inv[6] * z, inv[8] * x + inv[9] * y + inv[10] * z]));
  }
  // Зеркальная матрица выворачивает треугольники — переставляем обход, чтобы лицо осталось снаружи.
  const det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
  const i = det < 0 ? flipWinding(g.i) : g.i.slice();
  const out: Geo = { p, n, i };
  if (g.uv) out.uv = g.uv.slice();
  if (g.c) out.c = g.c.slice();
  return out;
}

function flipWinding(i: number[]): number[] {
  const o: number[] = [];
  for (let k = 0; k < i.length; k += 3) o.push(i[k], i[k + 2], i[k + 1]);
  return o;
}

// ---------- формы ----------

/** Точка профиля тела вращения: r — радиус, y — высота; hard — острое ребро (нормали не сглаживаются). */
export interface ProfilePoint {
  r: number;
  y: number;
  hard?: boolean;
}

/**
 * Тело вращения вокруг оси y: бочка, столб, голова, сустав. Профиль идёт снизу вверх; точка с r = 0 —
 * полюс (там сходится веер треугольников). Нормали сглажены вдоль профиля, кроме точек hard.
 * segments — граней по кругу; from/to — дуга в радианах (кусок бочки — одна клёпка).
 */
export function lathe(profile: ProfilePoint[], segments: number, { from = 0, to = Math.PI * 2 } = {}): Geo {
  const full = Math.abs(to - from - Math.PI * 2) < 1e-9;
  const cols = full ? segments : segments + 1;
  // Нормаль полосы k в плоскости (r, y): касательная (dr, dy) → нормаль (dy, −dr).
  const bandN = [];
  for (let k = 0; k + 1 < profile.length; k++) {
    const dr = profile[k + 1].r - profile[k].r;
    const dy = profile[k + 1].y - profile[k].y;
    const l = Math.hypot(dr, dy) || 1;
    bandN.push([dy / l, -dr / l]);
  }
  const g: Geo = { p: [], n: [], i: [] };
  // Каждая полоса — свои кольца вершин: так острое ребро получает свою нормаль сверху и снизу.
  const ringNormal = (j: number, band: number) => {
    const here = bandN[band];
    const other = j === band ? bandN[band - 1] : bandN[band + 1];
    if (!other || profile[j].hard) return here;
    const r = here[0] + other[0], y = here[1] + other[1];
    const l = Math.hypot(r, y) || 1;
    return [r / l, y / l];
  };
  for (let k = 0; k + 1 < profile.length; k++) {
    const a = profile[k], b = profile[k + 1];
    if (a.r === 0 && b.r === 0) continue;
    const base = g.p.length / 3;
    for (const j of [k, k + 1]) {
      const pt = profile[j];
      const [nr, ny] = ringNormal(j, k);
      for (let s = 0; s < cols; s++) {
        const ang = from + ((to - from) * s) / segments;
        const c = Math.cos(ang), sn = Math.sin(ang);
        g.p.push(pt.r * c, pt.y, pt.r * sn);
        g.n.push(nr * c, ny, nr * sn);
      }
    }
    for (let s = 0; s < segments; s++) {
      const s1 = full ? (s + 1) % cols : s + 1;
      const a0 = base + s, a1 = base + s1, b0 = base + cols + s, b1 = base + cols + s1;
      // Обход против часовой при взгляде снаружи; у полюса один из треугольников вырожден — пропускаем.
      if (a.r !== 0) g.i.push(a0, b0, a1);
      if (b.r !== 0) g.i.push(a1, b0, b1);
    }
  }
  return g;
}

/** Сфера (или эллипсоид после масштаба): rows колец по высоте. */
export function sphere(r: number, segments = 12, rows = 8): Geo {
  const prof: ProfilePoint[] = [];
  for (let k = 0; k <= rows; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / rows;
    prof.push({ r: k === 0 || k === rows ? 0 : Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return lathe(prof, segments);
}

/**
 * Сужающаяся «капсула» по оси y от y0 до y1: радиусы r0 внизу и r1 вверху, концы скруглены
 * полусферами (caps колец на каждый конец). Из таких сделаны руки и ноги манекена.
 */
export function capsule(y0: number, y1: number, r0: number, r1: number, segments = 12, caps = 3): Geo {
  const prof: ProfilePoint[] = [];
  for (let k = 0; k <= caps; k++) {
    const a = -Math.PI / 2 + ((Math.PI / 2) * k) / caps;
    prof.push({ r: k === 0 ? 0 : Math.cos(a) * r0, y: y0 + Math.sin(a) * r0 });
  }
  for (let k = 0; k <= caps; k++) {
    const a = ((Math.PI / 2) * k) / caps;
    prof.push({ r: k === caps ? 0 : Math.cos(a) * r1, y: y1 + Math.sin(a) * r1 });
  }
  return lathe(prof, segments);
}

/**
 * Выпуклый многогранник из граней-многоугольников: каждая грань — свои вершины и плоская нормаль
 * (острые рёбра). Обход граней поправляется сам: нормаль смотрит от центра center.
 */
function convexFaces(faces: Vec3[][], center: Vec3 = [0, 0, 0]): Geo {
  const g: Geo = { p: [], n: [], i: [] };
  for (const face of faces) {
    const c = face.reduce((s, v) => [s[0] + v[0] / face.length, s[1] + v[1] / face.length, s[2] + v[2] / face.length] as Vec3, [0, 0, 0] as Vec3);
    let n = norm(cross(sub(face[1], face[0]), sub(face[2], face[0])));
    let pts = face;
    if (dot(n, sub(c, center)) < 0) {
      pts = [...face].reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    const base = g.p.length / 3;
    for (const v of pts) {
      g.p.push(...v);
      g.n.push(...n);
    }
    for (let k = 1; k + 1 < pts.length; k++) g.i.push(base, base + k, base + k + 1);
  }
  return g;
}

/**
 * Брусок w×h×d с центром в начале координат. bevel > 0 — рёбра скошены на bevel метров: доска ловит
 * блик на кромке, и cel-свет рисует её форму (6 граней + 12 фасок + 8 уголков = 44 треугольника).
 */
export function box(w: number, h: number, d: number, bevel = 0): Geo {
  const a = w / 2, b = h / 2, c = d / 2;
  if (bevel <= 0) {
    const v = (x: number, y: number, z: number): Vec3 => [x * a, y * b, z * c];
    return convexFaces([
      [v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1)],
      [v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1)],
      [v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1)],
      [v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)],
      [v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)],
      [v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1), v(1, -1, -1)],
    ]);
  }
  const e = Math.min(bevel, a * 0.49, b * 0.49, c * 0.49);
  // У каждого угла (sx, sy, sz) три точки: сдвинутые от угла по двум осям из трёх.
  const P = (axis: 0 | 1 | 2, sx: number, sy: number, sz: number): Vec3 => [
    sx * (axis === 0 ? a : a - e),
    sy * (axis === 1 ? b : b - e),
    sz * (axis === 2 ? c : c - e),
  ];
  const faces: Vec3[][] = [];
  const S = [-1, 1];
  // Грани.
  for (const s of S) {
    faces.push([P(0, s, -1, -1), P(0, s, 1, -1), P(0, s, 1, 1), P(0, s, -1, 1)]);
    faces.push([P(1, -1, s, -1), P(1, 1, s, -1), P(1, 1, s, 1), P(1, -1, s, 1)]);
    faces.push([P(2, -1, -1, s), P(2, 1, -1, s), P(2, 1, 1, s), P(2, -1, 1, s)]);
  }
  // Фаски вдоль рёбер.
  for (const s of S) for (const t of S) {
    faces.push([P(0, s, t, -1), P(1, s, t, -1), P(1, s, t, 1), P(0, s, t, 1)]); // вдоль z
    faces.push([P(0, s, -1, t), P(2, s, -1, t), P(2, s, 1, t), P(0, s, 1, t)]); // вдоль y
    faces.push([P(1, -1, s, t), P(2, -1, s, t), P(2, 1, s, t), P(1, 1, s, t)]); // вдоль x
  }
  // Уголки.
  for (const sx of S) for (const sy of S) for (const sz of S) faces.push([P(0, sx, sy, sz), P(1, sx, sy, sz), P(2, sx, sy, sz)]);
  return convexFaces(faces);
}

/**
 * Плита из выпуклого многоугольника outline ([x, z], по часовой или против — неважно): верх на высоте
 * top, кромка скошена на bevel, бока до y = 0. Дна нет — плита лежит на земле. Это камень дорожки.
 */
export function slab(outline: [number, number][], top: number, bevel: number): Geo {
  const cx = outline.reduce((s, q) => s + q[0], 0) / outline.length;
  const cz = outline.reduce((s, q) => s + q[1], 0) / outline.length;
  // Обход против часовой сверху (x вправо, z вниз на карте): иначе верх смотрел бы вниз.
  let pts = outline;
  const area2 = outline.reduce((s, q, k) => {
    const r = outline[(k + 1) % outline.length];
    return s + (q[0] * r[1] - r[0] * q[1]);
  }, 0);
  if (area2 < 0) pts = [...outline].reverse();
  const inset = pts.map(([x, z]): [number, number] => {
    const dx = x - cx, dz = z - cz;
    const l = Math.hypot(dx, dz) || 1;
    return [x - (dx / l) * bevel, z - (dz / l) * bevel];
  });
  const g: Geo = { p: [], n: [], i: [] };
  // Четырёхугольник кромки: нормаль смотрит от центра плиты (иначе переворачиваем обход).
  const quad = (q: Vec3[]) => {
    let n = norm(cross(sub(q[1], q[0]), sub(q[2], q[0])));
    let pts4 = q;
    const out: Vec3 = [(q[0][0] + q[1][0]) / 2 - cx, 0, (q[0][2] + q[1][2]) / 2 - cz];
    if (dot(n, out) < 0) {
      pts4 = [...q].reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    const base = g.p.length / 3;
    for (const v of pts4) {
      g.p.push(...v);
      g.n.push(...n);
    }
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // Верх — веер из центра.
  const base = g.p.length / 3;
  g.p.push(cx, top, cz);
  g.n.push(0, 1, 0);
  for (const [x, z] of inset) {
    g.p.push(x, top, z);
    g.n.push(0, 1, 0);
  }
  for (let k = 0; k < inset.length; k++) g.i.push(base, base + 1 + ((k + 1) % inset.length), base + 1 + k);
  const yb = Math.max(0, top - bevel);
  for (let k = 0; k < pts.length; k++) {
    const k1 = (k + 1) % pts.length;
    const [ix0, iz0] = inset[k], [ix1, iz1] = inset[k1];
    const [x0, z0] = pts[k], [x1, z1] = pts[k1];
    quad([[ix0, top, iz0], [ix1, top, iz1], [x1, yb, z1], [x0, yb, z0]]); // фаска
    if (yb > 0) quad([[x0, yb, z0], [x1, yb, z1], [x1, 0, z1], [x0, 0, z0]]); // бок
  }
  return g;
}

/**
 * Лента вдоль кривой по поверхности: потёк дёгтя по бочке. path — точки центра, side — направление
 * «вбок» в каждой точке, width — ширина в каждой точке, normal — куда смотрит лента.
 */
export function ribbon(path: Vec3[], side: Vec3[], width: number[], normal: Vec3[]): Geo {
  const g: Geo = { p: [], n: [], i: [] };
  path.forEach((c, k) => {
    const w = width[k] / 2;
    g.p.push(c[0] - side[k][0] * w, c[1] - side[k][1] * w, c[2] - side[k][2] * w);
    g.p.push(c[0] + side[k][0] * w, c[1] + side[k][1] * w, c[2] + side[k][2] * w);
    g.n.push(...normal[k], ...normal[k]);
  });
  for (let k = 0; k + 1 < path.length; k++) {
    const a = k * 2;
    g.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  // Обход: лицо ленты должно смотреть по normal.
  const n0 = norm(cross(sub([g.p[6], g.p[7], g.p[8]], [g.p[0], g.p[1], g.p[2]]), sub([g.p[3], g.p[4], g.p[5]], [g.p[0], g.p[1], g.p[2]])));
  if (dot(n0, normal[0]) < 0) g.i = flipWinding(g.i);
  return g;
}

// ---------- модель ----------

/** Собирает модель: add(форма, краска, матрица, кость). */
export function createModel(name: string, bones?: Bone[]) {
  const model: Model = { name, pieces: [], bones };
  return {
    model,
    add(g: Geo, paint: Paint, m: Mat4 = identity(), bone = 0) {
      const t = transform(g, m);
      model.pieces.push({ ...t, paint, bone });
    },
  };
}

/**
 * Ставит модель так, как её ставят Unity и песочница: середина границ по x и z — над точкой (0, 0),
 * низ — на y = 0. Тогда коллайдер объекта (radius в props.json) стоит там же, где и модель.
 */
export function centerOnGround(m: Model): Model {
  const [lo, hi] = bounds(m);
  const dx = -(lo[0] + hi[0]) / 2, dy = -lo[1], dz = -(lo[2] + hi[2]) / 2;
  for (const p of m.pieces) {
    for (let k = 0; k < p.p.length; k += 3) {
      p.p[k] += dx;
      p.p[k + 1] += dy;
      p.p[k + 2] += dz;
    }
  }
  if (m.bones) for (const b of m.bones) b.head = [b.head[0] + dx, b.head[1] + dy, b.head[2] + dz];
  return m;
}

/** Треугольников в модели. */
export const triangleCount = (m: Model) => m.pieces.reduce((s, p) => s + p.i.length / 3, 0);

/** Границы модели: [min, max]. */
export function bounds(m: Model): [Vec3, Vec3] {
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of m.pieces) {
    for (let k = 0; k < p.p.length; k += 3) {
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], p.p[k + a]);
        hi[a] = Math.max(hi[a], p.p[k + a]);
      }
    }
  }
  return [lo, hi];
}

/** Детерминированный случайный поток по seed (mulberry32): тот же seed — та же модель. */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** #rrggbb → [r, g, b] 0..1 (sRGB, как записано в палитре). */
export function hexToRgb(hex: string): Vec3 {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/** sRGB → линейный цвет (glTF хранит цвета вершин и коэффициенты линейными). */
export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
