"""Ядро домов Рунгарда: сетка со сдвигом и поворотом, уровни подробности из одного кода, простые тела.

Дом — один House (наследник geo.Piece). Один и тот же код дома строит три уровня:
- lod 0 — полный: фаски, петли, выпуклая черепица;
- lod 1 — без фасок и мелочи, черепица плоская: силуэт и цвета те же, треугольников в 4–6 раз меньше;
- lod 2 — только крупные тела (with h.solid()), текстура на них запекается с lod 0 (town_bake.py).
Случайные числа во всех уровнях идут в одном порядке, поэтому камни и доски не «прыгают» при смене уровня.
Координаты — как в игре: x вправо, y вверх, z на зрителя (фасад смотрит в +z).
"""
import math
from contextlib import contextmanager

import bpy  # noqa: F401  (без него bmesh и mathutils не находятся)
import bmesh
from mathutils import Vector

import atlas
import geo

uvr = geo.uvr


def rot_y(p, deg):
    a = math.radians(deg)
    x, y, z = p
    return (x * math.cos(a) + z * math.sin(a), y, -x * math.sin(a) + z * math.cos(a))


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def add(a, b, k=1.0):
    return (a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k)


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def norm(v):
    n = math.sqrt(dot(v, v)) or 1.0
    return (v[0] / n, v[1] / n, v[2] / n)


class House(geo.Piece):
    def __init__(self, name, seed=1, lod=0):
        super().__init__(name, seed)
        self.lod = lod
        self._t = []       # стек преобразований: последнее — самое внутреннее
        self._solid = 0

    # ---------- где строим ----------
    @contextmanager
    def at(self, x=0.0, y=0.0, z=0.0, rot=0):
        def f(p):
            q = rot_y(p, rot) if rot else p
            return (q[0] + x, q[1] + y, q[2] + z)
        self._t.append(f)
        yield self
        self._t.pop()

    @contextmanager
    def bend(self, f):
        """Любое искривление: f(точка) → точка (круглая башня, покосившаяся мазанка)."""
        self._t.append(f)
        yield self
        self._t.pop()

    @contextmanager
    def solid(self):
        """Крупное тело — единственное, что видно на дальнем уровне."""
        self._solid += 1
        yield self
        self._solid -= 1

    def T(self, p):
        for f in reversed(self._t):
            p = f(p)
        return p

    # ---------- элементы ----------
    @property
    def off(self):
        return self.lod == 2 and not self._solid

    def hexa(self, P, sw, bevel=0.02, seg=1, grain=None, sharp_cut=None):
        if self.off:
            return
        P = [self.T(p) for p in P]
        if self.lod == 1:
            L = sorted((math.dist(P[0], P[1]), math.dist(P[0], P[2]), math.dist(P[0], P[4])))
            if L[1] < 0.075 or L[2] < 0.13:  # мелочь среднего плана: прутья, шляпки, кольца
                return
        if self.lod:
            bevel = 0
        super().hexa(P, sw, bevel, seg, grain)

    def add_mesh(self, verts, faces, face_uvs, smooth=True):
        if self.off:
            return
        super().add_mesh([self.T(p) for p in verts], faces, face_uvs, smooth)

    def _merge(self, src, uvfun, smooth=None):
        # Скошенный брусок и гнутая сетка — гладкие (нормали правит WEIGHTED_NORMAL), голый брусок — гранёный.
        dst = self.bm
        flat = len(src.faces) <= 6 if smooth is None else not smooth
        vmap = {v: dst.verts.new(v.co) for v in src.verts}
        for f in src.faces:
            uvs = uvfun(f)
            try:
                nf = dst.faces.new([vmap[l.vert] for l in f.loops])
            except ValueError:
                continue
            nf.smooth = not flat
            for loop, uv in zip(nf.loops, uvs):
                loop[self.uv].uv = uv

    def slab(self, x0, x1, y0, y1, z0, z1, sw, bevel=0.02, grain=None, top=None):
        """Плоская накладка на стену (камень, доска, брус): на среднем уровне — только лицевая грань."""
        if self.lod != 1:
            self.box(x0, x1, y0, y1, z0, z1, sw, bevel, 1, grain, top)
            return
        t = [y1, y1] if top is None else [max(min(y1, top(x, z1)), y0 + 0.01) for x in (x0, x1)]
        uv = [(0, 0), (1, 0), (1, 1), (0, 1)] if grain != 'b' else [(0, 0), (0, 1), (1, 1), (1, 0)]
        if grain is None and y1 - y0 > x1 - x0:
            uv = [(0, 0), (0, 1), (1, 1), (1, 0)]
        self.poly([(x0, y0, z1), (x1, y0, z1), (x1, t[1], z1), (x0, t[0], z1)], sw, n=(0, 0, 1), uvs=uv)

    def poly(self, pts, sw, n=None, uvs=None, smooth=False):
        """Плоская грань. n — куда смотрит (порядок точек поправится сам). UV — по габаритам грани."""
        nn = (0.0, 0.0, 0.0)
        for i in range(1, len(pts) - 1):
            nn = add(nn, cross(sub(pts[i], pts[0]), sub(pts[i + 1], pts[0])))
        if uvs is None:
            a = norm(sub(pts[1], pts[0]))
            b = norm(cross(nn, a))
            U = [dot(sub(p, pts[0]), a) for p in pts]
            V = [dot(sub(p, pts[0]), b) for p in pts]
            du, dv = max(U) - min(U) or 1, max(V) - min(V) or 1
            uvs = [((u - min(U)) / du, (v - min(V)) / dv) for u, v in zip(U, V)]
        if n is not None and dot(nn, n) < 0:
            pts, uvs = pts[::-1], uvs[::-1]
        self.add_mesh(list(pts), [list(range(len(pts)))], [[uvr(sw, *t) for t in uvs]], smooth)

    def rod(self, A, B, w, d, sw, bevel=0.012, up=(0, 1, 0), grain='b'):
        """Брус w × d между точками A и B (оси — посередине сечения)."""
        ax = norm(sub(B, A))
        s = cross(up, ax)
        if dot(s, s) < 1e-6:
            s = (1, 0, 0)
        s = norm(s)
        t = norm(cross(ax, s))
        P = []
        for k in (-0.5, 0.5):
            for E in (A, B):
                for i in (-0.5, 0.5):
                    P.append(add(add(E, s, i * w), t, k * d))
        self.hexa(P, sw, bevel, 1, grain)

    def lathe(self, x, y, z, prof, sw, n=12, cap=True, axis='y'):
        """Тело вращения: prof — [(радиус, высота)] снизу вверх. axis 'x' или 'z' — лежит на боку."""
        if self.lod == 1:
            n = max(6, n // 2)
        verts, faces, fuv = [], [], []
        m = len(prof)
        for (r, h) in prof:
            for i in range(n):
                a = 2 * math.pi * i / n
                c, s = r * math.cos(a), r * math.sin(a)
                verts.append({'y': (x + c, y + h, z - s), 'x': (x + h, y + c, z + s), 'z': (x + c, y + s, z + h)}[axis])
        nn = 4 if n > 6 else 2
        for j in range(m - 1):
            for i in range(n):
                a, b = j * n + i, j * n + (i + 1) % n
                faces.append([a, b, b + n, a + n])
                u0, u1 = (i % nn) / nn, (i % nn + 1) / nn
                fuv.append([uvr(sw, u0, j / (m - 1)), uvr(sw, u1, j / (m - 1)), uvr(sw, u1, (j + 1) / (m - 1)),
                            uvr(sw, u0, (j + 1) / (m - 1))])
        if cap:
            for j, rev in ((0, True), (m - 1, False)):
                if prof[j][0] < 1e-3:
                    continue
                ring = [j * n + i for i in range(n)]
                uv = [uvr(sw, 0.5 + 0.45 * math.cos(2 * math.pi * i / n), 0.5 + 0.45 * math.sin(2 * math.pi * i / n))
                      for i in range(n)]
                faces.append(ring[::-1] if rev else ring)
                fuv.append(uv[::-1] if rev else uv)
        self.add_mesh(verts, faces, fuv)

    def blob(self, x, y, z, rx, ry, rz, sw, n=8, m=5, jitter=0.0):
        """Мягкий ком (листва, мешок, хлеб). Случайные числа берутся всегда — уровни не расходятся."""
        js = [1 + self.rng.uniform(-jitter, jitter) for _ in range(12)]
        if self.lod == 1:
            n, m = 5, 3
        prof = []
        for j in range(m + 1):
            a = -math.pi / 2 + math.pi * j / m
            prof.append((max(math.cos(a), 0.0), math.sin(a)))
        verts, faces, fuv = [], [], []
        for j, (r, h) in enumerate(prof):
            for i in range(n):
                a = 2 * math.pi * i / n
                k = js[(i * 5 + j * 3) % 12] if 0 < j < m else 1
                verts.append((x + rx * r * k * math.cos(a), y + ry * h * k, z - rz * r * k * math.sin(a)))
        for j in range(m):
            for i in range(n):
                a, b = j * n + i, j * n + (i + 1) % n
                faces.append([a, b, b + n, a + n])
                fuv.append([uvr(sw, (i + di) / n, (j + dj) / m) for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1))])
        self.add_mesh(verts, faces, fuv)

    def vol(self, x0, x1, y0, y1, z0, z1, sw='plaster_a'):
        """Коробка только для дальнего уровня."""
        if self.lod != 2:
            return
        with self.solid():
            self.box(x0, x1, y0, y1, z0, z1, sw, 0)


def sweep(h, pts, ups, prof, sw, closed=True, uv_per=None):
    """Протяжка профиля [(вбок, вверх)] по ломаной pts; ups — «верх» в каждой точке."""
    n = len(prof)
    verts, faces, fuv = [], [], []
    for i, P in enumerate(pts):
        a = pts[max(0, i - 1)]
        b = pts[min(len(pts) - 1, i + 1)]
        d = norm(sub(b, a))
        side = norm(cross(ups[i], d))
        up = norm(cross(d, side))
        for (s, t) in prof:
            verts.append(add(add(P, side, s), up, t))
    for i in range(len(pts) - 1):
        for p in range(n - 1):
            a = i * n + p
            faces.append([a, a + 1, a + n + 1, a + n])
            fuv.append([uvr(sw, 0.05, p / (n - 1)), uvr(sw, 0.05, (p + 1) / (n - 1)), uvr(sw, 0.95, (p + 1) / (n - 1)),
                        uvr(sw, 0.95, p / (n - 1))])
    if closed:
        for i, rev in ((0, True), (len(pts) - 1, False)):
            ring = [i * n + p for p in range(n)]
            uv = [uvr(sw, p / (n - 1), 0.5) for p in range(n)]
            faces.append(ring[::-1] if rev else ring)
            fuv.append(uv[::-1] if rev else uv)
    # лицо наружу: у первой грани нормаль должна смотреть «вверх» профиля
    f = faces[(n - 1) // 2]
    nn = cross(sub(verts[f[1]], verts[f[0]]), sub(verts[f[2]], verts[f[0]]))
    mid = prof[(n - 1) // 2]
    mid2 = prof[(n - 1) // 2 + 1]
    out = add(add((0, 0, 0), ups[0], 1.0), (0, 0, 0))
    if abs(mid2[0] + mid[0]) > abs(mid2[1] + mid[1]):
        pass
    if dot(nn, out) < 0:
        faces = [q[::-1] for q in faces]
        fuv = [q[::-1] for q in fuv]
    h.add_mesh(verts, faces, fuv)


__all__ = ['House', 'sweep', 'rot_y', 'sub', 'add', 'cross', 'dot', 'norm', 'uvr', 'atlas', 'bmesh', 'Vector']
