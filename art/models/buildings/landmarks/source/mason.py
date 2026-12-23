"""Инструменты каменщика для больших построек: тёсаная кладка, арки, витражи, шпили, зубцы.

Опирается на набор зданий (../../source: geo, walls, roofs, details) — те же бруски, черепица, двери и клетки
атласа, поэтому ориентиры стоят в одном городе с домами. Нового здесь:

- Mason — деталь со стеком переносов (with pc.at(x, y, z, yaw)): стену рисуем «лицом к себе» (u — вправо,
  v — вверх, k — наружу) и ставим на любую сторону дома. warp гнёт лист в башню (cyl) или даёт откос (batter).
- Уровни подробности строит сам генератор (pc.lod), а не упрощение готовой сетки: 0 — каждый камень с фаской,
  1 — те же камни плоскими гранями, 2 — только массы (стены, скаты, зубцы) под запечённую текстуру.
"""
import math
import os
import sys
from contextlib import contextmanager

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.normpath(os.path.join(HERE, '..', '..', 'source'))
for p in (KIT, HERE):
    if p not in sys.path:
        sys.path.insert(0, p)

import latlas  # noqa: E402,F401  (дополняет клетки атласа)
import atlas  # noqa: E402
import bpy  # noqa: E402  (раньше bmesh: модуль приходит вместе с ним)
import bmesh  # noqa: E402
import geo  # noqa: E402
import numpy as np  # noqa: E402
import roofs  # noqa: E402
import walls  # noqa: E402

PI = math.pi


def cyl(R):
    """Лист → цилиндр радиуса R (u — длина дуги, u = 0 смотрит на +z)."""
    return lambda p: ((R + p[2]) * math.sin(p[0] / R), p[1], (R + p[2]) * math.cos(p[0] / R))


def batter(h, d):
    """Откос: у низа (y = 0) стена выступает на d, к высоте h сходит на нет."""
    return lambda p: (p[0], p[1], p[2] + d * max(0.0, 1 - p[1] / h))


def chain(*fs):
    def g(p):
        for f in fs:
            p = f(p)
        return p
    return g


class Mason(geo.Piece):
    def __init__(self, name, seed=1, lod=0):
        self.name = name
        self.lod = lod
        self.rng = __import__('random').Random(seed)
        self.meta = {}
        self.V, self.F, self.UV, self.SM = [], [], [], []
        self.stack = []

    # ---------- переносы ----------
    @contextmanager
    def at(self, x=0.0, y=0.0, z=0.0, yaw=0.0, warp=None):
        a = math.radians(yaw)
        c, s = math.cos(a), math.sin(a)

        def f(p):
            if warp:
                p = warp(p)
            return (x + p[0] * c + p[2] * s, y + p[1], z - p[0] * s + p[2] * c)
        self.stack.append(f)
        try:
            yield self
        finally:
            self.stack.pop()

    def T(self, p):
        for f in reversed(self.stack):
            p = f(p)
        return p

    # ---------- примитивы ----------
    def add_mesh(self, verts, faces, face_uvs, smooth=True):
        base = len(self.V)
        self.V += [tuple(geo.to_bl(self.T(p))) for p in verts]
        for f, uv in zip(faces, face_uvs):
            keep, last = [], None
            for i, t in zip(f, uv):
                if last is not None and self._same(self.V[base + i], self.V[base + last]):
                    continue
                keep.append((i, t))
                last = i
            if len(keep) > 2 and self._same(self.V[base + keep[0][0]], self.V[base + keep[-1][0]]):
                keep.pop()
            if len(keep) < 3:
                continue
            self.F.append([base + i for i, _ in keep])
            self.UV.append([t for _, t in keep])

    @staticmethod
    def _same(a, b):
        return abs(a[0] - b[0]) < 1e-5 and abs(a[1] - b[1]) < 1e-5 and abs(a[2] - b[2]) < 1e-5

    def hexa(self, P, sw, bevel=0.02, seg=1, grain=None, sharp_cut=None, drop=()):
        """Как у набора, но с переносом, без фасок на дальних уровнях и без граней, которых не видно (drop: 'c-'…)."""
        if self.lod >= 2:
            d = max(math.dist(P[0], P[1]), math.dist(P[0], P[2]), math.dist(P[0], P[4]))
            if d < 0.7:
                return
        bm = bmesh.new()
        vs = [bm.verts.new(geo.to_bl(self.T(p))) for p in P]
        quads = {'a-': (0, 2, 6, 4), 'a+': (1, 5, 7, 3), 'b-': (0, 4, 5, 1), 'b+': (2, 3, 7, 6), 'c-': (0, 1, 3, 2), 'c+': (4, 6, 7, 5)}
        for q in quads.values():
            try:
                bm.faces.new([vs[i] for i in q])
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel > 0 and self.lod == 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=bevel, offset_type='OFFSET',
                            segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        bm.normal_update()
        o = geo.to_bl(self.T(P[0]))
        A = [geo.to_bl(self.T(P[i])) - o for i in (1, 2, 4)]
        L = dict(zip('abc', [v.length for v in A]))
        Ax = dict(zip('abc', [v.normalized() for v in A]))
        base = len(self.V)
        bm.verts.index_update()
        self.V += [tuple(v.co) for v in bm.verts]
        for f in bm.faces:
            if any(f.normal.dot(Ax[s[0]]) * (1 if s[1] == '+' else -1) > 0.5 for s in drop):
                continue
            self.F.append([base + v.index for v in f.verts])
            self.UV.append(self._hexa_uv(f, o, Ax, L, sw, grain))
        bm.free()

    def box(self, x0, x1, y0, y1, z0, z1, sw, bevel=0.02, seg=1, grain=None, top=None, drop=()):
        P = []
        for k in (0, 1):
            for j in (0, 1):
                for i in (0, 1):
                    x, y, z = (x0, x1)[i], (y0, y1)[j], (z0, z1)[k]
                    if j == 1 and top is not None:
                        y = max(min(y, top(x, z)), y0 + 0.01)
                    P.append((x, y, z))
        self.hexa(P, sw, bevel, seg, grain, drop=drop)

    def prism(self, pts, k0, k1, sw, b=0.03, side=None, uvbox=None, back=False, only_front=False, turn=False):
        """Плита по контуру pts [(u, v)] от k0 до k1 с фаской b по лицу. Лицо — к +k."""
        pts = clean(pts)
        if len(pts) < 3:
            return
        n = len(pts)
        us, vs = [p[0] for p in pts], [p[1] for p in pts]
        x0, x1, y0, y1 = uvbox or (min(us), max(us), min(vs), max(vs))

        def uv(p, s):
            if turn:  # волокна (ось u клетки) — вверх по доске
                return geo.uvr(s, (p[1] - y0) / max(y1 - y0, 1e-6), (p[0] - x0) / max(x1 - x0, 1e-6))
            return geo.uvr(s, (p[0] - x0) / max(x1 - x0, 1e-6), (p[1] - y0) / max(y1 - y0, 1e-6))
        side = side or sw
        if self.lod >= 1:
            b = 0.0
            if self.lod >= 2 or abs(k1 - k0) < 0.21:
                only_front = True
        inner = inset(pts, b) if b > 0 else pts
        V, F, U = [], [], []
        V += [(p[0], p[1], k1) for p in inner]
        F.append(list(range(n)))
        U.append([uv(p, sw) for p in inner])
        if not only_front:
            ring = 0
            if b > 0:
                V += [(p[0], p[1], k1 - b) for p in pts]
                for i in range(n):
                    j = (i + 1) % n
                    F.append([n + i, n + j, j, i])
                    U.append([uv(pts[i], sw), uv(pts[j], sw), uv(inner[j], sw), uv(inner[i], sw)])
                ring = n
            base = len(V)
            V += [(p[0], p[1], k0) for p in pts]
            for i in range(n):
                j = (i + 1) % n
                F.append([base + i, base + j, ring + j, ring + i])
                U.append([geo.uvr(side, 0.1, 0.1), geo.uvr(side, 0.9, 0.1), geo.uvr(side, 0.9, 0.5), geo.uvr(side, 0.1, 0.5)])
            if back:
                F.append(list(range(base, base + n))[::-1])
                U.append([uv(p, sw) for p in pts][::-1])
        self.add_mesh(V, F, U)

    def panel(self, u0, u1, v0, v1, k, sw, nu=1, nv=1, tile=None):
        """Плоский лист (или гнутый через warp) nu × nv клеток; tile — повторять картинку на каждой клетке."""
        V, F, U = [], [], []
        for j in range(nv + 1):
            for i in range(nu + 1):
                V.append((u0 + (u1 - u0) * i / nu, v0 + (v1 - v0) * j / nv, k))
        for j in range(nv):
            for i in range(nu):
                a = j * (nu + 1) + i
                F.append([a, a + 1, a + nu + 2, a + nu + 1])
                if tile:
                    q = (0, 0, 1, 1)
                else:
                    q = (i / nu, j / nv, (i + 1) / nu, (j + 1) / nv)
                U.append([geo.uvr(sw, q[0], q[1]), geo.uvr(sw, q[2], q[1]), geo.uvr(sw, q[2], q[3]), geo.uvr(sw, q[0], q[3])])
        self.add_mesh(V, F, U)

    # ---------- итог ----------
    def tris(self):
        return sum(len(f) - 2 for f in self.F)

    def normals(self):
        """Нормаль вершины — почти целиком от самой большой её грани (вес — площадь в квадрате). Лицо камня остаётся
        плоским, а закругляется только фаска: под ступенькой света cel-шейдера камень не делится по диагонали."""
        P = np.array(self.V, np.float64)
        N = np.zeros_like(P)
        for f in self.F:
            q = P[f]
            r = np.roll(q, -1, 0)
            n = np.cross(q - q[0], r - q[0]).sum(0) / 2
            N[f] += n * np.linalg.norm(n)
        l = np.linalg.norm(N, axis=1, keepdims=True)
        N = np.where(l > 1e-12, N / np.maximum(l, 1e-12), [0, 0, 1])
        return N.tolist()

    def to_object(self, mat, collection=None):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.V, [], self.F)
        lay = me.uv_layers.new(name='UVMap')
        i = 0
        flat = []
        for poly in self.UV:
            for (u, v) in poly:
                flat += (u, v)
                i += 1
        assert len(flat) == len(lay.data) * 2, 'сетка потеряла грани'
        lay.data.foreach_set('uv', flat)
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.materials.append(mat)
        me.normals_split_custom_set_from_vertices(self.normals())
        ob = bpy.data.objects.new(self.name, me)
        (collection or bpy.context.scene.collection).objects.link(ob)
        return ob


# ------------------------------------------------------------------ контуры
def clean(pts, eps=1e-4):
    out = []
    for p in pts:
        if not out or math.dist(p, out[-1]) > eps:
            out.append(p)
    if len(out) > 1 and math.dist(out[0], out[-1]) <= eps:
        out.pop()
    area = sum(out[i][0] * out[(i + 1) % len(out)][1] - out[(i + 1) % len(out)][0] * out[i][1] for i in range(len(out))) if len(out) > 2 else 0
    if abs(area) < 1e-5:
        return []
    return out if area > 0 else out[::-1]


def inset(pts, b):
    """Контур, сдвинутый внутрь на b (фаска камня). Слишком мелкий — фаска меньше."""
    n = len(pts)
    w = min(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts))
    b = min(b, w * 0.22)
    out = []
    for i in range(n):
        p, a, c = pts[i], pts[i - 1], pts[(i + 1) % n]
        e0, e1 = (p[0] - a[0], p[1] - a[1]), (c[0] - p[0], c[1] - p[1])
        l0, l1 = math.hypot(*e0) or 1, math.hypot(*e1) or 1
        n0, n1 = (-e0[1] / l0, e0[0] / l0), (-e1[1] / l1, e1[0] / l1)
        d = 1 + n0[0] * n1[0] + n0[1] * n1[1]
        k = b / max(d, 0.35)
        out.append((p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k))
    return out


# ------------------------------------------------------------------ проёмы
class Open:
    """Проём: середина u, ширина w, низ y0, пята арки ys, подъём rise (0 — прямой, w/2 — полукруг, больше — стрельчатый).
    s — ширина каменного обрамления, depth — глубина ниши."""

    def __init__(self, u, w, y0, ys, rise=0.0, s=0.24, depth=0.35, fill=None, n=6, sill=True, proud=0.07, stones=None):
        self.u, self.w, self.y0, self.ys, self.rise, self.s = u, w, y0, ys, rise, s
        self.depth, self.fill, self.n, self.sill, self.proud, self.stones = depth, fill, n, sill, proud, stones
        a, h = w / 2, rise
        self.a = a
        if h <= 0:
            self.cx = self.cy = self.r = 0
        elif h >= a - 1e-6:  # полукруг и стрельчатая: две дуги с центрами на линии пят
            self.r = (a * a + h * h) / (2 * a)
            self.cx, self.cy = a - self.r, ys
        else:  # лучковая: одна дуга
            self.r = (a * a + h * h) / (2 * h)
            self.cx, self.cy = 0.0, ys + h - self.r

    def top(self, s=0.0):
        if self.rise <= 0:
            return self.ys + s
        return self.cy + math.sqrt(max((self.r + s) ** 2 - self.cx ** 2, 0))

    def bottom(self, s=0.0):
        return self.y0

    def half(self, v, s=0.0):
        """Полуширина на высоте v с обрамлением s; None — проёма на этой высоте нет."""
        if v < self.y0 - 1e-6 or v > self.top(s) + 1e-6:
            return None
        if v <= self.ys or self.rise <= 0:
            return self.a + s
        q = (self.r + s) ** 2 - (v - self.cy) ** 2
        return max(0.0, min(self.a + s, self.cx + math.sqrt(max(q, 0))))

    def arc(self, s=0.0, n=None):
        """Точки арки справа налево через вершину (без углов низа)."""
        n = n or self.n
        if self.rise <= 0:
            return [(self.u + self.a + s, self.ys + s), (self.u - self.a - s, self.ys + s)]
        R = self.r + s
        a0 = math.asin(max(-1, min(1, (self.ys - self.cy) / R)))
        a1 = math.acos(max(-1, min(1, -self.cx / R)))
        right = [(self.cx + R * math.cos(a0 + (a1 - a0) * i / n), self.cy + R * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
        return [(self.u + x, y) for x, y in right] + [(self.u - x, y) for x, y in right[-2::-1]]

    def outline(self, s=0.0, n=None):
        arc = self.arc(s, n)
        return [(self.u - self.a - s, self.y0), (self.u + self.a + s, self.y0)] + arc


def surround(pc, o, sws=('hewn_a', 'hewn_b'), key=True, k0=-0.12, jamb_h=0.72):
    """Обрамление проёма: камни откосов через один шире, клинья арки, замковый камень, подоконник."""
    g = 0.018
    s, pr = o.s, o.proud
    rng = pc.rng
    if pc.lod >= 2:
        return
    if True:
        nj = max(1, round((o.ys - o.y0) / jamb_h))
        for side in (-1, 1):
            for j in range(nj):
                a = o.y0 + (o.ys - o.y0) * j / nj + g / 2
                b = o.y0 + (o.ys - o.y0) * (j + 1) / nj - g / 2
                ext = s * (1.55 if j % 2 == 0 else 1.0)
                x0, x1 = o.u + side * o.a, o.u + side * (o.a + ext)
                pc.prism([(x0, a), (x1, a), (x1, b), (x0, b)], k0, pr, rng.choice(sws), 0.03)
        if o.rise > 0:
            m = o.stones or max(2, round(o.r * 1.1 / 0.52))
            inner = [(o.u + x, y) for x, y in arc_half(o, 0.0, m)]
            outer = [(o.u + x, y) for x, y in arc_half(o, s, m)]
            for side in (1, -1):
                for i in range(m):
                    q = [inner[i], outer[i], outer[i + 1], inner[i + 1]]
                    if side < 0:
                        q = [(2 * o.u - x, y) for x, y in q]
                    pc.prism(shrink(q, g / 2), k0, pr, rng.choice(sws), 0.03)
            if key:
                t = o.top()
                w = s * 0.42
                pc.prism([(o.u - w * .8, t - 0.05), (o.u + w * .8, t - 0.05), (o.u + w * 1.35, t + s * 1.35), (o.u - w * 1.35, t + s * 1.35)],
                         k0, pr + 0.05, 'hewn_a', 0.035)
        else:  # прямая перемычка
            pc.prism([(o.u - o.a - s, o.ys), (o.u + o.a + s, o.ys), (o.u + o.a + s, o.ys + s), (o.u - o.a - s, o.ys + s)], k0, pr, rng.choice(sws), 0.03)
    if o.sill:
        h = 0.18
        P = []
        for z in (-o.depth * 0.6, pr + 0.1):
            for y in (o.y0 - h, o.y0 + (0.0 if z > 0 else 0.05)):
                for x in (o.u - o.a - s * .8, o.u + o.a + s * .8):
                    P.append((x, y, z))
        pc.hexa(P, 'hewn_a', 0.03, drop=('c-',))


def arc_half(o, s, m):
    """Правая половина дуги: m + 1 точек от пяты до вершины, радиально (для клиньев). Координаты от середины проёма."""
    R = o.r + s
    a0 = math.asin(max(-1, min(1, (o.ys - o.cy) / o.r))) if o.rise < o.a - 1e-6 else 0.0
    a1 = math.acos(max(-1, min(1, -o.cx / o.r)))
    b1 = math.acos(max(-1, min(1, -o.cx / R)))
    out = []
    for i in range(m + 1):
        a = a0 + (a1 - a0) * i / m
        if i == m:
            a = b1
        out.append((o.cx + R * math.cos(a), o.cy + R * math.sin(a)))
    return out


def shrink(pts, d):
    pts = clean(pts)
    return inset(pts, d) if len(pts) >= 3 else pts


def reveal(pc, o, sw='hewn_c', k1=0.0):
    """Внутренние грани ниши и её дно (fill — клетка атласа или функция)."""
    if pc.lod >= 2:
        d, o.depth = o.depth, 0.0
        if o.fill is not None:
            (o.fill if callable(o.fill) else (lambda p, q: p.prism(q.outline(0, 3), -.01, 0, o.fill, 0)))(pc, o)
        o.depth = d
        return
    out = o.outline(0.0, o.n if pc.lod < 2 else 3)
    n = len(out)
    V = [(p[0], p[1], k1) for p in out] + [(p[0], p[1], -o.depth) for p in out]
    F, U = [], []
    for i in range(n):
        j = (i + 1) % n
        F.append([i, j, n + j, n + i][::-1])
        U.append([geo.uvr(sw, .1, .1), geo.uvr(sw, .9, .1), geo.uvr(sw, .9, .9), geo.uvr(sw, .1, .9)])
    pc.add_mesh(V, [f[::-1] for f in F], U)
    if o.fill is None:
        return
    with_fill = o.fill if callable(o.fill) else (lambda p, q: p.prism(q.outline(0.0, q.n if p.lod < 2 else 3), -q.depth - .01, -q.depth, o.fill, 0, only_front=True))
    with_fill(pc, o)


# ------------------------------------------------------------------ кладка
def rows_of(rng, y0, y1, breaks, lo, hi):
    """Высоты рядов: проходят через все breaks (подоконники, вершины арок), чтобы камни не резались щелями."""
    marks = sorted({y0, y1, *[b for b in breaks if y0 + 0.08 < b < y1 - 0.08]})
    ys = [y0]
    for a, b in zip(marks, marks[1:]):
        n = max(1, round((b - a) / rng.uniform(lo, hi)))
        ys += [a + (b - a) * (i + 1) / n for i in range(n)]
    return ys


def noise2(x, y, s=0):
    return (math.sin(x * 1.31 + s) + math.sin(y * 1.73 + s * 1.7) + math.sin((x + y) * .83 + s * .6) + math.sin((x - y * 1.4) * .57 + 2 + s)) / 4


STYLE = {
    # sw — клетки камней (повтор = вес), back — что за камнями, row — высота ряда, w — ширина камня,
    # keep — порог шума: где камней нет, стена гладкая (рисованные «пятна кладки», а не сплошная сетка)
    'temple': dict(sw=['hewn_a', 'hewn_a', 'hewn_a', 'hewn_b', 'plaster_a'], back='ashlar', row=(.55, .72), w=(.95, 1.7), keep=-.12, proud=(.012, .03)),
    'hewn': dict(sw=['hewn_b', 'hewn_b', 'hewn_c', 'hewn_a', 'hewn_c'], back='hewn_b', row=(.5, .66), w=(.8, 1.4), keep=-.2, proud=(.015, .04)),
    'castle': dict(sw=['hewn_c', 'hewn_c', 'hewn_d', 'hewn_b', 'stone_a', 'stone_b'], back='hewn_c', row=(.6, .8), w=(.95, 1.6), keep=-.15, proud=(.02, .05)),
    'rubble': dict(sw=['stone_a', 'stone_b', 'stone_b', 'stone_c', 'hewn_c'], back='mortar', row=(.42, .56), w=(.6, 1.1), keep=-9, proud=(.02, .06)),
    'plaster': dict(sw=['plaster_a'], back='plaster_a', row=(.8, 1.0), w=(2, 3), keep=9, proud=(0, 0)),
}


def num(v):
    return v if callable(v) else (lambda y, c=v: c)


FAR_ARC = (.45, .75, .92)


def masonry(pc, L, R, y0, y1, ops=(), style='hewn', seam=False, frames=True, key=True, wrap=None):
    """Стена от L до R (число или функция высоты), от y0 до y1, с проёмами ops. wrap — шаг деления листа (м) для
    гнутых стен (башни)."""
    st = STYLE[style] if isinstance(style, str) else style
    L, R = num(L), num(R)
    rng = pc.rng
    br = []
    for o in ops:
        if isinstance(o, Round):
            br += round_breaks(o, o.s if frames else 0)
            continue
        br += [o.y0, o.top(), o.ys]
        if pc.lod >= 2 and o.w > 4:  # большую арку и вдали видно насквозь — держим круглой
            br += [o.ys + o.rise * t for t in FAR_ARC]
        if frames:
            br.append(o.top(o.s))
    lo, hi = st['row']
    if pc.lod >= 2:
        lo, hi = 3.0, 6.0
    ys = rows_of(rng, y0, y1, br, lo, hi)
    e = 1e-4
    for r in range(len(ys) - 1):
        ya, yb = ys[r], ys[r + 1]
        for s, stones in ((0.0, False), (None, True)):
            if stones and (pc.lod >= 2 or st['keep'] > 5):
                continue
            iv = [((L(ya + e), L(yb - e)), (R(ya + e), R(yb - e)))]
            for o in ops:
                ss = 0.0 if not stones else (o.s if frames else 0.02)
                h0, h1 = o.half(ya + e, ss), o.half(yb - e, ss)
                if h0 is None and h1 is None:
                    continue
                h0 = 0.0 if h0 is None else h0
                h1 = 0.0 if h1 is None else h1
                cut = ((o.u - h0, o.u - h1), (o.u + h0, o.u + h1))
                new = []
                for (a, b) in iv:
                    if cut[1][0] <= a[0] + e and cut[1][1] <= a[1] + e or cut[0][0] >= b[0] - e and cut[0][1] >= b[1] - e:
                        new.append((a, b))
                        continue
                    left = (min(cut[0][0], b[0]), min(cut[0][1], b[1]))
                    right = (max(cut[1][0], a[0]), max(cut[1][1], a[1]))
                    if left[0] - a[0] > .01 or left[1] - a[1] > .01:
                        new.append((a, (max(left[0], a[0]), max(left[1], a[1]))))
                    if b[0] - right[0] > .01 or b[1] - right[1] > .01:
                        new.append(((min(right[0], b[0]), min(right[1], b[1])), b))
                iv = new
            for (a, b) in iv:
                if not stones:
                    w = max(b[0] - a[0], b[1] - a[1])
                    n = max(1, math.ceil(w / (wrap or (2.6 if pc.lod < 2 else 99))))
                    for i in range(n):
                        t0, t1 = i / n, (i + 1) / n
                        q = [(a[0] + (b[0] - a[0]) * t0, ya), (a[0] + (b[0] - a[0]) * t1, ya),
                             (a[1] + (b[1] - a[1]) * t1, yb), (a[1] + (b[1] - a[1]) * t0, yb)]
                        q = [(p[0], p[1], 0.0) for p in q]
                        bk = st['back']
                        pc.add_mesh(q, [[0, 1, 2, 3]], [[geo.uvr(bk, .02, .02), geo.uvr(bk, .98, .02), geo.uvr(bk, .98, .98), geo.uvr(bk, .02, .98)]])
                else:
                    course(pc, a, b, ya, yb, st, r)
    for o in ops:
        if frames:
            surround(pc, o, key=key)
        reveal(pc, o)


def course(pc, a, b, ya, yb, st, r):
    rng = pc.rng
    g = 0.022
    m = (ya + yb) / 2
    left, right = min(a), max(b)
    cuts = []
    x = left + rng.uniform(.3, 1.0) * st['w'][0]
    while x < right - st['w'][0] * .45:
        cuts.append(x)
        x += rng.uniform(*st['w'])
    edges = [None, *cuts, None]
    # точка мира — чтобы пятна кладки переходили с одной стены на другую
    for i in range(len(edges) - 1):
        p0 = a if edges[i] is None else (edges[i], edges[i])
        p1 = b if edges[i + 1] is None else (edges[i + 1], edges[i + 1])
        q = [(max(p0[0], a[0]), ya), (min(p1[0], b[0]), ya), (min(p1[1], b[1]), yb), (max(p0[1], a[1]), yb)]
        if q[1][0] - q[0][0] < .05 and q[2][0] - q[3][0] < .05:
            continue
        if q[1][0] < q[0][0]:
            q[0] = q[1] = ((q[0][0] + q[1][0]) / 2, ya)
        if q[2][0] < q[3][0]:
            q[2] = q[3] = ((q[2][0] + q[3][0]) / 2, yb)
        w = pc.T(((q[0][0] + q[1][0]) / 2, m, 0))
        if noise2(w[0] * .9 + w[2] * .8, w[1] * 1.1, 3) + rng.uniform(-.25, .25) < st['keep']:
            continue
        pc.prism(shrink(q, g / 2), -0.02, rng.uniform(*st['proud']), rng.choice(st['sw']), 0.03)


def quoins(pc, x, z, y0, y1, yaw, sw=('hewn_b', 'hewn_c', 'hewn_b'), big=.85, small=.5, h=.56, proud=.07):
    """Угловые камни через один длиннее. (x, z) — вершина угла, yaw — как у углов набора: 0 — юго-восток."""
    n = max(1, round((y1 - y0) / h))
    if pc.lod >= 2:
        return
    with pc.at(x, 0, z, yaw):
        for i in range(n):
            a, b = y0 + (y1 - y0) * i / n, y0 + (y1 - y0) * (i + 1) / n
            p, q = (big, small) if i % 2 else (small, big)
            pc.box(-p, proud, a + .011, b - .011, -q, proud, pc.rng.choice(sw), .035, drop=('a-', 'c-'))


# ------------------------------------------------------------------ профили и пояса
CORNICE = [(0, 0), (.1, .04), (.13, .16), (.26, .24), (.3, .4), (0, .46)]
STRING = [(0, 0), (.13, .05), (.15, .17), (0, .26)]
PLINTH = [(.22, -1.2), (.22, .5), (.05, .72), (0, .74)]


def ring_band(pc, pts, prof, sw, closed=True, step=1.4, y=0.0):
    """Пояс по контуру pts [(x, z)] (против часовой, если смотреть сверху с z на юг) с профилем [(наружу, вверх)] и усом на углах."""
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    if closed and area > 0:  # наружу — влево по ходу при z вниз; держим один обход
        pts = pts[::-1]
    if pc.lod >= 2:
        prof = [prof[0], max(prof, key=lambda p: (p[0], p[1])), prof[-1]]
        step = 99
    segs = n if closed else n - 1

    def nrm(i):
        a, b = pts[i % n], pts[(i + 1) % n]
        dx, dz = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dz) or 1
        return (-dz / l, dx / l)
    miter = []
    for i in range(n):
        if closed or 0 < i < n - 1:
            a, b = nrm(i - 1), nrm(i)
        elif i == 0:
            a = b = nrm(0)
        else:
            a = b = nrm(n - 2)
        d = max(.3, 1 + a[0] * b[0] + a[1] * b[1])
        miter.append(((a[0] + b[0]) / d, (a[1] + b[1]) / d))
    for i in range(segs):
        p, q = pts[i], pts[(i + 1) % n]
        mp, mq = miter[i], miter[(i + 1) % n]
        L = math.dist(p, q)
        k = max(1, round(L / step))
        V, F, U = [], [], []
        for t in range(k + 1):
            t /= k
            for (o, h) in prof:
                V.append((p[0] + (q[0] - p[0]) * t + (mp[0] + (mq[0] - mp[0]) * t) * o, y + h,
                          p[1] + (q[1] - p[1]) * t + (mp[1] + (mq[1] - mp[1]) * t) * o))
        m = len(prof)
        H = [0]
        for j in range(1, m):
            H.append(H[-1] + math.dist(prof[j], prof[j - 1]))
        for t in range(k):
            for j in range(m - 1):
                a = t * m + j
                F.append([a, a + m, a + m + 1, a + 1])
                U.append([geo.uvr(sw, .02, H[j] / H[-1]), geo.uvr(sw, .98, H[j] / H[-1]), geo.uvr(sw, .98, H[j + 1] / H[-1]), geo.uvr(sw, .02, H[j + 1] / H[-1])])
        pc.add_mesh(V, F, U)


def rect(x0, x1, z0, z1):
    """Прямоугольник для ring_band."""
    return [(x0, z1), (x1, z1), (x1, z0), (x0, z0)]


def polygon(cx, cz, R, sides, phase=None):
    """Правильный многоугольник; по умолчанию грань смотрит на +z. R — до середины грани."""
    ph = PI / sides if phase is None else phase
    Rc = R / math.cos(PI / sides)
    return [(cx + Rc * math.sin(ph + 2 * PI * i / sides), cz + Rc * math.cos(ph + 2 * PI * i / sides)) for i in range(sides)]


def lathe(pc, cx, cz, prof, sw, n=12, cap=True, y=0.0):
    """Точёная форма вокруг вертикали: prof [(радиус, высота)] снизу вверх."""
    if pc.lod == 1:
        n = max(6, n * 2 // 3)
    if pc.lod >= 2:
        n = max(5, n // 2)
        prof = [p for i, p in enumerate(prof) if i in (0, len(prof) - 1) or i % 2 == 0]
    V, F, U = [], [], []
    m = len(prof)
    for (r, h) in prof:
        for i in range(n):
            a = 2 * PI * i / n
            V.append((cx + r * math.sin(a), y + h, cz + r * math.cos(a)))
    H = [0]
    for j in range(1, m):
        H.append(H[-1] + math.dist(prof[j], prof[j - 1]))
    for j in range(m - 1):
        for i in range(n):
            k = (i + 1) % n
            F.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
            u0, u1 = (i % 4) / 4, (i % 4 + 1) / 4
            U.append([geo.uvr(sw, u0, H[j] / H[-1]), geo.uvr(sw, u1, H[j] / H[-1]), geo.uvr(sw, u1, H[j + 1] / H[-1]), geo.uvr(sw, u0, H[j + 1] / H[-1])])
    if cap and prof[-1][0] > .01:
        F.append([(m - 1) * n + i for i in range(n)])
        U.append([geo.uvr(sw, .5 + .4 * math.sin(2 * PI * i / n), .5 + .4 * math.cos(2 * PI * i / n)) for i in range(n)])
    pc.add_mesh(V, F, U)


def torus(pc, cx, cy, cz, R, r, sw, n=28, m=6, tilt=0.0, yaw=0.0, r2=None):
    """Кольцо (стоит в плоскости xy, потом наклон вокруг x и поворот вокруг y). r2 — толщина вдоль оси."""
    if pc.lod == 1:
        n, m = max(10, n // 2), 4
    if pc.lod >= 2:
        n, m = 10, 3
    r2 = r2 or r
    ct, st, cy_, sy_ = math.cos(math.radians(tilt)), math.sin(math.radians(tilt)), math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    V, F, U = [], [], []
    for i in range(n):
        a = 2 * PI * i / n
        for j in range(m):
            b = 2 * PI * (j + .5) / m
            d = R + r * math.cos(b)
            x, y, z = d * math.cos(a), d * math.sin(a), r2 * math.sin(b)
            y, z = y * ct - z * st, y * st + z * ct
            x, z = x * cy_ + z * sy_, -x * sy_ + z * cy_
            V.append((cx + x, cy + y, cz + z))
    for i in range(n):
        for j in range(m):
            a, b = i * m + j, ((i + 1) % n) * m + j
            c, d = ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m
            F.append([a, b, c, d])
            U.append([geo.uvr(sw, .2, .2), geo.uvr(sw, .8, .2), geo.uvr(sw, .8, .8), geo.uvr(sw, .2, .8)])
    pc.add_mesh(V, F, U)


# ------------------------------------------------------------------ крыши
def quad_plane(A, B, C, D):
    """Скат по четырём точкам: A → B — карниз слева направо (если смотреть снаружи), D → C — верх. C = D — треугольник."""
    e = roofs.norm(tuple(B[i] - A[i] for i in range(3)))
    m0 = A
    w = tuple(D[i] - A[i] for i in range(3))
    du = sum(w[i] * e[i] for i in range(3))
    d = tuple(w[i] - du * e[i] for i in range(3))
    vmax = math.sqrt(sum(c * c for c in d))
    d = tuple(c / vmax for c in d)
    n = roofs.cross(e, d)
    f = geo.frame(m0, e, d, n)
    ub = math.dist(A, B)
    uc = sum((C[i] - A[i]) * e[i] for i in range(3))

    def region(v):
        t = min(max(v / vmax, 0), 1)
        return du * t, ub + (uc - ub) * t
    pl = roofs.Plane(f, vmax, region, (1, 0, 0))
    return pl


SLATE = ['shingle_a', 'shingle_c']  # один тон, два мазка: крупная крыша не должна рябить
WOODS = ['shingle_wood', 'shingle_wood', 'shingle_wood2']


def cover(pc, pl, mat='slate', row=.4, w=(.38, .64), thick=.035, deck=True):
    """Покрытие ската: сланец/дранка пластинами или черепица набора; вдали — гладкий скат."""
    if pc.lod >= 2 or pl.vmax < .25:
        lo0, hi0 = pl.region(0)
        lo1, hi1 = pl.region(pl.vmax)
        k = roofs.DECK
        q = [pl.f(lo0, 0, k), pl.f(hi0, 0, k), pl.f(hi1, pl.vmax, k), pl.f(lo1, pl.vmax, k)]
        s = {'slate': 'shingle_b', 'shingle': 'shingle_wood', 'tile': 'tile_a'}[mat]
        pc.add_mesh(q, [[0, 1, 2, 3]], [[geo.uvr(s, 0, 0), geo.uvr(s, 1, 0), geo.uvr(s, 1, 1), geo.uvr(s, 0, 1)]])
        if deck and pc.lod >= 2:
            pc.add_mesh(q, [[3, 2, 1, 0]], [[geo.uvr('timber_b', .5, .5)] * 4])
        return
    if deck:
        under(pc, pl)
    if pc.lod == 1:
        row, w = row * 2.0, (w[0] * 2.2, w[1] * 2.2)
    if mat == 'tile':
        tiles(pc, pl, big=pc.lod == 1)
    else:
        roofs.cover_shingle(pc, pl, SLATE if mat == 'slate' else WOODS, row=row, wmin=w[0], wmax=w[1], thick=thick)


def under(pc, pl):
    """Подшивка ската: низ, тёмный верх под покрытием и четыре кромки."""
    (a0, b0), (a1, b1) = pl.region(0), pl.region(pl.vmax)
    P = [(a0, 0), (b0, 0), (b1, pl.vmax), (a1, pl.vmax)]
    k = roofs.DECK + .02
    V = [pl.f(u, v, 0) for u, v in P] + [pl.f(u, v, k) for u, v in P]
    r = lambda c: [geo.uvr(c, 0, 0), geo.uvr(c, 1, 0), geo.uvr(c, 1, 1), geo.uvr(c, 0, 1)]  # noqa: E731
    pc.add_mesh(V, [[3, 2, 1, 0], [4, 5, 6, 7]] + [[i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i] for i in range(4)],
                [r('plank_in'), r('shingle_b')] + [r('timber_b')] * 4)  # верх тёмный: щели между пластинами


def tiles(pc, pl, big=False):
    """Черепица крупнее, чем у домов набора: желоба 0,52 м — читаются издалека и вдвое легче."""
    rng = pc.rng
    row, over, w, seg = (.56, .08, .52, 3) if not big else (.95, .1, 1.04, 2)
    cells = {}
    pick = roofs.uv_tile(['tile_a'] * 14 + ['tile_c'], rng, cells)
    lo0, hi0 = pl.region(0)
    lo1, hi1 = pl.region(pl.vmax)
    n0, n1 = math.floor(min(lo0, lo1) / w), math.ceil(max(hi0, hi1) / w)
    us = [(n0 * seg + t) * w / seg for t in range((n1 - n0) * seg + 1)]
    for r in range(int(math.ceil((pl.vmax - .1) / row))):
        v0, v1 = r * row, min(r * row + row + over, pl.vmax - .01)
        if v1 - v0 < .08:
            continue

        def k_of(u, v, v0=v0, v1=v1):
            return roofs.DECK + .01 + .1 * abs(math.sin(PI * (u % w) / w)) + .06 * (1 - (v - v0) / (v1 - v0))

        def uv_of(i, j, ci, cj, r=r):
            return geo.uvr(pick(((n0 * seg + i) // seg, r)), ((i % seg) + ci) / seg, [.05, .95][j + cj])
        roofs.strip(pc, pl, us, [v0, v1], k_of, uv_of, front=.05)


def ridge(pc, A, B, mat='slate', w=.2):
    """Конёк или ребро: свинцовая накладка (сланец), коньковая черепица, доска (дранка)."""
    if pc.lod >= 2:
        return
    d = roofs.norm(tuple(B[i] - A[i] for i in range(3)))
    side = roofs.norm(roofs.cross((0, 1, 0), d)) if abs(d[1]) < .99 else (1, 0, 0)
    up = roofs.cross(d, side)
    if up[1] < 0:
        up = tuple(-c for c in up)
    name = {'slate': 'iron', 'tile': 'tile_ridge', 'shingle': 'timber_a'}[mat]
    prof = [(-w, -.09), (-w * .95, .03), (-w * .45, .13), (w * .45, .13), (w * .95, .03), (w, -.09)]
    L = math.dist(A, B)
    n = max(1, round(L / 1.1)) if mat == 'tile' and pc.lod == 0 else 1
    for i in range(n):
        P = tuple(A[k] + (B[k] - A[k]) * i / n for k in range(3))
        Q = tuple(A[k] + (B[k] - A[k]) * min(1, (i + 1.06) / n) for k in range(3))
        sc = 1 + .1 * (i % 2)
        sweep_out(pc, P, Q, up, side, [(s * sc, h * sc) for s, h in prof], name)


def sweep_out(pc, A, B, up, side, prof, name):
    """Протяжка с правильной стороной лица (наружу — от оси вверх)."""
    n = len(prof)
    d = tuple(B[i] - A[i] for i in range(3))
    c = roofs.cross(side, up)
    if sum(c[i] * d[i] for i in range(3)) > 0:
        prof = prof[::-1]
    V = [tuple(P[i] + side[i] * s + up[i] * h for i in range(3)) for P in (A, B) for (s, h) in prof]
    F, U = [], []
    for p in range(n - 1):
        F.append([p, p + n, p + n + 1, p + 1][::-1])
        U.append([geo.uvr(name, 0, p / (n - 1)), geo.uvr(name, 1, p / (n - 1)), geo.uvr(name, 1, (p + 1) / (n - 1)), geo.uvr(name, 0, (p + 1) / (n - 1))][::-1])
    F += [list(range(n))[::-1], list(range(n, 2 * n))]
    U += [[geo.uvr(name, .5, .5)] * n] * 2
    pc.add_mesh(V, F, U)


def gable_roof(pc, x0, x1, z0, z1, y, rise, ov=.5, mat='slate', kick=.0, ends=(.35, .35), row=.4, w=(.38, .64), eave=True):
    """Двускатная крыша, конёк вдоль z (от z0 к z1), y — верх стен, rise — подъём конька над y.
    kick — пологий отлив у карниза (доля ската): «юбка», от которой крыша кажется нарисованной кистью."""
    xm, hw = (x0 + x1) / 2, (x1 - x0) / 2
    za, zb = z0 - ends[0], z1 + ends[1]
    tan = rise / hw
    ye = y - ov * tan * (.45 if kick else 1)
    prof = [(hw + ov, ye), (0, y + rise)]
    if kick:
        xk = hw * (1 - kick)
        prof = [(hw + ov, ye), (xk, y + rise * kick), (0, y + rise)]
    for i in range(len(prof) - 1):
        (a, ya), (b, yb) = prof[i], prof[i + 1]
        cover(pc, quad_plane((xm + a, ya, zb), (xm + a, ya, za), (xm + b, yb, za), (xm + b, yb, zb)), mat, row, w)
        cover(pc, quad_plane((xm - a, ya, za), (xm - a, ya, zb), (xm - b, yb, zb), (xm - b, yb, za)), mat, row, w)
    ridge(pc, (xm, y + rise + .13, za - .02), (xm, y + rise + .13, zb + .02), mat)
    if eave and pc.lod < 2:
        for s in (-1, 1):
            x = xm + s * (hw + ov)
            pc.box(min(x, x - s * .1), max(x, x - s * .1), ye - .12, ye + .06, za, zb, 'timber_b', .015, grain='c')
    return prof


def barge(pc, x0, x1, y, rise, z, ov=.5, kick=0.0, sw='timber_b', t=.12, h=.26):
    """Ветровые доски по торцу двускатной крыши (плоскость z)."""
    xm, hw = (x0 + x1) / 2, (x1 - x0) / 2
    tan = rise / hw
    ye = y - ov * tan * (.45 if kick else 1)
    prof = [(hw + ov, ye), (0, y + rise)] if not kick else [(hw + ov, ye), (hw * (1 - kick), y + rise * kick), (0, y + rise)]
    for s in (-1, 1):
        for (a, ya), (b, yb) in zip(prof, prof[1:]):
            P = []
            for zz in (z, z + t):
                for (px, py) in ((a, ya), (b, yb)):
                    for dy in (-h * .55, h * .75):
                        P.append((xm + s * px, py + dy, zz))
            pc.hexa(P, sw, .02, grain='b')


def spire(pc, cx, cz, prof, sides=8, mat='slate', row=.34, w=(.3, .5), phase=None, ribs=True, squash=(1, 1)):
    """Шатёр/шпиль/конус по профилю [(радиус до середины грани, высота)] снизу вверх; изломы профиля — отлив и талия."""
    if pc.lod >= 2 and sides > 8:
        sides = 8
        phase = None
    rings = []
    for (r, h) in prof:
        pts = polygon(0, 0, max(r, .001), sides, phase)
        rings.append([(cx + p[0] * squash[0], h, cz + p[1] * squash[1]) for p in pts])
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            cover(pc, quad_plane(a[i], a[j], b[j], b[i]), mat, row, w)
    if pc.lod < 2:  # рёбра закрывают стыки граней; у круглых шатров — тонкие
        for a, b in zip(rings, rings[1:]):
            for i in range(sides):
                ridge(pc, lift(a[i], .07), lift(b[i], .07), mat, w=.13 if ribs else .08)


def lift(p, h):
    return (p[0], p[1] + h, p[2])


def finial(pc, cx, cz, y, h=1.6, r=.16, sw='gold', n=8):
    """Навершие: шар, шейка, остриё."""
    prof = [(r * .7, 0), (r * 1.15, h * .06), (r * .55, h * .14), (r * .5, h * .24), (r * 1.35, h * .34), (r * 1.6, h * .42), (r * 1.35, h * .5),
            (r * .5, h * .58), (r * .42, h * .66), (0.012, h)]
    lathe(pc, cx, cz, prof, sw, n, cap=False, y=y)


# ------------------------------------------------------------------ зубцы, кронштейны
def merlons(pc, u0, u1, y, h=1.0, wm=.95, gap=.6, k0=-.45, k1=0.0, sw=('hewn_b', 'hewn_c'), cap=True, half_ends=False):
    """Ряд зубцов вдоль u. half_ends — по краям полузубцы (стена стыкуется сама с собой)."""
    L = u1 - u0
    n = max(1, round((L + (0 if half_ends else gap)) / (wm + gap)))
    step = (L + (0 if half_ends else gap)) / n
    wm2 = step * wm / (wm + gap)
    spans = []
    if half_ends:
        for i in range(n):
            c = u0 + step * (i + .5)
            spans.append((c - wm2 / 2, c + wm2 / 2))
    else:
        for i in range(n):
            spans.append((u0 + step * i, u0 + step * i + wm2))
    for (a, b) in spans:
        pc.box(a, b, y, y + h, k0, k1, pc.rng.choice(sw), .04, drop=('b-',))
        if cap and pc.lod < 2:
            P = []
            for z in (k0 - .06, k1 + .06):
                for yy in (y + h - .02, y + h + .12):
                    for x in (a - .05, b + .05):
                        P.append((x, yy, z))
            pc.hexa(P, 'hewn_a', .04, drop=('b-',))


def corbels(pc, u0, u1, y, step=.8, w=.26, out=.4, h=.55, sw=('hewn_b', 'hewn_c')):
    """Кронштейны под выступающим поясом: y — верх."""
    if pc.lod >= 2:
        return
    n = max(1, round((u1 - u0) / step))
    for i in range(n):
        c = u0 + (u1 - u0) * (i + .5) / n
        s = pc.rng.choice(sw)
        if pc.lod == 0:
            pc.hexa([(c - w / 2, y - h, -.05), (c + w / 2, y - h, -.05), (c - w / 2, y, -.05), (c + w / 2, y, -.05),
                     (c - w / 2, y - h + .02, .08), (c + w / 2, y - h + .02, .08), (c - w / 2, y, out * .55), (c + w / 2, y, out * .55)], s, .03, drop=('c-', 'b+'))
            pc.box(c - w / 2, c + w / 2, y - h * .42, y, -.05, out, s, .035, drop=('c-', 'b+'))
        else:
            pc.hexa([(c - w / 2, y - h, -.05), (c + w / 2, y - h, -.05), (c - w / 2, y, -.05), (c + w / 2, y, -.05),
                     (c - w / 2, y - h + .02, .08), (c + w / 2, y - h + .02, .08), (c - w / 2, y, out), (c + w / 2, y, out)], s, 0, drop=('c-', 'b+'))


# ------------------------------------------------------------------ окна, двери, ткань
def tracery(cell='glass_lancet', bars=1, ring=True, sw='hewn_a'):
    """Дно ниши — витраж с каменным переплётом: средники и кольцо под вершиной."""
    def fill(pc, o):
        d = -o.depth
        out = o.outline(0.0, o.n if pc.lod < 2 else 3)
        pc.prism(out, d - .01, d, cell, 0, only_front=True)
        if pc.lod >= 2:
            return
        t = .05 + .02 * (o.w > 1.6)
        for i in range(bars):
            u = o.u - o.a + o.w * (i + 1) / (bars + 1)
            yt = o.ys + (o.rise * (.18 if ring and bars == 1 else .5) if o.rise else 0)
            pc.box(u - t, u + t, o.y0, yt, d - .02, d + .12, sw, .02, grain='b', drop=('c-', 'b-'))
        if ring and bars and o.rise > .5:
            r = min(o.a * .42, o.rise * .34)
            ring_flat(pc, o.u, o.ys + o.rise * .18 + r, r, .055, d - .02, d + .12, sw)
        h = o.ys - o.y0
        if h > 2.2 and pc.lod == 0:
            for j in range(1, int(h / 1.5) + 1):
                y = o.y0 + h * j / (int(h / 1.5) + 1)
                pc.box(o.u - o.a, o.u + o.a, y - .025, y + .025, d - .02, d + .06, 'iron', .01, drop=('c-',))
    return fill


def ring_flat(pc, cx, cy, R, t, k0, k1, sw, n=14):
    """Плоское кольцо (переплёт, рама часов)."""
    if pc.lod == 1:
        n = 9
    V, F, U = [], [], []
    for i in range(n):
        a = 2 * PI * i / n
        for (r, k) in ((R + t, k0), (R + t * .7, k1), (R - t * .7, k1), (R - t, k0)):
            V.append((cx + r * math.cos(a), cy + r * math.sin(a), k))
    for i in range(n):
        j = (i + 1) % n
        for m in range(3):
            F.append([i * 4 + m, j * 4 + m, j * 4 + m + 1, i * 4 + m + 1])
            U.append([geo.uvr(sw, .2, m / 3), geo.uvr(sw, .8, m / 3), geo.uvr(sw, .8, (m + 1) / 3), geo.uvr(sw, .2, (m + 1) / 3)])
    pc.add_mesh(V, F, U)


def louvers(pc, o):
    """Звонница: тёмная глубина и наклонные доски."""
    d = -o.depth
    pc.prism(o.outline(0.0, o.n if pc.lod < 2 else 3), d - .01, d, 'soot', 0, only_front=True)
    if pc.lod >= 2:
        return
    y = o.y0 + .25
    while y < o.top() - .25:
        h = o.half(y + .1) or 0
        if h > .12:
            P = []
            for (z, dy) in ((d + .02, .2), (d + .24, 0)):
                for t in (0, .05):
                    for x in (o.u - h, o.u + h):
                        P.append((x, y + dy + t, z))
            pc.hexa(P, 'timber_b', 0, grain='a', drop=('c-',))
        y += .42 if pc.lod == 0 else .84


def plank_door(double=True, sw=('door_b',), iron='iron', studs=True):
    """Дверь под арку: доски по форме свода, кованые полосы, кольца."""
    def fill(pc, o):
        d = -o.depth
        if pc.lod >= 2:
            pc.prism(o.outline(0, 3), d - .01, d + .05, sw[0], 0, only_front=True)
            return
        pc.prism(o.outline(0, o.n), d - .02, d, 'soot', 0, only_front=True)
        n = max(4, round(o.w / .27))
        for i in range(n):
            x0, x1 = -o.a + o.w * i / n + .008, -o.a + o.w * (i + 1) / n - .008
            pts = [(o.u + x0, o.y0), (o.u + x1, o.y0), (o.u + x1, ceil_at(o, x1)), (o.u + x0, ceil_at(o, x0))]
            if x0 < 0 < x1:
                pts.insert(3, (o.u, o.top()))
            pc.prism(pts, d, d + .06, sw[0], .012, turn=True)
        H = o.ys - o.y0
        for y in (o.y0 + H * .18, o.y0 + H * .72):
            for s in (-1, 1):
                a, b = sorted((o.u + s * .06, o.u + s * o.a * .97))
                pc.box(a, b, y - .055, y + .055, d + .05, d + .085, iron, .01, drop=('c-',))
        if double:
            pc.box(o.u - .035, o.u + .035, o.y0, o.top() - .05, d + .05, d + .09, 'timber_a', .012, grain='b', drop=('c-',))
        if pc.lod == 0:
            for s in ((-1, 1) if double else (1,)):
                torus(pc, o.u + s * (.22 if double else o.a * .7), o.y0 + H * .45, d + .1, .1, .018, 'gold_dark', 10, 4)
    return fill


def ceil_at(o, x):
    """Высота проёма над точкой x от его середины."""
    x = abs(x)
    if o.rise <= 0:
        return o.ys
    return o.cy + math.sqrt(max(o.r ** 2 - (x - o.cx) ** 2, 0)) if x <= o.a else o.ys


def banner(pc, u, y1, w, h, cell='banner_river', k=.12, tail=.22, waves=2):
    """Знамя: древко и ткань со складками, снизу — ласточкин хвост."""
    nu = (8, 4, 2)[min(pc.lod, 2)]
    e = min(w * .5, h * .4)  # герб — квадрат шириной со знамя, выше и ниже — просто ткань с каймой
    yc = max(e + .02, h * .4)
    ts = [0, yc - e, yc, yc + e, h * (1 - tail), h] if pc.lod < 2 else [0, yc - e, yc + e, h]
    ts = sorted({round(t, 4) for t in ts if t <= h})
    nv = len(ts) - 1
    for back in (False, True):
        V, F, U = [], [], []
        for j, t in enumerate(ts):
            for i in range(nu + 1):
                x = i / nu
                y = y1 - (t if j < nv else h - h * tail * (1 - abs(2 * x - 1)))
                q = t / h
                kk = k + .05 * math.sin(x * PI * 2 * waves + .6) * (.35 + .65 * q) + .05 * q - (.012 if back else 0)
                V.append((u - w / 2 + w * x, y, kk))
        for j in range(nv):
            for i in range(nu):
                a = j * (nu + 1) + i
                q = [a, a + nu + 1, a + nu + 2, a + 1]
                uv = [geo.uvr(cell, i_ / nu, min(.99, max(.01, .5 + (yc - ts[j_]) / (2 * e)))) for i_, j_ in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))]
                F.append(q[::-1] if back else q)
                U.append(uv[::-1] if back else uv)
        pc.add_mesh(V, F, U)
    if pc.lod < 2:
        pc.box(u - w / 2 - .12, u + w / 2 + .12, y1 - .03, y1 + .05, k - .05, k + .04, 'timber_a', .015, grain='a')
        for s in (-1, 1):
            pc.box(u + s * (w / 2 - .1) - .03, u + s * (w / 2 - .1) + .03, y1 - .02, y1 + .06, -.05, k, 'iron', .008, drop=('c-',))


def pennant(pc, x, y, z, L=1.6, h=.7, sw='banner_river', yaw=-20):
    """Флажок на древке навершия."""
    a = math.radians(yaw)
    n = 6 if pc.lod == 0 else 3 if pc.lod == 1 else 1
    for back in (0, 1):
        V, F, U = [], [], []
        for i in range(n + 1):
            t = i / n
            off = .12 * math.sin(t * 5) * t
            px, pz = x + math.cos(a) * L * t - math.sin(a) * off, z - math.sin(a) * L * t - math.cos(a) * off
            V += [(px, y - h * .5 * (1 - t) - .15 * t, pz), (px, y + h * .5 * (1 - t) - .15 * t + .01, pz)]
        for i in range(n):
            q = [2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1]
            uv = [geo.uvr('cloth_red' if sw == 'banner_guard' else 'cloth_blue', .2, .2)] * 4
            F.append(q[::-1] if back else q)
            U.append(uv)
        pc.add_mesh(V, F, U)


def buttress(pc, w, d, h, y0=-1.0, sw=('hewn_a', 'hewn_b'), steps=2, pin=0.0):
    """Контрфорс (лицом к +z, спина на стене k = 0): ступенями сужается кверху, со скатами на уступах."""
    y = y0
    for s in range(steps):
        top = h * (s + 1) / steps if s < steps - 1 else h
        dd = d * (1 - .38 * s)
        n = max(1, round((top - y) / .95)) if pc.lod < 2 else 1
        if pc.lod == 1:
            n = max(1, n // 2)
        for i in range(n):
            a, b = y + (top - y) * i / n, y + (top - y) * (i + 1) / n
            pc.box(-w / 2, w / 2, a + .008, b - .008, -.05, dd, pc.rng.choice(sw), .035, drop=('c-',) + (() if i else ('b-',)))
        d2 = d * (1 - .38 * (s + 1)) if s < steps - 1 else 0
        slope = .75 * (dd - d2)
        P = [(-w / 2 - .05, top - .02, d2 - .05), (w / 2 + .05, top - .02, d2 - .05), (-w / 2 - .05, top + slope + .08, d2 - .05), (w / 2 + .05, top + slope + .08, d2 - .05),
             (-w / 2 - .05, top - .02, dd + .08), (w / 2 + .05, top - .02, dd + .08), (-w / 2 - .05, top + .08, dd + .08), (w / 2 + .05, top + .08, dd + .08)]
        pc.hexa(P, 'hewn_c', .025, drop=('c-',))
        y = top
        if pc.lod >= 2:
            break
    if pin:
        with pc.at(0, h + .12, d * (1 - .38 * (steps - 1)) * .5):
            pinnacle(pc, w * .42, pin)


def M4(r):
    return polygon(0, 0, r, 4)


def pinnacle(pc, r, h, sw='hewn_a', tip='gold'):
    """Пинакль: четырёхгранный столбик с фронтончиками и острым шатром."""
    hb = h * .36
    if pc.lod >= 2:
        r *= 1.15
        V = [(p[0], y, p[1]) for y in (0, hb) for p in M4(r)] + [(0, h, 0)]
        F = [[i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i] for i in range(4)] + [[4 + i, 4 + (i + 1) % 4, 8] for i in range(4)]
        pc.add_mesh(V, F, [[geo.uvr(sw, .5, .5)] * len(f) for f in F])
        return
    pc.box(-r, r, 0, hb, -r, r, sw, .03, drop=('b-',))
    pc.box(-r * 1.25, r * 1.25, hb, hb + .1, -r * 1.25, r * 1.25, 'hewn_b', .025)
    base = polygon(0, 0, r * 1.05, 4)
    V = [(p[0], hb + .1, p[1]) for p in base] + [(0, h, 0)]
    F = [[i, (i + 1) % 4, 4] for i in range(4)]
    U = [[geo.uvr('shingle_b', 0, 0), geo.uvr('shingle_b', 1, 0), geo.uvr('shingle_b', .5, 1)]] * 4
    pc.add_mesh(V, F, U)
    if tip and pc.lod < 2:
        lathe(pc, 0, 0, [(.02, h - .16), (.075, h - .06), (.09, h), (.05, h + .09), (.0, h + .24)], tip, 6, cap=False)


def steps(pc, w, y, n=2, run=.36, sw=('hewn_b', 'hewn_c'), z=0.0):
    """Крыльцо: n ступеней от земли до y, наружу от z."""
    for i in range(n):
        top = y * (n - i) / (n + 0)
        pc.box(-w / 2 - .12 * i, w / 2 + .12 * i, -.5, top - (.0 if i == 0 else 0), z + run * i - .05, z + run * (i + 1), pc.rng.choice(sw), .035, drop=('b-',))


class Round(Open):
    """Круглый проём (роза, часы): R — радиус, c — высота центра."""

    def __init__(self, u, c, R, s=.3, depth=.4, fill=None, n=20, proud=.07, stones=16):
        super().__init__(u, 2 * R, c - R, c, R, s, depth, fill, n, sill=False, proud=proud, stones=stones)
        self.c, self.R = c, R

    def top(self, s=0.0):
        return self.c + self.R + s

    def half(self, v, s=0.0):
        q = (self.R + s) ** 2 - (v - self.c) ** 2
        return None if q < -1e-6 else math.sqrt(max(q, 0))

    def outline(self, s=0.0, n=None):
        n = 8 if n == 3 else self.n
        return [(self.u + (self.R + s) * math.sin(2 * PI * i / n), self.c - (self.R + s) * math.cos(2 * PI * i / n)) for i in range(n)]


_surround = surround


def surround(pc, o, sws=('hewn_a', 'hewn_b'), key=True, k0=-0.12, jamb_h=0.72):  # noqa: F811
    if not isinstance(o, Round):
        return _surround(pc, o, sws, key, k0, jamb_h)
    if pc.lod >= 2:
        return
    n = o.stones
    for i in range(n):
        a, b = 2 * PI * i / n, 2 * PI * (i + 1) / n
        q = [(o.u + r * math.sin(t), o.c - r * math.cos(t)) for r, t in ((o.R, a), (o.R + o.s, a), (o.R + o.s, b), (o.R, b))]
        pc.prism(shrink(q, .009), k0, o.proud, pc.rng.choice(sws), .03)


def round_breaks(o, s):
    return [o.c - o.R - s, o.c + o.R + s, o.c, o.c - o.R * .7, o.c + o.R * .7]


def rose(cell='glass_rose', spokes=8, sw='hewn_a'):
    def fill(pc, o):
        d = -o.depth
        out = o.outline(0.0, o.n if pc.lod < 2 else 3)
        pc.prism(out, d - .01, d, cell, 0, only_front=True, uvbox=(o.u - o.R, o.u + o.R, o.c - o.R, o.c + o.R))
        if pc.lod >= 2 or not spokes:
            return
        ring_flat(pc, o.u, o.c, o.R * .33, .06, d - .02, d + .16, sw, 16)
        ring_flat(pc, o.u, o.c, o.R * .74, .055, d - .02, d + .14, sw, 20)
        for i in range(spokes):
            a = 2 * PI * i / spokes
            ca, sa = math.cos(a), math.sin(a)
            t = .045
            q = [(o.u + ca * r - sa * e, o.c + sa * r + ca * e) for r, e in ((o.R * .36, -t), (o.R * 1.0, -t), (o.R * 1.0, t), (o.R * .36, t))]
            pc.prism(q, d - .02, d + .13, sw, .015)
    return fill


def lathe_disc(pc, R, rim, face, k=.0, t=.12, n=20):
    """Круглый щит лицом к +z: обод и картинка."""
    pts = [(R * .86 * math.sin(2 * PI * i / n), -R * .86 * math.cos(2 * PI * i / n)) for i in range(n)]
    pc.prism(pts, k, k + t * .6, face, 0, only_front=True, uvbox=(-R * .86, R * .86, -R * .86, R * .86))
    ring_flat(pc, 0, 0, R * .93, R * .11, k, k + t, rim, n)


# ------------------------------------------------------------------ фахверк и мелочи, общие для ратуши, палаты и казарм
import details  # noqa: E402

WIN = dict(x0=-0.5, x1=0.5, y0=0.95, y1=2.3, kind='window')


def tfront(pc, u0, u1, y, H, pattern, warm=True):
    """Фахверковый этаж вдоль u: pattern — по модулю на знак: 'o' — окно, 'O' — окно со ставнями, '.' — глухой."""
    n = len(pattern)
    w = (u1 - u0) / n
    for i, ch in enumerate(pattern):
        with pc.at(u0 + w * (i + .5), y, 0):
            if pc.lod >= 2:
                pc.panel(-w / 2, w / 2, 0, H, 0, 'plaster_a')
                if ch != '.':
                    pc.panel(-.5, .5, .95, 2.3, .03, 'glass')
                continue
            ops = [WIN] if ch != '.' else []
            walls.timber_wall(pc, -w / 2, w / 2, H, ops)
            if ch == 'O' and pc.lod == 0:
                details.shutters(pc, True, 'door_b')


def tpost(pc, x, z, y, H, yaw=0):
    """Угловой столб фахверка."""
    with pc.at(x, y, z, yaw):
        pc.box(-.26, .05, 0, H, -.26, .05, 'timber_a', .025, grain='b', drop=('b-', 'b+'))


def tgable(pc, hw, rise, op=None, step=1.15):
    """Большой фахверковый фронтон (лицом к +z, низ на y = 0): стойки, ригели и раскосы, окно op (Open)."""
    ceil = walls.Tent(2 * hw, math.degrees(math.atan(rise / hw)))
    top = lambda v: hw * (1 - v / rise)  # noqa: E731
    masonry(pc, lambda v: -top(v), top, 0, rise, [op] if op else [], dict(STYLE['plaster'], back='plaster_a'), frames=False)
    if pc.lod >= 2:
        return
    levels = [0]
    while levels[-1] + 1.7 < rise - .9:
        levels.append(levels[-1] + 1.55)
    inside = lambda x, y: op and op.y0 - .2 < y < op.top() + .15 and abs(x) < op.a + .12  # noqa: E731
    for i, y in enumerate(levels):
        lim = ceil.lim(y + .17) - .02
        if inside(0, y + .08):
            walls.member(pc, -lim, -op.a - .02, y, y + .17, 'a')
            walls.member(pc, op.a + .02, lim, y, y + .17, 'a')
        else:
            walls.member(pc, -lim, lim, y, y + .17, 'a')
        y1 = levels[i + 1] if i + 1 < len(levels) else rise
        n = int(lim / step)
        xs = [k * step for k in range(-n, n + 1)]
        for k, x in enumerate(xs):
            if inside(x, (y + min(y1, y + 1.5)) / 2):
                continue
            t = min(y1, ceil(abs(x) + .08))
            if t - y > .45:
                walls.member(pc, x - .08, x + .08, y + .17, t, 'b', ceil if t < y1 else None)
        for s in (-1, 1):  # раскосы по краям
            a, b = lim - step * 1.05, lim - .12
            if a > .3 and not inside(a, y + .8) and ceil(b) > y + .5:
                yt = min(y1, ceil(a) - .1)
                if yt - y > .8:
                    walls.brace(pc, *sorted((s * a, s * b)), y + .17, yt, rising=(s < 0))


def dormer(pc, w=1.5, h=1.25, depth=2.6, rise=1.0, mat='slate', stone=False):
    """Слуховое окно лицом к +z: низ — на скате, крышка уходит назад."""
    hw = w / 2
    pc.panel(-hw, hw, 0, h, 0, 'plaster_a')
    V = [(-hw, h, 0), (hw, h, 0), (0, h + rise, 0)]
    pc.add_mesh(V, [[0, 1, 2]], [[geo.uvr('plaster_a', 0, 0), geo.uvr('plaster_a', 1, 0), geo.uvr('plaster_a', .5, 1)]])
    for s in (-1, 1):
        with pc.at(s * hw, 0, 0, 90 if s > 0 else 270):
            pc.panel(0 if s > 0 else -depth, depth if s > 0 else 0, -.6, h, 0, 'plaster_b')
    pc.panel(-w * .3, w * .3, .3, h - .08, .03, 'glass')
    if pc.lod < 2:
        for a, b in ((-hw - .02, -hw + .14), (hw - .14, hw + .02)):
            pc.box(a, b, -.1, h, -.05, .07, 'timber_a', .015, grain='b', drop=('c-', 'b-'))
        pc.box(-hw, hw, h - .08, h + .1, -.05, .08, 'timber_a', .015, grain='a', drop=('c-',))
        pc.box(-hw, hw, .14, .3, -.05, .12, 'timber_b', .015, grain='a', drop=('c-',))
        pc.box(-.03, .03, .3, h - .08, 0, .06, 'timber_b', .01, grain='b', drop=('c-',))
    gable_roof(pc, -hw, hw, -depth, 0, h, rise, ov=.2, mat=mat, ends=(0, .22), row=.32, w=(.26, .42), eave=False)
    if pc.lod < 2:
        barge(pc, -hw, hw, h + .05, rise, .16, ov=.2, t=.07, h=.16)


def chimney(pc, x, y, z, h=2.6, w=.95, d=.75, pots=2, sw=('stone_a', 'stone_b', 'hewn_c')):
    """Труба крупной кладки."""
    n = max(2, round(h / .5)) if pc.lod < 2 else 1
    with pc.at(x, y, z):
        for i in range(n):
            e = .02 * (i % 2)
            pc.box(-w / 2 - e, w / 2 + e, h * i / n + .01, h * (i + 1) / n - .01, -d / 2 - e, d / 2 + e, pc.rng.choice(sw), .03, drop=('b-',))
        pc.box(-w / 2 - .1, w / 2 + .1, h, h + .16, -d / 2 - .1, d / 2 + .1, 'hewn_b', .03)
        if pc.lod < 2:
            for i in range(pots):
                lathe(pc, (i - (pots - 1) / 2) * w * .46, 0, [(.13, 0), (.13, .1), (.1, .14), (.095, .42), (.125, .46)], 'tile_b', 8, y=h + .14)


def lantern(pc, u, y, k=0.0):
    """Кованый фонарь на кронштейне (лицом к +z)."""
    if pc.lod >= 2:
        return
    pc.box(u - .03, u + .03, y + .5, y + .56, k, k + .5, 'iron', .008, drop=('c-',))
    pc.box(u - .05, u + .05, y + .2, y + .7, k, k + .05, 'iron', .01, drop=('c-',))
    with pc.at(u, y, k + .42):
        lathe(pc, 0, 0, [(.06, 0), (.13, .06), (.13, .34), (.17, .36), (.03, .5)], 'glow', 6)
        for i in range(4):
            with pc.at(0, 0, 0, 90 * i + 45):
                pc.box(-.02, .02, .04, .36, .11, .15, 'iron', 0)
        lathe(pc, 0, 0, [(.18, .35), (.03, .52)], 'iron', 6)


def crest(pc, R=.5, rim='gold', face='crest_river'):
    lathe_disc(pc, R, rim, face)


def spear_rack(pc, w=1.8, n=5):
    """Стойка с копьями у стены (лицом к +z)."""
    if pc.lod >= 1:
        n = n // 2 + 1
    if pc.lod >= 2:
        return
    for y in (.45, 1.25):
        pc.box(-w / 2, w / 2, y, y + .1, .12, .3, 'timber_a', .015, grain='a')
    for s in (-1, 1):
        pc.box(s * w / 2 - .06, s * w / 2 + .06, 0, 1.4, .1, .34, 'timber_b', .015, grain='b')
    for i in range(n):
        x = -w / 2 + w * (i + .5) / n
        lathe(pc, x, .22, [(.028, 0), (.028, 2.1)], 'plank_a', 5)
        lathe(pc, x, .22, [(.05, 2.08), (.075, 2.18), (.0, 2.55)], 'iron_light', 4, cap=False)


def shield(pc, u, y, k=0.03, r=.42, face='banner_guard'):
    """Щит на стене: форма каплей, обод."""
    pts = [(u - r, y + r * 1.05), (u - r, y), (u - r * .72, y - r * .75), (u, y - r * 1.35), (u + r * .72, y - r * .75), (u + r, y), (u + r, y + r * 1.05), (u, y + r * 1.25)]
    pc.prism(pts, k, k + .05, 'iron_light', .015)
    inner = [(u + (a - u) * .84, y + (b - y) * .84) for a, b in pts]
    pc.prism(inner, k + .05, k + .075, face, .01, uvbox=(u - r * .9, u + r * .9, y - r * 1.1, y + r * .9))


def parapet(pc, half, y, out=.34, h=.85, t=.45, style='castle', step=.75, mh=.9, wm=.9, gap=.6, corb=.5, inner=True, ends=None):
    """Боевой ход по краю стены (лицом к +z, стена — k = 0): кронштейны, выступающий пояс с крышкой, зубцы.
    half — полуширина стены; ends — на сколько пояс длиннее стены по краям (по умолчанию out: углы сходятся)."""
    e = out if ends is None else ends
    st = dict(STYLE[style], keep=-9)
    corbels(pc, -half, half, y + .02, step=step, out=out, h=corb)
    H = half + e
    with pc.at(0, 0, out):
        pc.box(-H, H, y, y + .16, -out - .05, .05, 'hewn_b', .03, drop=('c-',))
        masonry(pc, -H, H, y + .16, y + h, (), st)
        pc.box(-H, H, y + h - .02, y + h + .1, -t - .04, .04, 'hewn_a', .025)
        merlons(pc, -H, H, y + h + .1, mh, wm, gap, -t, 0, (st['sw'][0], st['sw'][2]))
        if inner:
            with pc.at(0, 0, -t, 180):
                pc.panel(-H + t, H - t, y - .1, y + h, 0, 'hewn_c', max(1, round(H / 1.6)) if pc.lod < 2 else 1)
