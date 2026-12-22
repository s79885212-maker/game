"""Водопад: вода с плато (верх 24,5 м) падает на уступ, бежит по земле ручьём и уходит в заводь (на 3 м ниже точки).

Модель сделана под своё место: русло внизу и глыбы лежат на настоящем рельефе (site_waterfall.json, снимает site.ts).
Струи — материал 'flow': картинка waterfall.png повторяется каждые 8 м по высоте, игра двигает её вниз.
"""
import json
import math
import os

import ratlas
from sculpt import PI, lerp

S = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'site_waterfall.json')))
TILE = 8.0


def land(x, z):
    """Высота земли в точке (билинейно по узлам)."""
    h, st = S['h'], S['step']
    u, v = (x - S['x0']) / st, (z - S['z0']) / st
    i, j = min(max(int(u), 0), len(h[0]) - 2), min(max(int(v), 0), len(h) - 2)
    a, b = u - i, v - j
    return lerp(lerp(h[j][i], h[j][i + 1], a), lerp(h[j + 1][i], h[j + 1][i + 1], a), b)


def cliff(x, y):
    """z скалы на высоте y под водопадом: где склон у x поднимается до y."""
    z = 0.0
    while z > -7 and land(x, z) < y:
        z -= .1
    return z


def along(pts, n):
    """n + 1 точек ломаной pts через равную длину."""
    L = [0.0]
    for a, b in zip(pts, pts[1:]):
        L.append(L[-1] + math.dist(a, b))
    out = []
    for i in range(n + 1):
        t = L[-1] * i / n
        k = min(max(sum(1 for q in L if q <= t) - 1, 0), len(pts) - 2)
        f = (t - L[k]) / max(L[k + 1] - L[k], 1e-6)
        out.append((tuple(lerp(a, b, f) for a, b in zip(pts[k], pts[k + 1])), t))
    return out


def slope(pc, y):
    """Песочница вдали рисует землю и реку редкой сеткой (data/render.json → terrain.lod, water.lod), и обрыв становится
    скатом, который прячет водопад. Дальние уровни .glb идут по этому скату: здесь самое малое z на высоте y.
    У Unity (.obj) земля подробнее — там водопад на всех уровнях отвесный."""
    if not pc.web or pc.lod == 0:
        return -99
    if pc.lod == 1:
        return 2.25 - y / 3.1
    return min(9.9, max(2 + (24.5 - y) / 3.44, (15.5 - y) / 1.86 + .5) + .9)


def sheet(pc, prof, x0, w0, w1, nx, ny, bulge=.25, phase=0.0, wob=.12, u0=0.0):
    """Полотно воды по профилю prof [(z, y)] сверху вниз: ширина от w0 до w1, края живые."""
    if pc.lod == 1:
        nx, ny = max(2, nx // 2), max(5, ny // 2)
    if pc.lod >= 2:
        nx, ny = 2, 5
    pts = along(prof, ny)
    V, F, U, uv = [], [], [], []
    for (z, y), s in pts:
        t = s / pts[-1][1]
        w = lerp(w0, w1, t ** 1.4)
        for i in range(nx + 1):
            q = 2 * i / nx - 1
            e = wob * math.sin(s * .9 + phase + 2 * q) * abs(q) * min(1, s / 4)
            px, pz = x0 + q * w / 2 + e, z + bulge * (1 - q * q) * min(1, s / 5) + .06 * math.sin(s * 1.3 + 5 * q + phase)
            pz = max(pz, slope(pc, y))
            V.append((px, land(px, pz) - .15 if t > .999 and prof[-1][1] < 2 else y, pz))  # низ струи — в земле, без щели
            uv.append((u0 + (q + 1) / 2 * w / 4.6, -s / TILE))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            f = (a + nx + 1, a + nx + 2, a + 1, a)
            F.append(f)
            U.append([uv[k] for k in f])
    with pc.using('flow'):
        pc.add(V, F, U)


def foam(pc, path, r, lumps, h=.7):
    """Вал пены вдоль path [(x, y, z)]: облачко из округлых клубов."""
    rng = pc.rng
    n = lumps * (4 if pc.lod == 0 else 2)
    m = 7 if pc.lod == 0 else 5
    big = [rng.uniform(.65, 1.2) for _ in range(lumps + 1)]
    rings = []
    for (p, _), i in zip(along(path, n), range(n + 1)):
        t = i / n * lumps
        k = big[int(min(t, lumps - 1e-6))] * (.45 + .55 * abs(math.sin(t * PI)) ** .6) * min(1, 3 * i / n + .25, 3 * (1 - i / n) + .25)
        ring = []
        for q in range(m):
            px, pz = p[0] + .10 * r * math.sin(t * 5), p[2] - r * k * math.cos(PI * q / (m - 1))
            ring.append((px, max(land(px, pz), -3.02) - .06 + (r * h * k + .12) * math.sin(PI * q / (m - 1)), pz))
        rings.append(ring)
    pc.loft(rings, 'foam', closed=False)


def waterfall(pc):
    rng = pc.rng
    # Гладь ручья в игре кончается над обрывом у z = 0, поэтому и гребень падает там, со скального носа.
    lip = [(-6.2, 24.56), (-3.0, 24.60), (-.5, 24.58), (.1, 24.36), (.45, 23.7), (.68, 22.4), (.86, 20), (1.0, 15), (1.1, 9), (1.15, 4), (1.2, .75)]
    far = pc.lod >= 2  # издали боковых струй нет — гладь шире на их место
    sheet(pc, lip, -.45, 6.3 if far else 4.8, 8.0 if far else 5.4, 8, 22, .30)
    if pc.lod < 2:
        sheet(pc, [(z - .45, y - .15) for z, y in lip[3:]], -.5, 5.6, 6.3, 5, 14, .1, 2.0, .2, .37)
        # отдельные струи по краям, разбитые уступами
        sheet(pc, [(-2.4, 24.5), (-1.1, 24.3), (-.6, 23.2), (-.35, 19), (-.2, 13.5), (-.1, 11.4)], 2.95, .8, 1.1, 2, 9, .08, 1.0, .08, .2)
        sheet(pc, [(-2.6, 24.5), (-1.3, 24.3), (-.8, 23), (-.55, 18.5), (-.45, 15.5)], -3.75, .7, 1.0, 2, 7, .08, 4.0, .08, .6)
        sheet(pc, [(-.1, 11.4), (.45, 11.0), (.7, 9), (.85, 5), (.95, 1.0)], 3.15, 1.1, 1.5, 2, 6, .08, 3.0, .1, .1)
        sheet(pc, [(-.45, 15.5), (.2, 15.1), (.5, 12.5), (.7, 7), (.85, 1.7)], -3.85, 1.0, 1.4, 2, 7, .08, 5.0, .1, .5)
    # скала: нос под гребнем, за водой — мокрые столбы, по сторонам — светлые, ступенями к подножию
    dry = lambda: rng.choice(('stone_b', 'stone_c', 'stone_b'))

    def crag(x, y0, y1, a, z1, sw, top=None, b=1.0):
        """Столб от y0 до y1 шириной 2a, лицо выдаётся до z1, спина в скале."""
        back = cliff(x, (y0 + y1) / 2) - .6
        c = max((z1 - back) / 2, .5)
        pc.rock(x, (y0 + y1) / 2, back + c, a / .74, (y1 - y0) / 2 / .84 * b, c / .74, sw, top=top or 'stone_a', crag=True)
    pc.rock(-.4, 23.2, -2.3, 3.9, 1.25, 2.9, 'wet', top='wet', cuts=8)
    for x, y0, y1, a, z1 in ((-1.7, 12.5, 23.6, 1.25, -.25), (.75, 11.0, 23.6, 1.35, -.35), (-.4, 1.0, 13.6, 1.8, .15), (1.7, .5, 11.5, 1.2, -.05), (-2.5, .5, 13.0, 1.15, -.05)):
        crag(x, y0, y1, a, z1, 'wet')
    crag(3.3, -.5, 11.5, 1.05, .35, 'wet', 'wet')
    crag(-4.0, -.5, 15.6, 1.05, .30, 'wet', 'wet')
    for x, y0, y1, a, z1, top in ((-4.6, 11, 25.6, 1.25, -.75, 'moss'), (4.1, 9, 25.4, 1.25, -.8, 'moss'), (-5.6, -.5, 18.6, 1.35, .15, 'moss'), (5.1, -1, 16.0, 1.35, .10, None),
                                  (-7.0, 1.0, 12.2, 1.25, .30, None), (6.4, -1.0, 10.6, 1.15, .45, 'moss'), (-8.1, 1.0, 6.4, 1.05, .70, 'moss'), (7.5, .5, 5.8, 1.0, 1.0, None), (-6.1, 15, 23.2, 1.15, -1.3, None), (5.7, 14, 22.0, 1.15, -1.4, 'moss')):
        crag(x, y0, y1, a, z1, dry(), top)
    if pc.lod < 2:
        for x, y, z, r in ((-3.3, 24.5, -.6, .55), (2.5, 24.5, -.5, .5), (-4.3, 24.6, -2.0, .8), (3.6, 24.6, -2.2, .75)):
            pc.rock(x, y, z, r, r * .7, r, 'stone_c', top='moss', cuts=8, detail=1)
    if pc.web and far:  # и скала вокруг — по скату вместе с водой
        rock = {i for f in pc.F if f[2] != 'flow' for i in f[0]}
        pc.V = [(x, y, z + slope(pc, y) - .7) if i in rock else (x, y, z) for i, (x, y, z) in enumerate(pc.V)]
    # подножие: чаша из глыб
    for x, z, a, b in ((-4.6, 1.2, 1.1, .95), (4.3, 1.1, 1.0, .9), (-3.5, 2.0, .8, .65), (3.4, 2.1, .7, .6), (-2.7, 3.0, .62, .5), (3.0, 3.2, .6, .45)):
        pc.rock(x, land(x, z) + b * .3, z, a, b, a * .85, dry(), top='moss' if a > .7 else 'moss_rock', cuts=10, detail=2 if a > 1 else 1)
    # ручей по земле: середина (x, z), половина ширины
    way = [(-.4, .7, 2.7), (-.2, 1.5, 2.4), (.1, 2.4, 1.95), (.1, 3.4, 1.7), (-.6, 4.6, 1.6), (-1.3, 5.8, 1.6), (-1.8, 7.0, 1.7), (-2.0, 8.2, 1.9), (-2.0, 9.4, 2.2)]
    n = 26 if pc.lod == 0 else 13 if pc.lod == 1 else 7
    nx = 8 if pc.lod == 0 else 4 if pc.lod == 1 else 2
    V, F, U, uv = [], [], [], []
    path = along(way, n)
    for k, ((x, z, w), s) in enumerate(path):
        for i in range(nx + 1):
            q = 2 * i / nx - 1
            px = x + q * (w + .15 * math.sin(s * 1.7 + 3 * q))
            y = land(px, z) + .16 - .20 * abs(q) ** 3 + .035 * math.sin(s * 3 + 4 * q)
            if z > 8:
                y = max(y, -2.96)
            V.append((px, y, z))
            uv.append(((q + 1) / 2 * w / 2.2, -s / TILE * 1.6))
    for j in range(n):
        for i in range(nx):
            a = j * (nx + 1) + i
            f = (a + nx + 1, a + nx + 2, a + 1, a)
            F.append(f)
            U.append([uv[t] for t in f])
    with pc.using('flow'):
        pc.add(V, F, U)
    if pc.lod < 2:
        # пена под струёй, на перекате и в заводи
        P = lambda pts: [(x, max(land(x, z), -3.02) + .12, z) for x, z in pts]
        foam(pc, P([(-3.3, 1.0), (-2.2, 1.45), (-.6, 1.62), (1.0, 1.5), (2.5, 1.05)]), .85, 7, .8)
        foam(pc, P([(-2.5, 1.95), (-1.2, 2.25), (.4, 2.2), (1.7, 1.8)]), .45, 6, .55)
        foam(pc, P([(-4.7, .95), (-3.2, 1.3)]), .6, 3)
        foam(pc, P([(2.3, 1.2), (3.9, 1.05)]), .55, 3)
        foam(pc, P([(-1.5, 4.75), (-.5, 5.05), (.5, 4.9)]), .16, 6, .5)
        foam(pc, P([(-3.9, 9.1), (-2.9, 9.55), (-1.6, 9.65), (-.4, 9.2)]), .30, 9, .5)
        # камни по берегам ручья
        for i, ((x, z, w), s) in enumerate(along(way[2:], 9)):
            for q in (-1, 1):
                r = rng.uniform(.22, .5)
                px = x + q * (w + r * .55)
                pc.rock(px, land(px, z) + r * .15, z + rng.uniform(-.3, .3), r, r * .75, r * .9, rng.choice(('stone_b', 'stone_c', 'wet')), top=rng.choice(('moss', 'stone_a', 'moss_rock')), cuts=8, detail=1)
        for x, z, r in ((.7, 3.0, .34), (-.9, 4.9, .3), (-1.5, 7.3, .36)):
            pc.rock(x, land(x, z) + .12, z, r, r * .8, r, 'wet', top='stone_a', cuts=8, detail=1)
        # камень с рунами: притяжение, родник, холод (data/magic/learning.json — у водопада учатся этим блокам)
        x, z = 4.35, 3.3
        with pc.at(x, land(x, z) - .25, z, -24, -7, 3):
            P = [(i * .62 * q, y, k * .27 * q) for k in (-1, 1) for y, q in ((0, 1.0), (1.75, .74)) for i in (-1, 1)]
            pc.hexa(P, {'*': 'old_b', 'c+': 'hewn_b', 'b+': 'moss'}, .06, .5)
            for i, (r, y) in enumerate(((4, 1.22), (7, .78), (5, .36))):
                pc.rune(r, -.15, y, .30, .36, 'carve', .05, .27 * lerp(1, .74, (y + .18) / 1.75) + .035)
        for i in range(16):
            q = rng.choice((-1, 1))
            (x, z, w), s = along(way[1:], 15)[i]
            px = x + q * (w + rng.uniform(.5, 1.1))
            pc.tuft(px, land(px, z) - .04, z, rng.uniform(.3, .5), 7)


KINDS = {'waterfall': [waterfall]}
