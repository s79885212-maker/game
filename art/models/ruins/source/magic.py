"""Руины и магия: святилище, ворота руин, колонна, кристалл, печать.

Язык формы один на все руины: тёплый тёсаный камень храма, кольцо с ромбом — знак древних строителей рун, сколы и трещины,
мох сверху и плющ. Светится только магия: золотой знак святилища, кристаллы, руны печати.
"""
import math

import ratlas
from sculpt import PI, add, lerp, unit

HEWN = ('hewn_a', 'hewn_a', 'hewn_b', 'hewn_b', 'hewn_c', 'old_a', 'crack_a')
OLD = ('old_a', 'old_a', 'old_b', 'hewn_b', 'hewn_c', 'crack_b')
BLUE = ('cr_c', 'cr_b', 'cr_d', 'cr_c', 'cr_a', 'cr_d')


def moss_pad(pc, x, y, z, r, h=.05):
    """Подушка мха на камне."""
    if pc.lod >= 2:
        return
    pc.rock(x, y, z, r, h, r * pc.rng.uniform(.6, .95), 'moss', cuts=5, detail=1, round_=.2)


def rubble_bit(pc, x, z, s, y=0.0):
    if pc.lod >= 2:
        return
    with pc.at(x, y + s * .28, z, pc.rng.uniform(0, 90), pc.rng.uniform(-14, 14), pc.rng.uniform(-14, 14)):
        pc.box(-s * .6, s * .6, -s * .4, s * .38, -s * .45, s * .45, {'*': pc.rng.choice(HEWN), 'b+': 'moss' if pc.rng.random() < .4 else 'hewn_a'}, .03, .4, jit=s * .08)


def round_step(pc, r, y0, y1, n, cells, gap=1.0, core='old_c', width=.5, chip=.25, phase=0.0, missing=()):
    """Круглая ступень из клиньев-камней; под ними сердцевина."""
    if pc.lod >= 2:
        pc.lathe([(r, y0), (r, y1)], 'hewn_c', 12, cap1='hewn_b')
        return
    q = r * math.cos(PI / n) - .07  # камни прямые: сердцевина не вылезает посередине камня
    pc.lathe([(q, y0), (q, y1 - .035)], core, 20, cap1=core, repeat=4)
    for i in range(n):
        if i in missing:
            continue
        a0, a1 = 360 * i / n + gap + phase, 360 * (i + 1) / n - gap + phase
        dy, dr = pc.rng.uniform(-.018, .012), pc.rng.uniform(-.025, .02)
        c = pc.rng.choice(cells)
        pc.wedge(r - width, r + dr, a0, a1, y0 if y0 < 0 else y0 + .004, y1 + dy, {'*': c, 'b+': pc.rng.choice(('hewn_a', 'hewn_b', 'old_a')), 'c+': c}, .032, chip,
                 drop=('b-', 'c-'), n=1 if n >= 8 else 2)


def gold_sign(pc, y, s=1.0):
    """Парящий знак: кольцо, наклонное кольцо внутри и ромб — как на шпиле Храма Рун."""
    au = ('au_a', 'au_b', 'au_c', 'au_b')
    with pc.using('glow'), pc.at(0, y, 0, scale=s):
        pc.hoop(.43, .085, .09, 'au_a', 32, cells=au)
        for a in (0, 90, 180, 270):  # зубцы-лучи на кольце
            with pc.at(.51 * math.cos(math.radians(a)), .51 * math.sin(math.radians(a)), 0, 0, 0, a - 90):
                if pc.lod < 2:
                    pc.gem(.10, .20, .08)
        with pc.at(0, 0, 0, 38, 24, 0):
            if pc.lod < 2:
                pc.hoop(.29, .04, .045, 'au_b', 24, cells=au)
        pc.gem(.24, .48, .2)


def shrine(pc):
    """Святилище: круглый помост, рунный алтарь, за ним расколотое каменное кольцо; в кольце парит золотой знак."""
    rng = pc.rng
    round_step(pc, 1.30, -.9, .20, 10, OLD, width=.42)
    round_step(pc, 1.02, .16, .42, 8, HEWN, width=.36, phase=14)
    if pc.lod < 2:
        pc.lathe([(.72, .30), (.72, .412), (.70, .425)], 'hewn_b', 20, cap1='emblem')
    # руны на помосте тлеют золотом
    if pc.lod < 2:
        with pc.using('glow'):
            for i in range(8):
                a = 45 * i + 22.5 + 14
                with pc.at(.86 * math.sin(math.radians(a)), .446, .86 * math.cos(math.radians(a)), a, -90, 0):
                    pc.rune(i, -.09, -.12, .18, .24, 'au_c', .036, .003, .12)
    # алтарь: восьмигранник с рунными плитами
    face = lambda r: [(r / math.cos(PI / 8) * math.sin(PI / 8 + PI / 4 * i), r / math.cos(PI / 8) * math.cos(PI / 8 + PI / 4 * i)) for i in range(8)]

    def prism8(prof, cells, cap=None):
        rings = [[(x, y, z) for x, z in face(r)] for r, y in prof]
        pc.loft(rings, cells, cap1=cap, repeat=8, flat=True)
    if pc.lod >= 2:
        prism8([(.42, .42), (.34, .6), (.34, 1.15), (.48, 1.36)], 'hewn_b', 'au_b')
    else:
        prism8([(.44, .40), (.44, .53), (.42, .555), (.345, .60)], ['hewn_c', 'hi', 'hewn_b'])
        prism8([(.335, .60), (.32, 1.13)], ['panel_0'])
        with_runes = ['panel_0', 'panel_2', 'panel_4', 'panel_7']
        for i in range(8):  # на каждой грани своя плита
            a = 45 * i
            t = math.tan(PI / 8)
            with pc.at(0, 0, 0, a):
                w0, w1 = .335 * t, .32 * t
                c = with_runes[i % 4]
                pc.add([(-w0 * .96, .605, .3385), (w0 * .96, .605, .3385), (w1 * .96, 1.125, .3235), (-w1 * .96, 1.125, .3235)], [(0, 1, 2, 3)], [[ratlas.uv(c, u, v) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))]], flat=True)
        prism8([(.33, 1.12), (.385, 1.17), (.40, 1.20), (.50, 1.29), (.52, 1.31), (.52, 1.40), (.50, 1.425), (.40, 1.425), (.36, 1.36)],
               ['hewn_b', 'hi', 'hewn_b', 'hi', 'hewn_a', 'hi', 'hewn_a', 'hewn_c'])
        with pc.using('glow'):
            pc.lathe([(.0, 1.375), (.375, 1.372)][::-1], 'au_c', 12)
    # расколотое кольцо за алтарём
    cy, R, w, d, zz = 1.88, 1.24, .31, .30, -.62
    if pc.lod >= 2:
        with pc.at(0, cy, zz):
            pc.hoop(R, w, d * 1.3, 'hewn_b', 30, 92, 408, shape='gem')
    else:
        pc.box(-.42, .42, .36, .74, zz - .24, zz + .22, {'*': 'old_a', 'b+': 'hewn_a'}, .035, .3)
        n, a0, a1 = 13, 92, 408  # разлом — справа вверху
        for i in range(n):
            g = .9
            b0, b1 = lerp(a0, a1, i / n) + g, lerp(a0, a1, (i + 1) / n) - g
            with pc.at(rng.uniform(-.012, .012), cy + rng.uniform(-.01, .01), zz + rng.uniform(-.02, .02)):
                c = rng.choice(HEWN)
                pc.hoop(R, w * rng.uniform(.96, 1.05), d, c, 3 if pc.lod == 0 else 2, b0, b1, shape='slab')
                if i % 2 == 0:
                    with pc.at(0, 0, 0, 0, 0, (b0 + b1) / 2 - 90):
                        pc.rune(i // 2, -.075, R - .10, .15, .20, 'carve', .028, d / 2 + .004)
        for a, rr, s, rl in ((74, 1.33, .19, 18), (60, 1.47, .15, -25), (69, 1.62, .09, 40)):  # осколки держит магия
            with pc.at(rr * math.cos(math.radians(a)), cy + rr * math.sin(math.radians(a)), zz + .02, rl, rl * .6, a - 90 + rl):
                pc.box(-s, s, -s * .72, s * .72, -s * .7, s * .7, {'*': 'hewn_b', 'a+': 'crack_a', 'c+': 'hewn_a'}, .03, .5, jit=s * .16)
    gold_sign(pc, 2.06)
    # зелень и обломки
    if pc.lod < 2:
        for a, r, s in ((236, .86, .15), (247, .70, .09), (205, 1.13, .13), (322, 1.15, .14), (62, 1.12, .12)):
            y = .425 if r < .95 else .195
            moss_pad(pc, r * math.sin(math.radians(a)), y, r * math.cos(math.radians(a)), s, .045)
        path = []
        for i in range(12):  # плющ по левой стороне кольца
            t = math.radians(212 - i * 9.5)
            q = R + .06 * math.sin(i * 1.3)
            path.append((q * math.cos(t), cy + q * math.sin(t), zz + d / 2))
        pc.ivy(path, (0, 0, 1), .125, .085, spread=.13)
        path = [((R + w / 2) * math.cos(math.radians(205 - i * 12)), cy + (R + w / 2) * math.sin(math.radians(205 - i * 12)), zz + .02 * math.sin(i)) for i in range(7)]
        pc.ivy(path, lambda p: unit((p[0], p[1] - cy, 0)), .12, .10, spread=.10)
        rubble_bit(pc, 1.42, .58, .20, -.03)
        rubble_bit(pc, -1.34, .62, .24, -.04)
        for i in range(12):
            a = math.radians(i * 30 + rng.uniform(-12, 12))
            pc.tuft(1.36 * math.sin(a), -.06, 1.36 * math.cos(a), rng.uniform(.2, .34))



# ------------------------------------------------------------------ колонна
def base(pc, r, w, h, cells=OLD, x=0.0, deep=.9):
    """Плита и валик под стволом. Верх — на высоте h."""
    p = h * .52
    pc.box(x - w / 2, x + w / 2, -deep, p, -w / 2, w / 2, {'*': pc.rng.choice(cells), 'b+': 'hewn_a'}, .035, .35, drop=('b-',))
    if pc.lod >= 2:
        return
    k = h - p
    pc.lathe([(r * 1.26, p), (r * 1.36, p + k * .22), (r * 1.36, p + k * .45), (r * 1.24, p + k * .62), (r * 1.10, p + k * .74), (r * 1.10, p + k)],
             ['hewn_b', 'hi', 'hewn_b', 'hewn_c', 'hewn_b'], 16, cx=x)


def capital(pc, r, w, y0, y1, x=0.0, chipped=.3):
    """Капитель: раструб, четыре кольца с ромбом по сторонам и плита."""
    h = y1 - y0
    if pc.lod >= 2:
        pc.box(x - w * .46, x + w * .46, y0, y1, -w * .46, w * .46, 'hewn_b')
        return
    pc.lathe([(r * 1.02, y0), (r * 1.14, y0 + h * .10), (r * 1.02, y0 + h * .18), (r * 1.10, y0 + h * .34), (w * .47, y0 + h * .60)],
             ['hi', 'hewn_c', 'hewn_b', 'hewn_a'], 16, cx=x)
    pc.box(x - w / 2, x + w / 2, y0 + h * .58, y1, -w / 2, w / 2, {'*': 'hewn_a', 'c+': 'hewn_b', 'a+': 'crack_a'}, .035, chipped)
    if pc.lod == 0:
        for i in range(4):
            with pc.at(x, y0 + h * .79, 0, 90 * i):
                with pc.at(0, 0, w / 2):
                    pc.hoop(h * .13, h * .05, .03, 'hewn_c', 12)
                    pc.gem(h * .11, h * .16, .05, ('hewn_a', 'hewn_b', 'hewn_c', 'hewn_b'))


def shaft(pc, r0, r1, y0, y1, n, cells, x=0.0, jag=0.0, shift=.012, flutes=12):
    """Ствол из n барабанов, чуть сдвинутых временем. jag — верхний барабан сломан."""
    rng = pc.rng
    if pc.lod >= 2:
        pc.drum(r0, r1, y0, y1, rng.choice(cells), x=x, cap='hewn_a', jag=jag * .6)
        return
    ys = [y0]
    for i in range(n - 1):
        ys.append(y0 + (y1 - y0) * (i + 1 + rng.uniform(-.12, .12)) / n)
    ys.append(y1)
    for i in range(n):
        q0, q1 = [lerp(r0, r1, ((y - y0) / (y1 - y0)) ** 1.25) for y in (ys[i], ys[i + 1])]
        pc.drum(q0, q1, ys[i] + (.006 if i else 0), ys[i + 1], rng.choice(cells), flutes, x=x + rng.uniform(-shift, shift), z=rng.uniform(-shift, shift),
                spin=rng.uniform(-.04, .04), jag=jag if i == n - 1 else 0, cap='hewn_a' if (i == n - 1 and not jag) else None)


def helix(r, y0, y1, a0, turns, n, x=0.0):
    """Путь плюща вокруг ствола."""
    return [(x + r * math.sin(a0 + turns * 2 * PI * i / n), lerp(y0, y1, i / n), r * math.cos(a0 + turns * 2 * PI * i / n)) for i in range(n + 1)]


def foot_green(pc, r, n, h=.3):
    for i in range(n):
        a = 2 * PI * (i + pc.rng.random()) / n
        pc.tuft(r * math.sin(a), -.05, r * math.cos(a), pc.rng.uniform(.6, 1.0) * h)


def column_a(pc):
    """Целая колонна."""
    base(pc, .40, 1.02, .42)
    shaft(pc, .40, .345, .42, 3.30, 4, HEWN)
    capital(pc, .345, 1.10, 3.28, 3.90)
    foot_green(pc, .62, 4)


def column_b(pc):
    """Целая, но сбитая: плющ, мох, треснувшие барабаны."""
    base(pc, .40, 1.02, .42)
    shaft(pc, .40, .345, .42, 3.30, 5, ('old_a', 'old_b', 'hewn_b', 'crack_a', 'crack_b'), shift=.03)
    capital(pc, .345, 1.08, 3.28, 3.90, chipped=.75)
    out = lambda p: unit((p[0], 0, p[2]))
    pc.ivy(helix(.385, .25, 3.05, 2.2, .85, 16), out, .14, .085, spread=.14)
    pc.ivy(helix(.395, .30, 1.6, .2, -.3, 7), out, .13, .09, spread=.12)
    moss_pad(pc, .18, 3.90, .14, .30)
    moss_pad(pc, -.34, .23, .36, .16)
    foot_green(pc, .64, 5)


def column_c(pc):
    """Сломана в верхней трети."""
    base(pc, .40, 1.02, .42)
    shaft(pc, .40, .36, .42, 2.72, 4, OLD, jag=.26, shift=.02)
    moss_pad(pc, -.05, 2.62, .10, .19, .06)
    pc.ivy(helix(.40, .3, 1.9, 4.2, .4, 9), lambda p: unit((p[0], 0, p[2])), .13, .10)
    rubble_bit(pc, .62, .34, .20, -.04)
    foot_green(pc, .64, 5)


def column_d(pc):
    """Обломок в рост человека, рядом — упавший кусок барабана."""
    base(pc, .40, 1.02, .42)
    shaft(pc, .40, .375, .42, 1.86, 3, OLD, jag=.30, shift=.025)
    moss_pad(pc, .06, 1.80, -.04, .22, .07)
    if pc.lod < 2:
        with pc.at(.60, .25, .36, 28, 0, 82):
            pc.drum(.27, .25, -.24, .22, 'hewn_b', 8, jag=.08, cap='hewn_c')
    rubble_bit(pc, -.56, .46, .17, -.03)
    foot_green(pc, .66, 6)


# ------------------------------------------------------------------ ворота руин
def gate(pc):
    """Две колонны, балка с рунным поясом, над ней — каменный диск с кольцом и ромбом. Проём 3,4 м свободен до 5 м."""
    rng = pc.rng
    X = 2.4
    out = lambda x: (lambda p: unit((p[0] - x, 0, p[2])))
    for s in (-1, 1):
        x = s * X
        pc.box(x - .70, x + .70, -1.0, .30, -.70, .70, {'*': 'old_b', 'b+': 'hewn_b'}, .045, .4, drop=('b-',))
        with pc.at(0, .28, 0):
            base(pc, .49, 1.22, .50, x=x, deep=.02)
        shaft(pc, .50, .425, .78, 4.38, 5, HEWN if s > 0 else OLD, x=x, shift=.02, flutes=14)
        capital(pc, .425, 1.34, 4.36, 5.0, x=x)
        if pc.lod < 2:
            foot = [(x + .82 * math.sin(a), .82 * math.cos(a)) for a in [rng.uniform(0, 6.28) for _ in range(6)]]
            for fx, fz in foot:
                pc.tuft(fx, -.05, fz, rng.uniform(.2, .36))
    # балка: три камня, средний треснул и просел на ладонь; у правого отколот верх
    y0, y1 = 5.0, 5.86
    joints = [-3.12, -1.02, 1.10, 3.12]
    for i in range(3):
        a, b = joints[i] + .012, joints[i + 1] - .012
        dy = -.035 if i == 1 else 0
        if i == 2 and pc.lod < 2:  # отколотый угол
            P = [(x, y, z) for z in (-.62, .62) for x, y in ((a, y0), (b, y0), (a, y1), (b - .34, y1 - .20))]
            P = [P[k * 4 + j * 2 + q] for k in (0, 1) for j in (0, 1) for q in (0, 1)]
            pc.hexa(P, {'*': 'hewn_b', 'b+': 'old_a', 'a+': 'crack_b'}, .05, .3)
        else:
            pc.box(a, b, y0 + dy, y1 + dy, -.62, .62, {'*': 'hewn_b', 'b+': 'old_a', 'b-': 'hewn_d'}, .05, .3)
        if pc.lod < 2:
            n = 2
            r = b - (.42 if i == 2 else .06)
            for side in (0, 180):
                for k in range(n):
                    u0, u1 = lerp(a + .06, r, k / n), lerp(a + .06, r, (k + 1) / n)
                    if side:
                        u0, u1 = -u1, -u0
                    with pc.at(0, dy, 0, side):
                        c = ('frieze_a', 'frieze_b')[(k + i) % 2]
                        pc.add([(u0, y0 + .15, .632), (u1, y0 + .15, .632), (u1, y1 - .17, .632), (u0, y1 - .17, .632)], [(0, 1, 2, 3)],
                               [[ratlas.uv(c, u, v) for u, v in ((0, .02), (1, .02), (1, .98), (0, .98))]], flat=True)
    # карниз: плиты, одной нет
    for a, b, dy in ((-3.28, -2.05, 0), (-2.03, -.78, .01), (-.76, .78, -.02), (.80, 1.95, 0)):
        pc.box(a, b, y1 + dy - .02, y1 + .20 + dy, -.76, .76, {'*': rng.choice(('hewn_a', 'hewn_b')), 'b+': 'old_a'}, .045, .45, jit=.012)
    # диск
    cy = y1 + .20 + .60
    with pc.at(0, cy, 0, 0, 0, -7):
        if pc.lod >= 2:
            pc.hoop(.36, .55, .5, 'hewn_b', 24)
        else:
            pts = []
            n = 28
            for i in range(n):
                a = 2 * PI * i / n
                r = .66 if not 3 <= i <= 6 else .66 - .16 * math.sin((i - 2) / 5 * PI) - .05 * (i % 2)  # скол вверху справа
                pts.append((r * math.cos(a), r * math.sin(a)))
            box = (-.72, .72, -.72, .72)
            pc.plate(pts, 0, .20, 'emblem', .035, side='hewn_c', uvbox=box)
            with pc.at(0, 0, 0, 180):
                pc.plate([(-u, v) for u, v in pts], 0, .20, 'emblem', .035, side='hewn_c', uvbox=box)
    if pc.lod < 2:
        for s in (-1, 1):
            pc.box(s * .52 - .2, s * .52 + .2, y1 + .16, y1 + .52, -.22, .22, {'*': 'hewn_c', 'b+': 'hewn_a'}, .04, .5, jit=.02)
        for x, z, r in ((-2.5, .3, .38), (-1.7, -.2, .30), (.4, .45, .24), (1.4, -.1, .34), (-2.0, .55, .22)):
            moss_pad(pc, x, y1 + .19, z, r, .06)
        moss_pad(pc, 2.55, y1 - .13, .1, .28)
        # плющ: по левой колонне вверх и свисает с балки
        pc.ivy(helix(.50, .3, 4.3, 1.0, 1.15, 22, -X), out(-X), .17, .10, spread=.18)
        pc.ivy(helix(.52, .3, 2.4, 3.6, -.45, 10, -X), out(-X), .16, .11, spread=.16)
        for x, ln, z in ((-2.9, 1.5, .70), (-2.62, 1.0, .72), (-1.55, .85, .70), (-1.32, .5, .69), (2.0, .7, .69), (-2.75, 1.1, -.72)):
            pc.ivy([(x + .05 * math.sin(i * 1.7), y1 + .14 - ln * i / 5, z) for i in range(6)], (0, 0, 1 if z > 0 else -1), .16, .08, spread=.09)
        rubble_bit(pc, 3.42, .55, .40, -.06)
        rubble_bit(pc, 3.15, 1.02, .24, -.04)
        rubble_bit(pc, -3.38, -.62, .28, -.05)
    return pc


# ------------------------------------------------------------------ кристалл
def cluster(pc, spikes, rocks):
    """Друза: spikes — (x, z, высота, радиус, наклон, куда), rocks — камни у корня (x, z, размер)."""
    with pc.using('glow'):
        for i, (x, z, h, r, tilt, to) in enumerate(spikes):
            if pc.lod >= 2 and i > 2:
                break
            with pc.at(x, 0, z, to, tilt):
                pc.crystal(h, r, 6 if i < 3 else 5, .30, BLUE if i % 2 == 0 else BLUE[2:] + BLUE[:2], low=-.18)
    for x, z, s in rocks:
        if pc.lod >= 2:
            break
        pc.rock(x, s * .18, z, s, s * .72, s * .85, pc.rng.choice(('stone_b', 'stone_c')), top='stone_a', cuts=9, detail=1, sink=-.25)
    if pc.lod >= 2:
        pc.rock(0, .05, 0, .5, .24, .45, 'stone_c', detail=2, cuts=5)


def crystal_a(pc):
    cluster(pc, [(0, 0, 2.2, .25, 3, 20), (.26, .12, 1.45, .18, 20, 70), (-.24, .10, 1.15, .16, 24, 292), (.06, -.26, 1.0, .15, 28, 170), (.02, .30, .72, .12, 34, 8), (-.30, -.16, .6, .10, 38, 235)],
            [(.34, .30, .24), (-.36, .24, .20), (-.16, -.36, .26), (.38, -.18, .19)])


def crystal_b(pc):
    cluster(pc, [(-.10, 0, 1.85, .22, 10, 280), (.20, .02, 2.05, .21, 12, 82), (.02, .24, 1.2, .17, 26, 5), (-.30, .10, .85, .13, 36, 288), (.30, -.18, .8, .12, 34, 125), (.0, -.28, .95, .14, 26, 182)],
            [(-.32, .30, .22), (.40, .20, .23), (.05, -.42, .22)])


def crystal_c(pc):
    cluster(pc, [(0, -.04, 1.7, .30, 4, 200), (.30, .14, 1.0, .19, 26, 62), (-.28, .14, 1.25, .18, 22, 300), (.0, .30, .62, .14, 38, 356), (.24, -.24, .75, .13, 32, 140), (-.26, -.22, .55, .11, 40, 228)],
            [(.36, .34, .20), (-.40, -.04, .22), (.10, -.40, .27), (-.18, .40, .16)])


# ------------------------------------------------------------------ печать
def seal(pc):
    """Печать: треснувший каменный круг, над ним стеной висят кристаллы в ромбе света; по краям — рунные камни.
    Круг стоит на косогоре: слева земля на 0,6 м выше точки, справа на метр ниже — поэтому кладка уходит на 2 м вниз."""
    rng = pc.rng
    top = .56
    for j, (y0, y1) in enumerate(((-2.1, -1.0), (-1.02, -.42), (-.44, .16))):
        round_step(pc, 1.60 - .03 * j, y0, y1, 11, OLD if j < 2 else HEWN, .8, width=.32, phase=j * 16)
    round_step(pc, 1.66, .14, top, 9, HEWN, 1.0, width=.52, phase=6)
    if pc.lod < 2:
        pc.lathe([(1.16, .3), (1.16, top - .02), (1.13, top - .004)], 'hewn_b', 24, cap1='emblem')
        with pc.using('glow'):
            for i in range(10):  # руны по кругу
                with pc.at(1.36 * math.sin(math.radians(36 * i)), top + .012, 1.36 * math.cos(math.radians(36 * i)), 36 * i, -90):
                    pc.rune(i + 1, -.10, -.13, .20, .26, 'cr_a', .036, .004, .5)
            for a, ln in ((25, 1.05), (100, .95), (163, 1.0), (222, 1.1), (300, .9)):  # трещины светятся
                x, z, t = 0.0, 0.0, math.radians(a)
                w = .05
                for _ in range(5):
                    t2 = t + rng.uniform(-.5, .5)
                    nx, nz = x + math.sin(t2) * ln / 5, z + math.cos(t2) * ln / 5
                    px, pz = math.cos(t2) * w / 2, -math.sin(t2) * w / 2
                    y = top + .008
                    k = .72
                    f = [(x - px, y, z - pz), (nx - px * k, y, nz - pz * k), (nx + px * k, y, nz + pz * k), (x + px, y, z + pz)]
                    pc.add(f, [(0, 1, 2, 3)], [[ratlas.uv('cr_a', .5, .8)] * 4], flat=True)
                    x, z, w = nx, nz, w * k
    # рунные камни по краям
    for s, h, tilt in ((-1, 2.15, 4), (1, 1.80, -5)):
        with pc.at(s * 1.42, top - .05, -.02, 0, 0, tilt):
            w, d = .27, .22
            P = []
            for k in (-1, 1):
                for y, q in ((0, 1.0), (h, .72)):
                    for i in (-1, 1):
                        P.append((i * w * q, y - (.26 if (y and i == s) else 0), k * d * q))
            pc.hexa(P, {'*': 'old_a', 'c+': 'hewn_a', 'c-': 'hewn_b', 'b+': 'hewn_a'}, .045, .5)
            if pc.lod < 2:
                for side in (0, 180):
                    with pc.at(0, 0, 0, side), pc.using('glow'):
                        for i in range(3):
                            y = .35 + i * .48
                            z = d * lerp(1, .72, (y + .15) / h) + .012
                            pc.rune(i * 2 + (s > 0), -.10, y, .20, .27, 'cr_b', .034, z, .6)
            moss_pad(pc, -.05 * s, h - .13, 0, .14, .05)
    # ромб света и кристаллы
    with pc.using('glow'):
        with pc.at(0, 1.92, 0):
            pc.hoop(1.10, .07, .06, 'cr_a', (4, 6, 12)[pc.lod], cells=BLUE)
            if pc.lod < 2:
                for a in range(4):
                    with pc.at(1.12 * math.cos(a * PI / 2), 1.12 * math.sin(a * PI / 2), 0):
                        pc.gem(.16, .26, .14, BLUE)
        for x, y, h, r, tilt, z in ((0, .98, 1.88, .27, 0, 0), (-.50, 1.18, 1.22, .165, 7, .06), (.50, 1.30, 1.16, .165, -7, -.05), (-.90, 1.42, .74, .11, 12, -.05), (.92, 1.28, .80, .11, -12, .06),
                                    (-.27, .80, .46, .07, 16, .20), (.30, .84, .42, .07, -18, .18), (.24, 2.62, .40, .06, -14, .1), (-.30, 2.50, .40, .06, 14, -.1)):
            if pc.lod >= 1 and h < .5:
                continue
            with pc.at(x, y, z, 0, 0, tilt):
                pc.crystal(h, r, 6, .34, BLUE, both=True)
    for a, r, s in ((250, 1.3, .22), (283, 1.42, .13), (75, 1.35, .15)):
        moss_pad(pc, r * math.sin(math.radians(a)), top, r * math.cos(math.radians(a)), s)


KINDS = {'shrine': [shrine], 'gate': [gate], 'column': [column_a, column_b, column_c, column_d], 'crystal': [crystal_a, crystal_b, crystal_c], 'seal': [seal]}
