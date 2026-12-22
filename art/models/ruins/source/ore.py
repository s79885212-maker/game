"""Дверь в рудную жилу: закрытая (ore_door) и открытая (ore_door_open).

Стоит на обрыве: под порогом склон 1,2 м на метр, над ним скала почти отвесно — поэтому впереди крутые ступени по склону,
а вокруг рамы глыбы. Проводимость видно по меди: от замка медные жилы идут через створки и раму в скалу.
Открытый вид — та же рама и глыбы (одно зерно), створки распахнуты, внутри скобы лестницы: по ним лезут наверх.
"""
import math
import random

import ratlas
from sculpt import PI, lerp

ZAP = ('cr_c', 'cr_b', 'cr_a', 'cr_b')
CY, R0 = 1.95, .70  # середина и радиус кольца замка


def rivet(pc, x, y, z, r=.045, sw='copper'):
    if pc.lod == 0:
        pc.lathe_z(x, y, z, r, sw)


def wire(pc, pts, w, z, sw, h=.035):
    """Медная жила: ломаная лента с гранёным верхом в плоскости z."""
    if pc.lod >= 2:
        return
    n = len(pts)
    L, R = [], []
    for i, p in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(n - 1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dy) or 1
        L.append((p[0] - dy / l * w / 2, p[1] + dx / l * w / 2, z))
        R.append((p[0] + dy / l * w / 2, p[1] - dx / l * w / 2, z))
    V = L + [(p[0], p[1], z + h) for p in pts] + R
    F, U = [], []
    for i in range(n - 1):
        for a, b in ((n, 0), (2 * n, n)):
            F.append((a + i, a + i + 1, b + i + 1, b + i))
            u = i % 2
            U.append([ratlas.uv(sw, u, .2 if a == n else 0), ratlas.uv(sw, 1 - u, .2 if a == n else 0), ratlas.uv(sw, 1 - u, 1 if a == n else .4), ratlas.uv(sw, u, 1 if a == n else .4)])
    pc.add(V, F, U, flat=True)


def leaf(pc, s, glow=True):
    """Створка: ноль — петля, полотно тянется к середине (в сторону −s), лицо — на +z."""
    W, H = 1.07, 3.56
    x = lambda u: -s * u  # u — от петли к середине
    box = lambda u0, u1, *a, **k: pc.box(min(x(u0), x(u1)), max(x(u0), x(u1)), *a, **k)
    box(0, W, .03, H, -.07, .06, {'*': 'iron', 'c+': 'iron_light', 'c-': 'iron_light'}, .015, edge='steel')
    if pc.lod >= 2:
        return
    for y0, y1 in ((.03, .32), (H - .30, H)):
        box(.0, W - .015, y0, y1, .05, .13, 'steel', .025, .2, drop=('c-',), edge='steel')
    box(0, .20, .30, H - .28, .05, .12, 'steel', .025, drop=('c-',), edge='steel')
    for y in (.95, 2.95):  # полосы-петли
        box(.0, W - .12, y - .075, y + .075, .05, .145, 'copper_dark', .02, drop=('c-',), edge='copper')
        for u in (.12, .42, .72):
            rivet(pc, x(u), y, .145)
    # половина кольца замка и вторая, тоньше
    with pc.at(-s * 1.1, CY, .10):
        a = (92, 268) if s > 0 else (-88, 88)
        a = (a[0] - 180, a[1] - 180) if s < 0 and False else a
        a = (-86, 86) if s > 0 else (94, 266)
        pc.hoop(R0, .13, .13, 'copper', 14, *a, cells=('copper', 'copper_dark', 'copper_dark', 'copper'))
        pc.hoop(R0 * .56, .06, .09, 'copper_dark', 10, *a)
    # жилы от кольца к раме
    q = lambda pts: [(x(1.1 - u), y) for u, y in pts]
    wire(pc, q([(.62, CY + .38), (.80, CY + .62), (.78, CY + .86), (1.08, CY + 1.22)]), .075, .07, 'copper')
    wire(pc, q([(.70, CY), (.86, CY + .10), (.94, CY - .08), (1.10, CY)]), .075, .07, 'copper')
    wire(pc, q([(.60, CY - .42), (.74, CY - .72), (.90, CY - .78), (1.08, CY - 1.15)]), .075, .07, 'copper')
    # светящийся паз замка — кромка створки
    if glow:
        with pc.using('glow'):
            box(W - .035, W, .36, H - .34, .05, .085, 'cr_b', 0, drop=('c-',))
            with pc.at(-s * 1.1, CY, .10):
                pc.hoop(R0 * .78, .035, .03, 'cr_b', 10, *a)


def frame(pc):
    """Рама, порог, ступени и глыбы — одинаковы у обоих видов: зерно своё, не от вида."""
    was, pc.rng = pc.rng, random.Random(4242)
    rng = pc.rng
    for s in (-1, 1):
        x0, x1 = sorted((s * 1.10, s * 1.74))
        ys = [-.05, 1.25, 2.55, 3.62]
        for a, b in zip(ys, ys[1:]):
            pc.box(x0, x1, a + .01, b - .01, -.55, .55, {'*': 'ore_a', 'c+': 'ore_b', 'a+': 'ore_b', 'a-': 'steel'}, .05, .3, jit=.01, edge='steel')
        for y in ys[1:-1]:
            pc.box(x0 - .04, x1 + .04, y - .09, y + .09, -.4, .60, 'copper', .03, edge='au_b')
            for q in (.2, .8):
                rivet(pc, lerp(x0, x1, q), y, .60, .05, 'copper_dark')
        wire(pc, [(s * 1.12, CY + 1.22 - 0), (s * 1.38, 3.30), (s * 1.30, 3.62)], .08, .555, 'copper')
        wire(pc, [(s * 1.12, CY), (s * 1.42, CY + .14), (s * 1.52, CY - .10), (s * 1.75, CY + .05)], .08, .555, 'copper')
    pc.box(-1.86, 1.86, 3.60, 4.20, -.6, .66, {'*': 'ore_b', 'c+': 'ore_a', 'b-': 'iron'}, .06, .35, edge='steel')
    pc.box(-1.92, 1.92, 4.16, 4.34, -.6, .74, 'copper_dark', .035, .2, edge='copper')
    if pc.lod < 2:
        with pc.at(0, 3.90, .66):  # знак над дверью
            pc.hoop(.19, .06, .06, 'copper', 14)
            pc.gem(.15, .24, .10, ('copper', 'copper_dark', 'copper', 'au_c'))
        for s in (-1, 1):
            for i in range(2):
                pc.rune(i * 2 + (s > 0), s * (.72 + i * .52) - .11, 3.72, .22, .34, 'copper', .045, .665)
            rivet(pc, s * 1.68, 3.9, .66, .06)
    # порог и ступени по склону
    pc.box(-1.78, 1.78, -.9, .03, -.4, .74, {'*': 'stone_c', 'b+': 'stone_a', 'c+': 'stone_b'}, .04, .4, drop=('b-',))
    for i in range(5):
        z = .72 + .30 * i
        y = -1.21 * z + .10
        w = 1.42 + .05 * i
        pc.box(-w + rng.uniform(-.05, .05), w + rng.uniform(-.05, .05), y - .75, y, z - .05, z + .34, {'*': 'stone_c', 'b+': rng.choice(('stone_a', 'stone_b', 'moss_rock'))}, .04, .5, drop=('b-', 'c-'), jit=.015)
    # глыбы: по бокам, над рамой, сзади
    st = lambda: rng.choice(('stone_b', 'stone_c', 'stone_b', 'ore_a'))
    for x, y, z, a, b, c, top in ((-2.35, .55, -.45, .86, 2.1, 1.0, None), (2.38, .35, -.42, .84, 2.0, 1.05, None), (-2.15, 3.05, -.85, .85, 1.35, .95, 'moss'), (2.20, 2.85, -.80, .82, 1.45, .95, 'moss'),
                                  (-.65, 4.72, -.85, 1.35, .62, .85, 'moss'), (.95, 4.62, -.95, 1.2, .66, .85, 'moss'), (0, 1.9, -1.55, 2.0, 2.9, .95, 'moss'),
                                  (-2.05, -1.35, 1.15, .62, 1.0, .95, 'moss'), (2.0, -1.45, 1.30, .60, .95, .90, 'moss'), (-2.75, -.95, .55, .6, 1.2, .8, None), (2.8, -.95, .45, .55, 1.1, .8, None)):
        pc.rock(x, y, z, a * 1.12, b * 1.08, c * 1.1, st(), top=top or 'stone_a', cuts=11, detail=2, crag=b > a)
    if pc.lod < 2:
        for x, z, s in ((-1.72, 2.25, .30), (1.75, 2.35, .26), (-1.95, 1.95, .2)):
            pc.rock(x, -1.21 * min(z, 2) + .05, z, s, s * .7, s, 'stone_b', top='moss', detail=1)
        # жилы уходят в скалу
        for s in (-1, 1):
            wire(pc, [(s * 1.74, CY + .05), (s * 1.90, CY + .24), (s * 2.04, CY + .10), (s * 2.2, CY + .34)], .10, .40, 'copper', .06)
    pc.rng = was


def door(pc):
    frame(pc)
    for s in (-1, 1):
        with pc.at(s * 1.10, 0, .22):
            leaf(pc, s)
    with pc.using('glow'), pc.at(0, CY, .36):  # замок: ромб в середине кольца
        pc.gem(.30, .50, .22, ZAP)


def door_open(pc):
    frame(pc)
    for s in (-1, 1):
        with pc.at(s * 1.10, 0, .40, s * 104):
            leaf(pc, s, glow=False)
    # проём: тёмная ниша, скобы лестницы вверх, по косякам бежит ток
    back = lambda y: .02 - .16 * y
    V = [(-1.12, 0, back(0)), (1.12, 0, back(0)), (1.12, 3.62, back(3.62)), (-1.12, 3.62, back(3.62))]
    pc.add(V, [(0, 1, 2, 3)], [[ratlas.uv('dark', u, v) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))]], flat=True)
    if pc.lod >= 2:
        return
    for s in (-1, 1):
        q = [(s * 1.10, 0, .5), (s * 1.10, 0, back(0)), (s * 1.10, 3.62, back(3.62)), (s * 1.10, 3.62, .5)]
        pc.add(q, [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)], [[ratlas.uv('dark', .5, .8)] * 4], flat=True)
    pc.add([(-1.1, 3.615, .5), (-1.1, 3.615, back(3.6)), (1.1, 3.615, back(3.6)), (1.1, 3.615, .5)], [(0, 1, 2, 3)], [[ratlas.uv('dark', .5, .5)] * 4], flat=True)
    for i in range(9):
        y = .38 + .38 * i
        z = back(y)
        if pc.lod == 0:
            pc.tube([(-.42, y, z - .02), (-.42, y, z + .16), (.42, y, z + .16), (.42, y, z - .02)], .035, 'steel', 5, up=(0, 1, 0))
        else:
            pc.box(-.44, .44, y - .03, y + .03, z + .10, z + .17, 'steel', 0)
    with pc.using('glow'):
        for s in (-1, 1):
            wire(pc, [(s * .86, .05), (s * .74, .7), (s * .92, 1.3), (s * .76, 2.0), (s * .90, 2.7), (s * .78, 3.55)], .07, .10, 'cr_a', .03)


KINDS = {'ore_door': [door], 'ore_door_open': [door_open]}
