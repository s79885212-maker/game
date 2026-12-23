"""Ядро сеток для руин, кристаллов, водопада и мельницы: чистый Python + numpy, Blender не нужен.

Метры, координаты игры: x — вправо, y — вверх, z — на юг («лицо» объекта), ноль — точка на земле.

Sculpt собирает модель из простых форм: тёсаный камень с фаской и сколами (block), точёная колонна с канелюрами (loft),
скруглённый валун (rock), кристалл (crystal), плита по контуру (plate), кольцо, лента, лист. Уровень подробности lod строит
сам генератор: 0 — фаски, сколы, мелочь; 1 — те же камни плоскими гранями; 2 — только массы.
Цвет — клетка общего атласа (ratlas.py). Светлая фаска по рёбрам камня — рисованный блик, как мазок кистью.

Материалов три: 'stone' — обычный, 'glow' — та же картинка, но светится (кристаллы, золото, руны), 'flow' — бегущая вода.
"""
import json
import math
import os
import random
import struct
from contextlib import contextmanager

import numpy as np

import ratlas

PI = math.pi
MATERIALS = {'stone': 'Ruins', 'glow': 'RuinsGlow', 'flow': 'RuinsFlow'}


def lerp(a, b, t):
    return a + (b - a) * t


def add(a, b, k=1.0):
    return (a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k)


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def unit(a):
    n = math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2) or 1.0
    return (a[0] / n, a[1] / n, a[2] / n)


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def turn(yaw=0.0, pitch=0.0, roll=0.0):
    """Поворот: roll вокруг z, потом pitch вокруг x, потом yaw вокруг y (градусы, против часовой со стороны оси)."""
    (cy, sy), (cp, sp), (cr, sr) = [(math.cos(math.radians(a)), math.sin(math.radians(a))) for a in (yaw, pitch, roll)]
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    X = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    Z = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return Y @ X @ Z


class Sculpt:
    def __init__(self, name, seed=1, lod=0):
        self.name, self.lod = name, lod
        self.web = False  # модель для песочницы (.glb): у водопада дальние уровни не такие, как для Unity
        self.rng = random.Random(seed)
        self.V, self.F = [], []  # F: (индексы, uv, материал)
        self.stack = []
        self.mat = 'stone'
        self.part = ''  # имя отдельного узла в файле (крылья мельницы)

    # ---------- где строим ----------
    @contextmanager
    def at(self, x=0.0, y=0.0, z=0.0, yaw=0.0, pitch=0.0, roll=0.0, scale=1.0, warp=None):
        M = turn(yaw, pitch, roll) * scale
        o = (x, y, z)

        def f(p):
            if warp:
                p = warp(p)
            return tuple(float(o[i] + M[i][0] * p[0] + M[i][1] * p[1] + M[i][2] * p[2]) for i in range(3))
        self.stack.append(f)
        try:
            yield self
        finally:
            self.stack.pop()

    @contextmanager
    def using(self, mat):
        was, self.mat = self.mat, mat
        try:
            yield self
        finally:
            self.mat = was

    def T(self, p):
        for f in reversed(self.stack):
            p = f(p)
        return p

    # ---------- общая укладка граней ----------
    def add(self, verts, faces, uvs, flat=False):
        """faces — выпуклые многоугольники (против часовой снаружи), uvs — готовые координаты атласа."""
        P = [self.T(p) for p in verts]
        base = len(self.V)
        if not flat:
            self.V += P
        for f, uv in zip(faces, uvs):
            keep = []
            for i, t in zip(f, uv):
                if keep and math.dist(P[i], P[keep[-1][0]]) < 1e-5:
                    continue
                keep.append((i, t))
            if len(keep) > 2 and math.dist(P[keep[0][0]], P[keep[-1][0]]) < 1e-5:
                keep.pop()
            if len(keep) < 3:
                continue
            if flat:
                b = len(self.V)
                self.V += [P[i] for i, _ in keep]
                idx = list(range(b, b + len(keep)))
            else:
                idx = [base + i for i, _ in keep]
            self.F.append((idx, [t for _, t in keep], self.mat, self.part))

    # ---------- тёсаный камень ----------
    def hexa(self, P, sw, bevel=0.03, chip=0.0, drop=(), edge='hi', flat=False):
        """Шестигранник по углам P[i + 2j + 4k]: i — вдоль x, j — вверх, k — к зрителю. chip — доля сколотых углов.
        sw — клетка или словарь по сторонам {'c+': …, '*': …}; drop — каких граней нет (не видно)."""
        if self.lod >= 1:
            bevel = 0.0
        if self.lod >= 2 and max(math.dist(P[0], P[q]) for q in (1, 2, 4)) < 0.45:
            return
        rng = self.rng
        name = (lambda s: sw.get(s, sw['*'])) if isinstance(sw, dict) else (lambda s: sw)
        if edge == 'hi' and name('*').startswith(('stone', 'wet')):  # серый камень — серый блик
            edge = 'stone_a'
        L = {'a': math.dist(P[0], P[1]), 'b': math.dist(P[0], P[2]), 'c': math.dist(P[0], P[4])}
        ax = 'abc'

        def corner_uv(c, axis, du=0.0, dv=0.0):
            """uv угла c на грани, перпендикулярной axis: длинная сторона грани — вдоль u."""
            q = [k for k in ax if k != axis]
            u, v = (q[0], q[1]) if (L[q[0]] >= L[q[1]] or axis != 'b' and False) else (q[1], q[0])
            bit = {'a': c & 1, 'b': c >> 1 & 1, 'c': c >> 2 & 1}
            return bit[u], bit[v]
        sides = {'a-': (0, 4, 6, 2), 'a+': (1, 3, 7, 5), 'b-': (0, 1, 5, 4), 'b+': (2, 6, 7, 3), 'c-': (0, 2, 3, 1), 'c+': (4, 5, 7, 6)}
        if bevel <= 0:
            for s, q in sides.items():
                if s in drop:
                    continue
                self.add([P[i] for i in q], [(0, 1, 2, 3)], [[ratlas.uv(name(s), *corner_uv(i, s[0])) for i in q]], flat=True)
            return
        d, E = [], []
        for c in range(8):
            e = [sub(P[c ^ b], P[c]) for b in (1, 2, 4)]
            ln = [math.sqrt(sum(t * t for t in v)) or 1e-6 for v in e]
            E.append([(v[0] / l, v[1] / l, v[2] / l) for v, l in zip(e, ln)])
            k = bevel * rng.uniform(.75, 1.25)
            if chip and rng.random() < chip:
                k = min(min(ln) * rng.uniform(.14, .30), .16)
            d.append(min(k, min(ln) * .42))
        V, at = [], {}
        for c in range(8):
            for a in range(3):
                u, v = [q for q in range(3) if q != a]
                at[c, a] = len(V)
                V.append(add(add(P[c], E[c][u], d[c]), E[c][v], d[c]))
        F, U = [], []
        for s, q in sides.items():
            if s in drop:
                continue
            a = ax.index(s[0])
            F.append([at[c, a] for c in q])
            U.append([ratlas.uv(name(s), *corner_uv(c, s[0])) for c in q])

        def hidden(*ss):
            return all(s in drop for s in ss)
        light = [ratlas.uv(edge, .5 + .3 * math.cos(t), .5 + .3 * math.sin(t)) for t in (0, 1.6, 3.1, 4.7)]
        cen = tuple(sum(p[i] for p in P) / 8 for i in range(3))
        for a in range(3):  # рёбра
            u, v = [q for q in range(3) if q != a]
            for bu in (0, 1):
                for bv in (0, 1):
                    if hidden(ax[u] + '-+'[bu], ax[v] + '-+'[bv]):
                        continue
                    c0 = (bu << u) | (bv << v)
                    c1 = c0 | (1 << a)
                    f = [at[c0, u], at[c1, u], at[c1, v], at[c0, v]]
                    F.append(self._out(V, f, cen))
                    U.append(light)
        for c in range(8):
            if hidden(*(ax[k] + '-+'[c >> k & 1] for k in range(3))):
                continue
            F.append(self._out(V, [at[c, 0], at[c, 1], at[c, 2]], cen))
            U.append(light[:3])
        self.add(V, F, U)

    @staticmethod
    def _out(V, f, cen):
        a, b, c = V[f[0]], V[f[1]], V[f[2]]
        n = cross(sub(b, a), sub(c, a))
        m = tuple(sum(V[i][k] for i in f) / len(f) - cen[k] for k in range(3))
        return f if n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0 else f[::-1]

    def box(self, x0, x1, y0, y1, z0, z1, sw, bevel=0.03, chip=0.0, drop=(), jit=0.0, edge='hi'):
        P = []
        for k in (z0, z1):
            for j in (y0, y1):
                for i in (x0, x1):
                    P.append(tuple(t + (self.rng.uniform(-jit, jit) if jit and self.lod < 2 else 0) for t in (i, j, k)))
        self.hexa(P, sw, bevel, chip, drop, edge)

    def wedge(self, r0, r1, a0, a1, y0, y1, sw, bevel=0.03, chip=0.0, drop=(), r0t=None, r1t=None, n=1):
        """Камень кольцевой кладки: от радиуса r0 до r1, углы a0…a1 (градусы, 0 — на юг, + — к востоку), y0…y1. r0t, r1t — радиусы верха."""
        r0t, r1t = r0 if r0t is None else r0t, r1 if r1t is None else r1t
        for s in range(n):
            b0, b1 = lerp(a0, a1, s / n), lerp(a0, a1, (s + 1) / n)
            P = []
            for k in (0, 1):
                for j in (0, 1):
                    r = ((r0, r1), (r0t, r1t))[j][k]
                    for i in (b0, b1):
                        t = math.radians(i)
                        P.append((r * math.sin(t), (y0, y1)[j], r * math.cos(t)))
            self.hexa(P, sw, bevel, chip, drop)

    # ---------- плита по контуру ----------
    def plate(self, pts, k0, k1, sw, b=0.0, side=None, back=False, uvbox=None):
        """Плита по выпуклому или вогнутому контуру pts [(x, y)] от z = k0 до k1 с фаской b по лицу."""
        area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
        if area < 0:
            pts = pts[::-1]
        n = len(pts)
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        x0, x1, y0, y1 = uvbox or (min(xs), max(xs), min(ys), max(ys))
        q = lambda p: ratlas.uv(sw, (p[0] - x0) / max(x1 - x0, 1e-6), (p[1] - y0) / max(y1 - y0, 1e-6))
        if self.lod >= 1:
            b = 0.0
        inner = inset(pts, b) if b > 0 else pts
        tri = earcut(inner)
        self.add([(p[0], p[1], k1) for p in inner], tri, [[q(inner[i]) for i in t] for t in tri], flat=False)
        lt = [ratlas.uv('hi', .4, .4), ratlas.uv('hi', .6, .4), ratlas.uv('hi', .6, .6), ratlas.uv('hi', .4, .6)]
        side = side or sw
        sd = [ratlas.uv(side, .15, .3), ratlas.uv(side, .85, .3), ratlas.uv(side, .85, .7), ratlas.uv(side, .15, .7)]
        for i in range(n):
            j = (i + 1) % n
            z = k1
            if b > 0:
                self.add([(*pts[i], k1 - b), (*pts[j], k1 - b), (*inner[j], k1), (*inner[i], k1)], [(0, 1, 2, 3)], [lt], flat=True)
                z = k1 - b
            self.add([(*pts[i], k0), (*pts[j], k0), (*pts[j], z), (*pts[i], z)], [(0, 1, 2, 3)], [sd], flat=True)
        if back:
            self.add([(p[0], p[1], k0) for p in pts], [t[::-1] for t in earcut(pts)], [[q(pts[i]) for i in t[::-1]] for t in earcut(pts)])

    # ---------- тела вращения и рукава ----------
    def loft(self, rings, sw, closed=True, cap0=None, cap1=None, repeat=1, flat=False, vspan=None):
        """Сетка по кольцам точек (снизу вверх, против часовой, если смотреть сверху). sw — клетка или список клеток по поясам.
        cap — клетка торца."""
        n = len(rings[0])
        m = len(rings)
        V = [p for r in rings for p in r]
        F, U = [], []
        segs = n if closed else n - 1
        H = [0.0]
        for j in range(1, m):
            H.append(H[-1] + sum(math.dist(rings[j][i], rings[j - 1][i]) for i in range(n)) / n)
        for j in range(m - 1):
            c = sw[j] if isinstance(sw, (list, tuple)) else sw
            v0, v1 = (0, 1) if isinstance(sw, (list, tuple)) else (H[j] / H[-1], H[j + 1] / H[-1])
            for i in range(segs):
                k = (i + 1) % n
                F.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
                u = i * repeat / segs
                u0 = u - math.floor(u + 1e-9)
                u1 = u0 + repeat / segs
                if int(u) % 2:
                    u0, u1 = 1 - u0, 1 - u1
                u1 = max(0, min(1, u1))
                U.append([ratlas.uv(c, u0, v0), ratlas.uv(c, u1, v0), ratlas.uv(c, u1, v1), ratlas.uv(c, u0, v1)])
        self.add(V, F, U, flat=flat)
        for ring, c, up in ((rings[0], cap0, False), (rings[-1], cap1, True)):
            if c:
                cen = tuple(sum(p[k] for p in ring) / n for k in range(3))
                w = max(math.dist(p, cen) for p in ring) or 1
                ang = [2 * PI * i / n for i in range(n)]
                uv = [ratlas.uv(c, .5 + .48 * math.dist(p, cen) / w * math.sin(a), .5 + .48 * math.dist(p, cen) / w * math.cos(a)) for p, a in zip(ring, ang)]
                F = [((i, (i + 1) % n, n) if up else ((i + 1) % n, i, n)) for i in range(n)]
                uv.append(ratlas.uv(c, .5, .5))
                self.add(list(ring) + [cen], F, [[uv[i] for i in f] for f in F])

    def lathe(self, prof, sw, n=16, cx=0.0, cz=0.0, cap0=None, cap1=None, repeat=4, flat=False, phase=0.0):
        """Точёная форма вокруг вертикали: prof [(радиус, высота)] снизу вверх."""
        if self.lod == 1:
            n = max(6, n // 2 + 1)
        if self.lod >= 2:
            n = 6
            prof = [p for i, p in enumerate(prof) if i in (0, len(prof) - 1) or i % 2 == 0]
        rings = [[(cx + r * math.sin(2 * PI * i / n + phase), h, cz + r * math.cos(2 * PI * i / n + phase)) for i in range(n)] for r, h in prof]
        self.loft(rings, sw, cap0=cap0, cap1=cap1, repeat=repeat, flat=flat)

    def drum(self, r0, r1, y0, y1, sw, flutes=12, deep=.15, bevel=.028, jag=0.0, cap=None, spin=0.0, x=0.0, z=0.0):
        """Барабан колонны с канелюрами. jag — рваный верх (скол): размах высоты, м."""
        rng = self.rng
        if self.lod >= 2:
            flutes, deep, bevel = 3, 0.0, 0.0
        elif self.lod == 1:
            flutes, bevel = max(5, flutes // 2), 0.0
        n = flutes * 2
        wave = [rng.uniform(-1, 1) for _ in range(4)]

        def ring(r, y, k=1.0, top=False):
            out = []
            for i in range(n):
                a = 2 * PI * i / n + spin
                q = r * (1 - (deep if i % 2 else 0)) * k
                h = y
                if top and jag:
                    h += jag * (.55 * math.sin(a + wave[0] * 3) + .3 * math.sin(2 * a + wave[1] * 3) + (.28 * rng.uniform(-1, 1) if self.lod < 2 else 0))
                out.append((x + q * math.sin(a), h, z + q * math.cos(a)))
            return out
        rings, cells = [ring(r0, y0)], []
        if bevel:
            rings = [ring(r0, y0, .955), ring(r0, y0 + bevel)]
            cells = ['hi']
        cells.append(sw)
        if jag:
            rings.append(ring(r1, y1, top=True))
            self.loft(rings, cells, repeat=4)
            top = rings[-1]
            m = [(x + (p[0] - x) * .55, p[1] - abs(jag) * .3 + rng.uniform(-.3, .2) * jag, z + (p[2] - z) * .55) for p in top]
            self.loft([top, m], cap or 'hewn_a', cap1=cap or 'hewn_a', repeat=2, flat=True)
            return
        if bevel:
            rings += [ring(r1, y1 - bevel), ring(r1, y1, .955)]
            cells.append('hi')
        else:
            rings.append(ring(r1, y1))
        self.loft(rings, cells, repeat=4, cap1=cap)

    def tube(self, pts, rad, sw, n=5, closed=False, taper=None, cap=None, up=(0, 1, 0)):
        """Рукав вдоль точек pts; rad — радиус или функция доли пути."""
        if self.lod >= 1:
            n = max(3, n - 2)
        m = len(pts)
        rings = []
        for i, p in enumerate(pts):
            a = pts[(i - 1) % m] if closed or i else pts[0]
            b = pts[(i + 1) % m] if closed or i < m - 1 else pts[-1]
            t = unit(sub(b, a))
            side = cross(t, up)
            if sum(q * q for q in side) < 1e-4:
                side = cross(t, (1, 0, 0))
            side = unit(side)
            nor = cross(side, t)
            r = rad(i / max(m - 1, 1)) if callable(rad) else rad
            rings.append([add(add(p, side, -r * math.cos(2 * PI * k / n)), nor, r * math.sin(2 * PI * k / n)) for k in range(n)])
        if closed:
            rings.append(rings[0])
        self.loft(rings, sw, cap0=cap, cap1=cap, repeat=1)

    def hoop(self, R, w, d, sw, n=24, a0=0.0, a1=360.0, cap=None, flat=True, shape='gem', cells=None):
        """Кольцо в плоскости xy (лицом на +z): радиус R, ширина w, толщина d. shape 'gem' — гранёное ребром к зрителю,
        'slab' — плоская каменная шина с фаской. a0…a1 — дуга в градусах (0 — вправо, 90 — вверх)."""
        full = abs(a1 - a0) >= 359.9
        if self.lod == 1:
            n = max(4, n * 2 // 3)
        if self.lod >= 2:
            n = max(4, n // 3)
        if shape == 'gem' or self.lod >= 2:
            sec = [(-w / 2, 0), (0, d / 2), (w / 2, 0), (0, -d / 2)]
        else:
            b = min(w, d) * .16
            sec = [(-w / 2, d / 2 - b), (-w / 2 + b, d / 2), (w / 2 - b, d / 2), (w / 2, d / 2 - b), (w / 2, -d / 2 + b), (w / 2 - b, -d / 2), (-w / 2 + b, -d / 2), (-w / 2, -d / 2 + b)]
        m = len(sec)
        rings = []
        for i in range(n + (0 if full else 1)):
            a = math.radians(a0 + (a1 - a0) * i / n)
            rings.append([((R + r) * math.cos(a), (R + r) * math.sin(a), z) for r, z in sec])
        N = len(rings)
        V = [p for r in rings for p in r]
        F, U = [], []
        for i in range(n):
            j = (i + 1) % N
            for k in range(m):
                q = (k + 1) % m
                c = cells[k % len(cells)] if cells else ('hi' if shape == 'slab' and k in (0, 2, 4, 6) and self.lod < 2 else sw)
                F.append((i * m + k, i * m + q, j * m + q, j * m + k))
                U.append([ratlas.uv(c, 0, k % 2), ratlas.uv(c, 0, 1 - k % 2), ratlas.uv(c, 1, 1 - k % 2), ratlas.uv(c, 1, k % 2)])
        # лицо наружу: проверяем первую грань
        c = tuple(sum(rings[0][k][q] for k in range(m)) / m for q in range(3))
        f0 = self._out(V, list(F[0]), tuple((c[q] + sum(rings[1][k][q] for k in range(m)) / m) / 2 for q in range(3)))
        if tuple(f0) != tuple(F[0]):
            F, U = [f[::-1] for f in F], [u[::-1] for u in U]
        self.add(V, F, U, flat=flat)
        if not full:
            for r in (rings[0], rings[-1]):
                other = rings[1] if r is rings[0] else rings[-2]
                cen = tuple(sum(p[q] for p in other) / m for q in range(3))
                f = self._out(r, list(range(m)), cen)
                self.add(r, [f], [[ratlas.uv(cap or sw, .5 + .4 * math.cos(2 * PI * i / m), .5 + .4 * math.sin(2 * PI * i / m)) for i in f]], flat=True)

    def lathe_z(self, x, y, z, r, sw, n=6):
        """Заклёпка: гранёная шляпка лицом на +z."""
        V = [(x + r * math.cos(2 * PI * i / n), y + r * math.sin(2 * PI * i / n), z) for i in range(n)] + [(x, y, z + r * .7)]
        self.add(V, [(i, (i + 1) % n, n) for i in range(n)], [[ratlas.uv(sw, .2, .2), ratlas.uv(sw, .8, .2), ratlas.uv(sw, .5, .8)]] * n)

    # ---------- валун ----------
    def rock(self, x, y, z, sx, sy, sz, sw, seed=None, cuts=9, top=None, detail=2, sink=0.0, round_=.045, crag=False):
        """Глыба: шар, обтёсанный cuts плоскостями, рёбра мягкие. sx, sy, sz — полуразмеры; top — клетка для граней,
        смотрящих вверх (мох, светлый камень); crag — столб скалы вместо валуна."""
        rng = random.Random(self.rng.random() if seed is None else seed)
        lv = max(0, detail - self.lod)
        dirs, tris = ico(lv)
        if crag:  # скальный столб: грани почти отвесные, верх скошен
            ph = rng.uniform(0, 1)
            pl = [(unit((math.sin(2 * PI * (i + ph + rng.uniform(-.25, .25)) / 7), rng.uniform(-.12, .30), math.cos(2 * PI * (i + ph + rng.uniform(-.2, .2)) / 7))), rng.uniform(.62, .84)) for i in range(7)]
            pl += [(unit((rng.uniform(-.5, .5), 1, rng.uniform(-.1, .7))), rng.uniform(.70, .86)), (unit((rng.uniform(-.8, .8), 1, rng.uniform(.3, 1))), rng.uniform(.80, .92)), ((0, -1, 0), .9)]
            cuts = len(pl)
        else:
            pl = [(unit((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))), rng.uniform(.58, .86)) for _ in range(cuts)]
        N = np.array([p[0] for p in pl])
        H = np.array([p[1] for p in pl])
        D = np.array(dirs)
        dot = D @ N.T
        r = np.where(dot > .05, H / np.maximum(dot, .05), 9.0)
        r = np.concatenate([r, np.full((len(D), 1), 1.3 if crag else 1.0)], 1)
        k = 1 / max(round_, .01)
        rad = -np.log(np.exp(-k * r).sum(1)) / k  # мягкий минимум — скруглённые рёбра
        P = D * rad[:, None] * np.array([sx, sy, sz]) + np.array([x, y, z])
        if sink:
            P[:, 1] = np.maximum(P[:, 1], sink)
        # грань глыбы — какая плоскость её срезала: внутри грани гладко, между гранями — чёткое ребро
        cut = r.argmin(1)
        shade = [rng.uniform(-.12, .12) for _ in range(cuts + 1)]
        V, F, U, at = [], [], [], {}
        for t in tris:
            ids = [int(cut[i]) for i in t]
            k = max(set(ids), key=ids.count)
            a, b, c = (P[i] for i in t)
            n = unit(cross(sub(b, a), sub(c, a)))
            cell = top if top and (N[k][1] if k < cuts else n[1]) > .55 else sw
            f = []
            for i in t:
                if (i, k) not in at:
                    at[i, k] = len(V)
                    V.append(tuple(float(q) for q in P[i]))
                f.append(at[i, k])
            m = N[k] if k < cuts else n
            if abs(m[1]) < .75:
                l = math.hypot(m[0], m[2]) or 1
                uv = [(((P[i][0] - x) / sx * m[2] - (P[i][2] - z) / sz * m[0]) / l, (P[i][1] - y) / sy) for i in t]
            else:
                uv = [((P[i][0] - x) / sx, (P[i][2] - z) / sz) for i in t]
            F.append(f)
            U.append([ratlas.uv(cell, .5 + .40 * p + shade[k], .5 + .40 * q + shade[k]) for p, q in uv])
        self.add(V, F, U)

    # ---------- кристалл ----------
    def crystal(self, h, r, sides=6, tip=.3, cells=('cr_c', 'cr_b', 'cr_d', 'cr_c', 'cr_a', 'cr_d'), low=0.0, both=False, squash=1.0):
        """Огранённая призма вдоль +y от low до h: к концу сходится в скошенное остриё, у корня чуть уже. both — острая с двух концов."""
        rng = self.rng
        if self.lod >= 2:
            sides = 4
        ph = rng.uniform(0, 1)
        a = [ph + 2 * PI * i / sides for i in range(sides)]
        rr = [r * rng.uniform(.9, 1.1) for _ in range(sides)]
        ring = lambda k, y, w=0.0: [(k * q * math.sin(t), y + w * math.cos(t - ph), k * q * math.cos(t) * squash) for q, t in zip(rr, a)]
        top = (rng.uniform(-.2, .2) * r, h, rng.uniform(-.2, .2) * r)
        span = h - low
        y1 = h - tip * span
        rings = [ring(.78, low), ring(1.0, y1, .10 * tip * span)]
        bot = None
        if both:
            bot = (0, low, 0)
            rings[0] = ring(.9, low + tip * span * .8, .08 * tip * span)
        V = rings[0] + rings[1] + [top] + ([bot] if bot else [])
        F, U = [], []
        for i in range(sides):
            j = (i + 1) % sides
            c = cells[i % len(cells)]
            F.append((i, j, sides + j, sides + i))
            U.append([ratlas.uv(c, 0, 0), ratlas.uv(c, 1, 0), ratlas.uv(c, 1, .7), ratlas.uv(c, 0, .7)])
            c = cells[(i + 1) % len(cells)]
            F.append((sides + i, sides + j, 2 * sides))
            U.append([ratlas.uv(c, 0, .7), ratlas.uv(c, 1, .7), ratlas.uv(c, .5, 1)])
            if bot:
                F.append((j, i, 2 * sides + 1))
                U.append([ratlas.uv(c, 1, .3), ratlas.uv(c, 0, .3), ratlas.uv(c, .5, 0)])
        self.add(V, F, U, flat=True)

    def gem(self, w, h, d, cells=('au_a', 'au_b', 'au_c', 'au_b')):
        """Ромб-октаэдр: ширина w, высота h, толщина d, середина в нуле."""
        V = [(0, h / 2, 0), (0, -h / 2, 0), (w / 2, 0, 0), (0, 0, d / 2), (-w / 2, 0, 0), (0, 0, -d / 2)]
        F, U = [], []
        for i in range(4):
            a, b = 2 + i, 2 + (i + 1) % 4
            for apex, f in ((0, (0, a, b)), (1, (1, b, a))):
                f = self._out(V, list(f), (0, 0, 0))
                F.append(f)
                c = cells[(i + (apex and 2)) % len(cells)]
                U.append([ratlas.uv(c, .5, 1 if q == 0 else 0) if q < 2 else ratlas.uv(c, 0 if q == a else 1, .5) for q in f])
        self.add(V, F, U, flat=True)

    # ---------- руны ----------
    def rune(self, i, x, y, w, h, sw, line=.03, z=0.004, v=.5):
        """Знак i (ratlas.RUNES) плоскими штрихами в прямоугольнике от (x, y) — левый нижний угол — размером w × h, в плоскости z."""
        lines, rings = ratlas.RUNES[i % len(ratlas.RUNES)]
        t = line / 2
        for (a, b) in lines:
            p, q = (x + a[0] * w, y + (1 - a[1]) * h), (x + b[0] * w, y + (1 - b[1]) * h)
            dx, dy = q[0] - p[0], q[1] - p[1]
            l = math.hypot(dx, dy) or 1
            ex, ey = dx / l * t, dy / l * t
            nx, ny = -ey, ex
            pts = [(p[0] - ex, p[1] - ey), (p[0] + nx, p[1] + ny), (q[0] + nx, q[1] + ny), (q[0] + ex, q[1] + ey), (q[0] - nx, q[1] - ny), (p[0] - nx, p[1] - ny)]
            pts = pts[::-1]
            self.add([(u, v, z) for u, v in pts], [tuple(range(6))], [[ratlas.uv(sw, .3 + .1 * k, v) for k in range(6)]], flat=True)
        for (cx, cy, r) in rings:
            n = 12 if self.lod == 0 else 7
            R = r * h
            for k in range(n):
                a0, a1 = 2 * PI * k / n, 2 * PI * (k + 1) / n
                c = (x + cx * w, y + (1 - cy) * h)
                q = [(c[0] + s * math.cos(a), c[1] + s * math.sin(a), z) for s, a in ((R - t, a0), (R + t, a0), (R + t, a1), (R - t, a1))]
                self.add(q, [(0, 1, 2, 3)], [[ratlas.uv(sw, .4, v), ratlas.uv(sw, .6, v), ratlas.uv(sw, .6, v), ratlas.uv(sw, .4, v)]], flat=True)

    # ---------- зелень ----------
    def leaf(self, p, d, nrm, size, sw):
        """Лист-ромб: растёт из p по d, лицом к nrm, чуть сложен по жилке."""
        d, nrm = unit(d), unit(nrm)
        s = unit(cross(d, nrm))
        m = add(add(p, d, size * .45), nrm, size * .10)
        tip = add(p, d, size)
        l, r = add(add(p, d, size * .42), s, -size * .33), add(add(p, d, size * .42), s, size * .33)
        V = [p, l, tip, r, m]
        uv = [ratlas.uv(sw, .5, 0), ratlas.uv(sw, .1, .45), ratlas.uv(sw, .5, 1), ratlas.uv(sw, .9, .45), ratlas.uv(sw, .5, .5)]
        F = [(0, 4, 1), (1, 4, 2), (0, 3, 4), (3, 2, 4)]
        n = cross(sub(V[4], V[0]), sub(V[1], V[0]))
        if sum(a * b for a, b in zip(n, nrm)) < 0:
            F = [f[::-1] for f in F]
        self.add(V, F, [[uv[i] for i in f] for f in F])

    def ivy(self, path, nrm, size=.13, step=.10, sws=('leaf_a', 'leaf_b', 'leaf_c'), spread=.10):
        """Плющ: стебель по точкам path вдоль поверхности с нормалью nrm (вектор или функция точки) и листья по сторонам."""
        if self.lod >= 2:
            return
        rng = self.rng
        if self.lod == 0:
            self.tube([add(p, nrm(p) if callable(nrm) else nrm, .012) for p in path], .011, 'stem', n=3)
        k = 1 if self.lod == 0 else 3
        step *= k
        for a, b in zip(path, path[1:]):
            L = math.dist(a, b)
            for i in range(max(1, round(L / step))):
                p = tuple(lerp(a[q], b[q], (i + rng.random()) / max(1, round(L / step))) for q in range(3))
                nn = unit(nrm(p) if callable(nrm) else nrm)
                d = unit(sub(b, a))
                s = unit(cross(d, nn))
                side = rng.choice((-1, 1))
                w = rng.uniform(0, spread)
                q = add(add(p, s, side * w), nn, .02 + rng.uniform(0, .03))
                dd = add(add((0, -.55, 0), s, side * rng.uniform(.4, 1.0)), nn, rng.uniform(.1, .4))
                self.leaf(q, dd, add(nn, (0, .5, 0)), size * rng.uniform(.75, 1.25) * (1.5 if k > 1 else 1), rng.choice(sws))

    def tuft(self, x, y, z, h=.22, n=6, sws=('grass', 'leaf_a')):
        """Пучок травы: узкие лезвия веером."""
        if self.lod >= 1:
            return
        rng = self.rng
        for i in range(n):
            a = 2 * PI * (i + rng.random() * .7) / n
            t = rng.uniform(.25, .8)
            hh = h * rng.uniform(.6, 1.1)
            w = h * .10
            dx, dz = math.sin(a), math.cos(a)
            b0, b1 = (x - dz * w, y, z + dx * w), (x + dz * w, y, z - dx * w)
            mid = (x + dx * hh * t * .35, y + hh * .6, z + dz * hh * t * .35)
            tip = (x + dx * hh * t, y + hh, z + dz * hh * t)
            m0, m1 = (mid[0] - dz * w * .8, mid[1], mid[2] + dx * w * .8), (mid[0] + dz * w * .8, mid[1], mid[2] - dx * w * .8)
            c = rng.choice(sws)
            V = [b0, b1, m1, m0, tip]
            uv = [ratlas.uv(c, .3, .1), ratlas.uv(c, .7, .1), ratlas.uv(c, .7, .6), ratlas.uv(c, .3, .6), ratlas.uv(c, .5, .95)]
            F = [(0, 1, 2, 3), (3, 2, 4), (3, 2, 1, 0), (4, 2, 3)]
            for f in (F[:2], F[2:]):  # две стороны — свои вершины, чтобы нормали не гасили друг друга
                self.add(V, f, [[uv[i] for i in q] for q in f])

    # ---------- итог ----------
    def tris(self):
        return sum(len(f[0]) - 2 for f in self.F)

    def bounds(self):
        P = np.array([self.V[i] for f in self.F for i in f[0]])
        return P.min(0).tolist(), P.max(0).tolist()

    def parts(self):
        """Имена узлов модели по порядку; '' — основной."""
        return sorted({f[3] for f in self.F})

    def arrays(self, part=None):
        """(позиции, нормали, uv, {материал: треугольники}): вершины разделены по uv, нормаль — в основном от самых больших граней."""
        P = np.array(self.V, np.float64)
        N = np.zeros_like(P)
        for f, *_ in self.F:
            q = P[list(f)]
            r = np.roll(q, -1, 0)
            n = np.cross(q - q[0], r - q[0]).sum(0) / 2
            N[list(f)] += n * np.linalg.norm(n)
        l = np.linalg.norm(N, axis=1, keepdims=True)
        N = np.where(l > 1e-14, N / np.maximum(l, 1e-14), [0, 1, 0])
        key, pos, nor, uvs, tri = {}, [], [], [], {}
        for f, uv, mat, own in self.F:
            if part is not None and own != part:
                continue
            idx = []
            for i, t in zip(f, uv):
                k = (i, round(t[0], 5), round(t[1], 5))
                if k not in key:
                    key[k] = len(pos)
                    pos.append(P[i])
                    nor.append(N[i])
                    uvs.append(t)
                idx.append(key[k])
            for j in range(1, len(idx) - 1):
                tri.setdefault(mat, []).append((idx[0], idx[j], idx[j + 1]))
        return np.array(pos), np.array(nor), np.array(uvs), tri


# ------------------------------------------------------------------ вспомогательное
_ICO = {}


def ico(level):
    """Икосфера: направления и треугольники."""
    if level in _ICO:
        return _ICO[level]
    if level == 0:
        g = (1 + math.sqrt(5)) / 2
        V = [unit(p) for p in [(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)]]
        F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
             (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    else:
        V0, F0 = ico(level - 1)
        V, F, mid = list(V0), [], {}

        def m(a, b):
            k = (min(a, b), max(a, b))
            if k not in mid:
                mid[k] = len(V)
                V.append(unit(add(V[a], V[b])))
            return mid[k]
        for a, b, c in F0:
            x, y, z = m(a, b), m(b, c), m(c, a)
            F += [(a, x, z), (b, y, x), (c, z, y), (x, y, z)]
    _ICO[level] = (V, F)
    return V, F


def inset(pts, b):
    """Контур, сдвинутый внутрь на b."""
    n = len(pts)
    out = []
    for i in range(n):
        p, a, c = pts[i], pts[i - 1], pts[(i + 1) % n]
        e0, e1 = (p[0] - a[0], p[1] - a[1]), (c[0] - p[0], c[1] - p[1])
        l0, l1 = math.hypot(*e0) or 1, math.hypot(*e1) or 1
        n0, n1 = (-e0[1] / l0, e0[0] / l0), (-e1[1] / l1, e1[0] / l1)
        k = b / max(1 + n0[0] * n1[0] + n0[1] * n1[1], .4)
        out.append((p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k))
    return out


def earcut(pts):
    """Треугольники простого многоугольника (против часовой)."""
    idx = list(range(len(pts)))
    out = []
    area = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    guard = 0
    while len(idx) > 3 and guard < 2000:
        guard += 1
        best = None
        for k in range(len(idx)):
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = pts[i], pts[j], pts[l]
            s = area(a, b, c)
            if s <= 1e-12:
                continue
            if any(q not in (i, j, l) and area(a, b, pts[q]) >= 0 and area(b, c, pts[q]) >= 0 and area(c, a, pts[q]) >= 0 for q in idx):
                continue
            q = s / (math.dist(a, c) ** 2 + 1e-9)
            if best is None or q > best[0]:
                best = (q, k, (i, j, l))
        if best is None:
            break
        out.append(best[2])
        idx.pop(best[1])
    if len(idx) == 3:
        out.append(tuple(idx))
    return out


# ------------------------------------------------------------------ файлы
FLOW = 'waterfall.png'
ATLAS = 'ruins_atlas.png'


def write_glb(pc, path, tex='../textures/'):
    blob = b''
    views, acc, meshes, mats, images, order = [], [], [], [], [], []

    def push(a, target, kind, comp):
        nonlocal blob
        raw = a.tobytes()
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(raw), target=target))
        blob += raw + b'\0' * (-len(raw) % 4)
        acc.append(dict(bufferView=len(views) - 1, componentType=comp, count=a.size if kind == 'SCALAR' else len(a), type=kind))
        return len(acc) - 1

    def material(m):
        if m not in order:
            name = tex + (FLOW if m == 'flow' else ATLAS)
            if name not in images:
                images.append(name)
            t = dict(index=images.index(name))
            mt = dict(name=MATERIALS[m], pbrMetallicRoughness=dict(baseColorTexture=t, metallicFactor=0, roughnessFactor=.88))
            if m == 'glow':
                mt.update(emissiveFactor=[1, 1, 1], emissiveTexture=t)
            if m == 'flow':
                mt.update(alphaMode='BLEND', doubleSided=True, extras=dict(flow=1))
            order.append(m)
            mats.append(mt)
        return order.index(m)
    for part in pc.parts():
        pos, nor, uv, tri = pc.arrays(part)
        prims = []
        for m in [q for q in MATERIALS if q in tri]:
            used, inv = np.unique(np.array(tri[m]), return_inverse=True)
            p = pos[used].astype('<f4')
            a = push(p, 34962, 'VEC3', 5126)
            acc[a].update(min=[float(v) for v in p.min(0)], max=[float(v) for v in p.max(0)])
            b = push(nor[used].astype('<f4'), 34962, 'VEC3', 5126)
            t = uv[used].copy()
            t[:, 1] = 1 - t[:, 1]
            c = push(t.astype('<f4'), 34962, 'VEC2', 5126)
            wide = len(used) > 65535
            i = push(inv.reshape(-1).astype('<u4' if wide else '<u2'), 34963, 'SCALAR', 5125 if wide else 5123)
            prims.append(dict(attributes=dict(POSITION=a, NORMAL=b, TEXCOORD_0=c), indices=i, material=material(m)))
        meshes.append(dict(name=pc.name + ('_' + part if part else ''), primitives=prims))
    js = dict(asset=dict(version='2.0', generator='OpenFW ruins'), scene=0, scenes=[dict(nodes=list(range(len(meshes))))],
              nodes=[dict(mesh=i, name=m['name']) for i, m in enumerate(meshes)], meshes=meshes, materials=mats,
              textures=[dict(sampler=0, source=i) for i in range(len(images))], samplers=[dict(magFilter=9729, minFilter=9987)],
              images=[dict(uri=n, mimeType='image/png') for n in images], accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(blob))])
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(blob)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(blob), b'BIN\0') + blob)


def write_obj(pc, path, tex='../textures/'):
    mtl = os.path.splitext(path)[0] + '.mtl'
    out = [f'# {pc.name}: art/models/ruins/source/run.py', f'mtllib {os.path.basename(mtl)}']
    n, mats = 1, []
    for part in pc.parts():
        pos, nor, uv, tri = pc.arrays(part)
        out.append('o ' + pc.name + ('_' + part if part else ''))
        out += ['v %.4f %.4f %.4f' % tuple(p) for p in pos]
        out += ['vt %.5f %.5f' % tuple(t) for t in uv]
        out += ['vn %.3f %.3f %.3f' % tuple(q) for q in nor]
        for m in [q for q in MATERIALS if q in tri]:
            if m not in mats:
                mats.append(m)
            out += [f'usemtl {MATERIALS[m]}', 's 1']
            out += ['f ' + ' '.join(f'{i + n}/{i + n}/{i + n}' for i in t) for t in tri[m]]
        n += len(pos)
    ml = []
    for m in mats:
        t = tex + (FLOW if m == 'flow' else ATLAS)
        ml += [f'newmtl {MATERIALS[m]}', 'Kd 1 1 1', 'Ks 0 0 0', 'Ke ' + ('1 1 1' if m == 'glow' else '0 0 0'), 'd 1', 'illum 1', f'map_Kd {t}'] + ([f'map_Ke {t}'] if m == 'glow' else []) + ['']
    open(path, 'w').write('\n'.join(out) + '\n')
    open(mtl, 'w').write('\n'.join(ml))
