// Программный растеризатор для снимков без браузера и видеокарты (npm run shots, npm run models:sheet).
// Буфер глубины, нормали по вершинам, свет «как в игре»: мягкие ступени света и тени (cel-shading по
// docs/art/style-guide.md), голубоватая тень от неба, светлый край на силуэте, туман по расстоянию.
// Сглаживание — рисуем в ss раз крупнее и уменьшаем. Не игровая картинка: без отбрасываемых теней.

export type V3 = [number, number, number];

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface Camera {
  eye: V3;
  at: V3;
  /** Угол обзора по вертикали, градусы. */
  fov: number;
  far: number;
  /** С какого расстояния начинается туман (по умолчанию треть far). */
  fogNear?: number;
}

export interface Light {
  sun: V3;
  sky: V3; // цвет неба (фон и туман), 0..255
  /** Насколько тень голубее (доля цвета неба в тени). */
  skyTint: number;
  /** Ступени света: тень, полутень, свет. */
  shadow: number;
  lit: number;
  /** Время суток (tools/render/day-light.ts); нет — ясный день, как раньше. */
  day?: DayPaint;
}

/** Свет часа относительно ясного дня: множители и своё небо. */
export interface DayPaint {
  /** Множители цвета на свету и в тени (r, g, b), 1 — как днём. */
  lit: V3;
  shade: V3;
  /** Сила просвета листвы и каймы против солнца. */
  sheen: number;
  /** Во сколько раз ярче светится светящееся и насколько вокруг него ореол, 0..1. */
  glow: number;
  halo: number;
  /** Дымка, 0..255. */
  fog: V3;
  /** Небо по направлению взгляда, 0..255. */
  sky(dir: V3): V3;
  /** Свет огней рядом: прибавка к цвету поверхности, доли r, g, b. */
  lamps(at: V3, n: V3): V3 | null;
}

export const DEFAULT_LIGHT: Light = { sun: norm([-0.45, 0.8, -0.35]), sky: [178, 205, 228], skyTint: 0.16, shadow: 0.62, lit: 1.05 };

/** Текстура для выборки: светлота и прозрачность, с mip-уровнями (сторона уровня k — size >> k). */
export interface Texture {
  size: number;
  levels: { size: number; shade: Float32Array; alpha: Float32Array }[];
}

/**
 * Mip-уровни для вырезанной по прозрачности листвы: усреднение 2×2, а прозрачность каждого уровня
 * подтягивается так, чтобы доля непрозрачного осталась как на нулевом (иначе крона вдали «лысеет»).
 */
export function makeTexture(size: number, shade: Float32Array, alpha: Float32Array): Texture {
  const levels = [{ size, shade, alpha }];
  const cover = (a: Float32Array, k = 1) => a.reduce((n, v) => n + (v * k >= 0.5 ? 1 : 0), 0) / a.length;
  const target = cover(alpha);
  while (levels[levels.length - 1].size > 4) {
    const prev = levels[levels.length - 1];
    const n = prev.size >> 1;
    const sh = new Float32Array(n * n), al = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let s = 0, a = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const i = x * 2 + dx + (y * 2 + dy) * prev.size;
          s += prev.shade[i];
          a += prev.alpha[i];
        }
        sh[x + y * n] = s / 4;
        al[x + y * n] = a / 4;
      }
    }
    // Подбор множителя прозрачности делением пополам.
    let lo = 1, hi = 4;
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) / 2;
      if (cover(al, mid) < target) lo = mid;
      else hi = mid;
    }
    for (let i = 0; i < al.length; i++) al[i] = Math.min(1, al[i] * hi);
    levels.push({ size: n, shade: sh, alpha: al });
  }
  return { size, levels };
}

export interface Canvas {
  w: number;
  h: number;
  ss: number;
  color: Float32Array;
  depth: Float32Array;
  cam: Camera;
  light: Light;
  /** Тени от объектов; null — без теней (по умолчанию). */
  shadows: ShadowMap | null;
  project(p: V3): V3 | null;
  /** Треугольник: вершины, нормали по вершинам (или null — плоская), цвет 0..255; alpha < 1 — полупрозрачный без глубины. */
  tri(a: V3, b: V3, c: V3, rgb: V3 | [V3, V3, V3], normals?: [V3, V3, V3] | null, opts?: TriOptions): void;
  /** Итоговая картинка RGB 8 бит размером w/ss × h/ss. */
  finish(): Uint8Array;
}

export interface TriOptions {
  alpha?: number;
  alphas?: [number, number, number];
  bias?: number;
  glow?: boolean;
  light?: boolean;
  /** Текстура (светлота × цвет, прозрачность < 0.5 — дырка) и uv по вершинам. */
  tex?: Texture;
  uvs?: [[number, number], [number, number], [number, number]];
  /** Нормали свои (листва облаком, трава вверх): не разворачивать к камере; изнанку не рисовать. */
  ownNormals?: boolean;
  /** Листва: просвечивает на солнце, когда смотришь против света. */
  foliage?: boolean;
  /**
   * Цвет в каждой точке, а не по вершинам (земля и дорога вблизи): место в мире, нормаль, смесь цветов вершин (0..255),
   * смесь чисел attrs и размер пикселя на земле, м → цвет до света и непрозрачность.
   */
  pixel?: (at: V3, normal: V3, rgb: V3, attrs: number[], px: number, view: V3, dist: number) => { rgb: V3; alpha: number };
  /** С pixel: писать глубину (сплошная земля, а не прозрачная лента дороги). */
  solid?: boolean;
  /** Числа по вершинам для pixel. */
  attrs?: [number[], number[], number[]];
}

/** Карта теней: что видно от солнца. Рисуется теми же вызовами tri, что и кадр. */
export interface ShadowMap {
  tri: Canvas['tri'];
  /** Сколько солнца доходит до точки, 0..1 (край мягкий). */
  lit(p: V3): number;
}

/** Карта теней size×size вокруг точки centre, reach — на сколько метров в стороны. */
export function createShadowMap(centre: V3, sun: V3, reach: number, size = 2048): ShadowMap {
  const right = norm(cross(sun, [0, 1, 0])), up = cross(right, sun);
  const depth = new Float32Array(size * size).fill(-Infinity); // ближе к солнцу — больше
  const k = size / (reach * 2);
  const to = (p: V3): V3 => {
    const d = sub(p, centre);
    return [(dot(d, right) + reach) * k, (dot(d, up) + reach) * k, dot(d, sun)];
  };
  const tri: Canvas['tri'] = (a, b, c, _rgb, _n, opts = {}) => {
    const [pa, pb, pc] = [to(a), to(b), to(c)];
    const area2 = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (Math.abs(area2) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0]))), x1 = Math.min(size - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1]))), y1 = Math.min(size - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
    const lvl = opts.tex?.levels[Math.min(1, opts.tex.levels.length - 1)], uvs = opts.uvs;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((pb[0] - px) * (pc[1] - py) - (pb[1] - py) * (pc[0] - px)) / area2;
        const w1 = ((pc[0] - px) * (pa[1] - py) - (pc[1] - py) * (pa[0] - px)) / area2;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        if (lvl && uvs) {
          const u = uvs[0][0] * w0 + uvs[1][0] * w1 + uvs[2][0] * w2, v = uvs[0][1] * w0 + uvs[1][1] * w1 + uvs[2][1] * w2;
          const tx = Math.min(lvl.size - 1, Math.max(0, Math.floor(u * lvl.size))), ty = Math.min(lvl.size - 1, Math.max(0, Math.floor(v * lvl.size)));
          if (lvl.alpha[tx + ty * lvl.size] < 0.5) continue;
        }
        const i = x + y * size;
        depth[i] = Math.max(depth[i], pa[2] * w0 + pb[2] * w1 + pc[2] * w2);
      }
    }
  };
  const lit = (p: V3) => {
    const q = to(p);
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(q[0] + dx * 0.8), y = Math.floor(q[1] + dy * 0.8);
        if (x < 0 || y < 0 || x >= size || y >= size || depth[x + y * size] < q[2] + 0.12) sum++;
      }
    }
    return sum / 9;
  };
  return { tri, lit };
}

/** Холст w×h (итоговый размер) с камерой; ss — во сколько раз крупнее рисовать для сглаживания. */
export function createCanvas(w: number, h: number, cam: Camera, light: Light = DEFAULT_LIGHT, ss = 2): Canvas {
  const W = w * ss, H = h * ss;
  const color = new Float32Array(W * H * 3);
  const depth = new Float32Array(W * H).fill(Infinity);
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W) / H;
    const k = 0.78 + 0.22 * y; // небо светлее к горизонту
    color[i * 3] = light.sky[0] * k;
    color[i * 3 + 1] = light.sky[1] * k;
    color[i * 3 + 2] = light.sky[2] * k;
  }
  const f = 1 / Math.tan((cam.fov * Math.PI) / 360);
  const aspect = W / H;
  const fwd = norm(sub(cam.at, cam.eye));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const fogNear = cam.fogNear ?? cam.far * 0.35;
  const day = light.day;
  const fogColor = day?.fog ?? light.sky;
  /** Где в кадре светящееся — для ореола ночью. */
  const glowing = day && day.halo > 0 ? new Uint8Array(W * H) : null;
  if (day) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = (((x + 0.5) / W) * 2 - 1) * (aspect / f), v = (1 - ((y + 0.5) / H) * 2) / f;
        const c = day.sky(norm([fwd[0] + right[0] * u + up[0] * v, fwd[1] + right[1] * u + up[1] * v, fwd[2] + right[2] * u + up[2] * v]));
        const i = (x + y * W) * 3;
        color[i] = c[0];
        color[i + 1] = c[1];
        color[i + 2] = c[2];
      }
    }
  }

  const project = (p: V3): V3 | null => {
    const d = sub(p, cam.eye);
    const z = dot(d, fwd);
    if (z < 0.05) return null;
    return [((dot(d, right) * f) / aspect / z + 1) * 0.5 * W, (1 - (dot(d, up) * f) / z) * 0.5 * H, z];
  };

  /** Свет в точке: нормаль (к камере), цвет поверхности → цвет. */
  const shade = (n: V3, view: V3, rgb: V3, dist: number, glow: boolean, lit: boolean, foliage = false, at: V3 | null = null, place: V3 | null = at): V3 => {
    let out: V3;
    if (glow || !lit) out = glow ? (rgb.map((c) => c * 1.25 * (day?.glow ?? 1)) as V3) : rgb;
    else {
      const nl = dot(n, light.sun);
      // Две мягкие ступени: тень → свет вокруг терминатора, как у toon-шейдера в Unity.
      // Тень от дерева или камня — та же ступень, что и сторона от солнца.
      const band = smooth(-0.05, 0.12, nl) * (at && canvas.shadows ? smooth(0.25, 0.75, canvas.shadows.lit(at)) : 1);
      const k = mix(light.shadow, light.lit, band) + 0.08 * smooth(0.55, 0.75, nl) * band;
      const tint = (1 - band) * light.skyTint;
      // Светлый край по силуэту — чуть заметный, только на освещённой стороне.
      const rim = Math.pow(1 - Math.max(0, -dot(n, view)), 3) * 0.18 * (0.4 + 0.6 * band);
      out = [0, 1, 2].map((c) => rgb[c] * k * (1 - tint) + light.sky[c] * tint * 0.55 + 255 * rim * 0.35) as V3;
      if (day) {
        const lamp = place && day.lamps(place, n);
        for (let c = 0; c < 3; c++) out[c] = out[c] * mix(day.shade[c], day.lit[c], band) + (lamp ? rgb[c] * lamp[c] : 0);
      }
      if (foliage) {
        // Листва против солнца светится жёлто-зелёным (свет проходит сквозь листья).
        const tr = Math.pow(Math.max(0, dot(view, light.sun)), 3) * 0.55 * (day?.sheen ?? 1);
        out = [out[0] + rgb[0] * tr * 0.9, out[1] + rgb[1] * tr * 1.1, out[2] + rgb[2] * tr * 0.4];
      }
    }
    const fog = Math.min(1, Math.max(0, (dist - fogNear) / (cam.far - fogNear)));
    return [mix(out[0], fogColor[0], fog), mix(out[1], fogColor[1], fog), mix(out[2], fogColor[2], fog)];
  };

  const tri: Canvas['tri'] = (a, b, c, rgb, normals, opts = {}) => {
    const pa = project(a), pb = project(b), pc = project(c);
    if (!pa || !pb || !pc) return;
    if (pa[2] > cam.far && pb[2] > cam.far && pc[2] > cam.far) return;
    const alpha = opts.alpha ?? 1;
    // Прозрачность по вершинам (край тропы): смешиваем без записи глубины, как alpha < 1.
    const alphas = opts.alphas;
    const bias = opts.bias ?? 0;
    const fn = norm(cross(sub(b, a), sub(c, a)));
    const centre: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const view = norm(sub(centre, cam.eye));
    // Грань к камере спиной — лист или травинка с изнанки: нормаль разворачиваем к камере.
    // Со своими нормалями (листва) изнанка — отдельная копия в сетке, эту грань не рисуем.
    if (opts.ownNormals && dot(fn, view) > 0) return;
    const flip = opts.ownNormals ? 1 : dot(fn, view) > 0 ? -1 : 1;
    const ns: [V3, V3, V3] = normals ? (normals.map((n) => [n[0] * flip, n[1] * flip, n[2] * flip]) as [V3, V3, V3]) : [[fn[0] * flip, fn[1] * flip, fn[2] * flip], [fn[0] * flip, fn[1] * flip, fn[2] * flip], [fn[0] * flip, fn[1] * flip, fn[2] * flip]];
    const cols: [V3, V3, V3] = Array.isArray(rgb[0]) ? (rgb as [V3, V3, V3]) : [rgb as V3, rgb as V3, rgb as V3];
    // Цвет по вершинам (свет считаем в вершинах — так быстро, ступени остаются мягкими).
    const vs = [a, b, c].map((p, k) => shade(ns[k], norm(sub(p, cam.eye)), cols[k], [pa, pb, pc][k][2], !!opts.glow, opts.light !== false, !!opts.foliage, opts.pixel || opts.foliage ? null : p, p));
    const minX = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
    const minY = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
    if (minX > maxX || minY > maxY) return;
    const area2 = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (Math.abs(area2) < 1e-9) return;
    const ia = 1 / pa[2], ib = 1 / pb[2], ic = 1 / pc[2];
    // Текстура: mip-уровень на весь треугольник — по отношению площади в текселях к площади на экране.
    const tex = opts.tex, uvs = opts.uvs;
    let lvl: Texture['levels'][number] | null = null;
    if (tex && uvs) {
      const uvArea = Math.abs((uvs[1][0] - uvs[0][0]) * (uvs[2][1] - uvs[0][1]) - (uvs[1][1] - uvs[0][1]) * (uvs[2][0] - uvs[0][0])) * tex.size * tex.size;
      const k = Math.max(0, Math.min(tex.levels.length - 1, Math.round(0.5 * Math.log2(Math.max(1e-9, uvArea / Math.abs(area2))) + 0.5)));
      lvl = tex.levels[k];
    }
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((pb[0] - px) * (pc[1] - py) - (pb[1] - py) * (pc[0] - px)) / area2;
        const w1 = ((pc[0] - px) * (pa[1] - py) - (pc[1] - py) * (pa[0] - px)) / area2;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const iz = w0 * ia + w1 * ib + w2 * ic;
        const z = 1 / iz;
        const i = x + y * W;
        if (z - bias >= depth[i]) continue;
        // Перспективно-верная смесь цветов вершин.
        const k0 = (w0 * ia) / iz, k1 = (w1 * ib) / iz, k2 = (w2 * ic) / iz;
        if (opts.pixel) {
          const m = (u: number, v: number, w: number) => u * k0 + v * k1 + w * k2;
          const at: V3 = [m(a[0], b[0], c[0]), m(a[1], b[1], c[1]), m(a[2], b[2], c[2])];
          const nn = norm([m(ns[0][0], ns[1][0], ns[2][0]), m(ns[0][1], ns[1][1], ns[2][1]), m(ns[0][2], ns[1][2], ns[2][2])]);
          const base: V3 = [m(cols[0][0], cols[1][0], cols[2][0]), m(cols[0][1], cols[1][1], cols[2][1]), m(cols[0][2], cols[1][2], cols[2][2])];
          const at4 = opts.attrs ? opts.attrs[0].map((v, k) => m(v, opts.attrs![1][k], opts.attrs![2][k])) : [];
          const dir = norm(sub(at, cam.eye));
          // Пиксель на земле вытянут вдаль; берём среднее между короткой и длинной стороной (как анизотропный фильтр видеокарты).
          const px1 = (2 * z) / (f * H), slant = Math.max(0.05, Math.abs(dot(nn, dir)));
          const s = opts.pixel(at, nn, base, at4, px1 / Math.sqrt(slant), dir, Math.hypot(...sub(at, cam.eye)));
          if (s.alpha <= 0.003) continue;
          const lit = shade(nn, dir, s.rgb, z, false, opts.light !== false, false, at);
          for (let k = 0; k < 3; k++) color[i * 3 + k] = mix(color[i * 3 + k], lit[k], s.alpha);
          if (opts.solid) {
            depth[i] = z;
            if (glowing) glowing[i] = 0;
          }
          continue;
        }
        let r = vs[0][0] * k0 + vs[1][0] * k1 + vs[2][0] * k2;
        let g = vs[0][1] * k0 + vs[1][1] * k1 + vs[2][1] * k2;
        let bl = vs[0][2] * k0 + vs[1][2] * k1 + vs[2][2] * k2;
        if (lvl && uvs) {
          const u = uvs[0][0] * k0 + uvs[1][0] * k1 + uvs[2][0] * k2;
          const v = uvs[0][1] * k0 + uvs[1][1] * k1 + uvs[2][1] * k2;
          const tx = Math.min(lvl.size - 1, Math.max(0, Math.floor(u * lvl.size)));
          const ty = Math.min(lvl.size - 1, Math.max(0, Math.floor(v * lvl.size)));
          const ti = tx + ty * lvl.size;
          if (lvl.alpha[ti] < 0.5) continue;
          const sh = lvl.shade[ti];
          r *= sh;
          g *= sh;
          bl *= sh;
        }
        const al = alphas ? alpha * (alphas[0] * k0 + alphas[1] * k1 + alphas[2] * k2) : alpha;
        if (al <= 0.003) continue;
        if (al >= 1 && !alphas) {
          depth[i] = z;
          if (glowing) glowing[i] = opts.glow ? 1 : 0;
          color[i * 3] = r;
          color[i * 3 + 1] = g;
          color[i * 3 + 2] = bl;
        } else {
          color[i * 3] = mix(color[i * 3], r, al);
          color[i * 3 + 1] = mix(color[i * 3 + 1], g, al);
          color[i * 3 + 2] = mix(color[i * 3 + 2], bl, al);
        }
      }
    }
  };

  /** Ореол вокруг светящегося: размытая копия поверх кадра (как Bloom в Unity). */
  const addHalo = (mask: Uint8Array, strength: number) => {
    const step = 8, bw = Math.ceil(W / step), bh = Math.ceil(H / step);
    let cur = new Float32Array(bw * bh * 3);
    for (let i = 0; i < W * H; i++) {
      if (!mask[i]) continue;
      const o = (Math.floor((i % W) / step) + Math.floor(i / W / step) * bw) * 3;
      for (let c = 0; c < 3; c++) cur[o + c] += color[i * 3 + c] / (step * step);
    }
    const sum = new Float32Array(bw * bh * 3);
    // Узкий и широкий ореол: три прохода усреднения в каждую сторону.
    for (const r of [1, 4]) {
      for (let pass = 0; pass < 3; pass++) {
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const next = new Float32Array(cur.length);
          for (let y = 0; y < bh; y++) {
            for (let x = 0; x < bw; x++) {
              for (let k = -r; k <= r; k++) {
                const sx = Math.min(bw - 1, Math.max(0, x + dx * k)), sy = Math.min(bh - 1, Math.max(0, y + dy * k));
                for (let c = 0; c < 3; c++) next[(x + y * bw) * 3 + c] += cur[(sx + sy * bw) * 3 + c] / (2 * r + 1);
              }
            }
          }
          cur = next;
        }
      }
      for (let i = 0; i < sum.length; i++) sum[i] += cur[i] * (r === 1 ? 0.5 : 1);
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const gx = Math.min(bw - 1.001, Math.max(0, x / step - 0.5)), gy = Math.min(bh - 1.001, Math.max(0, y / step - 0.5));
        const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
        for (let c = 0; c < 3; c++) {
          const at = (a: number, b: number) => sum[(Math.min(bw - 1, a) + Math.min(bh - 1, b) * bw) * 3 + c];
          const v = mix(mix(at(ix, iy), at(ix + 1, iy), fx), mix(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy);
          color[(x + y * W) * 3 + c] += v * strength;
        }
      }
    }
  };

  const finish = () => {
    if (glowing) addHalo(glowing, day!.halo);
    // Тонкий контур по скачку глубины — как обводка у мультяшного шейдера; потом уменьшение ss×ss.
    const edge = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = x + y * W;
        const d = depth[i];
        if (!Number.isFinite(d)) continue;
        const nb = Math.min(depth[i - 1], depth[i + 1], depth[i - W], depth[i + W]);
        if (d - nb > Math.max(0.35, d * 0.06)) continue; // дальняя сторона скачка — без линии
        const far = Math.max(Number.isFinite(depth[i - 1]) ? depth[i - 1] : 1e9, Number.isFinite(depth[i + 1]) ? depth[i + 1] : 1e9, Number.isFinite(depth[i - W]) ? depth[i - W] : 1e9, Number.isFinite(depth[i + W]) ? depth[i + W] : 1e9);
        if (far - d > Math.max(0.35, d * 0.06)) edge[i] = Math.max(0, 1 - d / (cam.far * 0.6));
      }
    }
    const out = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0;
        for (let sy = 0; sy < ss; sy++) {
          for (let sx = 0; sx < ss; sx++) {
            const i = x * ss + sx + (y * ss + sy) * W;
            const e = 1 - 0.45 * edge[i];
            r += color[i * 3] * e;
            g += color[i * 3 + 1] * e;
            b += color[i * 3 + 2] * e;
          }
        }
        const n = ss * ss;
        const o = (x + y * w) * 3;
        out[o] = Math.max(0, Math.min(255, Math.round(r / n)));
        out[o + 1] = Math.max(0, Math.min(255, Math.round(g / n)));
        out[o + 2] = Math.max(0, Math.min(255, Math.round(b / n)));
      }
    }
    return out;
  };

  const canvas: Canvas = { w: W, h: H, ss, color, depth, cam, light, shadows: null, project, tri, finish };
  return canvas;
}

/** #rrggbb → [r, g, b] 0..255. */
export function rgb255(hex: string): V3 {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Сетка модели генератора (куски с краской) для холста: треугольники в мировых координатах. */
export interface MeshPiece {
  p: number[];
  n: number[];
  i: number[];
  color: V3;
  glow?: boolean;
  /** Множитель цвета по вершинам (rgb 0..1+), uv и текстура (листва). */
  c?: number[];
  uv?: number[];
  tex?: Texture;
  ownNormals?: boolean;
  foliage?: boolean;
}

/** Рисует куски модели, поставленной в точку at с поворотом rot (рад, вокруг y) и масштабом s. */
export function drawPieces(cv: Pick<Canvas, 'tri'>, pieces: MeshPiece[], at: V3, rot = 0, s = 1) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  const tp = (x: number, y: number, z: number): V3 => [at[0] + (x * c + z * sn) * s, at[1] + y * s, at[2] + (-x * sn + z * c) * s];
  const tn = (x: number, y: number, z: number): V3 => [x * c + z * sn, y, -x * sn + z * c];
  for (const pc of pieces) {
    const P = (k: number) => tp(pc.p[k * 3], pc.p[k * 3 + 1], pc.p[k * 3 + 2]);
    const N = (k: number) => tn(pc.n[k * 3], pc.n[k * 3 + 1], pc.n[k * 3 + 2]);
    const C = (k: number): V3 => (pc.c ? [pc.color[0] * pc.c[k * 3], pc.color[1] * pc.c[k * 3 + 1], pc.color[2] * pc.c[k * 3 + 2]] : pc.color);
    const U = (k: number): [number, number] => [pc.uv![k * 2], pc.uv![k * 2 + 1]];
    for (let t = 0; t < pc.i.length; t += 3) {
      const [a, b, d] = [pc.i[t], pc.i[t + 1], pc.i[t + 2]];
      cv.tri(P(a), P(b), P(d), pc.c ? [C(a), C(b), C(d)] : pc.color, [N(a), N(b), N(d)], {
        glow: pc.glow,
        ownNormals: pc.ownNormals,
        foliage: pc.foliage,
        tex: pc.tex,
        uvs: pc.tex && pc.uv ? [U(a), U(b), U(d)] : undefined,
      });
    }
  }
}
