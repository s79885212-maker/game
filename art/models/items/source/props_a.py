"""Лагерь и двор: костёр, палатка, колодец, стог. Приёмы те же, что у сундука (chest.py)."""
import math

from chest import blade as grass
from shape import PI, circle, lerp


# ------------------------------------------------------------------ костёр
def campfire(it, v):
    """a — открытый огонь, b — с котелком на рогатинах. Пламя — светящиеся языки (материал ItemsGlow)."""
    rr = it.rng
    it.lathe([(.5, -.05), (.47, .03), (.25, .05), (.02, .055)], 16, 'soot', wob=.05, seed=2)
    n = 11 if it.lod < 2 else 6
    for k in range(n):
        a = 2 * PI * k / n + rr.uniform(-.08, .08)
        r, s = rr.uniform(.49, .54), rr.uniform(.115, .15) * (1 if n == 11 else 1.25)
        with it.at(r * math.sin(a), s * .42, r * math.cos(a), yaw=math.degrees(a) + rr.uniform(-15, 15), roll=rr.uniform(-9, 9)):
            if it.lod == 2:
                it.box(-s, s, -s * .7, s * .7, -s * .7, s * .7, 'stone_b', 0, drop=('y-',))
            else:
                it.box(-s, s, -s * .8, s * .75, -s * .72, s * .72, rr.choice(['stone_a', 'stone_b', 'stone_c']), s * .42, jit=s * .13)
    m = 6 if it.lod == 0 else 4
    for k in range(m):  # поленья шалашом
        a = 2 * PI * (k + .3) / m
        r = .36
        p0, p1 = (r * math.sin(a), .05, r * math.cos(a)), (-.05 * math.sin(a), .5 + .05 * (k % 2), -.05 * math.cos(a))
        if it.lod == 2:
            it.beam(p0, p1, .09, .09, 'char', 0)
            continue
        q = [tuple(lerp(p0[i], p1[i], t) for i in range(3)) for t in (0, .5, 1)]
        it.tube(q, .052, 'timber_b' if k % 3 else 'plank_c', 7, r1=.042, cap='wood_end')
        if it.lod == 0:  # обгоревшая верхушка
            it.tube([tuple(lerp(p0[i], p1[i], t) for i in range(3)) for t in (.55, .8, 1.02)], lambda t: .05 - .002 * t, 'char', 7)
    with it.part(mat=1):
        it.lathe([(.27, .05), (.2, .1), (.02, .13)], 10, 'ember', wob=.12, seed=4, tile=2)
        for x, z, h, w, lean in ((0, 0, .42 if v else .95, .17, 0), (.12, .06, .66, .12, 9), (-.11, .07, .7, .125, -10), (.02, -.12, .62, .12, 4), (-.02, .13, .5, .1, -3))[:5 if it.lod == 0 else 3 if it.lod == 1 else 1]:
            tongue(it, x * (1.45 if v else 1), .1, z * (1.45 if v else 1), h * (.85 if v else 1), w * (1.5 if it.lod == 2 else 1), lean, rr.uniform(0, 6))
    if v == 1 and it.lod < 2:
        pot(it)


def tongue(it, x, y, z, h, w, lean, ph):
    """Язык пламени: капля с изгибом; UV — светлое у корня, оранжевое на кончике."""
    m = 7 if it.lod == 0 else 4
    n = 7 if it.lod == 0 else 5
    rings = []
    for j in range(m + 1):
        t = j / m
        r = w * (math.sin(PI * min(1, t * 1.02 + .16) ** .8) if t < 1 else 0) * (1 - .25 * t) + .0006
        cx = x + math.tan(math.radians(lean)) * h * t + .055 * math.sin(ph + t * 4.4) * t
        cz = z + .04 * math.cos(ph * 1.7 + t * 3.6) * t
        rings.append([(cx + r * math.sin(2 * PI * i / n + t * 1.1), y + (h - .1) * t, cz + r * math.cos(2 * PI * i / n + t * 1.1)) for i in range(n)])
    it.loft(rings, 'flame', cap0=False, cap1=False)


def pot(it):
    for s in (-1, 1):  # рогатины
        x = s * .66
        it.tube([(x, -.25, 0), (x - s * .02, .45, .01), (x - s * .01, .93, 0)], .026, 'timber_b', 6, r1=.02, cap='wood_end')
        it.tube([(x - s * .015, .84, 0), (x + s * .03, .96, .055)], .017, 'timber_b', 5, r1=.012)
        it.tube([(x - s * .015, .84, 0), (x - s * .02, .96, -.055)], .017, 'timber_b', 5, r1=.012)
    it.tube([(-.79, .905, 0), (0, .89, 0), (.79, .91, 0)], .019, 'plank_c', 6, cap='wood_end')
    it.lathe([(.02, .44), (.12, .45), (.165, .52), (.17, .6), (.145, .67), (.165, .69), (.16, .7), (.135, .675), (.13, .655)], 14, 'iron', tile=2)
    it.lathe([(.133, .655), (.001, .656)], 14, 'bread')
    it.tube([(.155 * math.cos(PI * i / 8), .68 + .205 * math.sin(PI * i / 8), 0) for i in range(9)], .008, 'iron_light', 5, up=(0, 0, 1))


# ------------------------------------------------------------------ палатка
def tent(it, v):
    (tent_round if v == 0 else tent_ridge)(it)


def rope_peg(it, a, b):
    """Растяжка от точки a к колышку b."""
    if it.lod == 2:
        return
    m = [lerp(a[i], b[i], .5) - (.05 if i == 1 else 0) for i in range(3)]
    it.tube([a, m, b], .011, 'rope', 4, cap=False)
    d = math.hypot(b[0], b[2])
    ux, uz = b[0] / d, b[2] / d
    it.beam((b[0] - ux * .05, -.12, b[2] - uz * .05), (b[0] + ux * .05, .17, b[2] + uz * .05), .05, .04, 'plank_b', .008)


def tent_round(it):
    """Шатёр: восемь клиньев с прогибом, край отворотом, полог отогнут; лицо на +z."""
    n, R, H = 8, 1.62, 2.18
    nu, nv = 4, 8
    step = 2 * PI / n

    def wall(a0, u, t):  # u 0..1 поперёк клина, t 0 — земля, 1 — макушка
        r = R * ((1 - t) ** 1.25 * .93 + .07 * (1 - t)) + .06
        a = a0 + step * (u - .5)
        k = 1 - .07 * math.sin(PI * u) * math.sin(PI * min(1, t * 1.05))  # провис между швами
        return (r * k * math.sin(a), H * t, r * k * math.cos(a))
    for i in range(n):
        a0 = step * i
        sw = 'canvas_a' if i % 2 == 0 else 'canvas_b'
        if i == 0 and it.lod < 2:  # вход: клин начинается выше, полы отогнуты
            it.sheet(lambda u, t: wall(a0, u, lerp(.56, 1, t)), nu, nv // 2, sw, thick=.02, sw_in='canvas_in')
            for s in (-1, 1):
                def flap(u, t, s=s):
                    x, y, z = wall(a0, .5 + s * .5, t * .6)
                    k = u * (1 - t) ** .8 * .42
                    return (x + s * k * .9 - s * .02, y, z + .05 + k * .55 + .05 * math.sin(u * PI))
                it.sheet((lambda u, t, f=flap: f(u, t)) if s > 0 else (lambda u, t, f=flap: f(1 - u, t)), 3, 6, 'canvas_a', thick=.018, sw_in='canvas_in')
            continue
        if i == 0:  # вдали вход — тёмный клин
            it.sheet(lambda u, t: wall(a0, u, lerp(.56, 1, t)), nu, nv // 2, sw)
            it.sheet(lambda u, t: wall(a0, lerp(.12, .88, u), t * .56), nu, nv // 2, 'timber_a')
            continue
        it.sheet(lambda u, t, a0=a0: wall(a0, u, t), nu, nv, sw, thick=.02 if it.lod == 0 else 0, sw_in='canvas_in', edge=False)
        if it.lod == 0:  # тёмная кайма у земли
            it.sheet(lambda u, t, a0=a0: tuple(q * (1.012 if j != 1 else 1) for j, q in enumerate(wall(a0, u, lerp(.0, .075, t)))), nu, 1, 'cloth_red')
    if it.lod < 2:  # тёмное нутро: пол и лежанка
        c = [(R + .05) * (1 if i % 2 else .915) for i in range(2 * n)]
        it.add([(q * math.sin(step * i / 2), .015, q * math.cos(step * i / 2)) for i, q in enumerate(c)], [[0, i, i + 1] for i in range(1, 2 * n - 1)], [[(.5, .5)] * 3] * (2 * n - 2), 'timber_a')
        it.box(-.95, -.2, .02, .16, -.75, .85, 'canvas_b', .05)
        it.box(-.88, -.27, .15, .25, .45, .8, 'linen', .04)
        it.box(-.96, -.19, .1, .19, -.76, .1, 'cloth_violet', .04)
        for s in (-1, 1):  # швы-верёвки
            for i in range(n):
                if (i + (s > 0)) % 2:
                    continue
                a = step * (i + .5)
                it.tube([((R * ((1 - t) ** 1.25 * .93 + .07 * (1 - t)) + .072) * math.sin(a), H * t, (R * ((1 - t) ** 1.25 * .93 + .07 * (1 - t)) + .072) * math.cos(a)) for t in (0, .15, .35, .6, .85, 1)], .014, 'rope', 4, cap=False)
        for i in (1, 2, 3, 4, 5, 6):  # растяжки
            a = step * (i + .5)
            t = .42
            r = R * ((1 - t) ** 1.25 * .93 + .07 * (1 - t)) + .06
            rope_peg(it, (r * math.sin(a), H * t, r * math.cos(a)), (2.05 * math.sin(a), .1, 2.05 * math.cos(a)))
    it.lathe([(.075, H - .04), (.1, H), (.05, H + .06)], 8, 'cloth_red')
    it.tube([(0, H - .1, 0), (0, H + .34, 0)], .026, 'timber_b', 6, r1=.02)
    if it.lod == 0:
        with it.at(0, H + .35, 0):
            it.ball(.035, 'gold', 7, 5)
        it.sheet(lambda u, t: (.02 + u * .42, H + .3 - .16 * t * (1 - u * .55) - .05 * u - .03 * math.sin(u * 7), .04 * math.sin(u * 6)), 6, 1, 'cloth_red', thick=.006)


def tent_ridge(it):
    """Двускатная палатка путника: жерди крест-накрест, полотно провисло, заплаты, скатка у входа."""
    L, W, H = 2.7, 1.45, 1.95
    z1 = L / 2

    def side(s, u, t):  # u вдоль конька (0 — вход), t 0 — земля
        z = lerp(z1, -z1, u)
        sag = .3 * math.sin(PI * u) * t * (1 - t) + .06 * math.sin(PI * t)
        return (s * (W * (1 - t) ** .96 + .03) - s * sag * .6, H * t - sag * .7 * t, z)
    for s in (-1, 1):
        f = (lambda u, t, s=s: side(s, u, t)) if s > 0 else (lambda u, t, s=s: side(s, 1 - u, t))
        it.sheet(f, 8, 7, 'canvas_b' if s > 0 else 'canvas_a', thick=.022 if it.lod < 2 else .07, sw_in='canvas_in')
        if it.lod == 0:
            g = lambda u, t, s=s, f=f: tuple(q + (s * .012 if k == 0 else .008 if k == 1 else 0) for k, q in enumerate(f(u, t)))  # noqa: E731
            it.sheet(lambda u, t: g(u, t * .07), 8, 1, 'cloth_red')
            for u0, t0, w, h, sw in ((.3, .35, .16, .2, 'canvas_a' if s > 0 else 'linen'), (.72, .55, .11, .14, 'cloth_red')):  # заплаты
                it.sheet(lambda u, t: g(u0 + (u - .5) * w, t0 + (t - .5) * h), 2, 2, sw)
    back = [(-W, 0), (W, 0), (0, H - .03)]
    with it.at(0, 0, -z1 + .06, yaw=180):
        it.plate(back, -.01, .01, 'canvas_b')
    if it.lod < 2:
        it.box(-W + .15, W - .15, .0, .015, -z1 + .1, z1 - .1, 'timber_a', 0, drop=('y-', 'x-', 'x+', 'z-', 'z+'))
        for s in (-1, 1):  # полы входа, отогнуты наружу
            def flap(u, t, s=s):
                x, y = s * (W * (1 - t) + .0), H * t * .97
                k = u * (1 - t) * .62
                return (x - s * k * .35, y, z1 - .01 + k * .8 + .05 * math.sin(u * 5) * (1 - t))
            it.sheet((lambda u, t, f=flap: f(1 - u, t)) if s > 0 else (lambda u, t, f=flap: f(u, t)), 4, 6, 'canvas_a', thick=.018, sw_in='canvas_in')
        it.box(-1.0, -.3, .02, .14, -1.0, .75, 'cloth_violet', .045)
        with it.at(.62, .17, .55, yaw=25):  # скатка и мешок
            it.tube([(-.28, 0, 0), (0, 0, 0), (.28, 0, 0)], .15, 'canvas_a', 9, cap='canvas_in')
            for x in (-.15, .15):
                it.tube([(x - .02, 0, 0), (x + .02, 0, 0)], .157, 'leather', 9)
    for z in (z1 + .02, -z1 - .0):  # жерди крест-накрест
        for s in (-1, 1):
            k = .22
            a, b = (s * (W + .02), -.05, z), (-s * k * W / H * 1.05, H + k, z)
            if it.lod == 2:
                it.beam(a, b, .06, .06, 'timber_b', 0)
            else:
                it.tube([a, tuple(lerp(a[i], b[i], .5) for i in range(3)), b], .035, 'timber_b' if s > 0 else 'plank_c', 6, r1=.026, cap='wood_end')
        if it.lod == 0:
            with it.at(0, H + .015, z, yaw=0):
                it.lathe([(.05, -.05), (.065, 0), (.05, .05)], 8, 'rope')
    it.beam((0, H + .01, z1 + .22), (0, H + .01, -z1 - .22), .055, .055, 'timber_b', .012)
    for z, dz in ((z1, .75), (-z1, -.75)):
        rope_peg(it, (0, H, z), (0.0001, .1, z + dz))
    for s in (-1, 1):
        for z in (-.75, .75):
            rope_peg(it, (s * W * .72, H * .27, z), (s * (W + .45), .1, z * 1.1))


# ------------------------------------------------------------------ колодец
def well(it, v):
    """a — дранка и ведро на бортике, b — черепица, ведро на верёвке. Вода внизу бликует (метка wet), на камне — мох."""
    rr = it.rng
    R, w = .98, .27
    courses, n = (3, 12) if it.lod == 0 else (2, 10) if it.lod == 1 else (1, 8)
    tones = ['stone_a', 'stone_b', 'stone_b', 'hewn_c'] if v == 0 else ['hewn_a', 'hewn_b', 'hewn_c', 'stone_a']

    def stone(a0, a1, r0, r1, y0, y1, sw, b):
        P = [(r * math.sin(a), y, r * math.cos(a)) for r in (r0, r1) for y in (y0, y1) for a in (a0, a1)]
        it.hexa(P, sw, b, 0)
    for j in range(courses):
        y0, y1 = (-.5 if j == 0 else .78 * j / courses), .78 * (j + 1) / courses
        for k in range(n):
            a0 = 2 * PI * (k + (.5 if j % 2 else 0)) / n
            a1 = a0 + 2 * PI / n
            g = .012 if it.lod == 0 else 0
            d = rr.uniform(-.018, .018) if it.lod == 0 else 0
            stone(a0 + g, a1 - g, R - w, R + d, y0, y1 - (.012 if it.lod == 0 else 0), rr.choice(tones), .028)
    if it.lod == 0:
        it.lathe([(R - w * .45, -.1), (R - w * .45, .79)], 16, 'stone_c')
    for k in range(n):  # верхний венец
        a0, a1 = 2 * PI * (k + .25) / n, 2 * PI * (k + 1.25) / n
        stone(a0 + (.008 if it.lod == 0 else 0), a1 - (.008 if it.lod == 0 else 0), R - w - .035, R + .05, .78, .92, 'hewn_a' if (k + v) % 3 else 'stone_a', .026)
    m = 16 if it.lod == 0 else 8
    c = circle(R - w + .02, m)
    it.add([(x, .33, -z) for x, z in c], [list(range(m))], [[(.5 + x / 2, .5 + z / 2) for x, z in c]], 'water')
    # столбы, раскосы, ворот
    for s in (-1, 1):
        it.box(s * .845 - .085, s * .845 + .085, -.3 if it.lod < 2 else 0, 3.1, -.085, .085, 'timber_b', .018, grain=1)
        if it.lod < 2:
            for z in (-1, 1):
                it.beam((s * .845, 2.45, z * .06), (s * .845, 3.02, z * .62), .075, .075, 'plank_b', .012)
            it.beam((s * .845, 3.02, -.86), (s * .845, 3.02, .86), .12, .13, 'timber_b', .016)
            it.box(s * .845 - .12, s * .845 + .12, .9, 1.02, -.12, .12, 'iron_light', .012)
            it.beam((s * .79, 2.62, 0), (s * .45, 3.0, 0), .07, .07, 'plank_b', .012, up=(0, 0, 1))
    it.beam((-1.06, 1.62, 0), (1.12, 1.62, 0), .06, .06, 'iron', .012)
    if it.lod < 2:
        it.tube([(-.6, 1.62, 0), (0, 1.62, 0), (.6, 1.62, 0)], .105, 'plank_b', 10, cap='wood_end')
        x0 = -.1
        it.tube([(x0 - .17, 1.62, 0), (x0 + .17, 1.62, 0)], .125, 'rope', 10, tile=1)
        it.beam((1.12, 1.62, 0), (1.12, 1.3, .16), .045, .045, 'iron_light', .008)
        it.beam((1.1, 1.3, .16), (1.32, 1.3, .16), .05, .05, 'plank_a', .01)
        end = (1.12 if v else .62)
        it.tube([(x0, 1.62, .12), (x0, (1.62 + end) / 2, .122), (x0, end, .124)], .014, 'rope', 5, cap=False)
        bucket(it, x0, end - .38, .124, 0) if v else bucket(it, -.02, .92, .84, 25)
        if v == 0:
            it.lathe([(.001, .36), (.02, .37)], 6, 'rope')
    roof(it, v)
    if it.lod == 0:  # мох и мокрые пятна у земли
        for k in range(7):
            a = rr.uniform(0, 6.28)
            with it.at((R + .01) * math.sin(a), rr.choice([.02, .04, .9]), (R - .01) * math.cos(a), yaw=math.degrees(a)):
                it.ball(rr.uniform(.08, .16), 'moss', 8, 5, sy=.4, sz=.55, wob=.12, seed=k)
        for k in range(16):
            a = rr.uniform(0, 6.28)
            grass(it, (R + .07) * math.sin(a), 0, (R + .07) * math.cos(a), rr.uniform(.12, .26), rr)


def bucket(it, x, y, z, yaw):
    with it.at(x, y, z, yaw=yaw):
        it.lathe([(.11, 0), (.145, .27)], 12, 'plank_a', cap0=True, tile=3)
        it.lathe([(.133, .27), (.12, .19)], 12, 'plank_c')
        it.lathe([(.123, .2), (.001, .2)], 12, 'water')
        it.lathe([(.145, .268), (.139, .275), (.133, .268)], 12, 'plank_b')
        for h, r in ((.05, .121), (.205, .1395)):
            it.lathe([(r, h - .014), (r + .007, h), (r + .002, h + .014)], 12, 'iron_light')
        it.tube([(.148 * math.cos(PI * i / 8), .25 + .15 * math.sin(PI * i / 8), 0) for i in range(9)], .009, 'iron', 5, up=(0, 0, 1))


def roof(it, v):
    """Двускатная крыша: конёк вдоль x, ряды дранки или черепицы внахлёст."""
    X, Z, y0, y1 = 1.32, .98, 2.98, 3.86
    ln = math.hypot(Z, y1 - y0)
    ny, nz = Z / ln, (y1 - y0) / ln
    rows, cols = (6, 12) if it.lod == 0 else (3, 1)
    names = ['shingle', 'plank_c', 'plank_b'] if v == 0 else ['tile_a', 'tile_a', 'tile_b']
    for s in (1, -1):
        def P(x, d, k, s=s):  # d — по скату от конька, k — над скатом
            return (x * s, y1 - d * (y1 - y0) / ln + k * ny, s * (d * Z / ln + k * nz))
        q = [P(-X, 0, -.05), P(X, 0, -.05), P(-X, ln, -.05), P(X, ln, -.05), P(-X, 0, 0), P(X, 0, 0), P(-X, ln, 0), P(X, ln, 0)]
        it.hexa(q, {'*': 'plank_c', 'z+': 'shingle_row' if v == 0 else 'tile_row'} if it.lod == 2 else 'plank_c', 0)
        if it.lod == 2:
            continue
        for r in range(rows):
            d0, d1 = ln * r / rows - .05, ln * (r + 1) / rows + .035
            for c in range(cols):
                off = .5 if r % 2 and it.lod == 0 else 0
                x0, x1 = -X + 2 * X * (c + off) / cols, -X + 2 * X * (c + 1 + off) / cols
                x0, x1 = max(x0, -X), min(x1, X)
                if x1 - x0 < .05:
                    continue
                if it.lod == 0:
                    j = it.rng.uniform(-.025, .02)
                    e = it.rng.uniform(0, .012)
                    pts = [P(x0 + .006, max(d0, 0), .004), P(x1 - .006, max(d0, 0), .004), P(x0 + .006, d1 + j, .03), P(x1 - .006, d1 + j, .03),
                           P(x0 + .006, max(d0, 0), .026), P(x1 - .006, max(d0, 0), .026), P(x0 + .006, d1 + j, .062 + e), P(x1 - .006, d1 + j, .062 + e)]
                    it.hexa(pts, it.rng.choice(names), 0, 1, drop=('z-', 'y-'))
                else:
                    it.sheet(lambda u, t: P(lerp(-X, X, u), lerp(d1, max(d0, 0), t), lerp(.06, .02, t)), 1, 1, 'shingle_row' if v == 0 else 'tile_row', uv=lambda u, t: (u, t / 2))
        for x in (-X, X):  # торцевые доски
            it.beam(P(x, -.02, .02), P(x, ln + .05, .02), .05, .15, 'timber_a', .012, up=(0, 1, 0))
    if it.lod < 2:
        it.beam((-X - .06, y1 + .05, 0), (X + .06, y1 + .05, 0), .15, .1, 'timber_a' if v == 0 else 'tile_b', .025)
        for s in (-1, 1):  # щипцы: доски
            c = [(-Z + .12, y0 + .1), (Z - .12, y0 + .1), (0, y1 - .02)]
            with it.at(s * (X - .16), 0, 0, yaw=90 * s):
                it.plate(c, -.02, .02, 'plank_b', 0, turn=True)


# ------------------------------------------------------------------ стог
def haystack(it, v):
    """a — высокий стог на жерди, b — копна пониже с вилами. Сено — рваные ярусы внахлёст."""
    rr = it.rng
    H = 2.3 if v == 0 else 1.95
    prof = [(.8, -.12), (.95, .12), (1.0, .5), (.93, .95), (.72, 1.45), (.42, 1.9), (.1, 2.22), (.01, 2.3)] if v == 0 else \
           [(.92, -.12), (1.05, .1), (1.09, .42), (1.0, .85), (.78, 1.28), (.45, 1.66), (.12, 1.9), (.01, 1.95)]
    if it.lod == 2:
        prof = [prof[k] for k in (0, 2, 4, 7)]
    it.lathe(prof, 18, 'straw_gold', wob=.045, seed=7 + v, tile=4)
    if it.lod == 2:
        return
    R = lambda y: next(lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1])) for a, b in zip(prof, prof[1:]) if a[1] <= y <= b[1])  # noqa: E731
    n = 16 if it.lod == 0 else 9
    for t, (y0, drop) in enumerate(((H * .8, .42), (H * .58, .46), (H * .34, .5))[:3 if it.lod == 0 else 2]):  # ярусы: рваная кромка
        V, F, U = [], [], []
        for i in range(2 * n):
            a = PI * i / n
            d = drop * (rr.uniform(.75, 1.15) if i % 2 else rr.uniform(.35, .6))
            y1 = max(y0 - d, .02)
            for y, k in ((y0, .99), (lerp(y0, y1, .5), 1.055), (y1, 1.075)):
                r = R(y) * k + (.012 if k > 1 else 0)
                V.append((r * math.sin(a), y, r * math.cos(a)))
        m = 2 * n
        for i in range(m):
            k = (i + 1) % m
            for j in range(2):
                F.append([i * 3 + j + 1, k * 3 + j + 1, k * 3 + j, i * 3 + j])
                u0, u1 = [abs((q * 6 / m) % 2 - 1) for q in (i, i + 1)]
                U.append([(u0, .5 - j * .5), (u1, .5 - j * .5), (u1, 1 - j * .5), (u0, 1 - j * .5)])
        it.add(V, F, U, ['straw_gold', 'straw_a', 'straw_gold'][t])
    for k in range(70 if it.lod == 0 else 0):  # торчащие соломины
        a, y = rr.uniform(0, 6.28), rr.uniform(.05, H * .88)
        r = R(y) * 1.0
        d, w, ln = rr.uniform(-.5, .5), .013, rr.uniform(.16, .34)
        x, z = r * math.sin(a), r * math.cos(a)
        ex, ez = (r + ln * .55) * math.sin(a + d * .3), (r + ln * .55) * math.cos(a + d * .3)
        ty = y - ln * rr.uniform(.25, .9)
        V = [(x - w * math.cos(a), y, z + w * math.sin(a)), (x + w * math.cos(a), y, z - w * math.sin(a)), (ex, ty, ez)]
        it.leafy(V, [[0, 1, 2]], [[(0, 0), (1, 0), (.5, 1)]], rr.choice(['straw_gold', 'straw_a', 'straw_b']))
    if it.lod == 0:
        for k in range(9):  # осыпь у земли
            a, r = rr.uniform(0, 6.28), rr.uniform(1.0, 1.18)
            with it.at(r * math.sin(a), .0, r * math.cos(a), yaw=rr.uniform(0, 360)):
                it.ball(rr.uniform(.1, .2), 'straw_gold', 8, 4, sy=.35, wob=.2, seed=k)
    if v == 0:
        it.tube([(0, H - .3, 0), (.01, H + .1, 0), (.03, H + .34, .01)], .03, 'timber_b', 6, r1=.02, cap='wood_end')
        if it.lod == 0:
            it.lathe([(.05, H - .04), (.075, H), (.045, H + .04)], 8, 'rope')
    elif it.lod == 0:
        with it.at(.72, 0, .86, yaw=218, pitch=22):  # вилы прислонены
            it.tube([(0, .03, 0), (0, .8, 0), (0, 1.45, 0)], .02, 'plank_a', 6, cap='wood_end')
            it.beam((-.12, 1.45, 0), (.12, 1.45, 0), .03, .03, 'iron_light', .006)
            for x in (-.11, 0, .11):
                it.tube([(x, 1.45, 0), (x * 1.1, 1.62, .025), (x, 1.82, 0)], .011, 'iron_light', 5, r1=.003)
