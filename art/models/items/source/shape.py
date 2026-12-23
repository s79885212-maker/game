"""Ядро сетки для мелких предметов и оружия: чистый numpy, без Blender.

Координаты игры, метры: x — вправо, y — вверх, z — к зрителю («лицо» предмета, юг). Ноль — точка на земле,
у оружия — середина хвата, клинок вверх по +y.

Item собирает грани из элементов (брусок, труба, точёная форма, плита по контуру, полотно). У каждой грани — UV в клетку
атласа (swatch.py) и материал: 0 — обычный, 1 — светящийся (пламя, угли) или клинок оружия. Уровень подробности строит
сам генератор: lod 0 — фаски и мелочь, 1 — те же формы без фасок, 2 — силуэт; дальние уровни не «съезжают» по цвету.
"""
import math
import random
from contextlib import contextmanager

import numpy as np

import swatch

PI = math.pi


def lerp(a, b, t):
    return a + (b - a) * t


def rot(yaw=0.0, pitch=0.0, roll=0.0):
    """Поворот, градусы: roll вокруг z, затем pitch вокруг x, затем yaw вокруг y (против часовой сверху)."""
    a, b, c = (math.radians(v) for v in (yaw, pitch, roll))
    Y = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    X = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
    Z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return Y @ X @ Z


class Item:
    def __init__(self, name, seed=1, lod=0):
        self.name, self.lod = name, lod
        self.rng = random.Random(seed)
        self.V, self.N = [], []  # вершины и нормали (вершины элементов не общие — излом между ними чёткий)
        self.F = []  # (индексы, uv, материал, узел)
        self.stack = [(np.eye(3), np.zeros(3))]
        self.mat, self.node = 0, 'body'
        self.nodes = {'body': (0.0, 0.0, 0.0)}  # подвижные части: имя → ось вращения (крышка сундука)
        self.points = {}  # метки для кода: tip, mid у оружия

    # ---------- переносы ----------
    @contextmanager
    def at(self, x=0.0, y=0.0, z=0.0, yaw=0.0, pitch=0.0, roll=0.0, s=1.0):
        R, t = self.stack[-1]
        self.stack.append((R @ rot(yaw, pitch, roll) * s, R @ np.array([x, y, z], float) + t))
        try:
            yield self
        finally:
            self.stack.pop()

    @contextmanager
    def part(self, node=None, mat=None, pivot=None):
        old = self.node, self.mat
        if node is not None:
            self.node = node
            self.nodes.setdefault(node, tuple(float(q) for q in self.T([pivot or (0, 0, 0)])[0]))
        if mat is not None:
            self.mat = mat
        try:
            yield self
        finally:
            self.node, self.mat = old

    def T(self, pts):
        R, t = self.stack[-1]
        return np.asarray(pts, float) @ R.T + t

    # ---------- сетка ----------
    def add(self, verts, faces, uvs, sw, flat=False):
        """uvs — на грань список (u, v) в клетке sw (sw — имя или список имён по граням). flat — грани без сглаживания."""
        P = self.T(verts)
        if flat:
            nv, nf = [], []
            for f in faces:
                nf.append(list(range(len(nv), len(nv) + len(f))))
                nv += [P[i] for i in f]
            P, faces = np.array(nv), nf
        N = np.zeros_like(P)
        keep = []
        for k, f in enumerate(faces):
            q = P[f]
            n = np.cross(q - q[0], np.roll(q, -1, 0) - q[0]).sum(0) / 2
            a = np.linalg.norm(n)
            if a < 1e-9:
                continue
            N[f] += n * a  # вес — площадь в квадрате: лицо бруска плоское, закругляется только фаска
            keep.append(k)
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
        base = len(self.V)
        self.V += list(P)
        self.N += list(N)
        for k in keep:
            c = sw if isinstance(sw, str) else sw[k]
            self.F.append(([base + i for i in faces[k]], [swatch.uv(c, u, v) for u, v in uvs[k]], self.mat, self.node))

    def leafy(self, verts, faces, uvs, sw):
        """Тонкое, видно с обеих сторон (травинка, лист, фестон): вторая сторона — своими вершинами, иначе нормали гасят друг друга."""
        self.add(verts, faces, uvs, sw)
        P = np.asarray(verts, float)
        q = P[faces[0]]
        n = np.cross(q - q[0], np.roll(q, -1, 0) - q[0]).sum(0)
        verts = P - n / max(np.linalg.norm(n), 1e-12) * .0015  # изнанка на волос глубже: грани не мерцают
        self.add(verts, [f[::-1] for f in faces], [u[::-1] for u in uvs], sw)

    def hexa(self, P, sw, b=0.012, grain=None, drop=()):
        """Брусок по 8 углам P[i + 2j + 4k] с фаской b. sw — клетка или {'x+': …, '*': …}; grain — ось волокон 0/1/2."""
        P = np.asarray(P, float)
        L = [np.linalg.norm(P[[1, 3, 5, 7]] - P[[0, 2, 4, 6]], axis=1).mean(), np.linalg.norm(P[[2, 3, 6, 7]] - P[[0, 1, 4, 5]], axis=1).mean(),
             np.linalg.norm(P[[4, 5, 6, 7]] - P[[0, 1, 2, 3]], axis=1).mean()]
        if grain is None:
            grain = int(np.argmax(L))
        if self.lod:
            b = 0
        b = min(b, min(L) * 0.32)
        d = [b / max(q, 1e-6) for q in L]

        def point(t):  # трилинейно внутри бруска
            x, y, z = t
            return sum(P[i + 2 * j + 4 * k] * (x if i else 1 - x) * (y if j else 1 - y) * (z if k else 1 - z) for i in (0, 1) for j in (0, 1) for k in (0, 1))
        V, idx = [], {}
        for c in range(8):
            s = (c & 1, c >> 1 & 1, c >> 2 & 1)
            for ax in (range(3) if b else (0,)):  # вершина на грани ax: по двум другим осям отступ на фаску
                t = [(s[q] if q == ax or not b else (1 - d[q] if s[q] else d[q])) for q in range(3)]
                idx[c, ax] = len(V)
                V.append(point(t))
        gi = (lambda c, ax: idx[c, ax]) if b else (lambda c, ax: idx[c, 0])
        F, U, S = [], [], []
        for ax in range(3):
            o = [q for q in range(3) if q != ax]
            u = grain if grain in o else max(o, key=lambda q: L[q])
            v = next(q for q in o if q != u)
            for side in (0, 1):
                key = 'xyz'[ax] + '-+'[side]
                if key in drop:
                    continue
                cs = [(side << ax) | (p << o[0]) | (q << o[1]) for p, q in ((0, 0), (1, 0), (1, 1), (0, 1))]
                if (side == 1) == (ax == 1):
                    cs.reverse()
                F.append([gi(c, ax) for c in cs])
                U.append([((c >> u) & 1, (c >> v) & 1) for c in cs])
                S.append(sw if isinstance(sw, str) else sw.get(key, sw['*']))
        if b:
            main = sw if isinstance(sw, str) else sw['*']
            for ax in range(3):  # рёбра вдоль ax
                p, q = [k for k in range(3) if k != ax]
                for a in (0, 1):
                    for c in (0, 1):
                        lo = (a << p) | (c << q)
                        hi = lo | (1 << ax)
                        f = [gi(lo, p), gi(hi, p), gi(hi, q), gi(lo, q)]
                        if (a ^ c) ^ (ax == 1):
                            f.reverse()
                        F.append(f)
                        g = [(0, a), (1, a), (1, a), (0, a)] if ax == grain else [(a, 0), (a, 1), (a, 1), (a, 0)]
                        U.append(g)
                        S.append(main)
            for c in range(8):
                f = [gi(c, 0), gi(c, 1), gi(c, 2)]
                if bin(c).count('1') % 2 == 0:
                    f.reverse()
                F.append(f)
                U.append([((c >> grain) & 1, 0.5)] * 3)
                S.append(main)
        self._orient(V, F, U)
        self.add(V, F, U, S)

    @staticmethod
    def _orient(V, F, U):
        """Разворачивает грани выпуклого тела наружу."""
        V = np.asarray(V)
        c = V.mean(0)
        for k, f in enumerate(F):
            q = V[f]
            n = np.cross(q - q[0], np.roll(q, -1, 0) - q[0]).sum(0)
            if n @ (q.mean(0) - c) < 0:
                F[k], U[k] = f[::-1], U[k][::-1]

    def box(self, x0, x1, y0, y1, z0, z1, sw, b=0.012, grain=None, drop=(), jit=0.0):
        P = [((x0, x1)[i], (y0, y1)[j], (z0, z1)[k]) for k in (0, 1) for j in (0, 1) for i in (0, 1)]
        if jit and self.lod < 2:
            P = [[c + self.rng.uniform(-jit, jit) for c in p] for p in P]
        self.hexa(P, sw, b, grain, drop)

    def beam(self, a, c, w, h=None, sw='timber_a', b=0.012, up=(0, 1, 0), w1=None, h1=None, drop=()):
        """Брус от точки a к точке c: w — вбок, h — по up; w1, h1 — сечение на конце."""
        h = w if h is None else h
        w1, h1 = w if w1 is None else w1, h if h1 is None else h1
        a, c, up = (np.asarray(q, float) for q in (a, c, up))
        d = (c - a) / np.linalg.norm(c - a)
        s = np.cross(d, up)
        if np.linalg.norm(s) < 1e-3:
            s = np.cross(d, (0, 0, 1))
        s /= np.linalg.norm(s)
        t = np.cross(s, d)
        P = []
        for k in (0, 1):
            for j in (0, 1):
                for i in (0, 1):
                    o, ww, hh = (a, w, h) if i == 0 else (c, w1, h1)
                    P.append(o + s * ww * (k - .5) + t * hh * (j - .5))
        self.hexa(P, sw, b, 0, drop)

    def loft(self, rings, sw, uv=None, cap0=True, cap1=True, closed=True, flat=False, tile=1.0):
        """Сечения rings (кольца точек одного размера, против часовой со стороны конца) → оболочка. u — вокруг, v — вдоль."""
        n, m = len(rings[0]), len(rings)
        V = [p for r in rings for p in r]
        F, U = [], []
        for j in range(m - 1):
            for i in range(n if closed else n - 1):
                k = (i + 1) % n
                F.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
                if uv:
                    U.append([uv(i / n, j / (m - 1)), uv((i + 1) / n, j / (m - 1)), uv((i + 1) / n, (j + 1) / (m - 1)), uv(i / n, (j + 1) / (m - 1))])
                else:  # клетка вокруг tile раз туда и обратно — без шва
                    w = [abs(((q * tile * 2) % 2) - 1) for q in (i / n, (i + 1) / n)]
                    U.append([(w[0], j / (m - 1)), (w[1], j / (m - 1)), (w[1], (j + 1) / (m - 1)), (w[0], (j + 1) / (m - 1))])
        self.add(V, F, U, sw, flat)
        for on, r, rev in ((cap0, rings[0], True), (cap1, rings[-1], False)):
            if on:
                self.fan(r, on if isinstance(on, str) else sw, rev)

    def fan(self, r, sw, rev=False):
        """Крышка по выпуклому контуру."""
        r = np.asarray(r, float)
        c = r.mean(0)
        e = r - c
        k = max(np.linalg.norm(e, axis=1).max(), 1e-6) * 2
        a = e[0] / max(np.linalg.norm(e[0]), 1e-6)
        n = np.cross(e, np.roll(e, -1, 0)).sum(0)
        t = np.cross(n / max(np.linalg.norm(n), 1e-9), a)
        f, u = list(range(len(r))), [(0.5 + q @ a / k, 0.5 + q @ t / k) for q in e]
        self.add(r, [f[::-1] if rev else f], [u[::-1] if rev else u], sw)

    def lathe(self, prof, n, sw, cap0=False, cap1=False, tile=1.0, flat=False, wob=0.0, seed=0, uv=None):
        """Точёная форма: prof [(радиус, y)] снизу вверх. wob — неровность радиуса (доля)."""
        if self.lod:
            n = max(5, int(n * (0.62 if self.lod == 1 else 0.4)))
        rr = random.Random(seed)
        ph = [(rr.uniform(0, 6.3), rr.uniform(0, 6.3)) for _ in prof]
        rings = []
        for (r, y), (p, q) in zip(prof, ph):
            ring = []
            for i in range(n):
                a = 2 * PI * i / n
                k = r * (1 + wob * (0.6 * math.sin(2 * a + p) + 0.4 * math.sin(3 * a + q)))
                ring.append((k * math.sin(a), y, k * math.cos(a)))
            rings.append(ring)
        self.loft(rings, sw, uv, cap0, cap1, tile=tile, flat=flat)

    def tube(self, path, r, sw, n=6, r1=None, cap=True, tile=1.0, flatten=1.0, up=(0, 1, 0)):
        """Труба по точкам path. r — радиус или функция(t 0..1); flatten — сплющить по второй оси."""
        if self.lod:
            n = max(3, n - 2 * self.lod)
        P = np.asarray(path, float)
        m = len(P)
        T = np.gradient(P, axis=0) if m > 2 else np.repeat((P[1:] - P[:1]), 2, 0)
        T /= np.linalg.norm(T, axis=1, keepdims=True)
        s = np.cross(T[0], up)
        if np.linalg.norm(s) < 1e-2:
            s = np.cross(T[0], (0.3, 0.1, 1))
        rings = []
        for j in range(m):
            s = s - T[j] * (s @ T[j])
            s /= np.linalg.norm(s)
            q = np.cross(T[j], s)
            t = j / (m - 1)
            rad = r(t) if callable(r) else (r if r1 is None else lerp(r, r1, t))
            rings.append([P[j] + rad * (math.cos(2 * PI * i / n) * s + math.sin(2 * PI * i / n) * flatten * q) for i in range(n)])
        self.loft(rings, sw, None, cap, cap, tile=tile)

    def ring(self, R, r, sw, n=16, m=6, sx=1.0):
        """Кольцо (тор) в плоскости xy; sx — сплющить поперёк."""
        if self.lod:
            n, m = max(6, n // 2), 4
        V, F, U = [], [], []
        for i in range(n):
            a = 2 * PI * i / n
            for j in range(m):
                b = 2 * PI * j / m
                k = R + r * math.cos(b)
                V.append((k * math.cos(a), k * math.sin(a), r * sx * math.sin(b)))
                F.append([i * m + j, (i + 1) % n * m + j, (i + 1) % n * m + (j + 1) % m, i * m + (j + 1) % m])
                U.append([(j / m, .2), (j / m, .8), ((j + 1) / m, .8), ((j + 1) / m, .2)])
        self.add(V, F, U, sw)

    def ball(self, r, sw, n=8, m=5, sy=1.0, sz=1.0, wob=0.0, seed=0):
        """Шар-заготовка для плодов, хлеба, камней; ноль — середина."""
        if self.lod:
            n, m = max(5, n - 2), max(3, m - 2)
        rr = random.Random(seed)
        V, F, U = [(0, -r * sy, 0)], [], []
        for j in range(1, m):
            a = PI * j / m
            for i in range(n):
                b = 2 * PI * i / n
                k = r * (1 + rr.uniform(-wob, wob))
                V.append((k * math.sin(a) * math.sin(b), -k * sy * math.cos(a), k * sz * math.sin(a) * math.cos(b)))
        V.append((0, r * sy, 0))
        top = len(V) - 1
        w = lambda i: abs(((i / n * 2) % 2) - 1)  # noqa: E731
        for i in range(n):
            k = (i + 1) % n
            F.append([0, 1 + k, 1 + i])
            U.append([(.5, 0), (w(i + 1), 1 / m), (w(i), 1 / m)])
            for j in range(m - 2):
                a, b = 1 + j * n, 1 + (j + 1) * n
                F.append([a + i, a + k, b + k, b + i])
                U.append([(w(i), (j + 1) / m), (w(i + 1), (j + 1) / m), (w(i + 1), (j + 2) / m), (w(i), (j + 2) / m)])
            a = 1 + (m - 2) * n
            F.append([a + i, a + k, top])
            U.append([(w(i), 1 - 1 / m), (w(i + 1), 1 - 1 / m), (.5, 1)])
        self.add(V, F, U, sw)

    def plate(self, pts, z0, z1, sw, b=0.0, side=None, uvbox=None, back=True, turn=False):
        """Плита по контуру pts [(x, y)] против часовой; лицо к +z, фаска b по лицу (и по изнанке, если она есть)."""
        pts = [tuple(p) for p in pts]
        if sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts))) < 0:
            pts.reverse()
        n = len(pts)
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        x0, x1, y0, y1 = uvbox or (min(xs), max(xs), min(ys), max(ys))

        def uv(p):
            u, v = (p[0] - x0) / max(x1 - x0, 1e-6), (p[1] - y0) / max(y1 - y0, 1e-6)
            return (v, u) if turn else (u, v)
        if self.lod:
            b = 0
        tri = earclip(pts)
        inner = inset(pts, b) if b else pts
        for z, face, on in ((z1, 1, True), (z0, -1, back)):
            if on:
                V = [(p[0], p[1], z) for p in inner]
                F = [list(t) if face > 0 else list(t)[::-1] for t in tri]
                self.add(V, F, [[uv(inner[i]) for i in f] for f in F], sw)
        loops = [(inner, z0)] * bool(b and back) + [(pts, z0 + (b if b and back else 0)), (pts, z1 - b)] + [(inner, z1)] * bool(b)
        V = [(p[0], p[1], z) for q, z in loops for p in q]
        F, U = [], []
        for j in range(len(loops) - 1):
            for i in range(n):
                k = (i + 1) % n
                F.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
                U.append([uv(pts[i]), uv(pts[k]), uv(pts[k]), uv(pts[i])] if side is None else [(.15, .3), (.85, .3), (.85, .7), (.15, .7)])
        self.add(V, F, U, side or sw, flat=n < 9)

    def sheet(self, fn, nu, nv, sw, uv=None, thick=0.0, sw_in=None, edge=True):
        """Полотно: fn(u, v) → точка. thick — толщина ткани (изнанка своей клеткой sw_in)."""
        if self.lod:
            nu, nv = max(1, round(nu / (2 * self.lod))), max(1, round(nv / (2 * self.lod)))
        P = np.array([[fn(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)], float)
        idx = lambda i, j: j * (nu + 1) + i  # noqa: E731
        uv = uv or (lambda u, v: (u, v))
        F, U = [], []
        for j in range(nv):
            for i in range(nu):
                F.append([idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)])
                U.append([uv(i / nu, j / nv), uv((i + 1) / nu, j / nv), uv((i + 1) / nu, (j + 1) / nv), uv(i / nu, (j + 1) / nv)])
        A = P.reshape(-1, 3)
        self.add(A, F, U, sw)
        if not thick:
            return
        N = np.zeros_like(A)
        for f in F:
            q = A[f]
            N[f] += np.cross(q[2] - q[0], q[3] - q[1])
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        B = A - N * thick
        self.add(B, [f[::-1] for f in F], [u[::-1] for u in U], sw_in or sw)
        if edge and self.lod == 0:
            rim = [idx(i, 0) for i in range(nu)] + [idx(nu, j) for j in range(nv)] + [idx(i, nv) for i in range(nu, 0, -1)] + [idx(0, j) for j in range(nv, 0, -1)]
            m = len(rim)
            V = [A[i] for i in rim] + [B[i] for i in rim]
            self.add(V, [[(k + 1) % m, k, m + k, m + (k + 1) % m] for k in range(m)], [[(.5, .5)] * 4] * m, sw, flat=True)

    # ---------- итог ----------
    def tris(self):
        return sum(len(f[0]) - 2 for f in self.F)

    def bounds(self):
        used = sorted({i for f in self.F for i in f[0]})
        P = np.array(self.V)[used]
        return P.min(0), P.max(0)


# ------------------------------------------------------------------ контуры
def _area(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def earclip(pts):
    """Треугольники контура против часовой (можно вогнутый)."""
    idx, out, guard = list(range(len(pts))), [], 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        best = None
        for k in range(len(idx)):
            a, b, c = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            s = _area(pts[a], pts[b], pts[c])
            if s <= 1e-12:
                continue
            if any(_area(pts[a], pts[b], pts[q]) >= -1e-12 and _area(pts[b], pts[c], pts[q]) >= -1e-12 and _area(pts[c], pts[a], pts[q]) >= -1e-12
                   for q in idx if q not in (a, b, c)):
                continue
            d = math.dist(pts[a], pts[c])
            if best is None or d < best[0]:
                best = (d, k)
        k = best[1] if best else 0
        out.append((idx[k - 1], idx[k], idx[(k + 1) % len(idx)]))
        idx.pop(k)
    out.append(tuple(idx))
    return out


def inset(pts, b):
    """Контур, сдвинутый внутрь на b."""
    n, out = len(pts), []
    for i in range(n):
        p, a, c = pts[i], pts[i - 1], pts[(i + 1) % n]
        e0, e1 = (p[0] - a[0], p[1] - a[1]), (c[0] - p[0], c[1] - p[1])
        l0, l1 = math.hypot(*e0) or 1, math.hypot(*e1) or 1
        n0, n1 = (-e0[1] / l0, e0[0] / l0), (-e1[1] / l1, e1[0] / l1)
        k = b / max(1 + n0[0] * n1[0] + n0[1] * n1[1], 0.5)
        out.append((p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k))
    return out


def circle(r, n, x=0.0, y=0.0, a0=0.0):
    return [(x + r * math.cos(a0 + 2 * PI * i / n), y + r * math.sin(a0 + 2 * PI * i / n)) for i in range(n)]
