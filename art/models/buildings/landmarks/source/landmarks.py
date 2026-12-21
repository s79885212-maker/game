"""Ориентиры Рунгарда: девять построек. Каждая — функция f(pc), которая строит себя на любом уровне подробности.

Координаты игры: x — вправо, y — вверх, z — на юг; вход смотрит на +z, ноль — середина пятна на земле.
Пятна (ширина × глубина) — как в tools/city-gen.ts: по ним стоят невидимые опоры столкновения.
"""
import math

import mason as M
from mason import Open, Round, PI
import roofs
import walls


# =================================================================== ХРАМ РУН, 16 × 30
def temple(pc):
    wall = 'temple'
    FL = .4
    # ---- цоколь по всему пятну: башня, нефы, трансепт, приделы
    foot = [(-3.6, 14.6), (3.6, 14.6), (3.6, 13.4), (7.5, 13.4), (7.5, -.8), (7.9, -.8), (7.9, -7.2), (7.4, -7.2), (7.4, -12.6), (3.49, -12.6),
            (3.3, -13.2), (1.26, -14.68), (-1.26, -14.68), (-3.3, -13.2), (-3.49, -12.6), (-7.4, -12.6), (-7.4, -7.2), (-7.9, -7.2), (-7.9, -.8), (-7.5, -.8), (-7.5, 13.4), (-3.6, 13.4)]
    M.ring_band(pc, foot, M.PLINTH, 'hewn_c', step=1.3)

    # ---- нефы: боковые (низкие) и средний (высокий)
    bay = 14.2 / 4
    for s in (-1, 1):
        yaw = 90 if s > 0 else 270
        # наружная стена бокового нефа с окнами
        ops = [Open(-7.1 + bay * (i + .5), 1.35, 1.7, 3.5, 1.25, .24, .4, M.tracery(bars=0)) for i in range(4)]
        with pc.at(s * 7.5, 0, 6.3, yaw):
            M.masonry(pc, -7.1, 7.1, .7, 5.9, ops, wall)
            for i in range(5):
                u = -7.1 + bay * i + (.35 if i == 0 else -.35 if i == 4 else 0)
                with pc.at(u, 0, 0):
                    M.buttress(pc, .72, .62, 5.6, y0=-1, steps=2, pin=2.1)
        M.ring_band(pc, [(s * 7.5, -.8), (s * 7.5, 13.4)] if s < 0 else [(s * 7.5, 13.4), (s * 7.5, -.8)], M.CORNICE, 'hewn_b', closed=False, y=5.6)
        # односкатная крыша бокового нефа
        a, b = (s * 7.95, 5.85), (s * 4.2, 8.7)
        q = [(a[0], a[1], 13.6), (a[0], a[1], -.8), (b[0], b[1], -.8), (b[0], b[1], 13.6)]
        if s < 0:
            q = [q[1], q[0], q[3], q[2]]
        M.cover(pc, M.quad_plane(*q))
        # фасад бокового нефа: полуфронтон, окно, знамя
        with pc.at(s * 5.55, 0, 13.4, 0):
            top = (lambda v, s=s: (1.95 if v < 5.9 else 1.95 - (v - 5.9) * 1.316))
            L = (lambda v: -1.95) if s > 0 else (lambda v: -top(v))
            R = (lambda v: top(v)) if s > 0 else (lambda v: 1.95)
            M.masonry(pc, L, R, .7, 8.35, [Open(0, 1.3, 1.7, 3.7, 1.2, .24, .4, M.tracery(bars=0))], wall)
            M.quoins(pc, s * 1.95, 0, .7, 5.7, 0 if s > 0 else 270)
            # каменный скат фронтона
            for i in range(4 if pc.lod < 2 else 0):
                t0, t1 = i / 4, (i + 1) / 4
                P = []
                for z in (-.1, .22):
                    for t in (t0, t1 - .01):
                        for dy in (-.05, .24):
                            P.append((s * (2.25 - 3.9 * t), 5.75 + 2.95 * t + dy, z))
                pc.hexa(P, 'hewn_a', .03)
        # верхние окна среднего нефа
        ops = [Open(-7.1 + bay * (i + .5), 1.5, 9.35, 10.5, 1.15, .22, .35, M.tracery(bars=0, ring=False)) for i in range(4)]
        with pc.at(s * 4.2, 0, 6.3, yaw):  # до башни; u на востоке идёт на север, на западе — на юг
            M.masonry(pc, -1.2 if s > 0 else -7.1, 7.1 if s > 0 else 1.2, 8.4, 12.3, ops[2:] if s > 0 else ops[:2], wall)
        M.ring_band(pc, [(s * 4.2, -.8), (s * 4.2, 8.4)] if s < 0 else [(s * 4.2, 8.4), (s * 4.2, -.8)], M.CORNICE, 'hewn_b', closed=False, y=12.0)
        # аркбутаны
        if pc.lod < 2:
            for i in (1, 2):
                with pc.at(0, 0, 13.4 - bay * i, 0):
                    arc = []
                    for k in range(7):
                        t = k / 6
                        arc.append((7.35 - 3.1 * t, 6.6 + 2.9 * math.sin(t * PI / 2)))
                    pts = [(4.2, 10.9), (7.9, 7.45), (7.9, 6.6)] + arc + [(4.2, 9.5)]
                    pts = [(s * x, y) for x, y in pts]
                    pc.prism(pts, -.2, .2, 'hewn_b', .03, back=True)
    M.gable_roof(pc, -4.2, 4.2, -4, 8.3, 12.35, 7.0, ov=.42, kick=.16, ends=(0, 0))

    with pc.at(0, 0, 7.5):  # торец среднего нефа за башней
        g = lambda v: 4.2 if v < 12.3 else max(0, 4.2 * (1 - (v - 12.3) / 7.0))  # noqa: E731
        M.masonry(pc, lambda v: -g(v), g, 6.5, 19.2, (), dict(M.STYLE['plaster'], back='ashlar'))

    # ---- трансепт: крест с фронтонами на восток и запад
    for s in (-1, 1):
        with pc.at(s * 7.9, 0, -4, 90 if s > 0 else 270):
            tent = lambda v: 3.2 if v < 12.3 else max(0, 3.2 * (1 - (v - 12.3) / 5.6))  # noqa: E731
            M.masonry(pc, lambda v: -tent(v), tent, .7, 17.9,
                      [Open(0, 3.0, 2.4, 6.2, 2.7, .34, .5, M.tracery(bars=2), n=8), Round(0, 12.2, 1.1, .3, .4, M.rose(spokes=6))], wall)
            M.quoins(pc, 3.2, 0, .7, 12.3, 0)
            M.quoins(pc, -3.2, 0, .7, 12.3, 270)
            coping(pc, 3.2, 12.2, 5.7)
            for u in (-2.86, 2.86):
                with pc.at(u, 0, 0):
                    M.buttress(pc, .7, .5, 9.6, steps=3, y0=-1)
        for z, yaw in ((-.8, 0), (-7.2, 180)):
            with pc.at(s * 6.05, 0, z, yaw):
                M.masonry(pc, -1.85, 1.85, .7 if z < -1 else 5.5, 12.3, [Open(0, 1.0, 8.7, 10.4, .9, .2, .3, M.tracery(bars=0, ring=False))], wall)
    with pc.at(0, 0, -4, 90):
        M.gable_roof(pc, -3.2, 3.2, -7.75, 7.75, 12.35, 5.6, ov=.4, kick=.16, ends=(0, 0))
    # башенка-фонарь над средокрестием
    with pc.at(0, 0, -4):
        M.ring_band(pc, M.polygon(0, 0, 1.15, 8), [(0, 0), (0, 2.1)], 'shingle_a', y=18.2)
        for i in range(8):
            with pc.at(0, 20.3, 0, 45 * i):
                with pc.at(0, 0, 1.0):
                    pc.panel(-.42, .42, 0, 1.5, -.12, 'soot')
                    if pc.lod < 2:
                        pc.box(-.48, -.36, 0, 1.5, -.12, .06, 'timber_a', .02, drop=('b-',))
        M.ring_band(pc, M.polygon(0, 0, 1.1, 8), [(0, 0), (.14, .06), (.14, .2), (0, .24)], 'hewn_a', y=21.7)
        M.spire(pc, 0, 0, [(1.35, 21.85), (.78, 22.9), (.05, 27.0)], 8, row=.3, w=(.24, .4))
        M.finial(pc, 0, 0, 26.7, 1.5, .11)

    # ---- хор и апсида
    for s in (-1, 1):
        with pc.at(s * 4.2, 0, -9.2, 90 if s > 0 else 270):
            M.masonry(pc, -2.0, 2.0, 4.8, 11.0, [Open(0, 1.5, 6.6, 8.4, 1.3, .24, .4, M.tracery())], wall)
    R = 3.88
    for i in (-2, -1, 0, 1, 2):
        with pc.at(0, 0, -10.8, 180 + 36 * i):
            hw = R * math.tan(PI / 10)
            with pc.at(0, 0, R):
                M.masonry(pc, -hw, hw, .7, 11.0, [Open(0, 1.35, 2.6, 7.4, 1.4, .24, .4, M.tracery(bars=0), n=6)], wall)
        with pc.at(0, 0, -10.8, 180 + 36 * i + 18):
            if i < 2:
                with pc.at(0, 0, R / math.cos(PI / 10) - .1):
                    M.buttress(pc, .55, .55, 7.6, steps=2, pin=1.9)
    ap = M.polygon(0, -10.8, R, 10)
    half = [(4.2, -7.2)] + [p for p in ap if p[1] < -10.7] + [(-4.2, -7.2)]
    half = sorted([p for p in ap if p[1] < -10.7], key=lambda p: math.atan2(p[0], p[1] + 10.8) % (2 * PI))
    loop = [(4.2, -7.2), (4.2, -10.4)] + half + [(-4.2, -10.4), (-4.2, -7.2)]
    M.ring_band(pc, loop, M.CORNICE, 'hewn_b', closed=False, y=10.75)
    M.gable_roof(pc, -4.2, 4.2, -10.8, -7.0, 11.1, 5.4, ov=.4, ends=(0, 0))
    apse_roof(pc, 0, -10.8, R + .45, 11.0, 16.5)
    M.finial(pc, 0, -10.8, 16.45, 1.9, .14)

    # ---- приделы по углам апсиды
    for s in (-1, 1):
        for (x, z, yaw, w) in ((s * 7.4, -9.9, 90 if s > 0 else 270, 2.7), (s * 5.3, -12.6, 180, 2.1)):
            with pc.at(x, 0, z, yaw):
                M.masonry(pc, -w, w, .7, 4.4, [Open(0, 1.1, 1.6, 2.7, .9, .2, .35, M.tracery(bars=0, ring=False))], wall)
        M.quoins(pc, s * 7.4, -12.6, .7, 4.3, 90 if s > 0 else 180)
        pts = [(7.4, -7.2), (7.4, -12.6), (3.2, -12.6)]
        pts = [(s * a, b) for a, b in pts]
        M.ring_band(pc, pts if s > 0 else pts[::-1], M.CORNICE, 'hewn_b', closed=False, y=4.15)
        c = [(s * 7.75, 4.45, -7.2), (s * 7.75, 4.45, -12.95), (s * 3.2, 4.45, -12.95), (s * 4.2, 7.0, -7.2), (s * 4.2, 7.0, -9.6)]
        q1 = (c[0], c[1], c[4], c[3])
        q2 = (c[1], c[2], (s * 3.0, 7.0, -9.9), c[4])
        for q in (q1, q2):
            M.cover(pc, M.quad_plane(*(q if s > 0 else (q[1], q[0], q[3], q[2]))))
        M.ridge(pc, M.lift(c[1], .1), M.lift(c[4], .1))

    # ---- башня с порталом и шпилем
    tower(pc, wall)
    M.steps(pc, 3.6, FL, 2, .38, z=14.62)


def coping(pc, hw, y, rise, k=.0, sw='hewn_a', n=6, t=.34, end=.3):
    """Каменный гребень фронтона (лицом к +z)."""
    if pc.lod >= 2:
        n = 1
    for s in (-1, 1):
        for i in range(n):
            t0, t1 = i / n, (i + 1) / n
            P = []
            for z in (k - .32, k + .16):
                for tt in (t0, t1 - .008):
                    for dy in (-.06, t):
                        P.append((s * (hw + end) * (1 - tt), y - end * rise / hw * .6 + (rise + end * rise / hw * .6) * tt + dy, z))
            pc.hexa(P, sw, .03)


def apse_roof(pc, cx, cz, R, y0, y1, sides=10):
    a = M.polygon(cx, cz, R, sides)
    pts = sorted([p for p in a if p[1] < cz + .1], key=lambda p: math.atan2(p[0] - cx, p[1] - cz) % (2 * PI))
    top = (cx, y1, cz)
    for p, q in zip(pts, pts[1:]):
        m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        del m
        M.cover(pc, M.quad_plane((p[0], y0, p[1]), (q[0], y0, q[1]), top, top))
    for p in pts:
        M.ridge(pc, (p[0], y0 + .1, p[1]), (cx, y1 + .1, cz), w=.13)


def tower(pc, wall):
    h = 3.6     # полуширина
    cz = 11.0
    top = 20.6
    o2 = Open(0, 2.4, .4, 2.9, 1.9, .26, .5, M.plank_door(), n=7, sill=False)

    def portal(p, o):  # второй, внутренний ярус портала
        with p.at(0, 0, -o.depth):
            M.masonry(p, lambda v: -(o.half(v) or 0), lambda v: o.half(v) or 0, .4, o.top(), [o2], wall)
            if p.lod < 2:
                with p.at(0, 5.45, 0):  # герб реки над дверью
                    M.lathe_disc(p, .44, 'gold', 'crest_river')
                for s in (-1, 1):  # колонки у входа
                    M.lathe(p, s * 1.72, .3, [(.2, .4), (.2, .62), (.13, .72), (.12, 2.75), (.2, 2.95), (.22, 3.1)], 'hewn_a', 10)
    faces = {
        0: [Open(0, 4.2, .4, 3.1, 3.3, .34, .62, portal, n=8, sill=False), Round(0, 10.9, 2.05, .36, .5, M.rose())],
        90: [Open(0, 1.5, 9.4, 11.4, 1.3, .24, .4, M.tracery(bars=0))], 270: [Open(0, 1.5, 9.4, 11.4, 1.3, .24, .4, M.tracery(bars=0))],
        180: [],
    }
    for yaw, ops in faces.items():
        with pc.at(0, 0, cz, yaw):
            with pc.at(0, 0, h):
                y0 = .7 if yaw == 0 else 6.2 if yaw != 180 else 12.0
                if yaw == 0:
                    M.masonry(pc, -h, h, .4, 14.4, ops, wall)
                else:
                    M.masonry(pc, -h, h, y0, 14.4, ops, wall)
                    if yaw != 180:  # башня чуть выступает вперёд боковых нефов
                        a, b = sorted((-h if yaw == 90 else h, (-h + 1.35) if yaw == 90 else (h - 1.35)))
                        M.masonry(pc, a, b, .7, y0, (), wall)
                # звонница
                bell = [Open(s * 1.35, 1.45, 15.7, 18.3, 1.3, .24, .55, M.louvers) for s in (-1, 1)]
                M.masonry(pc, -h, h, 14.4, top, bell, wall)
                # фронтончик над карнизом, как корона вокруг шпиля
                g = lambda v: max(0, 2.1 * (1 - (v - top) / 3.4))  # noqa: E731
                with pc.at(0, 0, -.05):
                    M.masonry(pc, lambda v: -g(v), g, top, top + 3.4, [Round(0, top + 1.15, .5, .18, .25, M.rose('glass_rose', 0), n=12, stones=8)], wall)
                    coping(pc, 2.1, top, 3.4, n=4, t=.26, end=.2)
                    if pc.lod < 2:
                        M.finial(pc, 0, 0, top + 3.55, .8, .09)
                cover_gablet(pc, 2.1, top, 3.4, 2.4)
    for (x, z, yaw) in ((h, h, 0), (h, -h, 90), (-h, -h, 180), (-h, h, 270)):
        with pc.at(0, 0, cz):
            M.quoins(pc, x, z, .7 if z > 0 else 6.0, 14.3, yaw)
            M.quoins(pc, x, z, 14.7, top - .1, yaw)
            with pc.at(x * .93, top + .3, z * .93):
                M.pinnacle(pc, .42, 4.6)
    sq = M.rect(-h, h, cz - h, cz + h)
    M.ring_band(pc, sq, M.STRING, 'hewn_a', y=8.0)
    M.ring_band(pc, sq, M.STRING, 'hewn_a', y=14.3)
    M.ring_band(pc, sq, M.CORNICE, 'hewn_a', y=top - .05)
    # рунный фриз над порталом
    if pc.lod < 2:
        with pc.at(0, 0, cz + h):
            for i in range(4):
                u = -3.0 + 1.5 * i
                pc.prism([(u + .02, 7.3), (u + 1.48, 7.3), (u + 1.48, 7.96), (u + .02, 7.96)], -.02, .08, 'frieze_rune', .02)
    # контрфорсы по углам фасада
    for s in (-1, 1):
        with pc.at(s * 3.2, 0, cz + h):
            M.buttress(pc, .8, .42, 12.6, y0=-1, steps=3)
            M.banner(pc, 0, 7.6, .66, 3.4, k=.36 + .1, waves=1)
    # шпиль с кольцом реки
    M.spire(pc, 0, cz, [(3.5, top + .35), (2.75, top + 2.0), (1.5, top + 7.4), (.12, top + 15.0)], 8, row=.36, w=(.3, .55))
    y = top + 14.7
    M.lathe(pc, 0, cz, [(.3, 0), (.34, .12), (.16, .3), (.12, .7), (.26, .85), (.12, 1.0), (.09, 1.35)], 'gold', 8, y=y)
    M.torus(pc, 0, y + 2.15, cz, .86, .1, 'gold', 28, 6)
    M.torus(pc, 0, y + 2.15, cz, .62, .055, 'gold_dark', 22, 5, yaw=90)
    M.lathe(pc, 0, cz, [(0.01, 0), (.26, .42), (0.01, .84)], 'glow', 6, cap=False, y=y + 1.73)
    pc.meta['top'] = y + 3.1


def cover_gablet(pc, hw, y, rise, depth, mat='slate'):
    """Крышка фронтончика, уходящая назад в шпиль."""
    A = (hw + .15, y - .1, .1)
    B = (hw + .15, y - .1, -depth)
    T0, T1 = (0, y + rise + .1, .1), (0, y + rise + .1, -depth)
    M.cover(pc, M.quad_plane(A, B, T1, T0), mat, deck=False)
    M.cover(pc, M.quad_plane((-B[0], B[1], B[2]), (-A[0], A[1], A[2]), T0, T1), mat, deck=False)


KINDS = {"temple": temple}
