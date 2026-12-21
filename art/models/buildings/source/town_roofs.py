"""Крыши домов Рунгарда: любой пролёт и длина, изогнутый скат («юбка» у карниза), щипец, вальма, полувальма.

Крыша строится в своих осях: конёк вдоль x от L0 до L1, скаты на ±z, y = 0 — верх стен. Скат ведёт профиль
Prof: у карниза он положе (flare), к коньку круче — силуэт мягче прямого. Покрытия — черепица, сланец, дранка,
солома — те же клетки атласа, что у набора зданий (roofs.py), но черепица крупнее: дом легче и рисунок читается издали.
"""
import math

import roofs
from town_geo import add, norm, sweep, uvr

DECK = 0.07


class Prof:
    """Профиль ската. S — от стены до конька, ov — свес, rise — конёк над верхом стен.
    x — расстояние по горизонтали от карниза; y(x) — высота над верхом стен (y(ov) = 0)."""

    def __init__(self, S, rise, ov=0.35, flare=0.45, Lx=1.5):
        self.S, self.ov, self.a, self.Lx = S, ov, flare, Lx
        self.rise = rise
        self.W = 2 * S
        self.T = 1.0
        self.T = rise / (self._g(S + ov) - self._g(ov))
        self.tan = self.T
        n = 90
        xs = [(S + ov) * i / n for i in range(n + 1)]
        self.tab = [(0.0, 0.0)]
        for a, b in zip(xs, xs[1:]):
            self.tab.append((self.tab[-1][0] + math.hypot(b - a, self._g(b) - self._g(a)), b))
        self.vmax = self.tab[-1][0]

    def _g(self, x):
        a, L, T = self.a, self.Lx, self.T
        if x < L:
            return T * (x - a * (x - x * x / (2 * L)))
        return T * (x - a * L / 2)

    def y(self, x):
        return self._g(x) - self._g(self.ov)

    def phi(self, x):
        return math.atan(self.T * (1 - self.a * max(0.0, 1 - x / self.Lx)))

    def X(self, v):
        if v <= 0:
            return v * math.cos(self.phi(0))
        lo, hi = 0, len(self.tab) - 1
        while hi - lo > 1:
            m = (lo + hi) // 2
            if self.tab[m][0] <= v:
                lo = m
            else:
                hi = m
        (v0, x0), (v1, x1) = self.tab[lo], self.tab[hi]
        return x0 + (x1 - x0) * (v - v0) / (v1 - v0)

    def v_at_y(self, y):
        lo, hi = 0.0, self.vmax
        for _ in range(40):
            m = (lo + hi) / 2
            if self.y(self.X(m)) < y:
                lo = m
            else:
                hi = m
        return lo

    # --- как потолок фронтона (то же, что walls.Tent)
    def __call__(self, x, z=0.0):
        return self.y(self.S + self.ov - abs(x))

    def lim(self, y):
        lo, hi = 0.0, self.S
        for _ in range(30):
            m = (lo + hi) / 2
            if self(m) > y:
                lo = m
            else:
                hi = m
        return lo


class Cut:
    """Потолок фронтона под полувальмой: щипец срезан на высоте yj."""

    def __init__(self, prof, yj):
        self.p, self.yj = prof, yj
        self.W, self.rise, self.tan, self.S = prof.W, yj, prof.tan, prof.S

    def __call__(self, x, z=0.0):
        return min(self.p(x), self.yj)

    def lim(self, y):
        return self.p.lim(y) if y < self.yj else 0.0


class Slope:
    def __init__(self, f, vmax, region):
        self.f, self.vmax, self.region = f, vmax, region
        self.eave_dir = (1, 0, 0)


def main_slope(pr, lo0, hi0, vjl, vjr):
    """Скат на +z. lo0/hi0 — концы свеса; vjl/vjr — с какой высоты конец режет вальма (None — щипец)."""
    def f(u, v, k=0.0):
        x = pr.X(v)
        a = pr.phi(x)
        return (u, pr.y(x) + k * math.cos(a), pr.S + pr.ov - x + k * math.sin(a))

    def region(v):
        x = pr.X(v)
        lo = lo0 if vjl is None else lo0 + max(0.0, x - pr.X(vjl))
        hi = hi0 if vjr is None else hi0 - max(0.0, x - pr.X(vjr))
        return (lo, hi) if lo < hi else ((lo + hi) / 2, (lo + hi) / 2)
    return Slope(f, pr.vmax, region)


def hip_slope(pr, end, vj):
    """Скат вальмы на +x от высоты vj. v отсчитывается от своего карниза."""
    xj = pr.X(vj)

    def f(u, v, k=0.0):
        x = pr.X(v + vj)
        a = pr.phi(x)
        return (end - (x - xj) + k * math.sin(a), pr.y(x) + k * math.cos(a), -u)

    def region(v):
        w = max(0.0, pr.S + pr.ov - pr.X(v + vj))
        return -w, w
    return Slope(f, pr.vmax - vj, region)


# ------------------------------------------------------------------ покрытия
TILE_SETS = {
    'tile': ['tile_a'] * 9 + ['tile_c', 'tile_c', 'tile_b'],
    'tile_dark': ['tile_b'] * 7 + ['tile_ridge', 'tile_ridge', 'tile_c'],
}
PLATES = {
    'slate': ['shingle_a', 'shingle_b', 'shingle_c'],
    'shingle': ['shingle_wood', 'shingle_wood', 'shingle_wood2'],
}
COVER_K = {'tile': 0.17, 'tile_dark': 0.17, 'slate': 0.13, 'shingle': 0.14, 'thatch': 0.4}
RIDGE_SW = {'tile': 'tile_ridge', 'tile_dark': 'tile_ridge', 'slate': 'iron', 'shingle': 'timber_a',
            'thatch': 'thatch_ridge'}


def cover_tiles(h, pl, names, row=0.44, w=0.31):
    rng = h.rng
    seg = 1 if h.lod else 3
    n = max(1, int(round(pl.vmax / row)))
    row = pl.vmax / n
    lo0, hi0 = pl.region(0)
    n0, n1 = math.floor(lo0 / w), math.ceil(hi0 / w)
    us = [(n0 * seg + t) * w / seg for t in range((n1 - n0) * seg + 1)]
    for r in range(n):
        cells = [rng.choice(names) for _ in range(n1 - n0)]
        v0, v1 = r * row, min((r + 1) * row + (0 if h.lod else 0.05), pl.vmax)

        def k_of(u, v, v0=v0, v1=v1):
            if h.lod:
                return DECK + 0.08
            wave = 0.07 * abs(math.sin(math.pi * u / w))
            return DECK + 0.01 + wave + 0.055 * (1 - (v - v0) / (v1 - v0))

        def uv_of(i, j, ci, cj):
            return uvr(cells[i // seg], ((i % seg) + ci) / seg, [0.05, 0.95][j + cj])
        roofs.strip(h, pl, us, [v0, v1], k_of, uv_of, front=0.05 if not h.lod else (0.08 if r == 0 else None))


def cover_plates(h, pl, names, row=0.3, wmin=0.26, wmax=0.44, thick=0.035):
    rng = h.rng
    n = max(1, int(round(pl.vmax / row)))
    row = pl.vmax / n
    lo0, hi0 = pl.region(0)
    for r in range(n):
        v0, v1 = r * row, min(r * row + row * (1.0 if h.lod else 1.35), pl.vmax)
        u = lo0 - (rng.uniform(0.1, wmin) if r % 2 else 0)
        while u < hi0 - 0.02:
            w = rng.uniform(wmin, wmax)
            if hi0 - (u + w) < 0.12:
                w = hi0 - u
            a, b = (u, u + w) if h.lod else (u + 0.007, u + w - 0.007)
            u += w
            jig = rng.uniform(0, 0.035)
            name = rng.choice(names)
            vlo = v0 - (0 if h.lod else jig) if r else 0.0
            lo, hi = pl.region(max(vlo, 0))
            if b < lo + 0.01 or a > hi - 0.01:
                continue

            def k_of(uu, vv, vlo=vlo, v1=v1):
                if h.lod:
                    return DECK + 0.065
                return DECK + 0.01 + thick + 0.035 * (1 - (vv - vlo) / (v1 - vlo))
            roofs.strip(h, pl, [a, b], [vlo, v1], k_of, lambda i, j, ci, cj, nm=name: uvr(nm, ci, cj),
                        front=thick if not h.lod else (0.065 if r == 0 else None))


def cover_thatch(h, pl, open_l=True, open_r=True):
    """Солома: 2–4 толстых слоя, край скруглён к карнизу и к щипцу."""
    rng = h.rng
    n = max(2, int(round(pl.vmax / 1.15)))
    lay = pl.vmax / n
    T = 0.3
    ph = [rng.uniform(0, 6) for _ in range(6)]

    def wob(u, r):
        return 0.05 * math.sin(u * 2.1 + ph[r % 6]) + 0.025 * math.sin(u * 5.3 + ph[(r + 2) % 6])
    lo0, hi0 = pl.region(0)
    step = 0.6 if h.lod else 0.24
    m = max(4, int((hi0 - lo0) / step))
    edge = [0, 0.05, 0.16] if not h.lod else [0, 0.12]
    base = [lo0 + e for e in edge] + [lo0 + 0.3 + (hi0 - lo0 - 0.6) * i / m for i in range(m + 1)] + \
           [hi0 - e for e in edge[::-1]]
    verts, faces, fuv = [], [], []
    for r in range(n):
        name = ['thatch_a', 'hay', 'thatch_b'][r % 3]
        v0 = r * lay
        top = min(pl.vmax, v0 + lay * 1.15)
        rows = [(0.0, -0.17), (0.03, -0.06), (0.12, 0.0), (0.5 * lay, 0.02), (top - v0, 0.0)] if not h.lod else \
            [(0.0, -0.17), (0.08, 0.0), (top - v0, 0.0)]
        idx0 = len(verts)
        for j, (dv, dk) in enumerate(rows):
            for i, u in enumerate(base):
                v = v0 + dv + (wob(u, r) if j < len(rows) - 1 and r else 0)
                v = min(max(v, 0.0), pl.vmax)
                lo, hi = pl.region(v)
                f = (u - lo0) / (hi0 - lo0)
                uu = lo + (hi - lo) * f
                d = min(u - lo0 if open_l else 9, hi0 - u if open_r else 9)
                roll = -0.2 * max(0.0, 1 - d / 0.17) ** 2
                k = DECK + T * (0.72 + 0.28 * (1 - dv / max(top - v0, 1e-3))) + (dk if r or j else -T - 0.02) + roll
                verts.append(pl.f(uu, v, k))
        N = len(base)
        for j in range(len(rows) - 1):
            for i in range(N - 1):
                a = idx0 + j * N + i
                faces.append([a, a + 1, a + N + 1, a + N])
                q0, q1 = (i % 4) / 4, (i % 4 + 1) / 4
                p0, p1 = j / (len(rows) - 1), (j + 1) / (len(rows) - 1)
                fuv.append([uvr(name, q0, p0), uvr(name, q1, p0), uvr(name, q1, p1), uvr(name, q0, p1)])
        # торец слоя у щипца — чтобы сбоку не было щели
        for side, on in ((0, open_l), (N - 1, open_r)):
            if not on:
                continue
            i0 = len(verts)
            for (dv, _dk) in (rows[0], rows[-1]):
                v = min(v0 + dv, pl.vmax)
                lo, hi = pl.region(v)
                verts.append(pl.f(lo if side == 0 else hi, v, -0.02))
            a, b = idx0 + side, idx0 + (len(rows) - 1) * N + side
            q = [i0, a, b, i0 + 1]
            faces.append(q[::-1] if side == 0 else q)
            uv = [uvr(name, 0, 0), uvr(name, 1, 0), uvr(name, 1, 1), uvr(name, 0, 1)]
            fuv.append(uv[::-1] if side == 0 else uv)
    h.add_mesh(verts, faces, fuv)


def cover(h, pl, mat, open_l=True, open_r=True):
    if mat != 'thatch' and h.lod == 0:  # тёмная подложка: в щелях между пластинами не видно неба
        vs = [pl.vmax * i / 5 for i in range(6)]
        for a, b in zip(vs, vs[1:]):
            (l0, h0), (l1, h1) = pl.region(a), pl.region(b)
            sw = {'slate': 'iron', 'shingle': 'timber_a'}.get(mat, 'tile_ridge')
            h.poly([pl.f(l0, a, DECK), pl.f(h0, a, DECK), pl.f(h1, b, DECK), pl.f(l1, b, DECK)], sw)
    if mat in TILE_SETS:
        cover_tiles(h, pl, TILE_SETS[mat])
    elif mat in PLATES:
        cover_plates(h, pl, PLATES[mat])
    else:
        cover_thatch(h, pl, open_l, open_r)


# ------------------------------------------------------------------ дерево под кровлей
def soffit(h, pl, n=4, sw='plank_in'):
    vs = [pl.vmax * i / n for i in range(n + 1)]
    for a, b in zip(vs, vs[1:]):
        (l0, h0), (l1, h1) = pl.region(a), pl.region(b)
        q = [pl.f(h0, a), pl.f(l0, a), pl.f(l1, b), pl.f(h1, b)]
        h.add_mesh(q, [[0, 1, 2, 3]], [[uvr(sw, 1, 0), uvr(sw, 0, 0), uvr(sw, 0, 1), uvr(sw, 1, 1)]])


def eave(h, pl, ov, mat):
    lo, hi = pl.region(0)
    P = [pl.f(u, v, k) for k in (-0.13, DECK + 0.01) for v in (-0.05, 0.0) for u in (lo, hi)]
    if mat != 'thatch':
        h.hexa(P, 'timber_b', 0.012, 1, grain='a')
    n = max(2, int((hi - lo) / 0.62))
    for i in range(n):  # концы стропил
        u = lo + (hi - lo) * (i + 0.5) / n
        P = [pl.f(u + s * 0.05, v, k) for k in (-0.13, 0.0) for v in (0.0, ov * 1.25) for s in (-1, 1)]
        h.hexa(P, 'timber_a', 0.012, 1, grain='b')


def barge(h, pl, end_hi, vtop, kt, sw='timber_b', w=0.07, down=0.17):
    """Ветровая доска по краю щипца, повторяет изгиб ската."""
    n = 2 if h.lod else 5
    vs = [-0.04 + (vtop + 0.04) * i / n for i in range(n + 1)]
    for a, b in zip(vs, vs[1:]):
        lo, hi = pl.region(max(a, 0))
        u0, u1 = (hi - w, hi + 0.015) if end_hi else (lo - 0.015, lo + w)
        P = [pl.f(u, v, k) for k in (-down, kt) for v in (a, b) for u in (u0, u1)]
        h.hexa(P, sw, 0.014, 1, grain='b')


def apex(h, pr, x, kt, mat):
    """Навершие щипца: закрывает стык ветровых досок, снизу — подвеска."""
    y = pr.rise + kt * 0.9
    w = 0.16
    P = [(xx, yy, zz) for xx in (x - 0.09, x + 0.035) for (yy, ww) in ((y - 0.5, 0.05), (y + 0.02, w)) for zz in (-ww, ww)]
    h.hexa(P, 'timber_a', 0.015, 1, grain='b')
    if mat != 'thatch':
        h.lathe(x - 0.03, y - 0.68, 0, [(0.0, 0), (0.07, 0.07), (0.05, 0.14), (0.05, 0.2)], 'timber_a', 8, cap=False)


def ridge(h, pts, ups, mat, half=0.6):
    """Конёк или ребро вальмы по точкам pts."""
    sw = RIDGE_SW[mat]
    if mat == 'thatch':
        prof = [(-0.36, -0.2), (-0.32, -0.04), (-0.18, 0.08), (0, 0.12), (0.18, 0.08), (0.32, -0.04), (0.36, -0.2)]
        sweep(h, pts, ups, prof, sw)
        L = sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))
        n = max(1, int(L / 0.8))
        for i in range(n):  # перевязка прутьями
            a = add(pts[0], tuple((pts[-1][j] - pts[0][j]) * (i + 0.5) / n for j in range(3)))
            d = norm(tuple(pts[-1][j] - pts[0][j] for j in range(3)))
            sweep(h, [a, add(a, d, 0.07)], [ups[0], ups[0]], [(s * 1.05, t + 0.015) for (s, t) in prof], 'timber_b', False)
        return
    if mat in TILE_SETS:
        prof = [(-0.17, -0.09), (-0.13, 0.02), (0, 0.085), (0.13, 0.02), (0.17, -0.09)]
        if h.lod:
            sweep(h, pts, ups, prof, sw)
            return
        for a, b, ua in zip(pts, pts[1:], ups):
            L = math.dist(a, b)
            n = max(1, int(round(L / 0.45)))
            for i in range(n):
                p = add(a, tuple((b[j] - a[j]) * i / n for j in range(3)))
                q = add(a, tuple((b[j] - a[j]) * min(1.0, (i + 1) / n + 0.03) for j in range(3)))
                k = 1.0 + 0.1 * (i % 2)
                sweep(h, [p, q], [ua, ua], [(s * k, t * k + 0.02) for (s, t) in prof], sw)
        return
    c, s = math.cos(half), math.sin(half)
    prof = [(-0.2 * c, -0.2 * s), (-0.2 * c, -0.2 * s + 0.045), (0, 0.055), (0.2 * c, -0.2 * s + 0.045), (0.2 * c, -0.2 * s)]
    sweep(h, pts, ups, prof, sw)


# ------------------------------------------------------------------ крыша целиком
def roof(h, S, L0, L1, rise, mat, ends=('gable', 'gable'), ov=0.35, ove=0.35, flare=0.45, Lx=1.5, jy=None,
         back=True, barges=True, pr=None, cap=True):
    """Конёк вдоль x от L0 до L1. ends — концы (−x, +x): 'gable', 'hip', 'half' (полувальма с высоты jy) или
    'wall' (упирается в стену или другую крышу). back=False — без заднего ската. Возвращает профиль."""
    pr = pr or Prof(S, rise, ov, flare, Lx)
    vj = {'gable': None, 'wall': None, 'hip': 0.0, 'half': pr.v_at_y(jy) if jy is not None else None}
    e0 = L0 - (0 if ends[0] == 'wall' else (ov if ends[0] == 'hip' else ove))
    e1 = L1 + (0 if ends[1] == 'wall' else (ov if ends[1] == 'hip' else ove))
    kt = COVER_K[mat]
    slopes = [(0, e0, e1, ends[0], ends[1])]
    if back:
        slopes.append((180, -e1, -e0, ends[1], ends[0]))
    if h.lod == 2:
        far_roof(h, pr, e0, e1, vj[ends[0]], vj[ends[1]], back, kt * 0.8)
        return pr
    for rot, a, b, ka, kb in slopes:
        with h.at(rot=rot):
            pl = main_slope(pr, a, b, vj[ka], vj[kb])
            soffit(h, pl)
            cover(h, pl, mat, ka not in ('wall', 'hip'), kb not in ('wall', 'hip'))
            eave(h, pl, ov, mat)
            if barges:
                for kind, hi in ((ka, False), (kb, True)):
                    if kind in ('gable', 'half'):
                        barge(h, pl, hi, pr.vmax if kind == 'gable' else vj['half'],
                              0.27 if mat == 'thatch' else kt - 0.02)
    for kind, rot, e in ((ends[1], 0, e1), (ends[0], 180, -e0)):
        if kind not in ('hip', 'half'):
            continue
        with h.at(rot=rot):
            v0 = vj[kind]
            pl = hip_slope(pr, e, v0)
            soffit(h, pl, 2)
            cover(h, pl, mat, False, False)
            eave(h, pl, ov * 0.8, mat)
            for s in ((1, -1) if back else ((1,) if rot == 0 else (-1,))):
                n = 2 if h.lod else 4
                pts, ups = [], []
                for i in range(n + 1):
                    v = v0 + (pr.vmax - v0) * i / n
                    x = pr.X(v)
                    a = pr.phi(x)
                    k = kt - 0.03
                    pts.append((e - (x - pr.X(v0)) + k * math.sin(a), pr.y(x) + k * math.cos(a),
                                s * (pr.S + pr.ov - x + k * math.sin(a))))
                    ups.append(norm((math.sin(a), 2 * math.cos(a), s * math.sin(a))))
                ridge(h, pts, ups, mat, 0.45)
    for kind, rot, e in ((ends[1], 0, e1), (ends[0], 180, -e0)):
        if kind == 'gable' and barges:
            with h.at(rot=rot):
                apex(h, pr, e, kt, mat)
    # конёк
    w = pr.S + pr.ov
    r0 = e0 + (w - pr.X(vj[ends[0]]) if vj[ends[0]] is not None else 0)
    r1 = e1 - (w - pr.X(vj[ends[1]]) if vj[ends[1]] is not None else 0)
    if cap and r1 - r0 > 0.05:
        a = pr.phi(w)
        y = pr.rise + (kt - 0.05) / math.cos(a) * (0.75 if mat != 'thatch' else 0.62)
        ridge(h, [(r0 - 0.02, y, 0), (r1 + 0.02, y, 0)], [(0, 1, 0)] * 2, mat, a)
    return pr


def far_roof(h, pr, e0, e1, vl, vr, back, k):
    """Дальний уровень: каждый скат — 2 четырёхугольника (излом у «юбки»), подшивка и торцы свеса."""
    vb = pr.v_at_y(pr.y(min(pr.Lx, (pr.S + pr.ov) * 0.45)))
    vs = sorted({0.0, vb, pr.vmax} | {v for v in (vl, vr) if v})
    with h.solid():
        for rot, a, b, ja, jb in ((0, e0, e1, vl, vr), (180, -e1, -e0, vr, vl))[:2 if back else 1]:
            with h.at(rot=rot):
                pl = main_slope(pr, a, b, ja, jb)
                for v0, v1 in zip(vs, vs[1:]):
                    (l0, h0), (l1, h1) = pl.region(v0), pl.region(v1)
                    q = [pl.f(l0, v0, k), pl.f(h0, v0, k), pl.f(h1, v1, k), pl.f(l1, v1, k)]
                    h.poly(q if math.dist(q[2], q[3]) > 1e-3 else q[:3], 'tile_a')
                (l0, h0) = pl.region(0)
                h.poly([pl.f(h0, 0, 0), pl.f(l0, 0, 0), (l0, pl.f(0, 0, 0)[1], 0), (h0, pl.f(0, 0, 0)[1], 0)], 'plank_in',
                       n=(0, -1, 0))
                h.poly([pl.f(l0, 0, 0), pl.f(h0, 0, 0), pl.f(h0, 0, k), pl.f(l0, 0, k)], 'timber_b')
        for j, rot, e in ((vr, 0, e1), (vl, 180, -e0)):
            with h.at(rot=rot):
                if j is None or j > 0:  # торец щипцового свеса
                    top = pr.vmax if j is None else j
                    pl = main_slope(pr, 0, e, None, None)
                    side = [pl.f(e, v, k) for v in vs if v <= top + 1e-6]
                    ring = side + [(p[0], p[1], -p[2]) for p in side[::-1] if p[2] > 1e-3]
                    h.poly(ring, 'timber_b', n=(1, 0, 0))
                if j is not None:
                    pl = hip_slope(pr, e, j)
                    hv = sorted({0.0, pl.vmax} | {v - j for v in vs if j < v < pr.vmax})
                    for v0, v1 in zip(hv, hv[1:]):
                        (l0, h0), (l1, h1) = pl.region(v0), pl.region(v1)
                        q = [pl.f(l0, v0, k), pl.f(h0, v0, k), pl.f(h1, v1, k), pl.f(l1, v1, k)]
                        h.poly(q if math.dist(q[2], q[3]) > 0.02 else q[:3], 'tile_a')


def cone(h, x, y, z, R, rise, mat, flare=0.4, n=16, ov=0.25):
    """Шатёр круглой башни. y — верх стен башни, R — её радиус."""
    pr = Prof(R, rise, ov, flare, R * 0.8)
    if h.lod == 2:
        n = 8
        rings = [0.0, pr.v_at_y(pr.y(R * 0.5)), pr.vmax]
        with h.solid():
            for v0, v1 in zip(rings, rings[1:]):
                for i in range(n):
                    q = []
                    for v, a in ((v0, i), (v0, i + 1), (v1, i + 1), (v1, i)):
                        r = pr.S + pr.ov - pr.X(v) + 0.08
                        t = 2 * math.pi * a / n
                        q.append((x + r * math.sin(t), y + pr.y(pr.X(v)) + 0.1, z + r * math.cos(t)))
                    h.poly(q, 'tile_a')
            h.poly([(x + (R + ov) * math.sin(2 * math.pi * i / n), y + pr.y(0), z + (R + ov) * math.cos(2 * math.pi * i / n))
                    for i in range(n)], 'plank_in', n=(0, -1, 0))
        return pr
    rng = h.rng
    names = PLATES.get(mat) or TILE_SETS[mat]
    rows = max(3, int(round(pr.vmax / 0.3)))
    for r in range(rows):
        v0, v1 = pr.vmax * r / rows, min(pr.vmax, pr.vmax * (r + 1.3) / rows)
        r0, r1 = (max(0.02, pr.S + pr.ov - pr.X(v)) for v in (v0, v1))
        m = max(7, int(round(2 * math.pi * r0 / 0.36)))
        off = rng.random()
        for i in range(m):
            nm = rng.choice(names)
            t0, t1 = (2 * math.pi * (i + off + d) / m for d in (0.015, 0.985))
            a = pr.phi(pr.X(v0))

            def p(rr, v, t, k):
                yy = y + pr.y(pr.X(v)) + k * math.cos(a)
                q = rr + k * math.sin(a)
                return (x + q * math.sin(t), yy, z + q * math.cos(t))
            A, B = p(r0, v0, t0, 0.1), p(r0, v0, t1, 0.1)
            C, D = p(r1, v1, t1, 0.05), p(r1, v1, t0, 0.05)
            E, F = p(r0, v0, t0, 0.055), p(r0, v0, t1, 0.055)
            h.add_mesh([A, B, C, D, E, F], [[0, 1, 2, 3], [4, 5, 1, 0]],
                       [[uvr(nm, 0, 0), uvr(nm, 1, 0), uvr(nm, 1, 1), uvr(nm, 0, 1)],
                        [uvr(nm, 0, 0), uvr(nm, 1, 0), uvr(nm, 1, 0.1), uvr(nm, 0, 0.1)]], smooth=False)
    m = 20
    ring = [(x + (R + ov) * math.sin(2 * math.pi * i / m), y + pr.y(0) + 0.02, z + (R + ov) * math.cos(2 * math.pi * i / m))
            for i in range(m)]
    h.poly(ring, 'plank_in', n=(0, -1, 0))
    h.lathe(x, y + pr.y(0) - 0.05, z, [(R + ov - 0.05, 0), (R + ov + 0.02, 0.04), (R + ov + 0.02, 0.12), (R + ov - 0.06, 0.16)],
            'timber_b', 24, cap=False)
    h.lathe(x, y + pr.rise - 0.15, z, [(0.16, 0), (0.1, 0.18), (0.05, 0.3), (0.1, 0.4), (0.1, 0.5), (0.035, 0.6), (0.0, 1.0)],
            'iron', 10, cap=False)
    return pr
