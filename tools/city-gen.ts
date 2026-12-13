// Генератор города Рунгард → data/settlements.json.
//   npm run city:gen
// План — ниже, данными: узлы (перекрёстки), улицы (цепочки узлов с шириной), кварталы (циклы узлов) и особые здания.
// Генератор сам:
//   • сжимает квартал от осей улиц на полширины улицы — получается линия фасадов;
//   • ставит по краю квартала сплошные ряды узких домов фасадом на улицу (угловые дома — на углах),
//     оставляя проход во двор (иначе двор — замкнутый карман, куда не дойти);
//   • ставит особые здания (ратуша, храм, казармы…) и свободные участки на свои места;
//   • закрывает дом «невидимыми опорами» столкновения: столкновение у объекта — круг (props.ts → solidAt),
//     а дом — прямоугольник; опоры (collider_post, collider_core) заполняют углы и стыки домов, чтобы
//     в ряду не было щелей и герой не заходил в стену глубже ~1 м;
//   • ставит мелочь: фонари вдоль главных улиц, лавки и колодец на рынке, деревья во дворах, телеги, бочки;
//   • выводит слободы за стенами, пристань, мельницу, кладбище, плац.
// Итог — обычный settlements.json (формат — src/world/settlement.ts). Правка плана — здесь, потом
// npm run city:gen && npm run terrain && npm run walk. Ручные правки settlements.json перезапишутся.
// Зачем город такой — docs/world/city-plan.md.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type V = [number, number];
const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'data', 'settlements.json');
const PROPS = JSON.parse(readFileSync(join(ROOT, 'data', 'props.json'), 'utf8')) as { kinds: { id: string; radius: number }[] };
const RADIUS = new Map(PROPS.kinds.map((k) => [k.id, k.radius]));

// ---------- случайность (детерминированная) ----------
let seed = 20261213;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const pick = <T>(weights: [T, number][]): T => {
  const sum = weights.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * sum;
  for (const [v, w] of weights) if ((r -= w) <= 0) return v;
  return weights[weights.length - 1][0];
};

// ---------- геометрия ----------
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k];
const len = (a: V) => Math.hypot(a[0], a[1]);
const norm = (a: V): V => mul(a, 1 / (len(a) || 1));
const dist = (a: V, b: V) => len(sub(a, b));
const r2 = (v: number) => Math.round(v * 100) / 100;
const rv = (p: V): V => [r2(p[0]), r2(p[1])];
const DEG = Math.PI / 180;

function signedArea(p: V[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
function inPoly(p: V, poly: V[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(p: V, a: V, b: V): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1)));
  return dist(p, add(a, mul(ab, t)));
}
function polyDist(p: V, poly: V[], closed = true): number {
  let d = Infinity;
  const n = closed ? poly.length : poly.length - 1;
  for (let i = 0; i < n; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}
/** Сдвиг каждого ребра многоугольника внутрь на своё расстояние; вершины — пересечения сдвинутых рёбер. */
function inset(poly: V[], d: number[]): V[] {
  const s = Math.sign(signedArea(poly));
  const n = poly.length;
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % n];
    const u = norm(sub(b, a));
    const inward: V = [-u[1] * s, u[0] * s];
    return { p: add(a, mul(inward, d[i])), u };
  });
  return lines.map((l2, i) => {
    const l1 = lines[(i - 1 + n) % n];
    const det = l1.u[0] * -l2.u[1] - l1.u[1] * -l2.u[0];
    if (Math.abs(det) < 1e-9) return l2.p;
    const t = ((l2.p[0] - l1.p[0]) * -l2.u[1] - (l2.p[1] - l1.p[1]) * -l2.u[0]) / det;
    return add(l1.p, mul(l1.u, t));
  });
}
function hull(pts: V[]): V[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: V, a: V, b: V) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: V[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: V[] = [];
  for (const q of p.reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

// ---------- прямоугольник здания ----------
interface Rect {
  c: V;
  w: number;
  d: number;
  /** Поворот, градусы против часовой; 0 — фасад на юг (+z), как у участка. */
  rot: number;
}
/** Углы: левый передний, правый передний, правый задний, левый задний — как lotCorners в settlement.ts. */
function corners(r: Rect): V[] {
  const a = r.rot * DEG;
  const c = Math.cos(a);
  const n = Math.sin(a);
  return ([[-r.w / 2, r.d / 2], [r.w / 2, r.d / 2], [r.w / 2, -r.d / 2], [-r.w / 2, -r.d / 2]] as V[]).map(([x, z]) => [r.c[0] + x * c + z * n, r.c[1] - x * n + z * c]);
}
/** Точка в системе прямоугольника: [вдоль фасада, к фасаду]. */
function toLocal(r: Rect, p: V): V {
  const a = r.rot * DEG;
  const dx = p[0] - r.c[0];
  const dz = p[1] - r.c[1];
  return [dx * Math.cos(a) - dz * Math.sin(a), dx * Math.sin(a) + dz * Math.cos(a)];
}
function inRect(r: Rect, p: V, pad = 0): boolean {
  const [x, z] = toLocal(r, p);
  return Math.abs(x) <= r.w / 2 + pad && Math.abs(z) <= r.d / 2 + pad;
}
function rectsOverlap(a: Rect, b: Rect, tol = 0.05): boolean {
  if (dist(a.c, b.c) > (Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2) return false;
  const ca = corners(a);
  const cb = corners(b);
  for (const poly of [ca, cb]) {
    for (let i = 0; i < 4; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % 4];
      const nrm = norm([q[1] - p[1], p[0] - q[0]]);
      const pa = ca.map((v) => v[0] * nrm[0] + v[1] * nrm[1]);
      const pb = cb.map((v) => v[0] * nrm[0] + v[1] * nrm[1]);
      if (Math.max(...pa) - tol <= Math.min(...pb) || Math.max(...pb) - tol <= Math.min(...pa)) return false;
    }
  }
  return true;
}
/** Поворот участка, у которого фасад смотрит по направлению out. */
const rotFacing = (out: V) => r2(Math.atan2(out[0], out[1]) / DEG);

// ---------- виды и размеры домов ----------
/** Пятно дома по стенам [по фасаду, вглубь], м — из фигур в props.json (крыша и навес выступают). */
const FOOT: Record<string, [number, number]> = {
  townhouse_a: [6.5, 8], townhouse_b: [8, 8], townhouse_c: [7.5, 8], shop_house: [7.5, 8], corner_house: [8, 8],
  poor_house: [6, 7], workshop: [10, 8], warehouse: [10, 16], temple: [16, 30], town_hall: [14, 20], barracks: [28, 12],
  castle_keep: [18, 18], guild_hall: [12, 16], tavern: [8.4, 6.4], smithy: [5, 5], manor: [8.4, 4.4], cottage: [6.4, 4.4],
  farmhouse: [6.4, 6.4],
};
/** Назначение участка для вида дома в ряду. */
const USE_OF: Record<string, string> = {
  townhouse_a: 'townhouse', townhouse_b: 'townhouse', townhouse_c: 'townhouse', corner_house: 'townhouse', manor: 'manor',
  shop_house: 'shop_house', poor_house: 'poor_house', workshop: 'workshop', warehouse: 'warehouse', cottage: 'house',
  farmhouse: 'farm', tavern: 'tavern', smithy: 'smithy',
};
type Style = 'market' | 'rich' | 'merchant' | 'craft' | 'poor' | 'garrison' | 'none';
/** Какие дома ставить в ряд: на главной улице (main) и на прочих (side). */
const STYLE: Record<Style, { main: [string, number][]; side: [string, number][]; corner: string }> = {
  market: { main: [['shop_house', 5], ['townhouse_a', 2], ['townhouse_b', 2], ['townhouse_c', 1]], side: [['shop_house', 3], ['townhouse_a', 3], ['townhouse_b', 2], ['townhouse_c', 2]], corner: 'corner_house' },
  rich: { main: [['townhouse_b', 3], ['townhouse_a', 3], ['shop_house', 2], ['townhouse_c', 1]], side: [['townhouse_b', 3], ['townhouse_a', 2], ['manor', 2], ['townhouse_c', 1]], corner: 'corner_house' },
  merchant: { main: [['shop_house', 4], ['townhouse_b', 2], ['townhouse_c', 2]], side: [['townhouse_c', 3], ['shop_house', 2], ['townhouse_b', 2], ['warehouse', 1], ['townhouse_a', 1]], corner: 'corner_house' },
  craft: { main: [['workshop', 3], ['shop_house', 2], ['townhouse_c', 3]], side: [['workshop', 3], ['townhouse_c', 3], ['poor_house', 2], ['townhouse_a', 1]], corner: 'townhouse_b' },
  poor: { main: [['townhouse_c', 3], ['poor_house', 3], ['shop_house', 1]], side: [['poor_house', 6], ['townhouse_c', 2]], corner: 'poor_house' },
  garrison: { main: [], side: [], corner: '' },
  none: { main: [], side: [], corner: '' },
};

// ---------- план: узлы ----------
const N: Record<string, V> = {
  // пристенная улица (в 7 м от стены) и её узлы у ворот
  W0: [-158, -40], K1: [-158, -67], K2: [-109, -67], Kx: [-80, -88.1], K3: [-61, -102], Hn: [-61, -118], K4: [-61, -143],
  N0: [-29.6, -143], R3: [38.7, -143], G3: [76, -129], R4: [114.6, -114.6], Z: [143, -42], E0: [143, 10], L2: [143, 52],
  R6: [143, 58.5], M2: [125, 99.1], R7: [105.5, 143], K3s: [70, 143], S0: [24.5, 143], B1: [-18, 143], R8: [-58.3, 143],
  R9: [-134.2, 105.1], A4: [-141.3, 82.2], R10: [-158, 28.9], Wr: [-158, 10],
  // рынок: углы и середины сторон (там входят главные улицы)
  MA: [-28, -22], MN: [-8, -22], MB: [28, -22], ME: [29.2, 2], MC: [30, 22], MS: [4, 23], MD: [-28, 24], MW: [-28, 0],
  // главные улицы
  Ng: [-27, -112], Nm: [-21, -82], Ni: [-14, -52],
  Wv: [-128, -37], Ww: [-98, -31], Wi: [-62, -14],
  Ei: [58, 4], Em: [88, 7], Ev: [116, 9],
  Si: [10, 52], Sm: [17, 84], Sv: [21, 114],
  // Средняя улица (кольцо в 70–90 м от рынка), площадь перед замком, Храмовая площадь
  F3: [-52, -66], F4: [-86, -44], T1: [12, -82], T2: [46, -74], T3: [78, -80], T4: [84, -50], D2: [52, -44],
  Q1: [84, 46], Q2: [60, 76], Q3: [-28, 86], Q4: [-70, 66], Q5: [-96, 10],
  // переулки
  Gm: [10, -110], G2: [40, -108], C1: [16, -50], P2: [-50, -40], H2: [50, 42], V1: [-22, 54], U2: [-48, 44], U1: [-66, 20],
  K1s: [112, 50], K2s: [88, 96], O1: [56, 112], A1: [-20, 116], A2: [-62, 104], A3: [-104, 78], Wq: [-128, 14],
};

// ---------- план: улицы ----------
type Cls = 'main' | 'street' | 'lane' | 'ring' | 'square';
interface Street {
  id: string;
  name: string;
  width: number;
  cls: Cls;
  surface: string;
  nodes: string[];
}
const ST = (id: string, name: string, cls: Cls, nodes: string[], width?: number): Street => ({
  id,
  name,
  cls,
  nodes,
  width: width ?? { main: 7, street: 5, lane: 3.5, ring: 6, square: 5 }[cls],
  surface: cls === 'lane' || cls === 'ring' ? 'earth' : 'cobble',
});
const STREETS: Street[] = [
  ST('north_street', 'Северная улица', 'main', ['N0', 'Ng', 'Nm', 'Ni', 'MN']),
  ST('west_street', 'Западная улица', 'main', ['W0', 'Wv', 'Ww', 'Wi', 'MW']),
  ST('east_street', 'Речная улица', 'main', ['ME', 'Ei', 'Em', 'Ev', 'E0']),
  ST('south_street', 'Южная улица', 'main', ['MS', 'Si', 'Sm', 'Sv', 'S0']),
  ST('market_sides', 'Рыночная площадь', 'square', ['MA', 'MN', 'MB', 'ME', 'MC', 'MS', 'MD', 'MW', 'MA']),
  ST('ring_lane', 'Пристенная улица', 'ring', ['W0', 'K1', 'K2', 'Kx', 'K3', 'Hn', 'K4', 'N0', 'R3', 'G3', 'R4', 'Z', 'E0', 'L2', 'R6', 'M2', 'R7', 'K3s', 'S0', 'B1', 'R8', 'R9', 'A4', 'R10', 'Wr', 'W0']),
  ST('middle_west', 'Средняя улица', 'street', ['Ww', 'F4', 'F3', 'Nm', 'T1', 'T2']),
  ST('temple_square', 'Храмовая площадь', 'square', ['T2', 'T3', 'T4', 'D2', 'T2']),
  ST('middle_east', 'Средняя улица', 'street', ['T4', 'Em', 'Q1', 'Q2', 'Sm', 'Q3', 'Q4', 'Q5', 'Ww']),
  ST('castle_square', 'Предзамковая площадь', 'square', ['K2', 'F4']),
  ST('castle_descent', 'Замковый спуск', 'square', ['Kx', 'F3']),
  ST('garrison_street', 'Гарнизонная улица', 'street', ['Ng', 'Gm', 'G2', 'G3']),
  ST('monastery_street', 'Монастырская улица', 'street', ['T4', 'Z']),
  ST('under_castle_lane', 'Подзамковый переулок', 'lane', ['Hn', 'Ng']),
  ST('guard_lane', 'Стражий переулок', 'lane', ['Gm', 'T1', 'C1']),
  ST('monk_lane', 'Монаший переулок', 'lane', ['G2', 'T2']),
  ST('bell_lane', 'Звонарный переулок', 'lane', ['R4', 'T3']),
  ST('hall_lane', 'Ратушный переулок', 'lane', ['Ni', 'C1', 'D2']),
  ST('merchant_lane', 'Купеческий переулок', 'lane', ['MB', 'D2', 'Ei']),
  ST('patrician_lane', 'Патрицианский переулок', 'lane', ['MA', 'P2', 'F4']),
  ST('crooked_lane', 'Кривой переулок', 'lane', ['Ni', 'P2', 'Wi']),
  ST('cloth_lane', 'Суконный переулок', 'lane', ['Ei', 'H2', 'Si']),
  ST('ginger_lane', 'Пряничный переулок', 'lane', ['MC', 'H2', 'Q1']),
  ST('tavern_lane', 'Тавернный переулок', 'lane', ['Si', 'V1', 'U2', 'U1', 'Wi']),
  ST('well_lane', 'Колодезный переулок', 'lane', ['MD', 'U2', 'Q4']),
  ST('baker_lane', 'Пекарский переулок', 'lane', ['Q3', 'V1']),
  ST('weaver_lane', 'Ткацкий переулок', 'lane', ['U1', 'Q5']),
  ST('tanner_street', 'Кожевенная улица', 'lane', ['Ev', 'K1s', 'K2s', 'K3s'], 4.5),
  ST('mill_lane', 'Мельничный переулок', 'lane', ['Q1', 'K1s', 'L2']),
  ST('dyer_lane', 'Красильный переулок', 'lane', ['Q2', 'K2s', 'M2']),
  ST('carter_lane', 'Извозчичий переулок', 'lane', ['Sv', 'O1', 'K2s']),
  ST('lower_street', 'Нижняя улица', 'lane', ['Sv', 'A1', 'A2', 'A3', 'A4'], 4.5),
  ST('potter_lane', 'Гончарный переулок', 'lane', ['Q3', 'A1', 'B1']),
  ST('rope_lane', 'Канатный переулок', 'lane', ['Q4', 'A2', 'R8']),
  ST('goat_lane', 'Козий переулок', 'lane', ['Wv', 'Wq', 'A3']),
  ST('fence_lane', 'Плетнёвый переулок', 'lane', ['Q5', 'Wq', 'Wr']),
];
const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const EDGE = new Map<string, Street>();
for (const s of STREETS) for (let i = 1; i < s.nodes.length; i++) EDGE.set(edgeKey(s.nodes[i - 1], s.nodes[i]), s);

// ---------- план: кварталы ----------
interface Face {
  id: string;
  nodes: string[];
  district: string;
  style: Style;
  /** square — площадь (мостовая, без домов); garden — сквер. */
  type?: 'block' | 'square' | 'garden';
}
const F = (id: string, district: string, style: Style, nodes: string, type: Face['type'] = 'block'): Face => ({ id, district, style, nodes: nodes.split(' '), type });
const FACES: Face[] = [
  F('market', 'market', 'none', 'MA MN MB ME MC MS MD MW', 'square'),
  F('forecourt', 'castle_hill', 'none', 'K2 Kx F3 F4', 'square'),
  F('temple_sq', 'temple_quarter', 'none', 'T2 T3 T4 D2', 'square'),
  // Верхний город: знать и купцы между замком, рынком и Северной улицей
  F('up1', 'upper_town', 'rich', 'Hn K4 N0 Ng'),
  F('up2', 'upper_town', 'rich', 'F3 Kx K3 Hn Ng Nm'),
  F('x1', 'upper_town', 'market', 'MA MN Ni P2'),
  F('x2', 'upper_town', 'market', 'MA P2 Wi MW'),
  F('x3', 'upper_town', 'rich', 'P2 Ni Nm F3 F4'),
  F('x4', 'upper_town', 'rich', 'P2 F4 Ww Wi'),
  F('nw1', 'west_quarter', 'rich', 'K1 K2 F4 Ww Wv W0'),
  // Север: гарнизон у Северных ворот, храм
  F('garrison', 'garrison', 'garrison', 'N0 R3 G3 G2 Gm Ng'),
  F('no1', 'garrison', 'rich', 'Ng Gm T1 Nm'),
  F('no2', 'temple_quarter', 'merchant', 'Gm G2 T2 T1'),
  F('no3', 'temple_quarter', 'rich', 'G2 G3 R4 T3 T2'),
  F('no4', 'temple_quarter', 'merchant', 'R4 Z T4 T3'),
  F('no5', 'river_gate', 'merchant', 'T4 Z E0 Ev Em'),
  F('nea', 'temple_quarter', 'rich', 'Nm T1 C1 Ni'),
  F('neb', 'temple_quarter', 'merchant', 'T1 T2 D2 C1'),
  F('y1', 'market', 'market', 'MN MB D2 C1 Ni'),
  F('y2', 'market', 'market', 'MB ME Ei D2'),
  F('ned', 'temple_quarter', 'merchant', 'D2 T4 Em Ei'),
  // Юго-восток: купцы у рынка, ремесло у Речных ворот и вдоль стены (вниз по ветру)
  F('z1', 'market', 'market', 'ME Ei H2 MC'),
  F('z2', 'market', 'market', 'MC H2 Si MS'),
  F('z3', 'craft_quarter', 'merchant', 'Ei Em Q1 H2'),
  F('z4', 'craft_quarter', 'merchant', 'H2 Q1 Q2 Sm Si'),
  F('so1', 'river_gate', 'craft', 'Em Ev K1s Q1'),
  F('so2', 'river_gate', 'craft', 'Ev E0 L2 K1s'),
  F('so3', 'craft_quarter', 'craft', 'Q1 K1s K2s Q2'),
  F('so4', 'craft_quarter', 'craft', 'K1s L2 R6 M2 K2s'),
  F('so5', 'craft_quarter', 'craft', 'Q2 K2s O1 Sv Sm'),
  F('so6', 'craft_quarter', 'craft', 'K2s M2 R7 K3s'),
  F('so7', 'south_gate', 'merchant', 'O1 K2s K3s S0 Sv'),
  // Юго-запад: у рынка — купцы и таверна, дальше — слобода бедноты у южной и западной стены
  F('z5', 'market', 'market', 'MD MS Si V1 U2'),
  F('z6', 'west_quarter', 'merchant', 'Wi MW MD U2 U1'),
  F('z7', 'south_gate', 'merchant', 'V1 Si Sm Q3'),
  F('z8', 'slums', 'craft', 'U2 V1 Q3 Q4'),
  F('z9', 'slums', 'poor', 'U1 U2 Q4 Q5'),
  F('z10', 'west_quarter', 'merchant', 'Ww Wi U1 Q5'),
  F('sw1', 'south_gate', 'craft', 'Sm Sv A1 Q3'),
  F('sw2', 'south_gate', 'poor', 'Sv S0 B1 A1'),
  F('sw3', 'slums', 'poor', 'Q3 A1 A2 Q4'),
  F('sw4', 'slums', 'poor', 'A1 B1 R8 A2'),
  F('sw5', 'slums', 'poor', 'Q4 A2 A3 Wq Q5'),
  F('sw6', 'slums', 'poor', 'A2 R8 R9 A4 A3'),
  F('sw7', 'slums', 'poor', 'Wq A3 A4 R10 Wr'),
  F('sw8', 'west_quarter', 'craft', 'Wv Wq Wr W0'),
  F('sw9', 'west_quarter', 'merchant', 'Ww Q5 Wq Wv'),
];

// ---------- особые здания и участки на краю квартала ----------
interface Special {
  face: string;
  /** Ребро квартала (два узла) — улица, на которую смотрит фасад. */
  edge: [string, string];
  /** Где по длине ребра (0…1, от первого узла к второму). */
  at: number;
  kind?: string; // вид из props.json; нет — свободный участок
  size?: [number, number]; // для свободного участка
  use: string;
  name?: string;
  note?: string;
  id: string;
}
const STANDIN = 'Заглушка из фигур: модель здания ещё не сделана.';
const SPECIALS: Special[] = [
  { id: 'town_hall', face: 'y1', edge: ['MN', 'MB'], at: 0.5, kind: 'town_hall', use: 'town_hall', name: 'Ратуша', note: `Бургомистр, доска заданий, архив. ${STANDIN}` },
  { id: 'temple', face: 'no3', edge: ['T2', 'T3'], at: 0.5, kind: 'temple', use: 'temple', name: 'Храм Рун', note: `Благословения, снятие проклятий. ${STANDIN}` },
  { id: 'healer', face: 'ned', edge: ['D2', 'T4'], at: 0.5, kind: 'guild_hall', use: 'healer', name: 'Лечебница сестёр', note: `Лечение ран и ядов, зелья. ${STANDIN}` },
  { id: 'barracks', face: 'garrison', edge: ['Gm', 'G2'], at: 0.5, kind: 'barracks', use: 'barracks', name: 'Казармы стражи', note: STANDIN },
  { id: 'stables', face: 'garrison', edge: ['G2', 'G3'], at: 0.5, size: [20, 12], use: 'stables', name: 'Конюшни стражи' },
  { id: 'armory', face: 'garrison', edge: ['Ng', 'Gm'], at: 0.7, size: [14, 12], use: 'armory', name: 'Оружейная' },
  { id: 'academy', face: 'no1', edge: ['T1', 'Nm'], at: 0.5, size: [24, 20], use: 'academy', name: 'Рунная академия', note: 'Следующая ступень после наставницы в деревне: новые блоки магии (data/magic/learning.json).' },
  { id: 'library', face: 'nea', edge: ['Ni', 'Nm'], at: 0.5, size: [12, 12], use: 'library', name: 'Библиотека' },
  { id: 'guild_hall', face: 'x3', edge: ['F3', 'F4'], at: 0.5, kind: 'guild_hall', use: 'guild_hall', name: 'Дом гильдий', note: `Гильдия магов, воров или наёмников — решим по сюжету. ${STANDIN}` },
  { id: 'treasury', face: 'x1', edge: ['MN', 'Ni'], at: 0.5, size: [12, 10], use: 'treasury', name: 'Банк и меняла' },
  { id: 'tavern', face: 'z5', edge: ['MD', 'MS'], at: 0.5, kind: 'tavern', use: 'tavern', name: 'Таверна «Рунный котёл»' },
  { id: 'inn', face: 'so7', edge: ['Sv', 'S0'], at: 0.3, kind: 'tavern', use: 'inn', name: 'Постоялый двор «У Южных ворот»', note: 'Ночлег, сохранение. Сейчас — модель таверны.' },
  { id: 'smithy', face: 'so1', edge: ['Em', 'Ev'], at: 0.5, kind: 'smithy', use: 'smithy', name: 'Кузница у Речных ворот' },
  { id: 'smithy_2', face: 'so3', edge: ['Q1', 'K1s'], at: 0.5, kind: 'smithy', use: 'smithy', name: 'Медник' },
  { id: 'bathhouse', face: 'so3', edge: ['K2s', 'Q2'], at: 0.5, size: [16, 12], use: 'bathhouse', name: 'Баня' },
  { id: 'school', face: 'sw3', edge: ['Q3', 'Q4'], at: 0.5, size: [14, 10], use: 'school', name: 'Школа' },
  { id: 'warehouse_1', face: 'no5', edge: ['Z', 'E0'], at: 0.2, kind: 'warehouse', use: 'warehouse', name: 'Склад речной торговли' },
  { id: 'warehouse_2', face: 'no5', edge: ['Z', 'E0'], at: 0.55, kind: 'warehouse', use: 'warehouse', name: 'Склад соли' },
  { id: 'shop_e1', face: 'y2', edge: ['ME', 'Ei'], at: 0.55, size: [7.5, 8], use: 'shop', name: 'Лавка травника' },
  { id: 'shop_n1', face: 'x2', edge: ['Wi', 'MW'], at: 0.5, size: [7.5, 8], use: 'shop', name: 'Лавка оружейника' },
  { id: 'shop_n2', face: 'nea', edge: ['Ni', 'C1'], at: 0.5, size: [7.5, 8], use: 'shop', name: 'Лавка бронника' },
  { id: 'shop_n3', face: 'z2', edge: ['Si', 'MS'], at: 0.5, size: [7.5, 8], use: 'shop', name: 'Лавка свитков' },
  { id: 'shop_s1', face: 'z7', edge: ['Si', 'Sm'], at: 0.5, size: [7.5, 8], use: 'shop', name: 'Лавка зельевара' },
  { id: 'shop_s2', face: 'z4', edge: ['Sm', 'Si'], at: 0.5, size: [7.5, 8], use: 'shop', name: 'Лавка ювелира' },
  { id: 'workshop_alch', face: 'z3', edge: ['Q1', 'H2'], at: 0.5, size: [10, 8], use: 'workshop', name: 'Мастерская алхимика' },
];

/** Где не строить: площади у ворот (сбор, проезд телег), маленькие площади на перекрёстках. */
const KEEP_CLEAR: { c: V; r: number }[] = [
  { c: [-29, -128], r: 14 }, { c: [-144, -39], r: 13 }, { c: [128, 10], r: 14 }, { c: [24, 128], r: 13 },
  { c: N.P2, r: 7 }, { c: N.K2s, r: 7 }, { c: N.Ww, r: 6 }, { c: N.Q4, r: 5 },
];

// ---------- стены и замок ----------
const RING: V[] = [[-165, -110], [-110, -150], [40, -150], [120, -120], [150, -40], [150, 60], [110, 150], [-60, 150], [-140, 110], [-165, 30]];
const GATES = [
  { id: 'north_gate', name: 'Северные ворота', pos: [-30, -150] as V, rot: 0, width: 8 },
  { id: 'east_gate', name: 'Речные ворота', pos: [150, 10] as V, rot: 90, width: 8 },
  { id: 'south_gate', name: 'Южные ворота', pos: [25, 150] as V, rot: 0, width: 8 },
  { id: 'west_gate', name: 'Западные ворота', pos: [-165, -40] as V, rot: 90, width: 8 },
];
const HALF_GAP = 6.5; // от середины ворот до конца стены: проезд 8 м + башни

/** Кольцо стены, разрезанное воротами на отрезки. */
function wallRuns(ring: V[], gates: { pos: V }[], closed: boolean): V[][] {
  const pts = closed ? [...ring, ring[0]] : ring;
  const runs: V[][] = [];
  let cur: V[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const L = dist(a, b);
    cur.push(a);
    const cuts = gates
      .map((g) => ({ g, t: ((g.pos[0] - a[0]) * (b[0] - a[0]) + (g.pos[1] - a[1]) * (b[1] - a[1])) / (L * L) }))
      .filter(({ g, t }) => t > 0 && t < 1 && segDist(g.pos, a, b) < 0.5)
      .map(({ t }) => t)
      .sort((x, y) => x - y);
    for (const t of cuts) {
      const d = HALF_GAP / L;
      cur.push(add(a, mul(sub(b, a), t - d)));
      runs.push(cur);
      cur = [add(a, mul(sub(b, a), t + d))];
    }
  }
  cur.push(pts[pts.length - 1]);
  if (closed && runs.length) runs[0] = [...cur.slice(0, -1), ...runs[0]];
  else runs.push(cur);
  return runs.filter((r) => r.length >= 2).map((r) => r.map(rv));
}
// Замок: стена-куртина отделяет двор замка (северо-западный угол города) от города.
const CURTAIN: V[] = [[-165, -74], [-112, -74], [-68, -106], [-68, -150]];
const CASTLE_GATE_POS: V = [-90, -90];
const CASTLE_GATE = { id: 'castle_gate', name: 'Ворота замка', pos: CASTLE_GATE_POS, rot: r2(Math.atan2(32, 44) / DEG), width: 6 };

// ---------- сборка ----------
interface Building {
  id: string;
  rect: Rect;
  kind?: string; // нет — свободный участок
  use: string;
  name?: string;
  note?: string;
  district?: string;
  /** Ряд на главной улице или площади. */
  main?: boolean;
}
const buildings: Building[] = [];
const placed: { kind: string; pos?: V; rot?: number; along?: V[]; spacing?: number }[] = [];
const zones: Record<string, unknown>[] = [];
const warnings: string[] = [];

const fits = (r: Rect, ignore?: Building) =>
  !buildings.some((b) => b !== ignore && rectsOverlap(b.rect, r)) &&
  !KEEP_CLEAR.some((k) => corners(r).some((p) => dist(p, k.c) < k.r) || inRect(r, k.c));

// Многоугольник квартала по линиям фасадов (оси улиц минус полширины и отступ 0,6 м).
const MARGIN = 0.6;
function facePoly(f: Face, extra = 0): V[] {
  const pts = f.nodes.map((id) => {
    const p = N[id];
    if (!p) throw new Error(`Нет узла ${id} (квартал ${f.id})`);
    return p;
  });
  const d = f.nodes.map((a, i) => {
    const b = f.nodes[(i + 1) % f.nodes.length];
    const s = EDGE.get(edgeKey(a, b));
    if (!s) throw new Error(`Квартал ${f.id}: между ${a} и ${b} нет улицы`);
    return s.width / 2 + MARGIN + extra;
  });
  return inset(pts, d);
}
/** Ребро квартала по линии фасадов: от вершины i к i+1. */
interface FaceEdge {
  a: V;
  b: V;
  u: V;
  out: V;
  L: number;
  street: Street;
  nodes: [string, string];
}
function faceEdges(f: Face, poly: V[]): FaceEdge[] {
  const s = Math.sign(signedArea(poly));
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const u = norm(sub(b, a));
    const out: V = [u[1] * s, -u[0] * s];
    const na = f.nodes[i];
    const nb = f.nodes[(i + 1) % f.nodes.length];
    return { a, b, u, out, L: dist(a, b), street: EDGE.get(edgeKey(na, nb))!, nodes: [na, nb] };
  });
}
/** Отступ от угла вдоль ребра, чтобы ряд не залез на ряд соседнего ребра (дом глубиной D). */
function setback(prevU: V, u: V, D: number): number {
  // Угол между рёбрами внутри квартала: θ = π − угол поворота.
  const turn = Math.acos(Math.max(-1, Math.min(1, -(prevU[0] * u[0] + prevU[1] * u[1]))));
  if (turn >= Math.PI - 1e-3) return 0;
  return D / Math.tan(turn / 2);
}
/** Прямоугольник дома шириной w, глубиной d с фасадом на ребре e, от t до t + w. */
function rowRect(e: FaceEdge, t: number, w: number, d: number): Rect {
  const mid = add(e.a, mul(e.u, t + w / 2));
  return { c: add(mid, mul(e.out, -d / 2)), w, d, rot: rotFacing(e.out) };
}
const insidePoly = (r: Rect, poly: V[]) => corners(r).every((p) => inPoly(p, poly) || polyDist(p, poly) < 0.35);

function fillBlock(f: Face) {
  const poly = facePoly(f);
  const edges = faceEdges(f, poly);
  const st = STYLE[f.style];
  const D = 8;
  const n = edges.length;
  const orient = Math.sign(signedArea(poly));
  // 1. Особые здания и свободные участки этого квартала.
  for (const sp of SPECIALS.filter((s) => s.face === f.id)) {
    const e = edges.find((x) => edgeKey(x.nodes[0], x.nodes[1]) === edgeKey(sp.edge[0], sp.edge[1]));
    if (!e) throw new Error(`Особое здание ${sp.id}: в квартале ${f.id} нет ребра ${sp.edge.join('–')}`);
    const [w, d] = sp.kind ? FOOT[sp.kind] : sp.size!;
    const at = e.nodes[0] === sp.edge[0] ? sp.at : 1 - sp.at;
    // Желаемое место; не влезает — ближайшее свободное вдоль того же ребра.
    const want = at * e.L - w / 2;
    const tries = Array.from({ length: Math.max(1, Math.floor(e.L * 2)) }, (_, k) => k / 2 - w / 2 + 0.01).sort((x, y) => Math.abs(x - want) - Math.abs(y - want));
    let r = tries.map((t) => rowRect(e, t, w, d)).find((q) => fits(q) && insidePoly(q, poly));
    // Совсем не влезает на своё ребро — другие рёбра того же квартала, от середины к краям.
    for (const e2 of edges) {
      if (r || e2 === e) continue;
      const ts = Array.from({ length: Math.max(1, Math.floor(e2.L * 2)) }, (_, k) => k / 2).sort((x, y) => Math.abs(x - (e2.L - w) / 2) - Math.abs(y - (e2.L - w) / 2));
      r = ts.map((t) => rowRect(e2, t, w, d)).find((q) => fits(q) && insidePoly(q, poly));
    }
    if (!r) {
      warnings.push(`особое здание ${sp.id} не помещается (квартал ${f.id})`);
      continue;
    }
    buildings.push({ id: sp.id, rect: r, kind: sp.kind, use: sp.use, name: sp.name, note: sp.note, district: f.district, main: true });
  }
  if (!st.side.length) return;
  // 2. Угловые дома: на углах около 90°, фасадом на главную из двух улиц (вторая улица — справа от дома).
  const prio = (s: Street) => ({ square: 4, main: 3, street: 2, ring: 1, lane: 0 })[s.cls];
  const start: number[] = new Array(n).fill(0);
  const end: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const e1 = edges[(i - 1 + n) % n]; // входит в вершину i
    const e2 = edges[i]; // выходит из вершины i
    const sb1 = setback(e1.u, e2.u, D);
    end[(i - 1 + n) % n] = sb1;
    start[i] = sb1;
    const turn = Math.acos(Math.max(-1, Math.min(1, -(e1.u[0] * e2.u[0] + e1.u[1] * e2.u[1])))) / DEG;
    if (turn < 45 || turn > 135) continue;
    // Дом с башенкой — только на перекрёстках главных улиц и площадей; на тихих углах — обычный дом.
    const kind = st.corner === 'corner_house' && Math.max(prio(e1.street), prio(e2.street)) < 3 ? (f.style === 'merchant' ? 'shop_house' : 'townhouse_b') : st.corner;
    const [w, d] = FOOT[kind];
    // Дом у конца ребра e1 (фасад на e1) или у начала e2 (фасад на e2). Угловой дом с башенкой (corner_house)
    // ставим так, чтобы башенка (+x фасада) смотрела на перекрёсток; прочие — фасадом на более важную улицу.
    // Не влез — другой вариант и сдвиг от угла.
    const firstE1 = kind === 'corner_house' ? orient < 0 : prio(e1.street) > prio(e2.street) || (prio(e1.street) === prio(e2.street) && e1.L > e2.L);
    let r: Rect | undefined;
    for (const onE1 of [firstE1, !firstE1]) {
      for (const shift of [0, 1, 2, 3, 4, 5, 6]) {
        const q = onE1 ? rowRect(e1, e1.L - w - shift, w, d) : rowRect(e2, shift, w, d);
        if (fits(q) && insidePoly(q, poly)) {
          r = q;
          break;
        }
      }
      if (r) break;
    }
    if (r) {
      buildings.push({ id: `${f.id}_c${i}`, rect: r, kind, use: USE_OF[kind] ?? 'townhouse', district: f.district, main: Math.max(prio(e1.street), prio(e2.street)) >= 3 });
      // Ряды обоих рёбер обходят угловой дом сами (свободные отрезки считаются по стоящим зданиям).
      end[(i - 1 + n) % n] = 0;
      start[i] = 0;
    }
  }
  // 3. Ряды. Проход во двор — на самом длинном ребре по переулку (или любом, если переулков нет).
  const order = edges.map((e, i) => i).sort((x, y) => prio(edges[y].street) - prio(edges[x].street));
  const quiet = edges.map((e, i) => i).filter((i) => prio(edges[i].street) <= 2).sort((x, y) => edges[y].L - edges[x].L);
  const passEdges = new Set<number>([quiet[0] ?? order[order.length - 1]]);
  const perimeter = edges.reduce((s, e) => s + e.L, 0);
  if (perimeter > 170 && quiet[1] !== undefined) passEdges.add(quiet[1]);
  for (const i of order) {
    const e = edges[i];
    const main = prio(e.street) >= 3;
    const kinds = main ? st.main : st.side;
    const free = freeOn(e, start[i], e.L - end[i]);
    let passDone = !passEdges.has(i);
    for (const [s, t] of free.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))) {
      const L = t - s;
      if (L < 6) continue;
      const pass = !passDone && L >= 16 ? 4 : 0;
      if (pass) passDone = true;
      // Лучший из нескольких случайных рядов: меньше всего пустого места.
      let best: string[] = [];
      let bestLeft = Infinity;
      for (let k = 0; k < 150; k++) {
        const seq: string[] = [];
        let used = 0;
        for (;;) {
          const fitting = kinds.filter(([kind]) => used + FOOT[kind][0] <= L - pass);
          if (!fitting.length) break;
          const kind = pick(fitting);
          seq.push(kind);
          used += FOOT[kind][0];
        }
        const left = L - pass - used;
        if (left < bestLeft) {
          bestLeft = left;
          best = seq;
        }
      }
      // Остаток — в проход (или поровну к краям, если прохода нет).
      const passAt = pass ? 1 + Math.floor(rnd() * Math.max(1, best.length - 1)) : -1;
      let pos = s + (pass ? 0 : bestLeft / 2);
      best.forEach((kind, k) => {
        if (k === passAt) {
          passRects.push(rowRect(e, pos + 0.3, pass + bestLeft - 0.6, D));
          pos += pass + bestLeft;
        }
        const [w, d] = FOOT[kind];
        const r = rowRect(e, pos, w, d);
        pos += w;
        if (fits(r) && insidePoly(r, poly)) buildings.push({ id: `${f.id}_${buildings.length}`, rect: r, kind, use: USE_OF[kind] ?? 'townhouse', district: f.district, main });
      });
    }
  }
  // 4. Добивка: оставшиеся разрывы от 6 м (у острых углов, между особыми зданиями) — самым широким домом, что влезет.
  const fill = [...new Set([...st.side.map(([k]) => k), 'townhouse_a', 'poor_house'])].filter((k) => FOOT[k][1] <= 8).sort((a, b) => FOOT[b][0] - FOOT[a][0]);
  for (const i of order) {
    const e = edges[i];
    for (const [s0, t0] of freeOn(e, 0, e.L)) {
      let s = s0;
      for (const kind of fill) {
        const [w, d] = FOOT[kind];
        while (t0 - s >= w) {
          // Сдвигаем вдоль отрезка, пока не встанет (у острого угла начало отрезка может упираться в соседний ряд).
          let placedAt = -1;
          for (let t = s; t + w <= t0 + 1e-6; t += 0.5) {
            const r = rowRect(e, t, w, d);
            if (fits(r) && insidePoly(r, poly)) {
              buildings.push({ id: `${f.id}_f${buildings.length}`, rect: r, kind, use: USE_OF[kind] ?? 'townhouse', district: f.district, main: prio(e.street) >= 3 });
              placedAt = t;
              break;
            }
          }
          if (placedAt < 0) break;
          s = placedAt + w;
        }
      }
    }
  }
}
/** Проходы во дворы: их не застраивает и добивка рядов. */
const passRects: Rect[] = [];
/** Свободные отрезки ребра [from, to] на полосе глубиной 8 м: минус стоящие здания и проходы. */
function freeOn(e: FaceEdge, from: number, to: number): [number, number][] {
  let free: [number, number][] = [[from, to]];
  for (const rect of [...buildings.map((b) => b.rect), ...passRects]) {
    const cs = corners(rect).map((p) => toLocalEdge(e, p));
    if (cs.every(([, h]) => h > 8.5 || h < -0.5)) continue; // не на этой полосе
    const lo = Math.min(...cs.map(([t]) => t));
    const hi = Math.max(...cs.map(([t]) => t));
    free = free.flatMap(([s, t]): [number, number][] => (hi <= s || lo >= t ? [[s, t]] : [[s, Math.max(s, lo)], [Math.min(t, hi), t]]).filter(([x, y]) => y - x > 0.5) as [number, number][]);
  }
  return free;
}
function toLocalEdge(e: FaceEdge, p: V): V {
  const d = sub(p, e.a);
  return [d[0] * e.u[0] + d[1] * e.u[1], -(d[0] * e.out[0] + d[1] * e.out[1])];
}

for (const f of FACES) if (f.type === 'block') fillBlock(f);

// Задворки: в больших дворах — флигели, мастерские, сараи. Отступ 3 м от всех домов, чтобы двор оставался проходным.
const BACK: Partial<Record<Style, string[]>> = {
  craft: ['workshop', 'workshop', 'poor_house'],
  merchant: ['townhouse_c', 'workshop'],
  market: ['townhouse_c'],
  rich: ['townhouse_b', 'townhouse_c'],
  poor: ['poor_house', 'poor_house', 'townhouse_c'],
};
const CLEAR = 3;
let backyard = 0;
for (const f of FACES.filter((x) => x.type === 'block')) {
  const list = BACK[f.style];
  if (!list) continue;
  const y = facePoly(f, 8 + CLEAR);
  const area = Math.abs(signedArea(y));
  if (area < 150 || Math.sign(signedArea(y)) !== Math.sign(signedArea(facePoly(f)))) continue;
  // Направление — по самому длинному ребру двора; не больше одного флигеля на 220 м² двора.
  let best = 0;
  for (let i = 1; i < y.length; i++) if (dist(y[i], y[(i + 1) % y.length]) > dist(y[best], y[(best + 1) % y.length])) best = i;
  const u = norm(sub(y[(best + 1) % y.length], y[best]));
  const rot = rotFacing([-u[1], u[0]]);
  const max = Math.floor(area / 220);
  const xs = y.map((p) => p[0]);
  const zs = y.map((p) => p[1]);
  let put = 0;
  for (let gx = Math.min(...xs); gx <= Math.max(...xs) && put < max; gx += 2) {
    for (let gz = Math.min(...zs); gz <= Math.max(...zs) && put < max; gz += 2) {
      const kind = list[put % list.length];
      const [w, d] = FOOT[kind];
      const r: Rect = { c: [gx, gz], w, d, rot };
      const big: Rect = { ...r, w: w + 2 * CLEAR, d: d + 2 * CLEAR };
      if (!corners(r).every((p) => inPoly(p, y))) continue;
      if (buildings.some((b) => rectsOverlap(b.rect, big)) || !fits(r)) continue;
      buildings.push({ id: `${f.id}_y${put}`, rect: r, kind, use: USE_OF[kind] ?? 'townhouse', district: f.district, main: false });
      put++;
      backyard++;
    }
  }
}

// ---------- замок ----------
const castleBuildings: Building[] = [
  { id: 'castle', rect: { c: [-128, -113], w: 18, d: 18, rot: 0 }, kind: 'castle_keep', use: 'castle', name: 'Замок лорда: донжон', note: `Главная постройка на холме, видна с тракта. ${STANDIN}`, district: 'castle_hill' },
  { id: 'castle_hall', rect: { c: [-96, -127], w: 12, d: 16, rot: 0 }, kind: 'guild_hall', use: 'castle', name: 'Палаты лорда', note: STANDIN, district: 'castle_hill' },
  { id: 'prison', rect: { c: [-150, -90], w: 16, d: 14, rot: 90 }, use: 'prison', name: 'Тюрьма', district: 'castle_hill' },
  { id: 'castle_stables', rect: { c: [-140, -128], w: 14, d: 10, rot: 54 }, kind: 'townhouse_b', use: 'stables', name: 'Конюшня замка', district: 'castle_hill' },
];
buildings.push(...castleBuildings);

// ---------- за стенами ----------
// Дороги мира (их ведёт area.json) — в локальных координатах; дома слобод стоят вдоль них.
const AT: V = [880, 1160];
const TRAKT_N: V[] = [[-30, -156], [-32, -200], [-42, -280]];
const TRAKT_S: V[] = [[25, 156], [25, 200], [-20, 250], [-120, 300]];
const ROAD_W: V[] = [[-171, -40], [-240, -35], [-320, -20]];
const RIVER: V[] = [[194, -93], [192, -60], [190, -25], [188, 10], [191, 40], [196, 70], [196, 100], [207, 130], [214, 160], [225, 190], [232, 227]];
const WALL_POLY = RING;

/** Дома слободы вдоль дороги: по обе стороны, с разрывами 3–6 м (слобода — не сплошной ряд). */
function suburb(road: V[], from: number, to: number, side: number[], kinds: [string, number][], district: string, prefix: string) {
  let k = 0;
  for (const sgn of side) {
    let s = from;
    while (s < to) {
      const kind = pick(kinds);
      const [w, d] = FOOT[kind];
      const [p, u] = along(road, s + w / 2);
      const out: V = mul([-u[1], u[0]], -sgn); // фасад — к дороге
      const c = add(p, mul(out, -(5 + d / 2)));
      const r: Rect = { c, w, d, rot: rotFacing(out) };
      s += w + 3 + rnd() * 4;
      const ok =
        fits(r) &&
        corners(r).every((q) => !inPoly(q, WALL_POLY) && polyDist(q, WALL_POLY) > 18 && polyDist(q, RIVER, false) > 9) &&
        [TRAKT_N, TRAKT_S, ROAD_W].every((rd) => corners(r).every((q) => polyDist(q, rd, false) > 3.5));
      if (ok) buildings.push({ id: `${prefix}_${++k}`, rect: r, kind, use: USE_OF[kind] ?? 'house', district });
    }
  }
}
function along(pts: V[], s: number): [V, V] {
  for (let i = 1; i < pts.length; i++) {
    const L = dist(pts[i - 1], pts[i]);
    const u = norm(sub(pts[i], pts[i - 1]));
    if (s <= L || i === pts.length - 1) return [add(pts[i - 1], mul(u, Math.min(s, L))), u];
    s -= L;
  }
  return [pts[0], [1, 0]];
}

// Свободные участки за стеной — ставятся первыми, слободы их обходят.
const OUTSIDE: Building[] = [
  { id: 'cemetery', rect: { c: [-110, -205], w: 40, d: 30, rot: 0 }, use: 'cemetery', name: 'Кладбище', note: 'За стеной у Северных ворот, на сухом месте.' },
  { id: 'caravanserai', rect: { c: [58, 186], w: 20, d: 26, rot: -90 }, use: 'caravanserai', name: 'Караван-сарай', note: 'Торговцы с Южного тракта, повозки.', district: 'south_suburb' },
  { id: 'fairground', rect: { c: [92, 222], w: 40, d: 30, rot: 0 }, use: 'fairground', name: 'Ярмарочное поле', note: 'У Южных ворот, на сезонные ярмарки.' },
  { id: 'arena', rect: { c: [-78, 222], w: 60, d: 40, rot: 0 }, use: 'arena', name: 'Ристалище', note: 'Между Южным трактом и полями.' },
  { id: 'docks', rect: { c: [168, -56], w: 30, d: 14, rot: 90 }, use: 'dock', name: 'Пристань', note: 'Между стеной и Рунью: лодки к озеру.', district: 'riverside' },
  { id: 'dock_store', rect: { c: [168, -22], w: 10, d: 16, rot: 90 }, kind: 'warehouse', use: 'warehouse', name: 'Склад пристани', district: 'riverside' },
  { id: 'mill', rect: { c: [184, 128], w: 16, d: 16, rot: 90 }, use: 'mill', name: 'Водяная мельница', note: 'На берегу Руни ниже города.', district: 'riverside' },
  { id: 'farm_1', rect: { c: [-330, 0], w: 6.4, d: 6.4, rot: 30 }, kind: 'farmhouse', use: 'farm', name: 'Хутор Ольховый' },
  { id: 'barn_1', rect: { c: [-345, 22], w: 14, d: 10, rot: 30 }, use: 'barn', name: 'Амбар' },
  { id: 'farm_2', rect: { c: [-300, 150], w: 6.4, d: 6.4, rot: -20 }, kind: 'farmhouse', use: 'farm', name: 'Хутор Межевой' },
  { id: 'farm_3', rect: { c: [-405, 80], w: 6.4, d: 6.4, rot: 80 }, kind: 'farmhouse', use: 'farm', name: 'Хутор Дальний' },
];
buildings.push(...OUTSIDE);
// Рыбацкие дома на берегу между стеной и рекой, фасадом к воде.
for (let z = 30, k = 1; z <= 96; z += 9 + Math.round(rnd() * 3), k++) {
  const r: Rect = { c: [169, z], w: 6, d: 7, rot: 90 };
  if (fits(r)) buildings.push({ id: `fisher_${k}`, rect: r, kind: 'poor_house', use: 'poor_house', name: 'Дом рыбака', district: 'riverside' });
}
const SUB_KINDS: [string, number][] = [['cottage', 4], ['poor_house', 4], ['townhouse_c', 2], ['farmhouse', 1]];
suburb(TRAKT_S, 20, 105, [1, -1], SUB_KINDS, 'south_suburb', 'ssub');
suburb(ROAD_W, 18, 80, [1, -1], SUB_KINDS, 'west_suburb', 'wsub');
suburb(TRAKT_N, 22, 80, [1, -1], [['cottage', 3], ['poor_house', 3], ['farmhouse', 1]], 'north_suburb', 'nsub');
// Несколько мест в слободах — свободные, на вырост.
let freeSub = 0;
for (const b of buildings) {
  if (freeSub < 4 && (b.id === 'wsub_3' || b.id === 'wsub_9' || b.id === 'ssub_5' || b.id === 'ssub_14')) {
    b.kind = undefined;
    b.use = 'house';
    b.name = 'Место под дом';
    freeSub++;
  }
}

// ---------- невидимые опоры столкновения ----------
// Столкновение объекта — круг radius вокруг центра. Дом — прямоугольник, поэтому к своему кругу дома
// добавляются круги-опоры: каждая точка дома глубже TOL от открытой стены должна быть внутри какого-то круга,
// и ни один круг не выходит за стену больше чем на OUTSET (иначе он перегородит улицу или проход во двор).
const TOL = 0.9;
const OUTSET = 0.3;
const POST = RADIUS.get('collider_post')!;
const CORE = RADIUS.get('collider_core')!;
const solid = buildings.filter((b) => b.kind);
const circles: { c: V; r: number }[] = solid.map((b) => ({ c: b.rect.c, r: RADIUS.get(b.kind!)! }));
const colliders: { kind: string; pos: V }[] = [];
{
  // Открытые точки стен (не прилегают к соседнему дому), шаг 0,5 м.
  const exposed: V[] = [];
  for (const b of solid) {
    const cs = corners(b.rect);
    for (let i = 0; i < 4; i++) {
      const a = cs[i];
      const q = cs[(i + 1) % 4];
      const L = dist(a, q);
      const steps = Math.ceil(L / 0.5);
      for (let k = 0; k <= steps; k++) {
        const p = add(a, mul(sub(q, a), k / steps));
        if (!solid.some((o) => o !== b && inRect(o.rect, p, 0.15))) exposed.push(p);
      }
    }
  }
  const grid = new Map<string, V[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  for (const p of exposed) {
    const k = key(p[0], p[1]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(p);
  }
  const depth = (p: V): number => {
    let d = 6;
    const cx = Math.floor(p[0] / 4);
    const cz = Math.floor(p[1] / 4);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (const q of grid.get(`${cx + dx},${cz + dz}`) ?? []) d = Math.min(d, dist(p, q));
    return d;
  };
  const nearest = (p: V): V => {
    let best: V = p;
    let d = Infinity;
    const cx = Math.floor(p[0] / 4);
    const cz = Math.floor(p[1] / 4);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (const q of grid.get(`${cx + dx},${cz + dz}`) ?? []) if (dist(p, q) < d) ((d = dist(p, q)), (best = q));
    return best;
  };
  const cgrid = new Map<string, { c: V; r: number }[]>();
  const ckey = (x: number, z: number) => `${Math.floor(x / 6)},${Math.floor(z / 6)}`;
  const addCircle = (c: { c: V; r: number }) => {
    const k = ckey(c.c[0], c.c[1]);
    if (!cgrid.has(k)) cgrid.set(k, []);
    cgrid.get(k)!.push(c);
  };
  for (const c of circles) addCircle(c);
  const covered = (p: V) => {
    const cx = Math.floor(p[0] / 6);
    const cz = Math.floor(p[1] / 6);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const c of cgrid.get(`${cx + dx},${cz + dz}`) ?? []) if (dist(p, c.c) <= c.r - 0.05) return true;
    return false;
  };
  const samples: { p: V; d: number }[] = [];
  for (const b of solid) {
    const { w, d } = b.rect;
    for (let x = -w / 2 + 0.2; x <= w / 2 - 0.2; x += 0.7) {
      for (let z = -d / 2 + 0.2; z <= d / 2 - 0.2; z += 0.7) {
        const a = b.rect.rot * DEG;
        const p: V = [b.rect.c[0] + x * Math.cos(a) + z * Math.sin(a), b.rect.c[1] - x * Math.sin(a) + z * Math.cos(a)];
        const dp = depth(p);
        if (dp >= TOL) samples.push({ p, d: dp });
      }
    }
  }
  samples.sort((a, b) => b.d - a.d);
  for (const { p, d } of samples) {
    if (covered(p)) continue;
    let r = d >= CORE - OUTSET ? CORE : POST;
    let c = p;
    if (r === POST && d < POST - OUTSET) {
      const q = nearest(p);
      c = add(p, mul(norm(sub(p, q)), POST - OUTSET - d));
    }
    circles.push({ c, r });
    addCircle({ c, r });
    colliders.push({ kind: r === CORE ? 'collider_core' : 'collider_post', pos: rv(c) });
  }
}

// ---------- мелочь ----------
const blockedBy = (p: V, r: number) => buildings.some((b) => inRect(b.rect, p, r));
// Рынок и площади — мостовой полосой поперёк (зона с рваным краем видна только под домами). Двор замка — от ворот к донжону.
const PAVING: { id: string; name: string; width: number; surface: string; points: V[] }[] = [
  { id: 'market_paving', name: 'Рыночная площадь', width: 40, surface: 'cobble', points: [[-8, 1], [8, 1]] },
  { id: 'temple_paving', name: 'Храмовая площадь', width: 22, surface: 'cobble', points: [[60, -64], [70, -60]] },
  { id: 'castle_paving', name: 'Предзамковая площадь', width: 18, surface: 'cobble', points: [[-92, -70], [-70, -64]] },
  { id: 'castle_yard', name: 'Двор замка', width: 5, surface: 'cobble', points: [[-90, -90], [-104, -102], [-128, -102]] },
];
/** Сколько не хватает до свободной оси улицы: тесты требуют, чтобы по оси любой улицы можно было пройти. */
const STREET_LINES = [...STREETS.map((s) => s.nodes.map((id) => N[id])), ...PAVING.map((pv) => pv.points)];
const onAxis = (p: V, r: number) => STREET_LINES.some((l) => polyDist(p, l, false) < r + 0.45);
const put = (kind: string, p: V, rot = 0, r = 0.5) => {
  const rk = RADIUS.get(kind) ?? 0;
  // Твёрдая вещь на оси улицы — сдвигаем к краю (ближайшее место в пределах 6 м).
  let q: V | undefined = p;
  if (rk > 0 && onAxis(p, rk)) {
    q = undefined;
    for (let d = 1; d <= 6 && !q; d += 0.5) {
      for (let a = 0; a < 16 && !q; a++) {
        const c = add(p, [d * Math.cos((a * Math.PI) / 8), d * Math.sin((a * Math.PI) / 8)]);
        if (!onAxis(c, rk) && !blockedBy(c, r)) q = c;
      }
    }
  }
  if (!q || blockedBy(q, r)) return false;
  placed.push({ kind, pos: rv(q), rot: r2(rot) });
  return true;
};
// Рынок: колодец посередине, два ряда лавок, скамьи, телеги, деревья по углам.
put('well', [0, 1], 0);
for (const z of [-12, 12]) for (const x of [-18, -12, -6, 6, 12, 18]) put('market_stall', [x, z], z < 0 ? 0 : 180);
for (const x of [-15, 15]) for (const z of [-3, 4]) put('market_stall', [x, z], x < 0 ? 90 : -90);
put('bench', [-5, -5], 0);
put('bench', [5, 7], 180);
put('cart', [-22, 15], 20);
put('cart', [22, -14], 200);
for (const [x, z] of [[-24, -18], [24, -18], [-24, 19], [25, 18]] as V[]) put('oak', [x, z]);
for (const [x, z] of [[-6, -17], [8, -17], [-6, 18], [8, 18]] as V[]) put('barrel', [x, z], x * 7);
// Храмовая площадь: колодец, скамьи, деревья.
{
  const c: V = [65, -62];
  put('well', c, 0);
  put('bench', add(c, [-6, 4]), 180);
  put('bench', add(c, [6, 4]), 180);
  for (const d of [[-10, -6], [10, -7], [-8, 9], [10, 8]] as V[]) put('oak', add(c, d));
}
// Площадь перед замком: колодец, телеги, бочки у ворот замка.
put('well', [-78, -66], 0);
put('cart', [-70, -58], 30);
put('barrel', [-92, -78], 0);
put('barrel', [-91, -76.6], 40);
for (const d of [[-96, -60], [-64, -70]] as V[]) put('oak', d);
// Площади у ворот: телеги, бочки, фонари.
for (const [c, rot] of [[[-24, -128], 0], [[-142, -46], 90], [[128, 18], 0], [[30, 128], 90]] as [V, number][]) {
  put('cart', c, rot + 15);
  put('barrel', add(c, [3, 2]), 0);
  put('barrel', add(c, [3.6, 3.2]), 50);
}
// Колодцы на перекрёстках слобод и у мастерских.
put('well', N.P2, 0);
put('well', N.K2s, 0);
put('well', [-60, 84], 0);
put('well', [96, 30], 0);
// Фонари вдоль главных улиц и Средней улицы: через 20 м, поочерёдно по сторонам, у края мостовой.
for (const s of STREETS.filter((x) => x.cls === 'main' || x.id.startsWith('middle') || x.id === 'garrison_street')) {
  const pts = s.nodes.map((id) => N[id]);
  let acc = 8;
  let side = 1;
  for (let i = 1; i < pts.length; i++) {
    const L = dist(pts[i - 1], pts[i]);
    const u = norm(sub(pts[i], pts[i - 1]));
    const nrm: V = [-u[1], u[0]];
    for (; acc < L; acc += 20) {
      const p = add(add(pts[i - 1], mul(u, acc)), mul(nrm, side * (s.width / 2 + 0.2)));
      if (put('lantern', p, rotFacing(mul(nrm, -side)), 0.45)) side = -side;
    }
    acc -= L;
  }
}
// Фонари на углах рынка.
for (const p of [[-27, -21], [27, -21], [29, 21], [-27, 23]] as V[]) put('lantern', p, 0, 0.4);
// Дворы: зелень (зона «сады»), дерево или колодец посередине, бочки и телеги у мастерских.
const yards: { poly: V[]; face: Face }[] = [];
for (const f of FACES.filter((x) => x.type === 'block')) {
  const y = facePoly(f, 9);
  if (Math.abs(signedArea(y)) < 60 || Math.sign(signedArea(y)) !== Math.sign(signedArea(facePoly(f)))) continue;
  yards.push({ poly: y, face: f });
  const c: V = mul(y.reduce((a, p) => add(a, p), [0, 0] as V), 1 / y.length);
  if (inPoly(c, y)) {
    const r = rnd();
    if (f.style === 'craft') put(r < 0.5 ? 'cart' : 'barrel', c, rnd() * 360, 1.2);
    else if (r < 0.25) put('well', c, 0, 1.6);
    else put('oak', c, 0, 2.2);
  }
  // Второе дерево в больших дворах.
  if (Math.abs(signedArea(y)) > 500) {
    const c2: V = add(mul(c, 0.5), mul(y[0], 0.5));
    if (inPoly(c2, y)) put('oak', c2, 0, 2.2);
  }
}
// Плац стражи за Северными воротами.
const DRILL: V = [40, -206];
for (const dz of [-4, 0, 4]) placed.push({ kind: 'mannequin', pos: add(DRILL, [-14, dz]), rot: 90 });
placed.push({ kind: 'bench', pos: add(DRILL, [12, 14]), rot: 200 }, { kind: 'bench', pos: add(DRILL, [16, 10]), rot: 230 });
placed.push(...colliders);

// Самопроверка: перед дверью каждого дома (1,2 м от фасада) герой должен стоять — не в доме, не в опоре, не в стене.
for (const b of buildings.filter((x) => x.kind)) {
  const a = b.rect.rot * DEG;
  const door: V = add(b.rect.c, mul([Math.sin(a), Math.cos(a)], b.rect.d / 2 + 1.2));
  const why =
    buildings.find((o) => o !== b && inRect(o.rect, door, 0.4))?.id ??
    placed.find((o) => o.pos && dist(o.pos, door) < (RADIUS.get(o.kind) ?? 0) + 0.4)?.kind ??
    (polyDist(door, RING) < 1.5 || polyDist(door, CURTAIN, false) < 1.5 ? 'стена' : undefined);
  if (why) warnings.push(`дверь ${b.id} (${b.kind}) упирается в ${why}`);
}

// ---------- зоны ----------
const P = (pts: V[]) => pts.map(rv);
zones.push(
  { id: 'city_ground', name: 'Рунгард', surface: 'earth', relief: 'flat', height: [16, 16], blend: 12, clear: true, labelAt: [0, -8],
    polygon: P([[-180, -118], [-116, -164], [44, -164], [130, -130], [164, -44], [164, 64], [120, 164], [-64, 164], [-152, 122], [-180, 34]]) },
  { id: 'castle_hill', name: 'Замковый холм', surface: 'earth', relief: 'flat', height: [21, 21], blend: 15, clear: true, labelAt: [-120, -100],
    // Край холма — по стене замка: Пристенная улица и предзамковая площадь снаружи остаются ровными.
    polygon: P([[-185, -75], [-112, -75], [-69, -106], [-69, -172], [-185, -172]]) },
);
const DISTRICTS: Record<string, string> = {
  upper_town: 'Верхний город', west_quarter: 'Западный квартал', garrison: 'Гарнизон', temple_quarter: 'Храмовый квартал',
  river_gate: 'У Речных ворот', market: 'Торговые ряды', craft_quarter: 'Ремесленный квартал', south_gate: 'У Южных ворот',
  slums: 'Слобода бедноты',
};
for (const [id, name] of Object.entries(DISTRICTS)) {
  const pts = FACES.filter((f) => f.district === id && f.type === 'block').flatMap((f) => facePoly(f));
  if (!pts.length) continue;
  const h = hull(pts);
  const c = mul(h.reduce((a, p) => add(a, p), [0, 0] as V), 1 / h.length);
  zones.push({ id, name, surface: 'earth', relief: 'keep', clear: true, labelAt: rv(c), polygon: P(h) });
}
// Площади — мостовая до осей окружающих улиц.
const SQUARE_NAMES: Record<string, string> = { market: 'Рыночная площадь', forecourt: 'Предзамковая площадь', temple_sq: 'Храмовая площадь' };
for (const f of FACES.filter((x) => x.type === 'square')) zones.push({ id: f.id === 'market' ? 'market_place' : f.id, name: SQUARE_NAMES[f.id], surface: 'cobble', relief: 'keep', clear: true, polygon: P(f.nodes.map((n) => N[n])) });
// Сады во дворах.
for (const y of yards) zones.push({ id: `yard_${y.face.id}`, name: '', surface: 'meadow', relief: 'keep', clear: true, polygon: P(y.poly) });
// За стенами.
zones.push(
  { id: 'drill_field', name: 'Учебный плац', surface: 'earth', relief: 'flat', height: [16, 16], blend: 8, clear: true, circle: { center: DRILL, radius: 24 } },
  { id: 'south_suburb', name: 'Южная слобода', surface: 'meadow', relief: 'keep', clear: true, polygon: P([[-10, 164], [70, 164], [80, 205], [30, 262], [-40, 262], [-30, 215]]) },
  { id: 'west_suburb', name: 'Западная слобода', surface: 'meadow', relief: 'keep', clear: true, polygon: P([[-182, -62], [-262, -58], [-262, -12], [-182, -16]]) },
  { id: 'north_suburb', name: 'Северная слобода', surface: 'meadow', relief: 'keep', clear: true, polygon: P([[-52, -170], [-12, -170], [-14, -240], [-58, -240]]) },
  { id: 'riverside', name: 'Пристань и берег', surface: 'earth', relief: 'keep', clear: true, polygon: P([[156, -76], [182, -76], [182, 100], [200, 140], [176, 140], [156, 70]]) },
);
for (const b of buildings) if (b.district && !zones.some((z) => z.id === b.district)) warnings.push(`нет зоны ${b.district}`);

// ---------- улицы ----------
const roads: Record<string, unknown>[] = STREETS.map((s) => ({ id: s.id, name: s.name, width: s.width, surface: s.surface, points: P(s.nodes.map((n) => N[n])) }));
// Рынок и площади — мостовой полосой поперёк (зона с рваным краем видна только под домами).
for (const pv of PAVING) roads.push({ ...pv, points: P(pv.points) });
// Самопроверка: по оси каждой улицы и площади можно пройти (как в tests/props.test.ts).
for (const rd of [...STREETS.map((st) => ({ id: st.id, points: st.nodes.map((n) => N[n]) })), ...PAVING]) {
  for (let k = 1; k < rd.points.length; k++) {
    const [a, b] = [rd.points[k - 1], rd.points[k]];
    const steps = Math.ceil(dist(a, b));
    for (let j = 0; j <= steps; j++) {
      const q = add(a, mul(sub(b, a), j / steps));
      const hit = placed.find((o) => o.pos && dist(o.pos, q) < (RADIUS.get(o.kind) ?? 0) + 0.4)?.kind ?? buildings.find((o) => o.kind && inRect(o.rect, q, 0.4))?.id;
      if (hit) {
        warnings.push(`${rd.id} перегорожен: ${hit} у [${q.map(Math.round)}]`);
        j = steps;
      }
    }
  }
}

// ---------- участки ----------
const lots = buildings.map((b) => {
  const lot: Record<string, unknown> = {
    id: b.id,
    use: b.use,
    center: rv(b.rect.c),
    size: [r2(b.rect.w), r2(b.rect.d)],
    rot: r2(((b.rect.rot % 360) + 540) % 360 - 180),
    status: b.kind ? 'built' : 'reserved',
  };
  if (b.kind) lot.building = b.kind;
  if (b.district) lot.district = b.district;
  if (b.name) lot.name = b.name;
  if (b.note) lot.note = b.note;
  return lot;
});

// ---------- точки ----------
const front = (id: string, ahead = 3): V => {
  const b = buildings.find((x) => x.id === id)!;
  const a = b.rect.rot * DEG;
  return rv(add(b.rect.c, mul([Math.sin(a), Math.cos(a)], b.rect.d / 2 + ahead)));
};
const points = [
  { id: 'city_smith', kind: 'npc', name: 'Городской кузнец', pos: front('smithy', 2.5), note: 'Кузница у Речных ворот: оружие и броня получше деревенских.' },
  { id: 'innkeeper', kind: 'npc', name: 'Трактирщица', pos: front('tavern', 2.5), note: 'Таверна «Рунный котёл» у рынка: слухи и наём.' },
  { id: 'captain', kind: 'npc', name: 'Капитан стражи', pos: front('barracks', 3), note: 'У казарм возле Северных ворот. Задел под поручения стражи.' },
  { id: 'market_square', kind: 'landmark', name: 'Рыночная площадь', pos: [0, 6] as V, note: 'Сердце Рунгарда: колодец, лавки, ратуша.' },
  { id: 'drill_field', kind: 'landmark', name: 'Учебный плац', pos: DRILL, note: 'Плац стражи с манекенами за Северными воротами.' },
];

// ---------- назначения ----------
const uses = [
  { id: 'castle', name: 'Замок лорда', group: 'Власть', size: [44, 40], note: 'Донжон, палаты, двор. Главная постройка на холме.' },
  { id: 'town_hall', name: 'Ратуша', group: 'Власть', size: [14, 20], note: 'Бургомистр, доска заданий, архив.' },
  { id: 'prison', name: 'Тюрьма', group: 'Власть', size: [16, 14] },
  { id: 'treasury', name: 'Банк и меняла', group: 'Власть', size: [12, 10] },
  { id: 'barracks', name: 'Казармы стражи', group: 'Стража', size: [28, 12] },
  { id: 'stables', name: 'Конюшни', group: 'Стража', size: [24, 16] },
  { id: 'armory', name: 'Оружейная', group: 'Стража', size: [14, 12] },
  { id: 'temple', name: 'Храм', group: 'Вера и знание', size: [16, 30], note: 'Благословения, снятие проклятий.' },
  { id: 'healer', name: 'Лечебница', group: 'Вера и знание', size: [12, 16], note: 'Лечение ран и ядов, зелья.' },
  { id: 'academy', name: 'Рунная академия', group: 'Вера и знание', size: [24, 20], note: 'Учителя рун и блоков магии (data/magic/learning.json).' },
  { id: 'library', name: 'Библиотека', group: 'Вера и знание', size: [12, 12], note: 'Свитки, история края.' },
  { id: 'school', name: 'Школа', group: 'Вера и знание', size: [14, 10] },
  { id: 'cemetery', name: 'Кладбище', group: 'Вера и знание', size: [40, 30] },
  { id: 'shop', name: 'Лавка', group: 'Торговля', size: [7.5, 8], note: 'Под лавку любого товара: оружие, броня, травы, свитки.' },
  { id: 'shop_house', name: 'Дом с лавкой', group: 'Торговля', size: [7.5, 8], note: 'Внизу лавка под навесом, наверху живёт хозяин.' },
  { id: 'tavern', name: 'Таверна', group: 'Торговля', size: [8.4, 6.4] },
  { id: 'inn', name: 'Постоялый двор', group: 'Торговля', size: [8.4, 6.4], note: 'Ночлег, сохранение.' },
  { id: 'caravanserai', name: 'Караван-сарай', group: 'Торговля', size: [20, 26], note: 'Торговцы с тракта, повозки.' },
  { id: 'warehouse', name: 'Склад', group: 'Торговля', size: [10, 16] },
  { id: 'dock', name: 'Пристань', group: 'Торговля', size: [30, 14], note: 'Лодки по Руни к озеру.' },
  { id: 'fairground', name: 'Ярмарочное поле', group: 'Торговля', size: [40, 30] },
  { id: 'smithy', name: 'Кузница', group: 'Ремесло', size: [5, 5] },
  { id: 'workshop', name: 'Мастерская', group: 'Ремесло', size: [10, 8], note: 'Плотник, кожевник, красильщик, гончар, алхимик.' },
  { id: 'mill', name: 'Водяная мельница', group: 'Ремесло', size: [16, 16] },
  { id: 'bathhouse', name: 'Баня', group: 'Ремесло', size: [16, 12] },
  { id: 'townhouse', name: 'Дом горожанина', group: 'Жильё', size: [7, 8], note: 'Узкий дом в 2–3 этажа в сплошном ряду: внизу мастерская или кладовая, наверху семья.' },
  { id: 'poor_house', name: 'Мазанка', group: 'Жильё', size: [6, 7], note: 'Одноэтажный дом бедноты, подёнщиков, рыбаков.' },
  { id: 'house', name: 'Жилой дом', group: 'Жильё', size: [6.4, 4.4], note: 'Дом в слободе за стеной.' },
  { id: 'manor', name: 'Особняк', group: 'Жильё', size: [8.4, 4.4] },
  { id: 'guild_hall', name: 'Дом гильдии', group: 'Жильё', size: [12, 16], note: 'Гильдия магов, воров или наёмников — решим по сюжету.' },
  { id: 'farm', name: 'Хутор', group: 'Жильё', size: [6.4, 6.4] },
  { id: 'barn', name: 'Амбар', group: 'Жильё', size: [14, 10] },
  { id: 'arena', name: 'Ристалище', group: 'Досуг', size: [60, 40], note: 'Турниры, бои на ставку.' },
];

// ---------- запись ----------
const city = {
  id: 'rungard',
  name: 'Рунгард',
  at: AT,
  rot: 0,
  note: 'Главный город края: на западном берегу Руни, на перекрёстке четырёх дорог. Собран генератором tools/city-gen.ts; план и зачем он такой — docs/world/city-plan.md.',
  zones,
  roads,
  walls: [
    { id: 'city_wall', name: 'Городская стена', kind: 'city_wall', spacing: 3, tower: 'wall_tower', gateKind: 'city_gate', runs: wallRuns(RING, GATES, true), gates: GATES },
    { id: 'castle_wall', name: 'Стена замка', kind: 'city_wall', spacing: 3, tower: 'wall_tower', gateKind: 'city_gate', runs: wallRuns(CURTAIN, [CASTLE_GATE], false), gates: [CASTLE_GATE] },
  ],
  lots,
  placed,
  points,
};
const data = {
  _note: 'Поселения. Собрано генератором tools/city-gen.ts (npm run city:gen) — правьте план там, ручные правки здесь перезапишутся. Каждое поселение — в своих локальных координатах (м) от точки at: x — на восток, z — на юг; rot поворачивает весь план. npm run terrain переводит их в зоны, тропы, объекты и точки области (src/world/settlement.ts) и выгружает участки в build/terrain/settlements.json для Unity. Зачем город такой — docs/world/city-plan.md.',
  _uses: 'Каталог назначений участков: что там будет стоять, группа для легенды и обычный размер [ширина по фасаду, глубина] в метрах.',
  uses,
  _marker: 'Чем отмечать свободный участок: колышки по углам и табличка у входа (виды props.json).',
  marker: { stake: 'lot_stake', sign: 'lot_sign' },
  _lotSurface: 'Поверхность свободного участка — утоптанная земля под будущую стройку.',
  lotSurface: 'earth',
  _settlements: 'zones/roads/placed/points — как в area.json, но локально. walls — стены рядами объектов, башни на углах и у ворот. lots — участки: built — стоит дом (building), reserved — место под будущее здание. collider_post/collider_core в placed — невидимые опоры столкновения домов (см. tools/city-gen.ts).',
  settlements: [city],
};
let text = JSON.stringify(data, null, 1);
text = text.replace(/\[\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\]/g, '[$1, $2]');
// Мелочь и опоры — по одной записи в строку, чтобы файл читался и диффы были короче.
text = text.replace(/\{\s*"kind": "([^"]+)",\s*"pos": (\[[^\]]+\])(?:,\s*"rot": (-?[\d.]+))?\s*\}/g, (_m, k, p, r) => `{ "kind": "${k}", "pos": ${p}${r !== undefined ? `, "rot": ${r}` : ''} }`);
writeFileSync(OUT, text + '\n');

// ---------- сводка ----------
const count = (pred: (b: Building) => boolean) => buildings.filter(pred).length;
const byKind = new Map<string, number>();
for (const b of buildings) if (b.kind) byKind.set(b.kind, (byKind.get(b.kind) ?? 0) + 1);
const inside = (b: Building) => inPoly(b.rect.c, RING);
console.log(`Рунгард: ${OUT}`);
console.log(`  здания: ${count((b) => !!b.kind)} (внутри стен ${count((b) => !!b.kind && inside(b))}), свободных участков ${count((b) => !b.kind)}`);
console.log(`  по видам: ${[...byKind].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
console.log(`  опоры столкновения: ${colliders.length} (post ${colliders.filter((c) => c.kind === 'collider_post').length}, core ${colliders.filter((c) => c.kind === 'collider_core').length})`);
console.log(`  флигелей во дворах: ${backyard}`);
console.log(`  мелочь: ${placed.length - colliders.length}, улиц ${STREETS.length}, кварталов ${FACES.filter((f) => f.type === 'block').length}, зон ${zones.length}`);
if (warnings.length) console.log('  ВНИМАНИЕ:\n   - ' + warnings.join('\n   - '));
