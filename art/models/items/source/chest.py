"""Сундук-тайник. a — на мшистой кочке посреди топи (так он стоит в игре: точка p6_marsh), b — сухой, на земле.
Крышка — отдельный узел lid с осью на петлях: когда в игре появится открывание, модель переделывать не нужно."""
import math

from shape import PI, lerp

W, D, H = 0.94, 0.62, 0.42  # ящик: ширина, глубина, высота стенок


def hoop(it, x0, x1, r0, r1, sw, z0=0.0, a0=0.0, a1=PI, n=8):
    """Дуга над крышкой: полоса железа (или доска) от задней кромки к передней; ry сплющен."""
    if it.lod:
        n = max(3, n // (2 * it.lod))
    k = 0.72
    ring = lambda r, x: [(x, r * k * math.sin(lerp(a0, a1, i / n)), z0 - r * math.cos(lerp(a0, a1, i / n))) for i in range(n + 1)]  # noqa: E731
    A, B = ring(r1, x0), ring(r1, x1)
    C, E = ring(r0, x0), ring(r0, x1)
    m = n + 1
    V = A + B + C + E
    F, U = [], []
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        F += [[i, i + 1, m + i + 1, m + i], [i + 1, i, 2 * m + i, 2 * m + i + 1], [m + i, m + i + 1, 3 * m + i + 1, 3 * m + i]]
        U += [[(0, t0), (0, t1), (1, t1), (1, t0)], [(.1, t1), (.1, t0), (.2, t0), (.2, t1)], [(.8, t0), (.8, t1), (.9, t1), (.9, t0)]]
    it.add(V, F, U, sw, flat=False)


def chest(it, v):
    dark = v == 1
    wood = ('timber_b', 'plank_c') if dark else ('plank_b', 'plank_a')
    metal, trim = ('bronze', 'gold') if dark else ('iron_light', 'gold')
    if v == 0:
        hummock(it)
    with it.at(0, 0.17 if v == 0 else 0, 0, yaw=0 if v else 5, roll=0 if v else -4, pitch=0 if v else 3):
        y0 = 0.05
        # ящик: доски на четыре стороны, дно внутри
        rows = 3 if it.lod < 2 else 1
        for j in range(rows):
            a, b = y0 + H * j / rows, y0 + H * (j + 1) / rows - (.006 if it.lod == 0 else 0)
            for s in (-1, 1):
                it.box(-W / 2, W / 2, a, b, s * D / 2 - .025, s * D / 2 + .025, wood[(j + (s > 0)) % 2], .009, drop=('y-',) if j else ())
                it.box(s * W / 2 - .024, s * W / 2 + .024, a, b, -D / 2 + .02, D / 2 - .02, wood[j % 2], .009, grain=2)
        if it.lod == 0:
            it.box(-W / 2 + .03, W / 2 - .03, y0 + .02, y0 + .04, -D / 2 + .03, D / 2 - .03, 'soot', 0, drop=('y-', 'x-', 'x+', 'z-', 'z+'))
        # железо: углы, пояса, ножки
        if it.lod < 2:
            for sx in (-1, 1):
                for sz in (-1, 1):
                    x, z = sx * (W / 2 + .004), sz * (D / 2 + .008)
                    it.box(x - .045, x + .045, y0 - .012, y0 + H, z - .034, z + .034, metal, .012)
                    it.box(x - .055, x + .055, 0, y0 + .02, z - .044, z + .044, 'timber_a', .016)
            for x in (-.2, .2):
                for sz in (-1, 1):
                    it.box(x - .036, x + .036, y0, y0 + H, sz * (D / 2 + .03) - .012, sz * (D / 2 + .03) + .012, metal, .006)
        # ручки-кольца по бокам
        if it.lod == 0:
            for s in (-1, 1):
                it.box(s * (W / 2 + .03) - .012, s * (W / 2 + .03) + .012, y0 + .25, y0 + .32, -.07, .07, metal, .006)
                with it.at(s * (W / 2 + .052), y0 + .235, 0, yaw=90, pitch=0):
                    it.ring(.062, .012, 'iron', 12, 5)
        lid(it, y0 + H, wood, metal, trim)


def lid(it, y, wood, metal, trim):
    R = D / 2 + .035
    with it.at(0, y + .008, 0), it.part(node='lid', pivot=(0, 0, -D / 2)):
        staves = 6 if it.lod == 0 else 1
        for k in range(staves):
            g = .012 if it.lod == 0 else 0
            hoop(it, -W / 2 - .02, W / 2 + .02, R - .05, R, wood[k % 2] if staves > 1 else wood[0], a0=PI * k / staves + g, a1=PI * (k + 1) / staves - g, n=2 if staves > 1 else 8)
        k = .72
        n = 10 if it.lod == 0 else 4
        for s in (-1, 1):  # торцы крышки
            c = [(-(R - .02) * math.cos(PI * i / n), (R - .02) * k * math.sin(PI * i / n)) for i in range(n + 1)]
            with it.at(s * (W / 2), 0, 0, yaw=90 * s):
                it.plate(c, -.02, .012, wood[1], 0, turn=True)
        if it.lod == 2:
            return
        it.box(-W / 2 - .025, W / 2 + .025, -.004, .045, R - .03, R + .014, metal, .009)  # обвязка по кромке
        for s in (-1, 1):
            it.box(s * (W / 2 + .015) - .016, s * (W / 2 + .015) + .016, -.004, .045, -R + .02, R + .005, metal, .009)
        for x in (-W / 2 + .03, -.2, .2, W / 2 - .03):
            w = .036 if abs(x) < .3 else .05
            hoop(it, x - w, x + w, R - .01, R + .014, metal)
        # замок: пластина со скважиной
        with it.at(0, 0, R + .012):
            it.plate([(-.075, .05), (-.075, -.09), (-.04, -.135), (.04, -.135), (.075, -.09), (.075, .05), (.03, .075), (-.03, .075)], 0, .022, trim, .008)
            if it.lod == 0:
                it.plate([(-.012, -.095), (.012, -.095), (.007, -.05), (.018, -.035), (.01, -.017), (-.01, -.017), (-.018, -.035), (-.007, -.05)], .02, .026, 'soot')
                for x in (-.2, .2, -W / 2 + .03, W / 2 - .03):  # заклёпки
                    for a in (28, 62, 118):
                        r = R + .016
                        with it.at(x, r * .72 * math.sin(math.radians(a)), -R - .012 + r * math.cos(math.radians(a)), pitch=-a * .9):
                            it.ball(.015, trim, 5, 3, sz=.7)


def hummock(it):
    """Кочка: купол мха, уходит в воду на 2,3 м — точка стоит на глади, дно ниже."""
    prof = [(2.1, -2.35), (1.62, -1.2), (1.2, -.35), (1.03, -.08), (.93, .04), (.72, .115), (.4, .16), (.02, .17)]
    if it.lod:
        prof = [prof[0], prof[2], prof[3], prof[5], prof[7]]
    it.lathe(prof, 24, 'moss', wob=.09, seed=3, tile=3)
    if it.lod == 2:
        return
    rr = it.rng
    for k in range(9 if it.lod == 0 else 5):  # камешки и корни по краю
        a = k * 2.4 + rr.uniform(-.3, .3)
        r = rr.uniform(.78, .95)
        with it.at(r * math.sin(a), .03, r * math.cos(a), yaw=rr.uniform(0, 360)):
            it.ball(rr.uniform(.07, .13), rr.choice(['stone_b', 'stone_c']), 7, 4, sy=.65, wob=.14, seed=k)
    if it.lod:
        return
    for a, ln in ((.7, 1.15), (3.9, 1.2), (5.2, 1.1)):  # корни сползают в воду
        p = [(r * math.sin(a + .25 * math.sin(r * 5)), .15 - .1 * r - .45 * max(0, r - .7) ** 1.2, r * math.cos(a + .25 * math.sin(r * 5))) for r in (.45, .65, .85, 1.0, ln)]
        it.tube(p, .035, 'timber_b', 5, r1=.016)
    for k in range(26):  # пучки травы у сундука и мох на углу крышки
        a, r = rr.uniform(0, 6.28), rr.uniform(.62, .9)
        blade(it, r * math.sin(a), .07 + (.9 - r) * .3, r * math.cos(a), rr.uniform(.13, .27), rr)
    for x, y, z, r in ((-.36, .87, -.1, .15), (-.22, .885, -.02, .1), (.42, .17, .37, .12), (-.52, .2, .3, .13)):
        with it.at(x, y, z):
            it.ball(r, 'moss', 8, 5, sy=.42, wob=.1, seed=int(r * 1000))


def blade(it, x, y, z, h, rr, sw='leaf_light'):
    """Травинка: две грани, видна с обеих сторон."""
    a, l = rr.uniform(0, 6.28), rr.uniform(.25, .6) * h
    c, s = math.cos(a) * .014, math.sin(a) * .014
    V = [(x - c, y - .03, z - s), (x + c, y - .03, z + s), (x + l * s * 20, y + h * .6, z - l * c * 20), (x + l * s * 44, y + h, z - l * c * 44)]
    it.leafy(V, [[0, 1, 2], [0, 2, 3]], [[(0, 0), (1, 0), (.5, .6)], [(0, 0), (.5, .6), (.5, 1)]], sw)
