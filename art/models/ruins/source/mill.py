"""Ветряная мельница: каменный низ, штукатурка с деревянным каркасом, галерея, шапка из черепицы и четыре крыла.

Крылья — отдельный узел модели (windmill_…_sails) вокруг оси HUB: сейчас стоят, но их можно вращать, не меняя модель.
Дверь — сзади, к деревне: крылья со стороны двери не мешают.
"""
import math

import ratlas
from sculpt import PI, add, lerp

HUB = (0.0, 7.85, 3.35)
N = 8  # граней у башни
A0 = PI / N


def ringat(r, y, n=N, a0=A0):
    """Кольцо башни: r — до середины грани."""
    k = r / math.cos(PI / n)
    return [(k * math.sin(a0 + 2 * PI * i / n), y, k * math.cos(a0 + 2 * PI * i / n)) for i in range(n)]


def radius(y):
    """Полуширина башни на высоте y: книзу шире, с лёгким прогибом."""
    t = y / 8.1
    return 2.45 - .75 * t + .18 * (t - .5) ** 2


def beam(pc, a, b, w, d, sw, out=None, bevel=.02, edge='plank_a'):
    """Брус от a до b сечением w × d; out — куда смотрит лицо."""
    t = [b[i] - a[i] for i in range(3)]
    L = math.sqrt(sum(q * q for q in t)) or 1
    t = [q / L for q in t]
    o = out or (0, 0, 1)
    k = sum(o[i] * t[i] for i in range(3))
    o = [o[i] - k * t[i] for i in range(3)]
    l = math.sqrt(sum(q * q for q in o)) or 1
    o = [q / l for q in o]
    s = (t[1] * o[2] - t[2] * o[1], t[2] * o[0] - t[0] * o[2], t[0] * o[1] - t[1] * o[0])
    P = []
    for kk in (-1, 1):
        for q in (a, b):
            for i in (-1, 1):
                P.append(tuple(q[c] + s[c] * i * w / 2 + o[c] * kk * d / 2 for c in range(3)))
    pc.hexa(P, sw, bevel, edge=edge)


def shingles(pc, prof, n, sws, over=.13):
    """Черепица рядами по профилю [(радиус, высота)] снизу вверх: чешуйки через одну со сдвигом."""
    rng = pc.rng
    m = len(prof) - 1
    for j in range(m):
        (r0, y0), (r1, y1) = prof[j], prof[j + 1]
        for i in range(n):
            a0, a1 = [(i + (j % 2) * .5 + q) * 2 * PI / n for q in (.03, .97)]
            am = (a0 + a1) / 2
            h = rng.uniform(-.02, .03)
            out = .05
            f = lambda r, y, a: (r * math.sin(a), y, r * math.cos(a))
            dy = over * (y1 - y0)
            V = [f(r0 + out + h, y0 - dy, a0), f(r0 + out + h + .03, y0 - dy * 1.7, am), f(r0 + out + h, y0 - dy, a1), f(r1 + .012, y1, a1), f(r1 + .012, y1, a0),
                 f(r0 - .02, y0 - dy, a0), f(r0 - .02, y0 - dy * 1.7, am), f(r0 - .02, y0 - dy, a1)]
            c = rng.choice(sws)
            U = lambda *q: [ratlas.uv(c, u, v) for u, v in q]
            pc.add(V, [(0, 1, 2, 3, 4), (5, 6, 1, 0), (6, 7, 2, 1)], [U((0, .1), (.5, 0), (1, .1), (1, 1), (0, 1)), U((0, 0), (.5, 0), (.5, .1), (0, .1)), U((.5, 0), (1, 0), (1, .1), (.5, .1))], flat=True)


def window(pc, y, yaw, w=.62, h=.86, lit=False):
    r = radius(y)
    tilt = math.degrees(math.atan2(radius(y - .5) - radius(y + .5), 1.0))
    with pc.at(0, 0, 0, yaw), pc.at(0, y, r, 0, -tilt):
        g = 'lamp' if lit else 'glass'
        with pc.using('glow' if lit else 'stone'):
            pc.add([(-w / 2, 0, .03), (w / 2, 0, .03), (w / 2, h, .03), (-w / 2, h, .03)], [(0, 1, 2, 3)], [[ratlas.uv(g, u, v) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))]], flat=True)
        t = .10
        pc.box(-w / 2 - t, w / 2 + t, h, h + .13, -.02, .14, 'timber_b', .02, edge='plank_b')
        pc.box(-w / 2 - t * 1.4, w / 2 + t * 1.4, -.12, 0, -.02, .19, 'timber_b', .02, edge='plank_b')
        for s in (-1, 1):
            pc.box(*sorted((s * w / 2, s * (w / 2 + t))), 0, h, -.02, .11, 'timber_b', .015, edge='plank_b')
        if pc.lod == 0:
            pc.box(-.025, .025, 0, h, .02, .07, 'timber_a', .008, edge='plank_b')
            pc.box(-w / 2, w / 2, h * .5 - .025, h * .5 + .025, .02, .065, 'timber_a', .008, edge='plank_b')


def tower(pc):
    rng = pc.rng
    # каменный низ
    if pc.lod >= 2:
        pc.loft([ringat(radius(0) + .12, -.9), ringat(radius(2.7) + .06, 2.7)], 'hewn_c', repeat=N)
    else:
        pc.loft([ringat(radius(0) + .02, -1.0), ringat(radius(2.8) - .04, 2.8)], 'hewn_d', repeat=N)
        ys = [-.9, .42, .92, 1.38, 1.82, 2.26, 2.72]
        for j, (a, b) in enumerate(zip(ys, ys[1:])):
            for i in range(N):
                yaw = 45 * i
                r0, r1 = radius(max(a, 0)), radius(b)
                w0, w1 = r0 * math.tan(PI / N), r1 * math.tan(PI / N)
                cut = sorted([rng.uniform(-.55, -.2), rng.uniform(.2, .55)]) if (i + j) % 2 else [rng.uniform(-.15, .15)]
                e = [-1.0, *cut, 1.0]
                door = i == 4 and b > 0 and j < 5
                with pc.at(0, 0, 0, yaw):
                    for q0, q1 in zip(e, e[1:]):
                        if door:  # проём двери
                            if q0 >= -.52 and q1 <= .52:
                                continue
                            q0, q1 = (q0, min(q1, -.52)) if q0 < -.52 else (max(q0, .52), q1)
                        if not door and rng.random() < .12 and j:
                            continue
                        if (q1 - q0) * w0 < .12:
                            continue
                        g = .014
                        d = rng.uniform(.05, .10) + (.10 if j == 0 else 0)
                        P = [(q * w + s * g, y, r + k) for k0 in (0, 1) for y, w, r in ((a + g, w0 + (.04 if j == 0 else 0), r0), (b - g, w1, r1)) for q, s in ((q0, 1), (q1, -1)) for k in ((-.02, d)[k0],)]
                        c = rng.choice(('hewn_c', 'hewn_b', 'stone_a', 'stone_b', 'hewn_d', 'old_a'))
                        pc.hexa(P, {'*': c, 'b+': 'hewn_b'}, .035, .2, drop=('c-',) if j else ('c-', 'b-'))
    # штукатурка и каркас
    top = 8.05
    pc.loft([ringat(radius(y), y) for y in ((2.7, 5.4, top) if pc.lod < 2 else (2.7, top))], 'plaster_a', repeat=N)
    if pc.lod < 2:
        for i in range(N):
            a = A0 + 2 * PI * i / N
            o = (math.sin(a), 0, math.cos(a))
            k = 1 / math.cos(PI / N)
            p = [add((0, y, 0), o, radius(y) * k - .02) for y in (2.75, 5.4, top)]
            for q0, q1 in zip(p, p[1:]):
                beam(pc, q0, q1, .24, .20, 'timber_b', o, .025, 'plank_b')
        for y in (2.86, 5.35, 7.92):
            R = ringat(radius(y) + .03, y)
            for i in range(N):
                a = 2 * PI * i / N + 2 * A0
                a = 2 * PI * (i + 1) / N
                beam(pc, R[i], R[(i + 1) % N], .20, .17, 'timber_a' if y > 3 else 'timber_b', (math.sin(a), 0, math.cos(a)), .02, 'plank_b')
        for i, (s, lo) in {1: (1, 0), 2: (-1, 1), 3: (1, 1), 5: (-1, 1), 6: (1, 1), 7: (-1, 0)}.items():  # раскосы
            y0, y1 = (3.0, 5.2) if lo == 0 or i % 2 else (5.5, 7.8)
            with pc.at(0, 0, 0, 45 * i):
                w0, w1 = radius(y0) * math.tan(PI / N) - .12, radius(y1) * math.tan(PI / N) - .12
                beam(pc, (-s * w0, y0, radius(y0) + .02), (s * w1, y1, radius(y1) + .02), .15, .10, 'timber_b', (0, 0, 1), .015, 'plank_b')
        window(pc, 3.75, 0)
        window(pc, 6.05, 180, lit=True)
        window(pc, 6.0, 90)
        window(pc, 3.7, 225, lit=True)
        window(pc, 6.0, 315)


def gallery(pc):
    """Деревянная галерея вокруг башни: настил, подкосы, перила. Спереди не доходит до крыльев."""
    y, r0, r1 = 2.98, radius(2.98), 2.98
    if pc.lod >= 2:
        pc.loft([ringat(r1 - .05, y - .12), ringat(r1, y + .06)], 'plank_c', cap0='timber_a', cap1='plank_b')
        return
    rng = pc.rng
    A, B = ringat(r0 - .05, 0), ringat(r1, 0)
    for i in range(N):
        j = (i + 1) % N
        m = 6 if pc.lod == 0 else 2
        for q in range(m):  # доски настила
            t0, t1 = (q + .03) / m, (q + .97) / m
            P = []
            for k in (0, 1):
                for yy in (y - .03, y + .035 + rng.uniform(-.008, .008)):
                    for t in (t0, t1):
                        P.append((lerp((A, B)[k][i][0], (A, B)[k][j][0], t), yy, lerp((A, B)[k][i][2], (A, B)[k][j][2], t)))
            pc.hexa(P, rng.choice(('plank_a', 'plank_b', 'plank_c')), .012, .15, edge='plank_a')
        a = A0 + 2 * PI * i / N
        o = (math.sin(a), 0, math.cos(a))
        k = 1 / math.cos(PI / N)
        beam(pc, add((0, y - .12, 0), o, r0 * k - .1), add((0, y - .12, 0), o, r1 * k - .02), .15, .16, 'timber_a', (0, 1, 0), .02, 'plank_b')
        beam(pc, add((0, y - .95, 0), o, radius(2) * k + .02), add((0, y - .16, 0), o, r1 * k - .22), .12, .12, 'timber_a', o, .015, 'plank_b')
        beam(pc, add((0, y, 0), o, r1 * k - .10), add((0, y + .98, 0), o, r1 * k - .10), .11, .11, 'timber_b', o, .015, 'plank_b')
        c = 2 * PI * (i + 1) / N
        n = (math.sin(c), 0, math.cos(c))
        for h, w in ((.92, .10), (.50, .07)):
            p, q = [add((0, y + h, 0), (math.sin(t), 0, math.cos(t)), r1 * k - .10) for t in (a, a + 2 * PI / N)]
            beam(pc, p, q, w, .08, 'plank_b', n, .012, 'plank_a')


def cap(pc):
    """Шапка-колокол из черепицы, венец и коробка вала."""
    prof = [(2.52, 7.86), (2.24, 8.16), (2.0, 8.50), (1.80, 8.88), (1.62, 9.28), (1.42, 9.70), (1.18, 10.12), (.90, 10.52), (.58, 10.90), (.22, 11.22)]
    if pc.lod >= 2:
        pc.lathe([prof[0], prof[4], prof[-1]], 'shingle_a', 8, cap0='timber_a', cap1='shingle_a')
    else:
        pc.lathe([(2.46, 7.93), (1.95, 8.02)][::1], 'timber_a', 16, cap0='timber_a')
        pc.lathe([(r - .03, y) for r, y in prof], 'timber_a', 16)
        P = prof if pc.lod == 0 else prof[::3]
        shingles(pc, P, 20 if pc.lod == 0 else 12, ('shingle_a', 'shingle_a', 'shingle_b', 'door'))
    pc.lathe([(.26, 11.16), (.30, 11.26), (.12, 11.40), (.07, 11.62), (.12, 11.72), (.0, 12.0)], ['timber_b', 'copper_dark', 'copper', 'copper', 'copper'], 8)
    # коробка вала спереди
    y0, y1 = HUB[1] - .46, HUB[1] + .42
    pc.box(-.52, .52, y0, y1, 1.2, 2.72, {'*': 'plank_c', 'c+': 'plank_b'}, .03, edge='plank_a')
    for s in (-1, 1):
        P = [(s * .02, y1 + .50, 1.0), (s * .74, y1 - .06, 1.0), (s * .02, y1 + .58, 1.0), (s * .78, y1 + .02, 1.0)]
        P += [(p[0], p[1], 2.95) for p in P]
        if s < 0:
            P = [P[1], P[0], P[3], P[2], P[5], P[4], P[7], P[6]]
        pc.hexa(P, 'shingle_b', .02, .1, edge='shingle_a')
    pc.add([(-.52, y1, 2.70), (.52, y1, 2.70), (0, y1 + .48, 2.70)], [(0, 1, 2)], [[ratlas.uv('plank_b', u, v) for u, v in ((0, 0), (1, 0), (.5, 1))]], flat=True)
    # хвост: за него шапку поворачивают к ветру
    if pc.lod < 2:
        beam(pc, (0, 8.6, -1.7), (0, 4.3, -4.3), .17, .17, 'timber_b', (0, 1, 0), .02, 'plank_b')
        for s in (-1, 1):
            beam(pc, (s * 1.5, 8.05, -1.5), (s * .06, 5.0, -3.85), .10, .10, 'timber_a', (0, 1, 0), .015, 'plank_b')


def sails(pc):
    """Четыре крыла: мах, решётка и холст."""
    au = 'timber_b'
    pc.part = 'sails'
    with pc.at(*HUB, 0, 0, 14):
        if pc.lod < 2:
            with pc.at(0, 0, 0, 0, 90):
                pc.lathe([(.17, -1.0), (.17, -.22), (.34, -.20), (.36, .16), (.24, .26), (.10, .34)], ['timber_a', 'iron', 'iron_light', 'iron', 'iron_light'], 10, cap1='iron_light')
        for i in range(4):
            with pc.at(0, 0, .02 if i % 2 else -.10, 0, 0, 90 * i):
                L = 5.45
                P = [(x * w, y, z * w * .8) for z in (-1, 1) for y, w in ((.1, .13), (L, .06)) for x in (-1, 1)]
                pc.hexa(P, au, .02, edge='plank_b')
                c0, c1, w = 1.05, 5.3, 1.28  # холст от c0 до c1, ширина w, в сторону +x
                if pc.lod >= 2:
                    pc.box(0, w, c0, c1, .02, .10, 'sail_a', 0)
                    continue
                n = 9 if pc.lod == 0 else 4
                for k in range(n):
                    y = lerp(c0, c1, k / (n - 1))
                    beam(pc, (-.10, y, .03), (w + .05, y, .10), .06, .05, 'plank_c', (0, 0, 1), .008, 'plank_a')
                for x in (w * .5, w):
                    beam(pc, (x, c0 - .08, .03 + .07 * x / w), (x, c1 + .06, .03 + .07 * x / w), .055, .05, 'plank_c', (0, 0, 1), .008, 'plank_a')
                # холст: чуть надут ветром, у одного крыла свёрнут на треть
                top = c1 if i != 2 else lerp(c0, c1, .66)
                nx, ny = (4, 8) if pc.lod == 0 else (2, 3)
                V, F, U = [], [], []
                for b in range(ny + 1):
                    for a in range(nx + 1):
                        u, v = a / nx, b / ny
                        V.append((lerp(.06, w - .03, u), lerp(c0 + .03, top, v), .14 + .06 * u + .13 * math.sin(u * PI) * (.55 + .45 * abs(math.sin(v * PI * 2)))))
                c = 'sail_b' if i == 1 else 'sail_a'
                for b in range(ny):
                    for a in range(nx):
                        q = b * (nx + 1) + a
                        F.append((q, q + 1, q + nx + 2, q + nx + 1))
                        vv = lambda t: abs((t * 2) % 2 - 1)
                        U.append([ratlas.uv(c, x / nx, 1 - vv(y / ny)) for x, y in ((a, b), (a + 1, b), (a + 1, b + 1), (a, b + 1))])
                pc.add(V, F, U)
                pc.add([(p[0], p[1], p[2] - .012) for p in V], [f[::-1] for f in F], [u[::-1] for u in U])
                if i == 2:
                    pc.tube([(.05, top + .05, .2), (w * .5, top + .08, .24), (w, top + .05, .22)], .085, 'sail_a', 6, cap='sail_a')
    pc.part = ''


def yard(pc):
    """Дверь с крыльцом, жёрнов у стены, мешки с мукой, трава."""
    rng = pc.rng
    r = radius(1)
    with pc.at(0, 0, 0, 180):
        w, h = .56, 2.12
        pc.box(-w, w, .02, h, r - .18, r - .02, 'door', .02, edge='plank_b')
        if pc.lod < 2:
            for k in range(1, 5):
                x = lerp(-w, w, k / 5)
                pc.box(x - .012, x + .012, .05, h, r - .03, r + .0, 'timber_a', 0)
            for y in (.5, 1.65):
                pc.box(-w, w * .7, y - .05, y + .05, r - .03, r + .03, 'iron', .01, edge='iron_light')
            with pc.at(w * .6, 1.05, r + .03):
                pc.hoop(.07, .025, .025, 'copper', 10)
        for s in (-1, 1):
            pc.box(*sorted((s * w, s * (w + .20))), -.1, h + .02, r - .16, r + .20, 'timber_b', .025, edge='plank_b')
        pc.box(-w - .32, w + .32, h, h + .24, r - .16, r + .24, 'timber_a', .03, edge='plank_b')
        for s in (-1, 1):  # козырёк
            P = [(s * .0, h + .86, r - .25), (s * 1.02, h + .30, r - .25), (s * .0, h + .95, r - .25), (s * 1.06, h + .39, r - .25)]
            P += [(p[0], p[1] - .10, r + .80) for p in P]
            if s < 0:
                P = [P[1], P[0], P[3], P[2], P[5], P[4], P[7], P[6]]
            pc.hexa(P, 'shingle_b', .02, .2, edge='shingle_a')
            if pc.lod < 2:
                beam(pc, (s * .80, h - .45, r + .12), (s * .80, h + .28, r + .66), .09, .09, 'timber_a', (0, 0, 1), .012, 'plank_b')
        pc.box(-.95, .95, -.5, .10, r - .1, r + .62, {'*': 'stone_b', 'b+': 'stone_a'}, .04, .4, drop=('b-', 'c-'))
        pc.box(-1.15, 1.15, -.5, -.02, r + .5, r + 1.0, {'*': 'stone_c', 'b+': 'stone_b'}, .04, .4, drop=('b-', 'c-'))
        if pc.lod < 2:
            with pc.at(1.55, .52, r + .12, 24, -14):  # жёрнов
                pc.hoop(.36, .40, .20, 'stone_a', 18, shape='slab')
                pc.hoop(.12, .10, .17, 'stone_c', 10, shape='slab')
            for x, z, s, l in ((-1.42, .30, .34, 0), (-1.86, .02, .32, 0), (-1.60, .10, .30, .50)):
                pc.rock(x, .26 + l, r + z - .25, s * .82, s, s * .74, 'sail_a', cuts=4, round_=.16, detail=2)
                pc.lathe([(.05, .50 + l), (.10, .60 + l), (.02, .62 + l)], 'sail_b', 6, cx=x, cz=r + z - .25)
    if pc.lod < 2:
        for i in range(18):
            a = 2 * PI * (i + rng.random() * .8) / 18
            if abs(a - PI) < .45:
                continue
            q = rng.uniform(2.75, 3.1)
            pc.tuft(q * math.sin(a), -.05, q * math.cos(a), rng.uniform(.25, .45))


def windmill(pc):
    tower(pc)
    gallery(pc)
    cap(pc)
    sails(pc)
    yard(pc)


KINDS = {'windmill': [windmill]}
