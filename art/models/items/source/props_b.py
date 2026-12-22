"""Рынок и дорога: прилавок с товаром, телега, плетень."""
import math

from props_a import bucket
from shape import PI, circle, lerp


# ------------------------------------------------------------------ товар
def crate(it, x, y, z, w, h, d, yaw=0, pitch=0):
    """Ящик с щелями; дно и товар видны сверху."""
    with it.at(x, y, z, yaw=yaw, pitch=pitch):
        for s in (-1, 1):
            for j in range(2 if it.lod == 0 else 1):
                y0, y1 = (j * h / 2 + .008, (j + 1) * h / 2 - .008) if it.lod == 0 else (0, h)
                it.box(-w / 2, w / 2, y0, y1, s * d / 2 - .012, s * d / 2 + .012, 'plank_a', .005)
                it.box(s * w / 2 - .012, s * w / 2 + .012, y0, y1, -d / 2, d / 2, 'plank_b', .005, grain=2)
        it.box(-w / 2, w / 2, .01, .025, -d / 2, d / 2, 'plank_c', 0, drop=('y-', 'x-', 'x+', 'z-', 'z+'))


def heap(it, x, y, z, w, d, r, sw, seed=0, pitch=0, yaw=0, sy=1.0, n=(6, 4), leaf=None):
    """Горка плодов рядами в ящике w × d; вдали — бугристая подушка того же цвета."""
    rr = it.rng
    with it.at(x, y, z, yaw=yaw, pitch=pitch):
        if it.lod:
            it.box(-w / 2, w / 2, -r * .6, r * .9, -d / 2, d / 2, sw if isinstance(sw, str) else sw[0], 0, drop=('y-',))
            return
        nx, nz = max(1, int(w / (2 * r))), max(1, int(d / (2 * r)))
        for i in range(nx):
            for j in range(nz):
                with it.at((i - (nx - 1) / 2) * w / nx + rr.uniform(-.1, .1) * r, rr.uniform(-.15, .35) * r, (j - (nz - 1) / 2) * d / nz + rr.uniform(-.1, .1) * r, yaw=rr.uniform(0, 360)):
                    it.ball(r * rr.uniform(.94, 1.08), sw if isinstance(sw, str) else sw[(i + j) % len(sw)], n[0], n[1], sy=sy)
                    if leaf:
                        it.beam((0, r * sy * .85, 0), (r * .2, r * sy * 1.3, 0), r * .18, r * .18, leaf, 0)


def jar(it, x, y, z, s, sw, kind=0, lid=None):
    p = [[(.05, 0), (.095, .06), (.1, .12), (.06, .185), (.05, .2), (.066, .225)], [(.055, 0), (.07, .04), (.12, .1), (.125, .13), (.11, .125)],
         [(.045, 0), (.08, .09), (.075, .17), (.03, .235), (.028, .29), (.04, .305)]][kind]
    with it.at(x, y, z, s=s, yaw=it.rng.uniform(0, 360)):
        it.lathe(p, 10, sw, tile=2)
        r, h = p[-1]
        it.lathe([(r * .98, h), (.001, h - .012)], 10, lid or 'soot')
        if it.lod == 0 and kind != 1:  # поясок глазури
            a = p[2]
            it.lathe([(a[0] * .985 + .001, a[1] - .022), (a[0] + .004, a[1] - .008), (a[0] * .97 + .003, a[1] + .012)], 10, 'hewn_a')
        if kind == 2 and it.lod == 0:
            it.tube([(.03, .27, 0), (.085, .255, 0), (.088, .19, 0), (.068, .15, 0)], .0085, sw, 5, up=(0, 0, 1))


def sack(it, x, y, z, s, sw='linen', fill=None):
    with it.at(x, y, z, s=s, yaw=it.rng.uniform(0, 360)):
        if fill:
            it.lathe([(.14, 0), (.2, .06), (.2, .22), (.165, .34), (.19, .385), (.165, .39), (.15, .36)], 11, sw, wob=.05, seed=int(x * 100), tile=2)
            it.lathe([(.15, .35), (.09, .385), (.001, .4)], 11, fill)
        else:
            it.lathe([(.14, 0), (.21, .07), (.21, .22), (.14, .34), (.055, .39), (.05, .41), (.1, .47), (.001, .45)], 11, sw, wob=.06, seed=int(x * 100), tile=2)
            it.lathe([(.05, .385), (.066, .4), (.05, .415)], 8, 'rope')


def bolt(it, x, y, z, sw, L=.62, r=.06, yaw=0):
    """Рулон ткани."""
    with it.at(x, y, z, yaw=yaw):
        it.tube([(-L / 2, 0, 0), (0, 0, 0), (L / 2, 0, 0)], r, sw, 9, cap='linen')


# ------------------------------------------------------------------ прилавок
STALLS = ['awn_green', 'awn_red', 'awn_ochre', 'awn_violet']


def stall(it, v):
    """Полосатый навес и товар — как у лавок в домах. a — овощи, b — хлеб и сыр, c — посуда, d — ткани. Продавец стоит сзади (−z)."""
    X, zb, zf = 1.42, -.72, .62
    top = .88
    # столбы: задние выше
    for s in (-1, 1):
        it.box(s * X - .055, s * X + .055, 0 if it.lod == 2 else -.25, 2.86, zb - .055, zb + .055, 'timber_b', .014, grain=1)
        it.box(s * X - .055, s * X + .055, 0 if it.lod == 2 else -.25, 2.38, zf - .055, zf + .055, 'timber_b', .014, grain=1)
        if it.lod < 2:
            it.beam((s * X, 2.75, zb - .1), (s * X, 2.28, zf + .14), .07, .09, 'timber_a', .012)
            it.beam((s * X, 2.0, zb), (s * X, 2.52, zb + .42), .05, .05, 'plank_b', .01)
            it.beam((s * X, .22, zb), (s * X, .22, zf), .06, .07, 'timber_a', .01)
            for z, y in ((zb, 2.7), (zf, 2.27)):
                it.beam((s * (X - .02), y - .4, z), (s * (X - .4), y + .03, z), .05, .05, 'plank_b', .01, up=(0, 0, 1))
    it.beam((-X - .16, 2.76, zb), (X + .16, 2.76, zb), .09, .1, 'timber_a', .014)
    it.beam((-X - .16, 2.33, zf), (X + .16, 2.33, zf), .08, .09, 'timber_a', .014)
    # навес: провис, фестоны по кромке
    sw = STALLS[v]
    x0, x1 = -1.78, 1.78
    n = 9  # полос-полотнищ; рисунок клетки — четыре полосы
    fz0, fz1, fy0, fy1 = zb - .3, zf + .5, 3.03, 2.36

    def cloth(u, t):  # t 0 — передняя кромка
        z, y = lerp(fz1, fz0, t), lerp(fy1, fy0, t)
        return (lerp(x0, x1, u), y - .055 * math.sin(PI * t) + .018 * math.sin(u * n * 2 * PI) * (1 - t), z)
    parts = 3
    for k in range(parts):
        it.sheet(lambda u, t: cloth((k + u) / parts, t), 12, 5, sw, thick=.018, edge=False)
    if it.lod < 2:
        m = 12
        for k in range(m):  # фестоны: по одному на полосу
            u0, u1 = k / m, (k + 1) / m
            a, b = cloth(u0, 0), cloth(u1, 0)
            c = ((k % 4) + .5) / 4  # цвет полосы — середина той же полосы клетки
            q = 5 if it.lod == 0 else 2
            e = lambda i, d: (lerp(a[0], b[0], i / q), lerp(a[1], b[1], i / q) - d, a[2] + .02)  # noqa: E731
            pts = [e(0, -.012)] + [e(i, .1 + .075 * math.sin(PI * i / q)) for i in range(q + 1)] + [e(q, -.012)]
            it.leafy(pts, [list(range(len(pts)))], [[(c, .4)] * len(pts)], sw)
    # прилавок
    z0, z1 = -.16, zf - .03
    it.box(-1.5, 1.5, top - .05, top, z0, z1 + .1, 'plank_b' if it.lod else 'plank_c', .012)
    if it.lod == 0:
        for j in range(4):
            a = lerp(z0, z1 + .1, j / 4)
            it.box(-1.52, 1.52, top - .004, top + .012, a + .003, a + (z1 + .1 - z0) / 4 - .003, ['plank_a', 'plank_b'][j % 2], .007)
    front = 10 if it.lod == 0 else 1
    for k in range(front):  # передняя стенка — доски разной длины
        a, b = lerp(-1.36, 1.36, k / front), lerp(-1.36, 1.36, (k + 1) / front)
        it.box(a + (.006 if front > 1 else 0), b - (.006 if front > 1 else 0), .05 + (it.rng.uniform(0, .05) if front > 1 else 0), top - .05, z1 - .03, z1 + .01, ['plank_b', 'plank_a', 'plank_c'][k % 3], .008, grain=1)
    for s in (-1, 1):
        it.box(s * 1.36 - .02, s * 1.36 + .02, .08, top - .05, z0 + .03, z1 - .03, 'plank_c', .008, grain=1)
    if it.lod == 0:  # дорожка ткани через прилавок
        it.sheet(lambda u, t: (lerp(-.2, .2, u), (top + .017 if t > .5 else lerp(top - .42, top + .017, min(1, t / .42))), (lerp(z1 + .1, z0, (t - .5) * 2) if t > .5 else z1 + .118)), 2, 6, ['cloth_red', 'linen', 'cloth_violet', 'linen'][v], thick=.004)
    if it.lod < 2:
        [goods_veg, goods_bread, goods_clay, goods_cloth][v](it, top + .012, z0, z1)
    else:
        for x, c in ((-.95, ['leaf_light', 'bread', 'clay', 'cloth_violet'][v]), (0, ['orange', 'cheese', 'hewn_b', 'linen'][v]), (.95, ['apple', 'bread', 'tile_b', 'cloth_red'][v])):
            it.box(x - .4, x + .4, top, top + .18, z0 + .15, z1, c, 0, drop=('y-',))


def goods_veg(it, y, z0, z1):
    r = 14  # наклон ящиков к покупателю
    for x, sw, rad, sy, leaf in ((-1.12, 'leaf_light', .098, .86, None), (-.55, 'orange', .058, 1.0, None), (.5, 'apple', .06, .95, 'timber_b'), (1.1, ('leaf', 'cheese'), .066, 1.1, None)):
        crate(it, x, y + .035, .2, .5, .13, .46, 0, r)
        heap(it, x, y + .16, .2, .46, .42, rad, sw, pitch=r, sy=sy, leaf=leaf)
    for k, (x, c) in enumerate(((-.06, 'tile_a'), (.05, 'orange'), (.13, 'tile_a'))):  # тыквы
        with it.at(x, y + .085, .12 + .24 * (k % 2), yaw=k * 50):
            it.ball(.12 if k % 2 else .1, c, 10, 5, sy=.72)
            it.beam((0, .06, 0), (.02, .125, 0), .024, .024, 'leaf', .004)
    sack(it, 1.62, 0, .78, .95, fill='cheese')
    crate(it, -1.68, 0, .72, .42, .26, .36, 16)
    heap(it, -1.68, .22, .72, .36, .3, .085, 'leaf', yaw=16, sy=.9)


def goods_bread(it, y, z0, z1):
    for k in range(9 if it.lod == 0 else 5):  # караваи в два ряда
        with it.at(-1.24 + .235 * (k % 5) + (.12 if k > 4 else 0), y + (.05 if k < 5 else .13), (.36 if k < 5 else .27), yaw=k * 40):
            it.ball(.12, 'bread', 9, 5, sy=.58)
            if it.lod == 0:
                for q in (-.035, .02):
                    it.beam((-.045, .055, q), (.045, .057, q + .012), .014, .01, 'linen', 0)
    for k in range(6):  # батоны горкой
        with it.at(-1.12 + .16 * k, y + .045 + (.0 if k % 2 else .015), .02, yaw=84 + (k % 3) * 5):
            it.tube([(-.19, 0, 0), (-.1, .012, 0), (.1, .012, 0), (.19, 0, 0)], lambda t: .055 * math.sin(PI * min(.94, max(.1, t))) ** .5, 'tile_a' if k % 2 else 'bread', 8, flatten=.85)
    for x, z, rad, h in ((.42, .3, .18, .1), (.42, .3, .16, .24), (.8, .32, .16, .12), (.8, .32, .15, .24), (.62, .02, .15, .1)):  # головы сыра
        with it.at(x, y + h - .1 if h > .2 else y, z):
            it.lathe([(rad * .95, 0), (rad, .02), (rad, .085), (rad * .93, .105)], 14, 'cheese', cap1='cheese')
    c = [(.0, 0), (.16, 0), (.12, .1), (.0, .15)]
    with it.at(1.12, y + .1, .3, pitch=-90):  # клин сыра
        it.plate(c, -.1, .0, 'cheese', .006, side='orange')
    with it.at(1.16, y, .02):
        crate(it, 0, 0, 0, .46, .16, .28)
        heap(it, 0, .15, 0, .42, .24, .06, 'bread', sy=.8)
    sack(it, -1.66, 0, .74, 1.0)
    sack(it, -1.6, 0, .32, .85)
    with it.at(1.66, 0, .7):
        barrel(it, .23, .55)


def barrel(it, r, h):
    it.lathe([(r * .82, 0), (r, h * .35), (r, h * .65), (r * .82, h)], 14, 'plank_b', tile=4)
    it.lathe([(r * .8, h), (r * .74, h - .02), (.001, h - .02)], 14, 'plank_c')
    for q in (.1, .32, .68, .9):
        rr = r * (.82 + .18 * math.sin(PI * min(1, max(0, (q * 1.0))))) + .004
        it.lathe([(rr, h * q - .018), (rr + .008, h * q), (rr, h * q + .018)], 14, 'iron_light')


def goods_clay(it, y, z0, z1):
    L = [(-1.25, .02, 1.25, 'clay', 0), (-.98, .06, 1.1, 'tile_b', 2), (-.72, 0, 1.3, 'hewn_b', 0), (-.42, .05, 1.15, 'clay', 2), (.42, .02, 1.25, 'tile_b', 0), (.72, .05, 1.2, 'clay', 2),
         (1.0, 0, 1.25, 'hewn_b', 2), (1.27, .04, 1.2, 'clay', 0), (-1.14, .38, 1.0, 'hewn_b', 1), (-.84, .4, 1.05, 'clay', 1), (-.5, .4, .95, 'tile_b', 1), (.5, .4, 1.0, 'clay', 1), (.84, .38, 1.05, 'tile_b', 1), (1.18, .4, 1.0, 'hewn_b', 1)]
    for x, z, s, sw, k in L if it.lod == 0 else L[::2]:
        jar(it, x, y, z, s, sw, k)
    if it.lod == 0:
        for k in range(4):  # стопка мисок
            jar(it, -.02, y + k * .035, .2, .95 - k * .02, ['clay', 'hewn_b'][k % 2], 1)
    jar(it, -1.7, 0, .7, 2.3, 'clay', 0)
    jar(it, 1.68, 0, .74, 2.0, 'tile_b', 0)
    jar(it, 1.72, 0, .3, 1.7, 'clay', 2)


def goods_cloth(it, y, z0, z1):
    c = ['cloth_violet', 'cloth_red', 'linen', 'leaf', 'cloth_deep', 'canvas_a']
    for k in range(5):  # рулоны рядком, сверху ещё ряд
        bolt(it, -1.18 + .135 * k, y + .062, .2, c[k % 6], yaw=90)
    for k in range(4):
        bolt(it, -1.11 + .135 * k, y + .172, .2, c[(k + 3) % 6], L=.56, yaw=90)
    for x, seq in ((.45, (2, 0, 1, 5)), (.85, (3, 2, 4)), (1.22, (1, 5, 2, 0, 3))):  # стопки отрезов
        for k, i in enumerate(seq):
            it.box(x - .16, x + .16, y + k * .052, y + k * .052 + .048, .08, .42, c[i], .014, jit=.006)
    if it.lod == 0:  # полотна свисают с задней балки
        for x, sw, h in ((-.95, 'cloth_violet', .95), (-.45, 'linen', .8), (.55, 'cloth_red', .9), (1.02, 'leaf', .75)):
            it.sheet(lambda u, t: (x + (u - .5) * .4, 2.72 - h * (1 - t), -.7 + .05 + .025 * math.sin(u * 9 + x) * (1 - t)), 6, 3, sw, thick=.008)
    with it.at(1.66, 0, .66, yaw=-14):
        crate(it, 0, 0, 0, .44, .3, .44)
        if it.lod == 0:
            for k in range(4):
                a = k * 1.6
                it.tube([(.1 * math.cos(a), .05, .1 * math.sin(a)), (.15 * math.cos(a), .68 + .05 * k, .13 * math.sin(a))], .05, c[k], 8, cap='linen')


# ------------------------------------------------------------------ телега
def wheel(it, R):
    """Колесо в плоскости xy: железная шина, обод из косяков, спицы, ступица."""
    n = 20 if it.lod == 0 else 10 if it.lod == 1 else 8
    if it.lod == 2:
        it.plate(circle(R, n), -.035, .035, 'plank_b')
        return
    k = PI / 10
    it.loft([[(a, b, z) for a, b in circle(r, n)] for r, z in ((R - .1, -.035), (R - .012, -.038), (R - .012, .038), (R - .1, .035), (R - .1, -.035))], 'plank_b', cap0=False, cap1=False, tile=5)
    it.loft([[(a, b, z) for a, b in circle(r, n)] for r, z in ((R - .014, -.042), (R + .004, -.036), (R + .004, .036), (R - .014, .042))], 'iron', cap0=False, cap1=False)
    m = 10 if it.lod == 0 else 6
    for i in range(m):
        a = 2 * PI * i / m + k
        it.beam((.06 * math.cos(a), .06 * math.sin(a), 0), ((R - .08) * math.cos(a), (R - .08) * math.sin(a), 0), .042, .05, 'plank_a', .009, up=(0, 0, 1))
    it.loft([[(a, b, z) for a, b in circle(r, 12 if it.lod == 0 else 7)] for r, z in ((.07, -.1), (.095, -.05), (.095, .05), (.07, .1), (.045, .125))], 'timber_a', cap0='iron_light', cap1='iron_light')
    if it.lod == 0:
        it.loft([[(a, b, z) for a, b in circle(r, 12)] for r, z in ((.076, .082), (.084, .09), (.074, .102))], 'iron_light', cap0=False, cap1=False)


def cart(it, v):
    """Двухколёсная телега, оглобли к +x, спереди подпорка. a — сено, b — мешки, бочка и ящик, c — дрова."""
    R = .52
    for s in (-1, 1):
        with it.at(-.1, R - .01, s * .8, yaw=0 if s > 0 else 180):
            wheel(it, R)
    if it.lod < 2:
        it.beam((-.1, R - .01, -.78), (-.1, R - .01, .78), .085, .085, 'timber_a', .015)
        for s in (-1, 1):
            it.box(-.24, .04, .55, .68, s * .5 - .05, s * .5 + .05, 'timber_a', .014)
    y = .7
    # рама и оглобли
    for s in (-1, 1):
        a, b, c = (-1.22, y - .02, s * .52), (1.15, y - .02, s * .52), (2.72, y + .1, s * .37)
        it.beam(a, b, .085, .1, 'timber_b', .014)
        if it.lod == 2:
            it.beam(b, c, .07, .08, 'timber_b', 0)
        else:
            it.tube([(1.0, y - .015, s * .52), (1.5, y - .02, s * .5), (2.1, y + .02, s * .42), c], .042, 'plank_b', 7, r1=.03, cap='wood_end')
    if it.lod < 2:
        it.beam((2.05, y + .0, -.44), (2.05, y + .0, .44), .05, .05, 'timber_b', .01)
        it.beam((1.42, y, 0), (1.56, -.04, 0), .06, .06, 'plank_c', .012)  # подпорка
        it.beam((1.42, y - .01, -.5), (1.42, y - .01, .5), .06, .06, 'timber_b', .012)
    n = 7 if it.lod == 0 else 1
    for k in range(n):  # настил
        z0, z1 = lerp(-.56, .56, k / n), lerp(-.56, .56, (k + 1) / n)
        it.box(-1.24, 1.16, y + .03, y + .07, z0 + (.004 if n > 1 else 0), z1 - (.004 if n > 1 else 0), ['plank_b', 'plank_a', 'plank_c'][k % 3], .006)
    # борта с откосом
    h = .36
    for s in (-1, 1):
        for j in range(2 if it.lod < 2 else 1):
            q0, q1 = (y + .1 + j * .17, y + .25 + j * .17) if it.lod < 2 else (y + .08, y + h + .06)
            P = [(x, q, s * (.56 + (q - y) * .28 + d)) for d in ((0, .03) if s > 0 else (.03, 0)) for q in (q0, q1) for x in (-1.24, 1.16)]
            it.hexa(P, ['plank_a', 'plank_b'][j], .007, 0)
        if it.lod < 2:
            for x in (-1.1, -.04, 1.02):
                it.beam((x, y - .04, s * .585), (x, y + h + .12, s * .74), .06, .04, 'timber_b', .009, up=(0, 0, 1))
    for x, on in ((1.17, True), (-1.25, v != 2)):  # передок и задок
        if on:
            it.box(x - .015, x + .015, y + .1, y + h + (.02 if x > 0 else -.02), -.6, .6, 'plank_c', .008, grain=2)
    if v == 0:
        hay(it, y)
    elif v == 1:
        cargo(it, y + .07)
    else:
        logs(it, y + .07)


def hay(it, y):
    rr = it.rng
    m, n = 14, 9 if it.lod < 2 else 13

    def top(u, t):  # купол сена с неровностями, шире бортов
        a, b = (u - .5) * 2, (t - .5) * 2
        d = max(0, (1 - abs(a) ** 2.6) * (1 - abs(b) ** 2.2))
        w = .06 * math.sin(u * 17 + t * 5) + .05 * math.sin(t * 13 + u * 3)
        return (a * 1.3 - .03, y + .2 + .84 * d ** .55 + w * d, -b * (.74 + .1 * d))
    it.sheet(top, m, n, 'straw_gold', uv=lambda u, t: (abs((u * 4) % 2 - 1), abs((t * 2) % 2 - 1)))
    if it.lod:
        return
    for k in range(46):
        u, t = rr.uniform(.04, .96), rr.choice([rr.uniform(.02, .2), rr.uniform(.8, .98), rr.uniform(.1, .9)])
        x, q, z = top(u, t)
        s = 1 if z > 0 else -1
        ln = rr.uniform(.14, .3)
        V = [(x - .013, q, z), (x + .013, q, z), (x + rr.uniform(-.12, .12), q - ln * rr.uniform(-.1, .8), z + s * ln * .6)]
        it.leafy(V, [[0, 1, 2]], [[(0, 0), (1, 0), (.5, 1)]], rr.choice(['straw_gold', 'straw_a']))
    for x in (-.55, .5):  # верёвки через воз
        q = [top(.5 + x / 2.6, t) for t in (0, .1, .25, .4, .5, .6, .75, .9, 1)]
        it.tube([(a, b + .018, c * 1.015) for a, b, c in q], .014, 'rope', 5, cap=False, up=(1, 0, 0))
    it.tube([(-.7, y + .55, .42), (-1.2, y + 1.0, .3), (-1.62, y + 1.38, .2)], .02, 'plank_a', 6, cap='wood_end')  # черенок вил


def cargo(it, y):
    if it.lod == 2:
        it.box(-1.1, .1, y, y + .4, -.5, .5, 'linen', 0, drop=('y-',))
        it.box(.25, 1.0, y, y + .55, -.4, .4, 'plank_b', 0, drop=('y-',))
        return
    for x, z, s, sw in ((-.98, -.28, 1.12, 'linen'), (-.96, .26, 1.05, 'canvas_a'), (-.5, -.3, 1.0, 'canvas_a'), (-.52, .24, 1.15, 'linen')):
        sack(it, x, y, z, s, sw)
    with it.at(-.74, y + .36, -.02, roll=80):
        sack(it, 0, -.2, 0, .95, 'linen')
    with it.at(.12, y, -.18):
        barrel(it, .27, .62)
    crate(it, .74, y, -.18, .62, .34, .58, 4)
    heap(it, .74, y + .3, -.18, .56, .5, .075, 'apple', yaw=4)
    crate(it, .72, y, .36, .5, .24, .34, -5)
    heap(it, .72, y + .2, .36, .44, .28, .1, 'leaf_light', yaw=-5, sy=.9)
    if it.lod == 0:
        with it.at(.2, y, .36):
            bucket(it, 0, 0, 0, 60)


def logs(it, y):
    rr = it.rng
    if it.lod == 2:
        it.box(-1.3, .95, y, y + .8, -.5, .5, 'timber_b', 0, drop=('y-',))
        return
    r = .118
    for j, k in enumerate((4, 5, 4, 3) if it.lod == 0 else (3, 4, 3)):
        rad = r if it.lod == 0 else r * 1.35
        for i in range(k):
            z = (i - (k - 1) / 2) * rad * 2.04
            q = y + rad + j * rad * 1.78
            a, b = -1.36 + rr.uniform(-.08, .08), .98 + rr.uniform(-.1, .06)
            it.tube([(a, q, z), ((a + b) / 2, q + .008, z), (b, q, z)], rad * rr.uniform(.92, 1.03), rr.choice(['bark', 'timber_b', 'bark']), 9, cap='wood_end', tile=2)
    if it.lod == 0:
        for x in (-.8, .45):
            it.tube([(x, y + .32, -.68), (x, y + .5, -.62), (x, y + .72, -.47), (x, y + .885, -.3), (x, y + .9, 0), (x, y + .885, .3), (x, y + .72, .47), (x, y + .5, .62), (x, y + .32, .68)], .014, 'rope', 5, cap=False, up=(1, 0, 0))


# ------------------------------------------------------------------ плетень
def fence(it, v):
    """Звено 2,2 м: четыре кола, между ними прутья. Плетение — ровно два периода, на стыке (x = ±1,1) прутья всех вариантов
    сходятся на одной высоте и на середине толщины: ряд любой длины без швов. Колья уходят в землю — на склоне звенья идут ступенькой."""
    rr = it.rng
    X = 1.1
    if it.lod == 2:
        q = lambda s: [(-X, .06, s), (X, .06, s), (X, .92, s), (-X, .92, s)]  # noqa: E731
        it.add(q(.03), [[0, 1, 2, 3]], [[(0, 0), (1, 0), (1, 1), (0, 1)]], 'wattle')
        it.add(q(-.03), [[3, 2, 1, 0]], [[(0, 1), (1, 1), (1, 0), (0, 0)]], 'wattle')
        it.add([(-X, .92, .03), (X, .92, .03), (X, .92, -.03), (-X, .92, -.03)], [[0, 1, 2, 3]], [[(0, .5), (1, .5), (1, .6), (0, .6)]], 'plank_b')
        for x in (-.825, .275):
            it.box(x - .04, x + .04, 0, 1.1, -.05, .05, 'timber_b', 0, drop=('y-',))
        return
    hs = [[1.12, 1.04, 1.1, 1.02], [1.05, 1.13, 1.0, 1.09], [1.1, 1.01, 1.06, 1.14]][v]
    for k in range(4):
        x = -.825 + .55 * k
        dx = rr.uniform(-.02, .02)
        if it.lod:
            it.tube([(x, -.2, 0), (x + dx, hs[k], 0)], .038, 'timber_b', 5, r1=.03)
        else:
            it.tube([(x, -.55, 0), (x + dx * .5, .5, 0), (x + dx, hs[k] - .07, 0)], .037, 'timber_b' if k % 2 else 'plank_c', 6, r1=.031, cap=False)
            with it.at(x + dx, hs[k] - .07, 0):  # затёсанный кол
                it.lathe([(.031, 0), (.026, .03), (.004, .085)], 6, 'plank_a')
    rows = 8
    if it.lod:
        for s in (1, -1):
            P = [(-X, .06, .032 * s), (X, .06, .032 * s), (X, .93, .032 * s), (-X, .93, .032 * s)]
            U = [(0, 0), (1, 0), (1, 1), (0, 1)] if s > 0 else [(0, 0), (1, 0), (1, 1), (0, 1)]
            it.add(P, [[0, 1, 2, 3] if s > 0 else [3, 2, 1, 0]], [U if s > 0 else U[::-1]], 'wattle')
        it.tube([(-X, .94, 0), (0, .95, 0), (X, .94, 0)], .03, 'plank_b', 5, cap=False)
        return
    m = 12
    for j in range(rows):
        y = .1 + .108 * j
        a = (1 if j % 2 else -1) * .046
        w = [0] + [rr.uniform(-.014, .014) for _ in range(m - 1)] + [0]
        p = [(lerp(-X, X, i / m), y + w[i], a * math.sin(2 * PI * 2 * i / m)) for i in range(m + 1)]
        it.tube(p, .05 if j % 3 else .046, ['plank_b', 'plank_a', 'timber_b', 'plank_c'][(j * 3 + v) % 4], 5, cap=True, up=(0, 0, 1), flatten=.6)
    for k in range(3):  # выбившиеся прутики
        x, y = rr.uniform(-.9, .7), rr.uniform(.3, .85)
        s = rr.choice([-1, 1])
        it.tube([(x, y, s * .05), (x + .13, y + .06, s * .085), (x + .22, y + .16, s * .1)], .009, 'plank_a', 4, r1=.004)
    if v == 1:  # крынка сушится на колу
        with it.at(-.275, hs[1] + .03, 0, roll=176, pitch=4):
            it.lathe([(.05, -.1), (.095, -.04), (.1, .02), (.06, .085), (.052, .1), (.068, .125)], 10, 'clay', cap0=True, tile=2)
            it.lathe([(.099, -.012), (.104, .0), (.1, .014)], 10, 'hewn_a')
    if v == 2:  # вьюнок по плетню
        q = [(-.95 + .17 * i, .22 + .5 * math.sin(i * .5) ** 2 + .04 * i, .068 * (1 if i % 2 else .8)) for i in range(9)]
        it.tube(q, .009, 'moss', 4)
        for i, (x, y, z) in enumerate(q):
            for d in (-.05, .055):
                with it.at(x + d, y + .03 * (1 if i % 2 else -1), z + .012, yaw=rr.uniform(-30, 30), roll=rr.uniform(0, 360)):
                    c = [(0, -.05), (.045, -.012), (.03, .035), (0, .06), (-.03, .035), (-.045, -.012)]
                    it.leafy([(a, b, 0) for a, b in c], [[0, 1, 2, 3, 4, 5]], [[(.5, .5)] * 6], 'leaf' if i % 3 else 'leaf_light')
            if i % 3 == 1:
                with it.at(x, y + .04, z + .03):
                    it.ball(.028, 'cloth_violet' if i % 2 else 'linen', 6, 4, sz=.6)
