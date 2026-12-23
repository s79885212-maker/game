"""Оружие из data/weapons.json. Ноль — середина хвата, клинок по +y, лицо к +z. Размеры — поле length.
Материал 1 (ItemsGlow) — то, что светится само или от зачарования: клинок, кристалл, дуга лука."""
import math

from shape import PI, circle, lerp


def blade(it, y0, prof, sw, thick=.012, flat_mid=.0, warp=None):
    """Клинок: prof [(y, полуширина)], сечение — ромб (или с плоской серединой flat_mid) с чёткими гранями."""
    V, F, U = [], [], []
    top = prof[-1][0]
    warp = warp or (lambda y: 0.0)
    for y, w in prof:
        t = thick * min(1, w / max(p[1] for p in prof) * 1.2)
        c, m = warp(y), w * flat_mid
        V += [(c - w, y0 + y, 0), (c - m, y0 + y, t / 2), (c + m, y0 + y, t / 2), (c + w, y0 + y, 0), (c + m, y0 + y, -t / 2), (c - m, y0 + y, -t / 2)]
    n = 6
    us = [0, .5 - flat_mid / 2, .5 + flat_mid / 2, 1, .5 + flat_mid / 2, .5 - flat_mid / 2]
    for j in range(len(prof) - 1):
        for i in range(n):
            k = (i + 1) % n
            F.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
            v0, v1 = prof[j][0] / top, prof[j + 1][0] / top
            U.append([(us[i], v0), (us[k], v0), (us[k], v1), (us[i], v1)])
    # лицо и изнанка — по три полосы: каждая гладкая сама по себе, между ними чёткое ребро
    for i in range(n):
        k = (i + 1) % n
        sel = [q for q in range(len(F)) if q % n == i]
        ids = sorted({a for q in sel for a in F[q]})
        re = {a: b for b, a in enumerate(ids)}
        it.add([V[a] for a in ids], [[re[a] for a in F[q]] for q in sel], [U[q] for q in sel], sw)


def grip(it, y0, y1, r=.017, sw='grip', rings='bronze', n=8):
    prof = [(r * .92, y0), (r * 1.12, lerp(y0, y1, .3)), (r * 1.02, lerp(y0, y1, .65)), (r, y1)]
    it.lathe(prof, n, sw, tile=2)
    if it.lod == 0:
        for y in (y0 + .006, y1 - .006):
            it.lathe([(r * 1.05, y - .007), (r * 1.4, y), (r * 1.05, y + .007)], n, rings)


def disc(it, y, r, t=.03, rim='steel', face='emblem'):
    """Круглое навершие с гербом Рунгарда на обеих сторонах."""
    n = 16 if it.lod == 0 else 8
    with it.at(0, y, 0):
        it.loft([[(a * k, b * k, z) for a, b in circle(1, n)] for k, z in ((r * .8, -t / 2), (r, -t / 4), (r, t / 4), (r * .8, t / 2))], rim)
        for yaw in (0, 180):
            with it.at(yaw=yaw):
                emblem(it, r * .78, t / 2 + .0015, n, face)


def emblem(it, r, z, n, sw):
    c = circle(r, n)
    it.add([(a, b, z) for a, b in c], [list(range(n))], [[(.5 + a / r * .5, .5 + b / r * .5) for a, b in c]], sw)


def sword(it, L):
    """Меч: прямой клинок с долом, изогнутая гарда, навершие с гербом города."""
    g = .105
    with it.part(mat=1):
        blade(it, g + .025, [(0, .032), (.05, .031), (L * .6, .0285), (L * .86, .0235), (L * .955, .013), (L, .0008)], 'blade', .013, .3)
    q = 9 if it.lod == 0 else 5
    for s in (-1, 1):  # гарда: дуги к клинку, на концах шарики
        p = [(s * lerp(.012, .118, i / (q - 1)), g + .004 + .034 * (i / (q - 1)) ** 2.2, 0) for i in range(q)]
        it.tube(p, lambda t: lerp(.0155, .0095, t), 'bronze', 8, up=(0, 0, 1), flatten=1.0)
        with it.at(*p[-1]):
            it.ball(.0155, 'gold', 8, 6)
    it.plate([(-.03, g - .018), (.03, g - .018), (.036, g + .012), (.012, g + .052), (0, g + .066), (-.012, g + .052), (-.036, g + .012)], -.017, .017, 'bronze', .005)
    if it.lod == 0:
        for yaw in (0, 180):
            with it.at(0, g + .012, 0, yaw=yaw):
                it.plate([(-.012, 0), (0, -.016), (.012, 0), (0, .022)], .016, .021, 'cloth_violet', .003, back=False)
    grip(it, -.085, g - .015)
    disc(it, -.112, .031)
    it.points = {'tip': (0, .13 + L, 0), 'mid': (0, .13 + L * .55, 0)}


def flame_blade(it, L):
    """Пламенный клинок: волнистое лезвие, гарда — два языка огня."""
    g = .105
    n = 26 if it.lod == 0 else 12
    prof = []
    for i in range(n + 1):
        t = i / n
        w = lerp(.036, .022, t) * (1 - max(0, (t - .84) / .16) ** 1.6) + .0008
        prof.append((L * t, w))
    with it.part(mat=1):
        blade(it, g + .025, prof, 'blade_flame', .013, 0, warp=lambda y: .013 * math.sin(y / L * PI * 5) * min(1, (L - y) / (L * .2)) * min(1, y / .08))
    for s in (-1, 1):
        c = [(.0, g - .016), (.045, g - .02), (.085, g - .004), (.105, g + .03), (.1, g + .075), (.083, g + .045), (.066, g + .036), (.07, g + .078), (.045, g + .04), (.02, g + .036), (0, g + .05)]
        it.plate([(s * a, b) for a, b in c], -.011, .011, 'gold', .004)
    it.lathe([(.02, g - .03), (.027, g - .01), (.022, g + .012)], 10, 'bronze')
    for yaw in (0, 180):
        with it.at(0, g + .012, .0, yaw=yaw), it.part(mat=1):
            it.plate([(0, -.019), (.013, 0), (.006, .016), (0, .032), (-.006, .016), (-.013, 0)], .008, .017, 'flame', .003, back=False)
    grip(it, -.085, g - .025, sw='leather', rings='gold')
    it.lathe([(.012, -.09), (.026, -.105), (.024, -.125), (.006, -.155), (.0008, -.165)], 8, 'gold', flat=True)
    it.points = {'tip': (0, .13 + L, 0), 'mid': (0, .13 + L * .55, 0)}


def frost_blade(it, L):
    """Ледяной клинок: гранёный скол льда, у гарды — осколки; хрупкий (метка brittle) — острые рёбра и зазубрины."""
    g = .105

    def shard(pts, t, sw='blade_frost'):  # плоский кристалл: контур и смещённый гребень с двух сторон
        c = [(sum(p[0] for p in pts) / len(pts) * .55, sum(p[1] for p in pts) / len(pts))]
        ys = [p[1] for p in pts]
        xs = [p[0] for p in pts]
        q = lambda p: ((p[0] - min(xs)) / (max(xs) - min(xs)), (p[1] - min(ys)) / (max(ys) - min(ys)))  # noqa: E731
        lo, hi = min(pts, key=lambda p: p[1]), max(pts, key=lambda p: p[1])
        r0, r1 = (c[0][0] - .004, lerp(lo[1], hi[1], .12)), (c[0][0] + .004, lerp(lo[1], hi[1], .72))
        for z in (t, -t):
            V = [(a, b, 0) for a, b in pts] + [(*r0, z), (*r1, z)]
            m = len(pts)
            F, U = [], []
            for i in range(m):
                k = (i + 1) % m
                near = [m if abs(p[1] - r0[1]) < abs(p[1] - r1[1]) else m + 1 for p in (pts[i], pts[k])]
                f = [i, k, near[1]] + ([near[0]] if near[0] != near[1] else [])
                F.append(f if z > 0 else f[::-1])
                w = [q(pts[a]) if a < m else (.5, q(r0 if a == m else r1)[1]) for a in F[-1]]
                U.append(w)
            it.add(V, F, U, sw, flat=True)
    b = g + .02
    with it.part(mat=1):
        shard([(-.03, b), (.03, b), (.04, b + .12), (.031, b + .3), (.036, b + .33), (.027, b + .62), (.031, b + .65), (.012, b + L - .13),
               (0, b + L), (-.014, b + L - .2), (-.03, b + .5), (-.026, b + .47), (-.036, b + .2)], .0125)
        for x, a, h, w in ((.03, -24, .24, .019), (-.03, 28, .19, .018), (.047, -50, .13, .014), (-.049, 54, .15, .014)):
            with it.at(x, g + .008, .0, roll=a):
                shard([(-w, 0), (w, 0), (w * 1.15, h * .35), (0, h), (-w * 1.05, h * .5)], .01)
    it.plate([(-.075, g - .008), (-.03, g - .024), (.03, g - .024), (.075, g - .008), (.062, g + .012), (.02, g + .03), (-.02, g + .03), (-.062, g + .012)], -.016, .016, 'steel', .005)
    grip(it, -.085, g - .02, sw='cloth_deep', rings='steel')
    it.lathe([(.013, -.088), (.024, -.1), (.013, -.112)], 8, 'steel')
    with it.part(mat=1):
        it.lathe([(.012, -.108), (.02, -.128), (.0008, -.165)], 6, 'blade_frost', flat=True)
    it.points = {'tip': (0, .13 + L, 0), 'mid': (0, .13 + L * .55, 0)}


def storm_blade(it, L):
    """Грозовой клинок: две стальные «вилки» проводника, между ними бьётся молния; у гарды медные витки."""
    g = .105
    b = g + .03
    side = [(.017, b), (.036, b), (.044, b + .1), (.034, b + .22), (.045, b + .25), (.034, b + .5), (.042, b + .53), (.026, b + L - .16), (.003, b + L - .005), (.009, b + L - .22), (.018, b + .3)]
    with it.part(mat=1):
        for s in (-1, 1):
            c = [(s * x, y if s > 0 else y - (.05 if y > b + .4 else 0)) for x, y in side]
            it.plate(c, -.0055, .0055, 'blade_storm', .0035, uvbox=(-.12 if s > 0 else -.04, .04 if s > 0 else .12, b, b + L))
        z = [(.0135 * (1 if k % 2 else -1) * (1 - k / 11), b - .01 + (L - .26) * k / 9, 0) for k in range(10)]
        w = .0046
        for k in range(9):  # молния — ломаная лента
            it.beam(z[k], z[k + 1], w * 1.6, w, 'spark', 0, up=(0, 0, 1))
    for s in (-1, 1):  # гарда — рога-разрядники
        p = [(s * .014, g + .004, 0), (s * .06, g - .008, 0), (s * .1, g + .012, 0), (s * .112, g + .055, 0)]
        it.tube(p, lambda t: lerp(.014, .005, t), 'iron_light', 7, up=(0, 0, 1))
    it.lathe([(.022, g - .024), (.03, g - .008), (.03, g + .02), (.02, g + .034)], 10, 'iron_light')
    if it.lod == 0:
        for k in range(3):
            with it.at(0, b + .03 + k * .021, 0, pitch=90):
                it.ring(.045, .0055, 'tile_a', 14, 5, 1)
    grip(it, -.085, g - .02, sw='cloth_deep', rings='tile_a')
    it.lathe([(.012, -.088), (.027, -.106), (.012, -.124)], 8, 'iron_light')
    with it.at(0, -.137, 0), it.part(mat=1):
        it.ball(.0155, 'spark', 8, 6)
    it.points = {'tip': (0, .13 + L, 0), 'mid': (0, .13 + L * .55, 0)}


def greatsword(it, L):
    """Двуручник: широкий клинок с тёмным долом, рикассо с шипами, длинная рукоять. Хват верхней руки — у нуля."""
    g = .115
    b = g + .02
    with it.part(mat=1):
        blade(it, b, [(0, .036), (.16, .034), (.185, .05), (.3, .054), (L * .7, .05), (L * .88, .041), (L * .955, .022), (L - .005, .0008)], 'blade_great', .02, .34)
    for s in (-1, 1):
        it.plate([(s * .03, b + .125), (s * .085, b + .178), (s * .078, b + .19), (s * .03, b + .185)], -.007, .007, 'steel', .003)
        p = [(s * lerp(.0, .185, i / 8), g - .034 * (i / 8) ** 2, 0) for i in range(9)]
        it.tube(p, lambda t: lerp(.02, .013, t), 'iron_light', 8, up=(0, 0, 1))
        with it.at(s * .19, g - .036, 0):
            it.ball(.021, 'bronze', 8, 6)
    it.plate([(-.045, g - .026), (.045, g - .026), (.05, g + .012), (.018, g + .055), (-.018, g + .055), (-.05, g + .012)], -.024, .024, 'iron_light', .006)
    for yaw in (0, 180):
        with it.at(0, g + .008, 0, yaw=yaw):
            emblem(it, .021, .0252, 14, 'emblem')
    it.box(-.036, .036, b + .035, b + .115, -.0135, .0135, 'leather', .006, grain=0)  # кожа на рикассо
    grip(it, -.29, g - .02, .0185)
    if it.lod == 0:
        it.lathe([(.019, -.105), (.0245, -.095), (.019, -.085)], 8, 'bronze')
    it.lathe([(.016, -.292), (.034, -.312), (.036, -.33), (.022, -.352), (.0008, -.362)], 8, 'iron_light', flat=True)
    it.points = {'tip': (0, .13 + L, 0), 'mid': (0, .13 + L * .55, 0)}


def bow(it, L):
    """Лук: рукоять в нуле, плечи вверх и вниз, стрелы летят к +z, тетива — со стороны стрелка (−z)."""
    h = L / 2
    n = 12 if it.lod == 0 else 6

    def limb(t):  # t 0..1 от рукояти к рогу: плечо уходит назад и загибается вперёд
        return (0, h * (.09 + .91 * t), .02 - .19 * t ** 1.5 + .13 * max(0, t - .72) ** 1.25 * 2.6)
    with it.part(mat=1):
        for s in (-1, 1):
            p = [(0, s * limb(i / n)[1], limb(i / n)[2]) for i in range(n + 1)]
            it.tube(p, lambda t: lerp(.0205, .0075, t), 'plank_a', 8, up=(0, 0, 1), flatten=.55)
    it.tube([(0, y, .02 + .01 * math.cos(y / .07 * 1.4)) for y in (-.075, -.04, 0, .04, .075)], lambda t: .0195 + .003 * math.sin(t * PI), 'grip', 9, up=(0, 0, 1), tile=2)
    for s in (-1, 1):
        y, z = s * .082, .021
        with it.at(0, y, z, pitch=90):
            it.ring(.019, .006, 'bronze', 10, 5, 1.4)
        if it.lod == 0:
            for t, sw in ((.3, 'cloth_red'), (.34, 'gold'), (.38, 'cloth_red'), (.8, 'rope')):  # обмотка
                q = limb(t)
                with it.at(0, s * q[1], q[2], pitch=s * -12):
                    it.lathe([(.0165 - t * .006, -.012), (.0185 - t * .006, 0), (.0165 - t * .006, .012)], 8, sw)
        q = limb(1)
        with it.at(0, s * q[1], q[2]):
            it.ball(.0105, 'hewn_a', 6, 5, sy=1.3)
    q = limb(.93)
    it.beam((0, -q[1], q[2] - .008), (0, q[1], q[2] - .008), .0045, .0045, 'linen', 0)
    it.points = {'tip': (0, h, limb(1)[2]), 'mid': (0, 0, .05)}


def shield(it, D):
    """Щит: выпуклый круг из досок, окованный край, умбон с гербом. Ноль — ручка за щитом, лицо к +z."""
    R, n = D / 2, 28 if it.lod == 0 else 14
    m = 4 if it.lod == 0 else 2
    dome = lambda r: .075 - .05 * (r / R) ** 2  # noqa: E731
    for side in (1, -1):
        V, F, U = [(0, 0, dome(0) - (0 if side > 0 else .016))], [], []
        for j in range(1, m + 1):
            r = R * .97 * j / m
            V += [(r * math.cos(2 * PI * i / n), r * math.sin(2 * PI * i / n), dome(r) - (0 if side > 0 else .016)) for i in range(n)]
        c = lambda i: (.5 + V[i][0] / R * .5, .5 + V[i][1] / R * .5)  # noqa: E731
        for i in range(n):
            k = (i + 1) % n
            F.append([0, 1 + i, 1 + k])
            for j in range(m - 1):
                a, b = 1 + j * n, 1 + (j + 1) * n
                F.append([a + i, b + i, b + k, a + k])
        F = [f if side > 0 else f[::-1] for f in F]
        U = [[c(i) for i in f] for f in F]
        with it.part(mat=1 if side > 0 else 0):
            it.add(V, F, U, 'shield' if side > 0 else 'plank_b')
    z = dome(R)
    prof = [(R * .925, z + .009), (R * .955, z + .016), (R * .995, z + .006), (R, z - .012), (R * .96, z - .026), (R * .915, z - .02)]
    it.loft([[(a, b, q) for a, b in circle(r, n)] for r, q in prof[::-1]], 'iron_light', cap0=False, cap1=False, tile=4)
    um = [(R * .31, dome(R * .3) - .006), (R * .3, dome(R * .3) + .008), (R * .22, dome(R * .3) + .013), (R * .2, .094), (R * .16, .107), (R * .11, .113), (.0008, .114)]
    k = 20 if it.lod == 0 else 8
    it.loft([[(a, b, q) for a, b in circle(r, k)] for r, q in um], 'bronze', cap0=False, cap1=False, tile=2)
    emblem(it, R * .115, .1142, k, 'emblem')
    if it.lod == 0:
        for i in range(8):
            a = 2 * PI * (i + .5) / 8
            with it.at(R * .957 * math.cos(a), R * .957 * math.sin(a), z + .012):
                it.ball(.011, 'gold', 6, 4)
    for y in (-.062, .062):  # ручка в кулаке
        it.beam((0, y, .058), (0, y, -.004), .02, .02, 'iron', .004)
    it.beam((0, -.078, 0), (0, .078, 0), .03, .024, 'leather', .008, up=(0, 0, 1))
    it.points = {'tip': (0, R, z), 'mid': (0, 0, .11)}


def staff(it, L):
    """Дубовый посох: суковатое древко, вверху рогатина держит зелёный кристалл. Хват — выше середины, низ у земли."""
    lo, hi = -L * .6, L * .4
    m = 12 if it.lod == 0 else 6

    def ax(t):
        return (.012 * math.sin(t * 9), lerp(lo, hi - .2, t), .009 * math.sin(t * 7 + 1))
    it.tube([ax(i / m) for i in range(m + 1)], lambda t: .017 + .0065 * t + .002 * math.sin(t * 21), 'timber_b', 8, up=(0, 0, 1), tile=1)
    top = ax(1)
    if it.lod == 0:
        for t, a in ((.3, 40), (.56, 200), (.86, 300)):  # сучки
            q = ax(t)
            with it.at(*q, yaw=a):
                it.beam((0, 0, .008), (0, .02, .034), .016, .016, 'timber_b', .004, w1=.009, h1=.009)
    cy = hi - .075
    for k in range(3):  # три корня обнимают кристалл
        a = math.radians(120 * k + 20)
        p = []
        for t, r in ((0, .008), (.22, .042), (.5, .061), (.78, .05), (1.0, .02 if k else .03)):
            y = lerp(top[1] - .02, hi + (.02 if k == 0 else -.012 * k), t)
            b = a + t * .9
            p.append((top[0] * (1 - t) + r * math.sin(b), y, top[2] * (1 - t) + r * math.cos(b)))
        it.tube(p, lambda t: lerp(.017, .0055, t), 'plank_c', 6)
    with it.at(0, cy, 0), it.part(mat=1):
        it.lathe([(.0008, -.07), (.03, -.025), (.034, .015), (.0008, .078)], 6, 'crystal_green', flat=True)
    for y, sw in ((-.075, 'bronze'), (.075, 'bronze')):  # хват обмотан кожей
        q = ax((y - lo) / (hi - .2 - lo))
        with it.at(q[0], y, q[2]):
            it.lathe([(.022, -.008), (.0285, 0), (.022, .008)], 9, sw)
    it.tube([(ax((y - lo) / (hi - .2 - lo))[0], y, ax((y - lo) / (hi - .2 - lo))[2]) for y in (-.075, -.025, .025, .075)], .0245, 'grip', 9, up=(0, 0, 1), tile=2, cap=False)
    it.lathe([(.0125, lo - .012), (.0215, lo), (.0205, lo + .06), (.018, lo + .066)], 8, 'iron_light', cap0=True)
    if it.lod == 0:  # живой листок: дерево ещё помнит лес
        for a, y, s in ((60, top[1] + .0, 1), (205, top[1] - .03, .8)):
            with it.at(top[0], y, top[2], yaw=a, pitch=-35, s=s):
                c = [(0, .012), (.017, .034), (.013, .058), (0, .078), (-.013, .058), (-.017, .034)]
                it.leafy([(x, q, .012) for x, q in c], [[0, 1, 2, 3, 4, 5]], [[(.5, .2)] * 6], 'leaf_light')
    it.points = {'tip': (0, cy, 0), 'mid': (0, .15, 0)}


# файл → (сборщик, length из data/weapons.json)
ARMS = {'sword': (sword, 1.0), 'flame_blade': (flame_blade, 1.0), 'frost_blade': (frost_blade, 1.05), 'storm_blade': (storm_blade, .95),
        'greatsword': (greatsword, 1.45), 'bow': (bow, 1.2), 'shield': (shield, .7), 'staff': (staff, 1.6)}
GLOW = {'flame_blade', 'frost_blade', 'storm_blade', 'staff'}  # светятся сами (glow в data/weapons.json)
