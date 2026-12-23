"""Ратуша, большая палата (гильдия, лечебница, академия) и казармы стражи."""
import math

import mason as M
from mason import Open, Round, PI
from landmarks import coping
import geo


def stepped(hw, y0, steps, sh):
    """Полуширина ступенчатого фронтона по высоте."""
    def f(v):
        k = int(max(0, (v - y0)) / sh + 1e-6)
        return hw if v < y0 else max(0.0, hw * (1 - (k + 0) / steps) - .05)
    return f


# =================================================================== РАТУША, 14 × 20
def town_hall(pc):
    st = 'hewn'
    X0, X1, XC = -2.4, 6.8, 2.2          # главный корпус
    ZF, ZB = 9.0, -9.6
    hw = (X1 - X0) / 2
    EV = 9.9                              # верх стен
    foot = [(-6.9, 9.7), (-2.0, 9.7), (-2.0, 9.0), (6.8, 9.0), (6.8, -9.6), (-6.8, -9.6), (-6.8, 4.9), (-6.9, 4.9)]
    M.ring_band(pc, foot, M.PLINTH, 'hewn_d')

    # ---- фасад корпуса: аркада, большие окна зала, ступенчатый щипец
    door = Open(0, 1.55, .4, 2.35, .75, .16, .3, M.plank_door(), sill=False)
    win = Open(0, 1.15, 1.3, 2.4, .57, .16, .3, 'glass_warm')

    def niche(inner):
        def fill(p, o):
            with p.at(o.u, 0, -o.depth):
                f = lambda v: Open(0, o.w, o.y0, o.ys, o.rise).half(v) or 0  # noqa: E731
                M.masonry(p, lambda v: -f(v), f, .4, o.top(), [inner], st)
        return fill
    with pc.at(XC, 0, ZF):
        ar = [Open(u, 1.9, .4, 2.6, .95, .24, 1.0, niche(door if u == 0 else win), n=8, sill=False) for u in (-2.7, 0, 2.7)]
        M.masonry(pc, -hw, hw, .4, 4.9, ar, st)
        big = [Open(u, 1.6, 6.0, 8.0, .8, .24, .35, M.tracery('glass_warm', bars=1, ring=False, sw='hewn_a')) for u in (-2.7, 2.7)]
        big.insert(1, Open(0, 1.5, 5.15, 7.7, .75, .24, .35, M.plank_door(sw=('door_a',)), sill=False))
        M.masonry(pc, -hw, hw, 4.9, EV, big, st)
        n, sh = 6, 1.42
        f = stepped(hw + .15, EV, n, sh)
        for i in range(n):
            a, b = EV + sh * i, EV + sh * (i + 1)
            w = f(a + .1)
            ops = [Open(u, .95, EV + .35, EV + 1.05, 0, .18, .25, 'glass_warm') for u in (-2.6, 2.6)] if i == 0 else []
            M.masonry(pc, -w, w, a, b, ops, st)
            if pc.lod < 2:
                w2 = f(b + .1) if i < n - 1 else 0
                for s in (-1, 1):
                    x0, x1 = sorted((s * (w2 - .02), s * (w + .12)))
                    pc.box(x0, x1, b - .02, b + .2, -.5, .12, 'hewn_a', .035)
            if pc.lod < 2:  # торцы ступеней сзади
                with pc.at(0, 0, -.45, 180):
                    pc.panel(-w, w, a, b, 0, 'hewn_c')
                for s in (-1, 1):
                    with pc.at(s * w, 0, -.22, 90 * s):
                        pc.panel(-.24, .24, a, b, 0, 'hewn_c')
        with pc.at(0, EV + sh * 2.35, .02):
            M.crest(pc, .85, 'gold', 'crest_river')
        M.finial(pc, 0, -.2, EV + sh * n + .18, 1.5, .14)
        # балкон бургомистра
        M.corbels(pc, -1.7, 1.7, 5.0, step=.85, w=.28, out=1.0, h=.8, sw=('hewn_a', 'hewn_b'))
        pc.box(-1.9, 1.9, 4.95, 5.15, -.05, 1.25, 'hewn_a', .035, drop=('c-',))
        if pc.lod < 2:
            for i in range(9):
                M.lathe(pc, -1.72 + .43 * i, 1.12, [(.07, 5.15), (.09, 5.3), (.045, 5.42), (.085, 5.6), (.05, 5.8), (.07, 5.88)], 'hewn_a', 7, cap=False)
            for s in (-1, 1):
                for k in (.35, .72):
                    M.lathe(pc, s * 1.72, k, [(.07, 5.15), (.09, 5.3), (.045, 5.42), (.085, 5.6), (.05, 5.8), (.07, 5.88)], 'hewn_a', 7, cap=False)
                pc.box(s * 1.72 - .1, s * 1.72 + .1, 5.86, 6.02, 0, 1.2, 'hewn_a', .025, drop=('c-',))
        else:
            pc.panel(-1.85, 1.85, 5.1, 6.0, 1.2, 'hewn_b')
        pc.box(-1.85, 1.85, 5.86, 6.02, 1.02, 1.24, 'hewn_a', .025)
        for u in (-1.45, 1.45):
            M.banner(pc, u, 9.2, .85, 2.9, k=.14)
        for u in (-1.36, 1.36):
            M.lantern(pc, u, 2.5, .05)
        M.quoins(pc, hw, 0, .7, EV, 0, big=.56, small=.38)
        M.steps(pc, 2.6, .4, 2, .36)
    M.ring_band(pc, [(X1, 9.0), (-2.0, 9.0)][::-1], M.STRING, 'hewn_a', closed=False, y=EV - .1)
    M.ring_band(pc, [(XC + 1.95, 9.0), (X1, 9.0), (X1, ZB), (-6.8, ZB)][:], M.STRING, 'hewn_a', closed=False, y=4.78)

    # ---- восточная сторона: каменный низ, фахверковый верх
    with pc.at(X1, 0, (ZF + ZB) / 2, 90):
        L = (ZF - ZB) / 2
        ops = [Open(-L + 1.55 + 3.1 * i, 1.15, 1.4, 2.7, .57, .2, .3, 'glass_warm') for i in range(6)]
        M.masonry(pc, -L, L, .7, 4.95, ops, st)
        M.tfront(pc, -L + .35, L, 5.0, EV - 5.0, 'OoO.OoO.O')
    M.quoins(pc, X1, ZB, .7, 4.8, 90)
    # север
    with pc.at(XC, 0, ZB, 180):
        M.masonry(pc, -hw, hw, .7, 4.95, [Open(u, 1.15, 1.4, 2.7, .57, .2, .3, 'glass_warm') for u in (-2.6, 2.6)] + [Open(0, 1.4, .4, 2.3, .6, .2, .3, M.plank_door(False), sill=False)], st)
        M.tfront(pc, -hw, hw, 5.0, EV - 5.0, 'o.oo.')
        with pc.at(0, EV, 0):
            M.tgable(pc, hw, 7.9, Open(0, 1.3, 1.9, 3.2, .65, .1, .25, 'glass'))
    M.tpost(pc, X1, ZB, 5.0, EV - 5.0, 90)
    # крыша корпуса: черепица
    M.gable_roof(pc, X0, X1, ZB, ZF - .35, EV, 8.0, ov=.55, mat='tile', kick=.16, ends=(.45, 0))
    with pc.at(XC, 0, ZB - .45, 180):
        M.barge(pc, -hw, hw, EV + .05, 8.0, -.02, ov=.55, kick=.16, h=.34)
    for z in (4.6, -.2, -5.0):
        with pc.at(X1 - 1.15, EV + 1.9, z, 90):
            M.dormer(pc, 1.5, 1.25, 2.4, 1.05, 'tile')
    for z in (.8, -5.4):
        with pc.at(X0 + 1.15, EV + 1.9, z, 270):
            M.dormer(pc, 1.5, 1.25, 2.4, 1.05, 'tile')
    M.chimney(pc, XC + 1.6, EV + 4.6, -7.4, 4.0)
    M.chimney(pc, XC - 1.6, EV + 4.6, -2.4, 4.0)

    # ---- западное крыло (архив): ниже, под одной крышей-навесом
    with pc.at(-6.8, 0, -2.35, 270):
        ops = [Open(-7.25 + 1.8 + 2.72 * i, 1.15, 1.4, 2.7, .57, .2, .3, 'glass_warm') for i in range(5)]
        M.masonry(pc, -7.25, 7.25, .7, 5.7, ops, st)
    with pc.at(-4.6, 0, ZB, 180):
        g = lambda v: 2.2 if v < 5.7 else max(-2.2, 2.2 - (v - 5.7) / 3.5 * 4.4)  # noqa: E731
        M.masonry(pc, -2.2, g, .7, 9.2, [Open(0, 1.15, 1.4, 2.7, .57, .2, .3, 'glass_warm')], st)
    M.quoins(pc, -6.8, ZB, .7, 5.6, 180)
    M.cover(pc, M.quad_plane((-7.35, 5.45, ZB - .4), (-7.35, 5.45, 5.0), (-2.4, 9.35, 5.0), (-2.4, 9.35, ZB - .4)), 'tile')
    with pc.at(-2.4, 0, -2.4, 270):  # стена корпуса над крылом
        pc.panel(-7.2, 7.4, 8.6, EV, 0, 'plaster_a', 5 if pc.lod < 2 else 1)

    clock_tower(pc, -4.45, 7.3, 2.45)


def clock_tower(pc, cx, cz, h):
    st = 'hewn'
    T1, T2 = 19.2, 23.2
    for yaw in (0, 90, 180, 270):
        with pc.at(cx, 0, cz, yaw):
            with pc.at(0, 0, h):
                y0 = .7 if yaw != 90 else 4.0
                ops = [Open(0, .75, y, y + 1.2, .5, .2, .35, 'glass_warm') for y in ((7.0, 11.2, 15.2) if yaw in (0, 270) else (12.4, 15.8))]
                if yaw == 90:
                    M.masonry(pc, -h, -h + 1.2, .7, 4.0, (), st)
                M.masonry(pc, -h, h, y0, T1, ops, st)
                M.corbels(pc, -h - .1, h + .1, T1 + .25, step=.7, w=.24, out=.42, h=.6)
                if yaw == 0 and pc.lod < 2:  # доска заданий
                    pc.box(-1.35, 1.35, 1.35, 3.0, 0, .1, 'timber_b', .02, grain='a', drop=('c-',))
                    for i, (a, b, w, hh) in enumerate(((-1.12, 2.25, .5, .58), (-.45, 2.05, .55, .72), (.3, 2.3, .42, .5), (.78, 2.0, .45, .75), (-1.0, 1.5, .62, .55), (-.2, 1.46, .5, .5), (.42, 1.45, .7, .45))):
                        pc.prism([(a, b), (a + w, b + .02), (a + w - .01, b + hh), (a + .01, b + hh - .02)], .1, .115, 'parchment', 0)
                    with pc.at(0, 3.0, .02):
                        M.cover(pc, M.quad_plane((-1.55, -.02, .62), (1.55, -.02, .62), (1.55, .42, 0), (-1.55, .42, 0)), 'shingle', .24, (.2, .32))
                    M.lantern(pc, 1.75, 2.6, .05)
            # ярус часов: фахверк на кронштейнах
            H = h + .42
            with pc.at(0, 0, H):
                clock = Round(0, (T1 + T2) / 2 + .12, 1.32, .001, .12, M.rose('clock', 0), n=24)
                M.masonry(pc, -H, H, T1 + .2, T2, [clock], dict(M.STYLE['plaster'], back='plaster_a'), frames=False)
                if pc.lod < 2:
                    M.ring_flat(pc, 0, clock.c, 1.42, .13, -.05, .12, 'gold', 24)
                    for a, b in ((-H, -H + .24), (H - .24, H)):
                        pc.box(a, b, T1 + .2, T2, -.1, .06, 'timber_a', .02, grain='b', drop=('c-',))
                    for y in (T1 + .2, T2 - .26):
                        pc.box(-H, H, y, y + .26, -.1, .07, 'timber_a', .02, grain='a', drop=('c-',))
                    for s in (-1, 1):
                        for (ya, yb, up) in ((T1 + .46, T1 + 1.35, s > 0), (T2 - 1.15, T2 - .26, s < 0)):
                            M.walls.brace(pc, *sorted((s * 1.25, s * (H - .24))), ya, yb, rising=up)
    for (x, z, yaw) in ((h, h, 0), (h, -h, 90), (-h, -h, 180), (-h, h, 270)):
        M.quoins(pc, cx + x, cz + z, .7 if x < 0 or z > 0 else 9, T1 - .4, yaw, big=.72, small=.44)
    for y in (4.78, 10.0):
        M.ring_band(pc, M.rect(cx - h, cx + h, cz - h, cz + h), M.STRING, 'hewn_a', y=y)
    H = h + .42
    M.ring_band(pc, M.rect(cx - H, cx + H, cz - H, cz + H), [(0, 0), (.1, 0), (.1, .22), (0, .22)], 'timber_a', y=T1 + .1, step=9)
    # крыша: отлив, крутой шатёр, открытый фонарик с колоколом, колпак
    M.spire(pc, cx, cz, [(H + .5, T2 - .05), (H - .3, T2 + 1.0), (1.15, T2 + 5.0)], 4, row=.38)
    y = T2 + 4.9
    pc.box(cx - 1.3, cx + 1.3, y, y + .22, cz - 1.3, cz + 1.3, 'timber_a', .03)
    for sx in (-1, 1):
        for sz in (-1, 1):
            pc.box(cx + sx * .95 - .1, cx + sx * .95 + .1, y + .2, y + 1.9, cz + sz * .95 - .1, cz + sz * .95 + .1, 'timber_a', .02, grain='b')
    M.lathe(pc, cx, cz, [(.5, .45), (.46, .6), (.34, .95), (.3, 1.25), (.12, 1.42), (.06, 1.9)], 'gold_dark', 12, y=y)
    M.spire(pc, cx, cz, [(1.4, y + 1.85), (.95, y + 2.45), (.06, y + 4.6)], 4, row=.3, w=(.24, .4))
    M.finial(pc, cx, cz, y + 4.4, 1.5, .13)
    M.pennant(pc, cx, y + 5.6, cz, 1.3, .6)


# =================================================================== БОЛЬШАЯ ПАЛАТА, 12 × 16
def guild_hall(pc):
    """Одна форма на дом гильдий, лечебницу и палаты лорда — поэтому без цеховых знаков: только герб города."""
    G = 4.3                                # верх каменного этажа
    EV = 7.7
    hw, ZF, ZB = 5.7, 7.6, -7.6            # верхний этаж
    iw, zf = 5.35, 5.4                     # каменный этаж; спереди — галерея на столбах
    M.ring_band(pc, [(-5.6, 7.8), (5.6, 7.8), (5.6, -7.5), (-5.6, -7.5)], [(.12, -1.2), (.12, .34), (.06, .4), (0, .4)], 'stone_c', step=1.1)
    if pc.lod < 2:
        for i in range(8):
            pc.box(-5.6 + 1.4 * i + .01, -4.2 + 1.4 * i - .01, .2, .405, 5.2, 7.85, pc.rng.choice(('hewn_c', 'hewn_d', 'stone_b')), .02, drop=('b-', 'c-'))
    else:
        pc.box(-5.6, 5.6, 0, .4, 5.2, 7.8, 'hewn_c', 0)
    V = [(-5.6, .39, 5.4), (5.6, .39, 5.4), (5.6, .39, -7.5), (-5.6, .39, -7.5)]  # верх цоколя вдоль стен
    pc.add_mesh(V, [[0, 1, 2, 3]], [[geo.uvr('stone_c', *q) for q in ((0, 0), (1, 0), (1, 1), (0, 1))]])
    st = 'rubble'
    glass = lambda u: Open(u, 1.25, 1.35, 2.6, .62, .22, .32, M.tracery('glass_warm', bars=1, ring=False, sw='timber_b'))  # noqa: E731
    with pc.at(0, 0, zf):
        M.masonry(pc, -iw, iw, .4, G, [glass(-3.4), Open(0, 2.3, .4, 2.2, 1.15, .3, .4, M.plank_door(), n=7, sill=False), glass(3.4)], st)
        for u in (-1.75, 1.75):
            M.lantern(pc, u, 2.35, .05)
    for s in (-1, 1):
        with pc.at(s * iw, 0, (zf - 7.4) / 2, 90 * s):
            L = (zf + 7.4) / 2
            M.masonry(pc, -L, L, .4, G, [glass(-L + 1.9 + 3.0 * i) for i in range(4)], st)
        M.quoins(pc, s * iw, zf, .4, G, 0 if s > 0 else 270, big=.7, small=.42, h=.48)
        M.quoins(pc, s * iw, -7.4, .4, G, 90 if s > 0 else 180, big=.7, small=.42, h=.48)
    with pc.at(0, 0, -7.4, 180):
        M.masonry(pc, -iw, iw, .4, G, [glass(-3.2), Open(0, 1.3, .4, 2.3, .55, .22, .3, M.plank_door(False), sill=False), glass(3.2)], st)
    # галерея: столбы с подкосами под свесом второго этажа
    for i, x in enumerate((-5.35, -2.55, 2.55, 5.35)):
        with pc.at(x, .4, 7.25):
            pc.box(-.24, .24, 0, .35, -.24, .24, 'hewn_b', .035, drop=('b-',))
            pc.box(-.17, .17, .35, G - .4, -.17, .17, 'timber_a', .03, grain='b', drop=('b-', 'b+'))
            if pc.lod < 2:
                for s in (-1, 1):
                    if (i == 0 and s < 0) or (i == 3 and s > 0):
                        continue
                    pts = [(s * .15, G - 1.75), (s * .15, G - 1.4), (s * .95, G - .55), (s * 1.3, G - .55)]
                    pc.prism(pts, -.09, .09, 'timber_b', .02, back=True)
    # перекрытие: торцы балок и обвязка
    pc.box(-hw, hw, G - .15, G + .2, ZF - .5, ZF + .05, 'timber_a', .03, grain='a')
    pc.box(-hw, hw, G - .15, G + .2, ZB - .05, ZB + .4, 'timber_a', .03, grain='a')
    for s in (-1, 1):
        pc.box(*sorted((s * (hw - .4), s * (hw + .05))), G - .15, G + .2, ZB, ZF, 'timber_a', .03, grain='c')
    V = [(-hw, G - .1, ZF), (hw, G - .1, ZF), (hw, G - .1, ZB), (-hw, G - .1, ZB)]
    pc.add_mesh(V, [[3, 2, 1, 0]], [[geo.uvr('plank_in', *q) for q in ((0, 1), (1, 1), (1, 0), (0, 0))]])
    if pc.lod == 0:
        for i in range(9):
            x = -5.2 + 1.3 * i
            pc.box(x - .1, x + .1, G - .32, G - .1, 5.4, ZF + .16, 'timber_b', .02, grain='c')
        for s in (-1, 1):
            for i in range(11):
                z = -7.0 + 1.36 * i
                pc.box(*sorted((s * 5.3, s * (hw + .14))), G - .32, G - .1, z - .1, z + .1, 'timber_b', .02, grain='a')
    H = EV - G - .1
    with pc.at(0, 0, ZF):
        M.tfront(pc, -hw, hw, G + .1, H, 'O.oo.O')
    for s in (-1, 1):
        with pc.at(s * hw, 0, 0, 90 * s):
            M.tfront(pc, ZB, ZF, G + .1, H, '.O.oo.O.')
    with pc.at(0, 0, ZB, 180):
        M.tfront(pc, -hw, hw, G + .1, H, '.o..o.')
    for (x, z, yaw) in ((hw, ZF, 0), (hw, ZB, 90), (-hw, ZB, 180), (-hw, ZF, 270)):
        M.tpost(pc, x, z, G + .1, H, yaw)
    # крыша: высокая, дранка, полувальмы по торцам — силуэт «шапкой»
    R = 6.4
    half_hip(pc, hw, ZB, ZF, EV, R, .34, 'shingle')
    for (z, yaw) in ((ZF, 0), (ZB, 180)):
        with pc.at(0, EV, z, yaw):
            cut = R * .66
            g = lambda v: hw * (1 - v / R)  # noqa: E731
            M.masonry(pc, lambda v: -g(v), g, 0, cut + .3, [], dict(M.STYLE['plaster']))
            if pc.lod < 2:
                gable_frame(pc, hw, R, cut)
            pc.panel(-.95, .95, 1.75, 3.35, .03, 'glass_warm')
            if pc.lod < 2:
                for a, b in ((-1.1, -.93), (-.08, .08), (.93, 1.1)):
                    pc.box(a, b, 1.6, 3.5, -.05, .08, 'timber_a', .02, grain='b', drop=('c-',))
                for y in (1.55, 3.35):
                    pc.box(-1.25, 1.25, y, y + .2, -.05, .1, 'timber_a', .02, grain='a', drop=('c-',))
            if yaw == 0:
                with pc.at(0, .84, .1):
                    M.crest(pc, .55, 'gold', 'crest_river')
    for s in (-1, 1):
        for z in (3.6, -2.6):
            with pc.at(s * (hw - 1.25), EV + 1.35, z, 90 * s):
                M.dormer(pc, 1.6, 1.3, 2.6, 1.1, 'shingle')
    M.chimney(pc, 1.9, EV + 2.8, -4.9, 5.0, 1.1, .85)
    M.chimney(pc, -2.2, EV + 2.8, .8, 4.6, 1.0, .8)
    # фонарь-вытяжка на коньке
    with pc.at(0, EV + R - .5, 2.2):
        pc.box(-.75, .75, 0, .75, -.75, .75, 'shingle_wood2', .03, drop=('b-',))
        for i in range(4):
            with pc.at(0, .75, 0, 90 * i):
                pc.panel(-.62, .62, 0, 1.0, .5, 'soot')
                if pc.lod < 2:
                    for a in (-.66, -.08, .5):
                        pc.box(a, a + .16, 0, 1.0, .48, .64, 'timber_a', .02, drop=('b-', 'c-'))
        M.spire(pc, 0, 0, [(1.05, 1.7), (.62, 2.2), (.05, 3.7)], 4, 'shingle', row=.28, w=(.2, .34))
        M.finial(pc, 0, 0, 3.55, 1.1, .1)


def half_hip(pc, hw, z0, z1, y, R, cut, mat, ov=.6, eg=.5):
    """Двускатная крыша со срезанными углами торцов (полувальма). cut — доля высоты под срезом."""
    t = R / hw
    ye = y - ov * t * .5
    kick = .16
    xk, yk = hw * (1 - kick), y + R * kick
    yc = y + R * (1 - cut)
    xc = hw * cut
    d = R * cut * .62                      # вальма положе ската
    za, zb = z0 - eg, z1 + eg
    for s in (1, -1):
        def q(a, b, c, e):
            pts = [(s * a[0], a[1], a[2]), (s * b[0], b[1], b[2]), (s * c[0], c[1], c[2]), (s * e[0], e[1], e[2])]
            return pts if s > 0 else [pts[1], pts[0], pts[3], pts[2]]
        M.cover(pc, M.quad_plane(*q((hw + ov, ye, zb), (hw + ov, ye, za), (xk, yk, za), (xk, yk, zb))), mat)
        M.cover(pc, M.quad_plane(*q((xk, yk, zb), (xk, yk, za), (xc, yc, za), (xc, yc, zb))), mat)
        M.cover(pc, M.quad_plane(*q((xc, yc, zb), (xc, yc, za), (0, y + R, za + d), (0, y + R, zb - d))), mat)
        M.ridge(pc, (s * xc, yc + .1, zb), (0, y + R + .1, zb - d), mat, .16)
        M.ridge(pc, (s * xc, yc + .1, za), (0, y + R + .1, za + d), mat, .16)
        if pc.lod < 2:
            for (z, t2) in ((zb, 0), (za, 1)):
                pr = [(hw + ov, ye), (xk, yk), (xc, yc)]
                for (a, ya), (b, yb) in zip(pr, pr[1:]):
                    P = []
                    for zz in ((z - .1, z + .02) if t2 == 0 else (z - .02, z + .1)):
                        for (px, py) in ((a, ya), (b, yb)):
                            for dy in (-.18, .2):
                                P.append((s * px, py + dy, zz))
                    pc.hexa(P, 'timber_b', .02, grain='b')
    M.cover(pc, M.quad_plane((-xc, yc, zb), (xc, yc, zb), (0, y + R, zb - d), (0, y + R, zb - d)), mat)
    M.cover(pc, M.quad_plane((xc, yc, za), (-xc, yc, za), (0, y + R, za + d), (0, y + R, za + d)), mat)
    M.ridge(pc, (0, y + R + .13, za + d), (0, y + R + .13, zb - d), mat)


def gable_frame(pc, hw, R, cut):
    W = M.walls
    ceil = W.Tent(2 * hw, math.degrees(math.atan(R / hw)))
    for y in (0, 1.55, 3.35):
        if y < cut:
            lim = ceil.lim(y + .18) - .02
            if y == 0:
                W.member(pc, -lim, lim, y, y + .18, 'a')
            else:
                W.member(pc, -lim, -1.2, y, y + .18, 'a')
                W.member(pc, 1.2, lim, y, y + .18, 'a')
    for x in (-3.9, -2.5, 2.5, 3.9):
        t = ceil(abs(x) + .08)
        if t > .5:
            W.member(pc, x - .08, x + .08, .18, min(t, cut), 'b', ceil)
    for s in (-1, 1):
        W.brace(pc, *sorted((s * 1.15, s * 2.4)), .18, 1.55, rising=s > 0)
        W.brace(pc, *sorted((s * 1.15, s * 2.4)), 1.73, 3.35, rising=s < 0)


# =================================================================== КАЗАРМЫ, 28 × 12
def barracks(pc):
    st = 'castle'
    X0, X1 = -8.8, 8.4                     # длинный корпус
    ZF, ZB = 4.9, -5.7
    EV = 7.0
    M.ring_band(pc, [(-13.9, 5.9), (-8.6, 5.9), (-8.6, 4.9), (8.4, 4.9), (8.4, 5.8), (13.8, 5.8), (13.8, -5.7), (-13.9, -5.7)], M.PLINTH, 'stone_c')
    slit = lambda u, y: Open(u, .62, y, y + 1.15, 0, .2, .32, 'glass')  # noqa: E731
    L, xc = (X1 - X0) / 2, (X0 + X1) / 2
    with pc.at(xc, 0, ZF):
        ops = [slit(u, 1.6) for u in (-7.2, -5.2, -3.2, 3.2, 5.2, 7.2)]
        ops.append(Open(0, 2.6, .4, 2.3, 1.1, .34, .5, M.plank_door(sw=('door_a',)), n=7, sill=False))
        M.masonry(pc, -L, L, .4, 4.1, ops, st)
        M.masonry(pc, -L, L, 4.1, EV, [Open(u, .95, 4.95, 6.2, 0, .18, .3, 'glass_warm') for u in (-7.0, -4.6, -2.2, 2.2, 4.6, 7.0)] +
                  [Open(0, 1.1, 4.3, 6.35, 0, .18, .25, M.plank_door(False), sill=False)], st)
        # деревянная галерея второго этажа
        if pc.lod < 2:
            gallery(pc, -L + .3, L - .3, 4.05)
        else:
            pc.box(-L + .3, L - .3, 3.95, 4.15, 0, 1.0, 'timber_a', 0)
            pc.panel(-L + .3, L - .3, 4.15, 5.05, .95, 'plank_b')
        for u in (-1.95, 1.95):
            M.lantern(pc, u, 2.35, .05)
        for u in (-4.2, 4.2):
            with pc.at(u, 0, .22):
                M.spear_rack(pc)
        M.steps(pc, 3.2, .4, 2, .36)
    with pc.at(xc, 0, ZB, 180):
        M.masonry(pc, -L, L, .7, EV, [slit(u, 1.7) for u in (-7, -4.2, -1.4, 1.4, 4.2, 7)] + [slit(u, 4.9) for u in (-7, -4.2, -1.4, 1.4, 4.2, 7)], st)
    # крыша корпуса: сланец, конёк вдоль фасада
    with pc.at(0, 0, (ZF + ZB) / 2, 90):
        hw = (ZF - ZB) / 2
        M.gable_roof(pc, -hw, hw, X0 - .1, X1 + .1, EV, 4.7, ov=.6, kick=.18, ends=(0, 0))
    for x in (-5.6, -.2, 5.2):
        with pc.at(x, EV + 1.0, ZF - 1.0, 0):
            M.dormer(pc, 1.5, 1.2, 2.1, 1.0)
    for x in (-7.0, 1.8, 6.9):
        M.chimney(pc, x, EV + 2.6, -2.2, 3.6)

    # ---- бастион арсенала справа: зубцы, лицо вперёд
    BX, BZ, bw, bl = 11.1, .05, 2.7, 5.75
    T = 8.9
    for yaw, half, ops in ((0, bw, [Open(0, 1.5, .4, 2.3, .75, .28, .4, M.plank_door(), sill=False), slit(0, 5.4)]), (90, bl, [slit(-3, 1.7), slit(0, 1.7), slit(3, 1.7), slit(-1.6, 5.2), slit(1.6, 5.2)]),
                           (180, bw, [slit(0, 1.7), slit(0, 5.2)]), (270, bl, [])):
        with pc.at(BX, 0, BZ, yaw):
            with pc.at(0, 0, bl if yaw in (0, 180) else bw):
                M.masonry(pc, -half, half, .7 if yaw != 270 else 4.0, T, ops, st)
                if yaw == 270:
                    M.masonry(pc, half - 1.0, half, .7, 4.0, (), st)
                M.parapet(pc, half, T)
    pc.add_mesh([(BX - 3, T + .08, bl + .3), (BX + 3, T + .08, bl + .3), (BX + 3, T + .08, -bl - .2), (BX - 3, T + .08, -bl - .2)], [[0, 1, 2, 3]], [[geo.uvr('cobble', *q) for q in ((0, 0), (1, 0), (1, 1), (0, 1))]])
    for (sx, sz, yaw) in ((1, 1, 0), (1, -1, 90), (-1, 1, 270)):
        M.quoins(pc, BX + sx * bw, BZ + sz * bl, .7, T - .3, yaw, ('hewn_b', 'hewn_c', 'stone_a'))
    with pc.at(BX, 0, BZ + bl):
        for u in (-1.6, 1.6):
            M.banner(pc, u, 7.4, .85, 3.1, 'banner_guard')

    # ---- дозорная башня слева с деревянным верхом
    watch_tower(pc, -11.25, 3.2, 2.65)
    # конюшня за башней
    with pc.at(-13.9, 0, -2.55, 270):
        M.masonry(pc, -3.15, 3.15, .7, 3.6, [slit(-1.4, 1.7), slit(1.4, 1.7)], 'rubble')
    with pc.at(-11.35, 0, ZB, 180):
        g = lambda v: 2.55 if v < 3.6 else max(-2.55, 2.55 - (v - 3.6) / 2.6 * 5.1)  # noqa: E731
        M.masonry(pc, -2.55, g, .7, 6.2, [Open(-.4, 2.0, .4, 2.6, 0, .24, .3, M.plank_door(sw=('plank_b',)), sill=False)], 'rubble')
    M.cover(pc, M.quad_plane((-14.3, 3.4, -6.1), (-14.3, 3.4, .6), (-8.8, 6.4, .6), (-8.8, 6.4, -6.1)), 'shingle')
    with pc.at(X0, 0, -.4, 270):
        hw = (ZF - ZB) / 2
        g = lambda v: hw if v < EV else max(0, hw * (1 - (v - EV) / 4.7))  # noqa: E731
        M.masonry(pc, lambda v: -g(v), g, 3.0, EV + 4.7, (), 'rubble')
        coping(pc, hw, EV, 4.7, k=.05)
    with pc.at(X1, 0, -.4, 90):
        M.masonry(pc, lambda v: -g(v), g, EV, EV + 4.7, (), 'rubble')
        coping(pc, hw, EV, 4.7, k=.05)


def gallery(pc, u0, u1, y, d=1.05):
    """Галерея: консоли, настил, перила, столбики до свеса крыши."""
    n = round((u1 - u0) / 2.05)
    st = (u1 - u0) / n
    for i in range(n + 1):
        u = u0 + st * i
        pc.box(u - .09, u + .09, y - .3, y - .08, -.05, d + .06, 'timber_a', .02, grain='c', drop=('c-',))
        pc.hexa([(u - .07, y - .92, -.02), (u + .07, y - .92, -.02), (u - .07, y - .28, d * .7), (u + .07, y - .28, d * .7),
                 (u - .07, y - 1.14, -.02), (u + .07, y - 1.14, -.02), (u - .07, y - .28, d * .92), (u + .07, y - .28, d * .92)], 'timber_b', .015, grain='b')
        pc.box(u - .08, u + .08, y, y + 2.75, d - .12, d + .04, 'timber_a', .02, grain='b', drop=('b-',))
    for k in range(4):
        pc.box(u0 - .1, u1 + .1, y - .08, y, d * k / 4 + .005, d * (k + 1) / 4 - .005, pc.rng.choice(('plank_a', 'plank_b')), .01, grain='a')
    pc.box(u0, u1, y + .95, y + 1.07, d - .1, d + .04, 'timber_a', .02, grain='a')
    pc.box(u0, u1, y + 2.62, y + 2.82, d - .12, d + .05, 'timber_a', .02, grain='a')
    for i in range(n):
        u = u0 + st * i
        m = 5 if pc.lod == 0 else 2
        w = (st - .16) / m
        for j in range(m):
            a = u + .08 + w * j
            pc.box(a + .03, a + w - .03, y + .06, y + .95, d - .06, d - .01, pc.rng.choice(('plank_a', 'plank_b', 'plank_b')), .012 if pc.lod == 0 else 0, grain='b', drop=('b-', 'b+'))


def watch_tower(pc, cx, cz, h):
    st = 'castle'
    T = 13.2
    slit = lambda u, y: Open(u, .5, y, y + 1.3, 0, .18, .32, 'soot')  # noqa: E731
    for yaw in (0, 90, 180, 270):
        with pc.at(cx, 0, cz, yaw):
            with pc.at(0, 0, h):
                ops = [slit(0, 7.2), slit(0, 10.6)] if yaw != 0 else [slit(0, 10.6)]
                y0 = .7
                M.masonry(pc, -h, h, y0, T, ops, st)
                if yaw == 0:
                    M.banner(pc, 0, 9.4, 1.5, 4.2, 'banner_guard')
                    for u in (-1.45, 1.45):
                        M.shield(pc, u, 3.0, .05, .42)
                if pc.lod < 2:
                    for u in (-h + .3, -h / 3, h / 3, h - .3):  # подкосы деревянного яруса
                        pc.hexa([(u - .1, T - 1.05, -.02), (u + .1, T - 1.05, -.02), (u - .1, T, .5), (u + .1, T, .5),
                                 (u - .1, T - 1.4, -.02), (u + .1, T - 1.4, -.02), (u - .1, T, .74), (u + .1, T, .74)], 'timber_b', .02, grain='b')
            H = h + .75
            with pc.at(0, 0, H):
                pc.box(-H, H, T - .1, T + .16, -.2, .04, 'timber_a', .02, grain='a')
                n = 9 if pc.lod == 0 else 4 if pc.lod == 1 else 1
                for i in range(n):
                    a, b = -H + 2 * H * i / n, -H + 2 * H * (i + 1) / n
                    pc.box(a + .01, b - .01, T + .1, T + 1.35, -.12, -.03, pc.rng.choice(('plank_a', 'plank_b', 'plank_b', 'plank_c')), .012, grain='b', drop=('c-',))
                pc.panel(-H + .5, H - .5, T + 1.35, T + 2.8, -.5, 'soot')
                pc.box(-H, H, T + 1.3, T + 1.48, -.18, .05, 'timber_a', .02, grain='a')
                pc.box(-H, H, T + 2.7, T + 2.92, -.2, .05, 'timber_a', .02, grain='a')
                for u in (-H + .12, -H / 3, H / 3, H - .12):
                    pc.box(u - .11, u + .11, T + 1.4, T + 2.75, -.2, .02, 'timber_a', .02, grain='b', drop=('b-', 'b+'))
    for (x, z, yaw) in ((h, h, 0), (h, -h, 90), (-h, -h, 180), (-h, h, 270)):
        M.quoins(pc, cx + x, cz + z, .7, T - 1.4, yaw, ('hewn_b', 'hewn_c', 'stone_a'))
    H = h + .75
    V = [(cx - H, T - .05, cz + H), (cx + H, T - .05, cz + H), (cx + H, T - .05, cz - H), (cx - H, T - .05, cz - H)]
    pc.add_mesh(V, [[3, 2, 1, 0]], [[geo.uvr('plank_in', *q) for q in ((0, 1), (1, 1), (1, 0), (0, 0))]])
    M.spire(pc, cx, cz, [(H + .55, T + 2.7), (H - .35, T + 3.7), (.1, T + 8.0)], 4, 'shingle', row=.4)
    M.finial(pc, cx, cz, T + 7.8, 1.5, .13, 'iron_light')
    M.pennant(pc, cx, T + 9.0, cz, 1.5, .7, 'banner_guard')


KINDS = {'town_hall': town_hall, 'guild_hall': guild_hall, 'barracks': barracks}
