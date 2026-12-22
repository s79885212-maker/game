"""Детали домов Рунгарда: стены (кладка, фахверк, штукатурка, доски, мазанка) любой ширины, проёмы с арками,
окна, двери, эркеры, слуховые окна, навесы, вывески и мелочь лавок.

Все стены строятся в своих осях: наружная грань z = 0, тело уходит в −z, x — вдоль стены, y = 0 — низ этажа.
Проём — словарь из win() / door() / gate(). Узоры и размеры продолжают набор зданий (walls.py, details.py).
"""
import math

import details
import walls
from town_geo import add, rot_y, uvr
from town_roofs import Cut, Prof, roof

T = 0.28            # толщина стен
FZ = -0.13          # плоскость окна и двери


# ------------------------------------------------------------------ проёмы
def win(x, w=0.86, y=0.95, h=1.25, arch=False, **kw):
    return dict(x0=x - w / 2, x1=x + w / 2, y0=y, y1=y + h, kind='window', arch=arch, **kw)


def door(x, w=1.1, h=2.2, arch=False, **kw):
    return dict(x0=x - w / 2, x1=x + w / 2, y0=0.0, y1=h, kind='door', arch=arch, **kw)


def gate(x, w=2.2, h=2.6, arch=False, **kw):
    return dict(x0=x - w / 2, x1=x + w / 2, y0=0.0, y1=h, kind='gate', arch=arch, **kw)


def shop(x, w=2.4, y=0.85, h=1.5, **kw):
    """Окно-прилавок лавки."""
    return dict(x0=x - w / 2, x1=x + w / 2, y0=y, y1=y + h, kind='shop', arch=False, **kw)


def rise_of(o):
    """Высота арки: у узких проёмов — полукруг, у широких — пологая."""
    w = o['x1'] - o['x0']
    return min(w / 2, 0.62) if o['arch'] else 0.0


def arc_pts(o, n):
    """Точки свода слева направо."""
    w = (o['x1'] - o['x0']) / 2
    f = rise_of(o)
    R = (w * w + f * f) / (2 * f)
    cx, cy = (o['x0'] + o['x1']) / 2, o['y1'] - R
    a = math.asin(min(1.0, w / R))
    return [(cx + R * math.sin(-a + 2 * a * i / n), cy + R * math.cos(-a + 2 * a * i / n)) for i in range(n + 1)], (cx, cy, R, a)


def arch(h, o, zf, sw_fill, stones=('hewn_a', 'hewn_b', 'hewn_c'), proud=0.045, ring=0.2):
    """Свод над проёмом: заполнение углов, откос и клинчатые камни."""
    n = 4 if h.lod else 10
    pts, (cx, cy, R, a) = arc_pts(o, n)
    top = o['y1']
    for (p, q) in zip(pts, pts[1:]):
        h.poly([(p[0], p[1], zf), (q[0], q[1], zf), (q[0], top + 0.002, zf), (p[0], top + 0.002, zf)], sw_fill, n=(0, 0, 1))
        h.poly([(p[0], p[1], zf), (q[0], q[1], zf), (q[0], q[1], -T), (p[0], p[1], -T)], stones[1],
               n=(cx - (p[0] + q[0]) / 2, cy - (p[1] + q[1]) / 2, 0))
    m = 5 if o['x1'] - o['x0'] < 1.0 else 9
    for i in range(m):
        t0, t1 = -a + 2 * a * (i + 0.04) / m, -a + 2 * a * (i + 0.96) / m
        key = i == m // 2
        r0, r1 = R - (0.03 if key else 0.0), R + ring + (0.07 if key else 0)
        P = []
        for z in (-0.12, zf + proud + (0.02 if key else 0)):
            for r in (r0, r1):
                for t in (t0, t1):
                    P.append((cx + r * math.sin(t), cy + r * math.cos(t), z))
        h.hexa(P, stones[0] if key else h.rng.choice(stones), 0.02)


def glazing(h, o, sw='timber_b', z=FZ, lead=True, bars=None):
    """Рама, переплёт и стекло."""
    fw, d = 0.065, 0.045
    x0, x1, y0, y1 = o['x0'], o['x1'], o['y0'], o['y1']
    for (a, b, c, e, g) in ((x0, x0 + fw, y0, y1, 'b'), (x1 - fw, x1, y0, y1, 'b'), (x0, x1, y1 - fw, y1, 'a'),
                            (x0, x1, y0, y0 + fw, 'a')):
        h.box(a, b, c, e, z - d, z + d, sw, 0.012, grain=g)
    n = bars if bars is not None else max(1, round((x1 - x0) / 0.5) - 1)
    for i in range(n):
        x = x0 + (x1 - x0) * (i + 1) / (n + 1)
        h.slab(x - 0.025, x + 0.025, y0, y1, z - 0.03, z + 0.03, sw, 0.008, grain='b')
    if y1 - y0 > 0.9:
        y = y0 + (y1 - y0) * 0.64
        h.slab(x0, x1, y - 0.025, y + 0.025, z - 0.03, z + 0.03, sw, 0.008, grain='a')
    g = 'glass_lead' if lead else 'glass'
    for i in range(n + 1):
        a, b = x0 + (x1 - x0) * i / (n + 1), x0 + (x1 - x0) * (i + 1) / (n + 1)
        h.poly([(a, y0, z), (b, y0, z), (b, y1, z), (a, y1, z)], g, n=(0, 0, 1))


def leafs(h, o, sw=('door_a', 'door_a', 'plank_b'), z=-0.12):
    """Дверь или двустворчатые ворота, закрытые."""
    w = o['x1'] - o['x0']
    f = 0.05
    for (a, b) in ((o['x0'], o['x0'] + f), (o['x1'] - f, o['x1'])):
        h.box(a, b, 0.0, o['y1'], z - 0.08, z + 0.05, 'timber_a', 0.01, grain='b')
    if not o['arch']:
        h.box(o['x0'], o['x1'], o['y1'] - f, o['y1'], z - 0.08, z + 0.05, 'timber_a', 0.01, grain='a')
    H = o['y1'] - 0.03
    if o['kind'] == 'door':
        with h.at(o['x0'] + 0.05, 0.03, z):
            details.leaf(h, w - 0.1, H, sw)
    else:
        for s in (0, 1):
            with h.at(o['x0'] + 0.05 if not s else o['x1'] - 0.05, 0.03, z, 180 * s):
                details.leaf(h, w / 2 - 0.055, H, sw)
    h.box(o['x0'] - 0.05, o['x1'] + 0.05, -0.02, 0.04, -T, 0.06, 'hewn_b', 0.012)


def shutters(h, o, sw='door_b', open_=True):
    w = (o['x1'] - o['x0']) / 2 + 0.01
    y0, y1 = o['y0'] - 0.02, o['y1'] + 0.02
    z0, z1 = 0.035, 0.07
    for s in (-1, 1):
        e = o['x0'] if s < 0 else o['x1']
        a, b = (e - w - 0.03, e - 0.03) if s < 0 else (e + 0.03, e + w + 0.03)
        if not open_:
            m = (o['x0'] + o['x1']) / 2
            a, b = (e, m - 0.004) if s < 0 else (m + 0.004, e)
        n = 3
        for i in range(n):
            h.box(a + (b - a) * i / n + 0.003, a + (b - a) * (i + 1) / n - 0.003, y0, y1, z0, z1 - 0.012, sw, 0.007, grain='b')
        for y in (y0 + 0.2, y1 - 0.2):
            h.box(a + 0.02, b - 0.02, y - 0.05, y + 0.05, z1 - 0.012, z1 + 0.01, sw, 0.008, grain='a')
        cx, cy = (a + b) / 2, (y0 + y1) / 2
        h.poly([(cx, cy - 0.07, z1 - 0.009), (cx + 0.045, cy, z1 - 0.009), (cx, cy + 0.07, z1 - 0.009),
                (cx - 0.045, cy, z1 - 0.009)], 'soot', n=(0, 0, 1))


def flowers(h, o, seed_sw=('flower_red', 'flower_yel', 'flower_red')):
    """Ящик с цветами: пышные комья листвы и цветов."""
    x0, x1, y = o['x0'] - 0.04, o['x1'] + 0.04, o['y0']
    h.box(x0, x1, y - 0.17, y + 0.02, 0.08, 0.32, 'plank_b', 0.015, grain='a')
    for x in (x0 + 0.1, x1 - 0.1):
        h.rod((x, y - 0.36, 0.0), (x, y - 0.17, 0.24), 0.04, 0.04, 'iron', 0.006)
    n = max(3, round((x1 - x0) / 0.24))
    for i in range(n):
        x = x0 + (x1 - x0) * (i + 0.5) / n
        sw = seed_sw[(i * 2 + h.rng.randrange(2)) % len(seed_sw)]
        r = h.rng.uniform(0.13, 0.17)
        h.blob(x, y + 0.07, 0.21, r, r * 0.85, r * 0.95, 'leaf' if i % 2 else 'door_green', 7, 4, 0.14)
        col = {'flower_red': 'cloth_red', 'flower_yel': 'cloth_yel'}.get(sw, 'cloth_blue') if i % 3 else 'cloth_blue'
        for _ in range(5):  # сами цветы — крупные яркие головки
            a, b = h.rng.uniform(-1.2, 1.2), h.rng.uniform(0.1, 1.25)
            q = (x + r * math.sin(a) * math.cos(b), y + 0.07 + r * 0.9 * math.sin(b), 0.21 + r * math.cos(a) * math.cos(b))
            s = h.rng.uniform(0.042, 0.06)
            h.blob(*q, s, s, s, col, 5, 3)
        if i % 2:
            h.blob(x, y - 0.06, 0.34, 0.08, 0.14, 0.07, 'leaf', 6, 4, 0.1)


# ------------------------------------------------------------------ стены
def holes(ops):
    return [dict(x0=o['x0'], x1=o['x1'], y0=o['y0'], y1=o['y1'], kind=o['kind']) for o in ops]


def back_wall(h, x0, x1, H, ops, zf, sw, ceil=None):
    """Плоскость стены с проёмами и откосами. UV идёт по всей стене сразу — на штукатурке нет швов.
    Под щипцом режется на полосы, чтобы верх шёл по изгибу крыши; h.wallseg — шаг нарезки для круглой башни."""
    side = 'plank_in' if sw.startswith('plank') else 'plaster_in'
    cuts = {x0, x1} | {o[k] for o in ops for k in ('x0', 'x1')}
    seg = getattr(h, 'wallseg', None) or ((x1 - x0) / (6 if h.lod else 14) if ceil is not None else None)
    if seg:
        n = max(1, math.ceil((x1 - x0) / seg - 1e-6))
        cuts |= {x0 + (x1 - x0) * i / n for i in range(n + 1)}
    if ceil is not None:
        cuts.add((x0 + x1) / 2)
    cuts = sorted(c for c in cuts if x0 - 1e-6 <= c <= x1 + 1e-6)

    ycuts = [] if not getattr(h, 'wallseg', None) else sorted({0.5 * i for i in range(1, 9)} | {o[k] for o in ops for k in ('y0', 'y1')})

    def quad(a, b, ya, yb0, yb1):
        for c in ycuts:  # гнутая стена: общая сетка по высоте, чтобы соседние полосы не расходились щелью
            if ya + 1e-3 < c < min(yb0, yb1) - 1e-3:
                quad1(a, b, ya, c, c)
                ya = c
        quad1(a, b, ya, yb0, yb1)

    def quad1(a, b, ya, yb0, yb1):
        pts = [(a, ya), (b, ya), (b, max(ya, yb1)), (a, max(ya, yb0))]
        h.poly([(x, y, zf) for x, y in pts], sw, n=(0, 0, 1), uvs=[((x - x0) / (x1 - x0), min(1.0, y / H)) for x, y in pts])
    for a, b in zip(cuts, cuts[1:]):
        if b - a < 1e-4:
            continue
        m = (a + b) / 2
        ta, tb = (H, H) if ceil is None else (ceil(a), ceil(b))
        y = 0.0
        for o in sorted((o for o in ops if o['x0'] < m < o['x1']), key=lambda o: o['y0']):
            if o['y0'] > y + 1e-3:
                quad(a, b, y, min(o['y0'], ta), min(o['y0'], tb))
            y = o['y1']
        if max(ta, tb) > y + 1e-3:
            quad(a, b, y, ta, tb)
    for o in ops:
        a, b, c, d = o['x0'], o['x1'], o['y0'], o['y1']
        for p, q, n in (((a, c), (a, d), (1, 0, 0)), ((b, c), (b, d), (-1, 0, 0)), ((a, d), (b, d), (0, -1, 0)), ((a, c), (b, c), (0, 1, 0))):
            h.poly([(*p, zf), (*q, zf), (*q, -T), (*p, -T)], side, n=n)


STONES = {
    'grey': ['stone_a', 'stone_a', 'stone_b', 'stone_b', 'stone_c', 'hewn_c'],
    'warm': ['hewn_b', 'hewn_c', 'hewn_c', 'hewn_d', 'stone_a', 'stone_b'],
    'pale': ['hewn_a', 'hewn_b', 'hewn_b', 'hewn_c', 'stone_a'],
}


def masonry(h, x0, x1, H, ops, tone='warm', ceil=None, patch=None, plaster='plaster_a', lo=0.34, hi=0.46, wmin=0.46, wmax=0.86,
            surround=True):
    """Кладка. patch=0..1 — оштукатуренная стена, где камень проступает пятнами (доля камня)."""
    rng = h.rng
    zf = -0.035 if patch is None else 0.0
    back_wall(h, x0, x1, H, ops, zf, 'mortar' if patch is None else plaster, ceil)
    g = 0.024
    sw = STONES[tone]
    ys = walls.courses(rng, H, lo, hi)
    ph = [rng.uniform(0, 6.28) for _ in range(3)]

    def bare(x, y):  # где штукатурка отвалилась
        if patch is None:
            return True
        n = math.sin(x * 1.3 + ph[0]) + math.sin(y * 1.7 + x * 0.6 + ph[1]) + 0.8 * math.sin(x * 2.9 - y * 2.1 + ph[2])
        return n > 2.8 * (1 - 2 * patch) or y < 0.35
    for ya, yb in zip(ys, ys[1:]):
        spans = [(x0, x1)]
        for o in ops:
            m = 0.17 if surround and o['kind'] == 'window' else 0.0
            if ya < o['y1'] - 1e-3 and yb > o['y0'] + 1e-3:
                spans = walls.minus(spans, (o['x0'] - m, o['x1'] + m))
        for (a, b) in spans:
            if ceil is not None:
                lim = ceil.lim(min(yb - 0.08, ceil.rise - 0.03))
                a, b = max(a, -lim), min(b, lim)
                if b - a < 0.12:
                    continue
            x = a
            first = rng.uniform(0.3, wmax)
            while x < b - 0.05:
                w = first if x == a else rng.uniform(wmin, wmax)
                if b - (x + w) < 0.28:
                    w = b - x
                zs, pick = rng.uniform(0.0, 0.022), rng.choice(sw)
                if bare(x + w / 2, (ya + yb) / 2):
                    h.slab(x + g / 2, x + w - g / 2, ya + g / 2, yb - g / 2, -0.1, zs + (0 if patch is None else 0.018), pick, 0.03,
                           top=(lambda xx, zz: ceil(xx) - g / 2) if ceil else None)
                x += w
    for o in ops:
        fill = 'hewn_b' if patch is None else plaster
        if o['arch']:
            arch(h, o, zf + 0.012, fill)
        if surround and o['kind'] == 'window':
            stone_surround(h, o)
        elif not o['arch']:  # перемычка двери
            m = 0.18
            h.box(o['x0'] - m, o['x1'] + m, o['y1'], o['y1'] + 0.26, -0.12, 0.05, 'hewn_a', 0.03)
        fill_opening(h, o)


def stone_surround(h, o, sw=('hewn_a', 'hewn_b'), sill=True):
    """Обрамление окна тёсаным камнем: простенки в два камня, перемычка или арка, подоконник."""
    m, z = 0.17, 0.045
    y0, y1 = o['y0'], o['y1'] - rise_of(o)
    n = max(2, round((y1 - y0) / 0.42))
    for s, e in ((-1, o['x0']), (1, o['x1'])):
        for i in range(n):
            w = m + (0.07 if i % 2 else 0)
            a, b = (e - w, e) if s < 0 else (e, e + w)
            h.slab(a, b, y0 + (y1 - y0) * i / n + 0.008, y0 + (y1 - y0) * (i + 1) / n - 0.008, -0.14, z, h.rng.choice(sw), 0.02)
    if not o['arch']:
        h.box(o['x0'] - m - 0.05, o['x1'] + m + 0.05, y1, y1 + 0.22, -0.14, z + 0.01, sw[0], 0.025)
    if sill:
        h.box(o['x0'] - m - 0.04, o['x1'] + m + 0.04, y0 - 0.13, y0, -0.14, 0.11, sw[0], 0.025)


def fill_opening(h, o):
    if o['kind'] in ('door', 'gate'):
        leafs(h, o, o.get('sw', ('door_a', 'door_a', 'plank_b') if o['kind'] == 'door' else ('door_b', 'door_b', 'door_a')))
    elif o['kind'] == 'window':
        if not o.get('closed'):
            glazing(h, o, o.get('frame', 'timber_b'), lead=o.get('lead', True))
        else:
            shutters(h, dict(o, y0=o['y0'] + 0.02, y1=o['y1'] - 0.02), o['closed'], False)
        if o.get('shutters'):
            shutters(h, o, o['shutters'])
        if o.get('flowers'):
            flowers(h, o)
    # 'shop' заполняет лавка сама (shopfront)


def corner_stones(h, x, z, H, rot, tone=('hewn_a', 'hewn_b', 'hewn_c'), big=0.62, small=0.38, y0=0.0):
    """Угловые камни вперевязку. rot — как угол набора: 0 — юго-восток, 90 — северо-восток…"""
    ys = walls.courses(h.rng, H - y0, 0.36, 0.44)
    with h.at(x, y0, z, rot):
        for i, (a, b) in enumerate(zip(ys, ys[1:])):
            p, q = (big, small) if i % 2 else (small, big)
            h.box(-p, 0.035, a + 0.01, b - 0.01, -q, 0.035, h.rng.choice(tone), 0.03)


def corner_post(h, x, z, H, rot, w=0.24, sw='timber_a'):
    with h.at(x, 0, z, rot):
        h.box(-w, 0.045, 0.004, H - 0.004, -w, 0.045, sw, 0.03, grain='b')


BW = 0.17


def beam(h, x0, x1, y0, y1, grain='a', z=0.022, sw=None, ceil=None):
    sw = sw or h.rng.choice(['timber_a', 'timber_a', 'timber_b'])
    h.slab(x0, x1, y0, y1, -0.08, z, sw, 0.018, grain=grain, top=(lambda xx, zz: ceil(xx)) if ceil else None)


def diag(h, x0, y0, x1, y1, w=0.15, z=0.014, curve=0.0):
    """Раскос; curve — выгиб (гнутый брус, как в немецком фахверке)."""
    n = 1 if not curve or h.lod else 4
    sw = h.rng.choice(['timber_a', 'timber_b'])
    pts = []
    L = math.hypot(x1 - x0, y1 - y0)
    nx, ny = -(y1 - y0) / L, (x1 - x0) / L
    for i in range(n + 1):
        t = i / n
        b = curve * 4 * t * (1 - t)
        pts.append((x0 + (x1 - x0) * t + nx * b, y0 + (y1 - y0) * t + ny * b))
    for (a, b) in zip(pts, pts[1:]):
        if h.lod == 1:
            h.poly([(p[0] + s * nx * w / 2, p[1] + s * ny * w / 2, z) for p, s in ((a, 1), (a, -1), (b, -1), (b, 1))], sw, n=(0, 0, 1))
            continue
        P = [(p[0] + s * nx * w / 2, p[1] + s * ny * w / 2, zz) for zz in (-0.06, z) for p in (a, b) for s in (1, -1)]
        h.hexa(P, sw, 0.014, 1, grain='b')


def field(h, L, R, B, U, pat, flip=False):
    """Узор в поле фахверка между стойками L..R и ригелями B..U."""
    if R - L < 0.24 or U - B < 0.2:
        return
    if pat == 'x':
        diag(h, L, B, R, U, 0.13, 0.010)
        diag(h, L, U, R, B, 0.13, 0.017)
    elif pat == 'curve':  # «дикий человек»: два гнутых подкоса
        m = (L + R) / 2
        diag(h, L, B, m, U, 0.13, 0.012, 0.07)
        diag(h, R, B, m, U, 0.13, 0.015, -0.07)
    elif pat == 'v':
        m = (L + R) / 2
        diag(h, L, U, m, B, 0.12, 0.010)
        diag(h, R, U, m, B, 0.12, 0.016)
    elif pat == 'diamond':
        mx, my = (L + R) / 2, (B + U) / 2
        for (a, b) in (((L, my), (mx, U)), ((mx, U), (R, my)), ((R, my), (mx, B)), ((mx, B), (L, my))):
            diag(h, a[0], a[1], b[0], b[1], 0.1, 0.012)
    elif pat == 'slats':
        n = max(2, round((R - L) / 0.22))
        for i in range(1, n):
            x = L + (R - L) * i / n
            beam(h, x - 0.035, x + 0.035, B, U, 'b', 0.008)
    elif pat == 'panel':  # резная филёнка
        h.box(L, R, B, U, -0.06, -0.004, 'plank_b', 0.0, grain='a')
        h.box(L + 0.09, R - 0.09, B + 0.08, U - 0.08, -0.02, 0.012, 'plank_a', 0.02, grain='a')
    elif pat == '/':
        a, b = (R, L) if flip else (L, R)
        s = -1 if flip else 1
        d = min(0.5 * (U - B), R - L)
        if U - B > 1.6 * (R - L):
            diag(h, a, B, b, U, 0.14, 0.012, 0.06 * s)
        else:
            diag(h, a, U - d * 1.2, a + s * d, U, 0.14, 0.012)


def timber(h, x0, x1, H, ops, plaster='plaster_a', under='x', side='/', ceil=None, step=1.5, rail=None, ends=True, sill=0.2,
           plate=0.18):
    """Фахверк: стойки у проёмов и через step м, ригель по подоконникам, узор под окнами (under) и между ними (side)."""
    back_wall(h, x0, x1, H, ops, -0.03, plaster, ceil)
    zs = [(x0, x1)]
    for o in ops:
        if o['y0'] < 0.01:
            zs = walls.minus(zs, (o['x0'] - 0.02, o['x1'] + 0.02))
    for (a, b) in zs:
        beam(h, a, b, 0, sill, 'a', 0.03)
    top = H - plate if ceil is None else H
    if ceil is None:
        beam(h, x0, x1, H - plate, H, 'a', 0.03)
    wins = [o for o in ops if o['kind'] in ('window', 'shop')]
    yr = rail if rail is not None else (min(o['y0'] for o in wins) if wins else 1.15)
    # стойки
    P = []
    if ends:
        P += [(x0, x0 + BW), (x1 - BW, x1)]
    for o in ops:
        P += [(o['x0'] - BW, o['x0']), (o['x1'], o['x1'] + BW)]
    P.sort()
    Q = []
    for p in P:
        if Q and p[0] - Q[-1][1] < 0.16 and not any(abs(o['x0'] - Q[-1][1]) < 0.02 for o in ops):
            Q[-1] = (Q[-1][0], max(p[1], Q[-1][1]))
        else:
            Q.append(p)
    P = Q
    extra = []
    for (a, b) in zip(P, P[1:]):
        L, R = a[1], b[0]
        if R - L > step * 1.25 and not any(o['x0'] >= L - 0.01 and o['x1'] <= R + 0.01 for o in ops):
            n = math.ceil((R - L) / step)
            for i in range(1, n):
                x = L + (R - L) * i / n
                extra.append((x - BW / 2, x + BW / 2))
    P = sorted(P + extra)
    for (a, b) in P:
        lo = 0.0 if any(o['y0'] < 0.01 and (abs(b - o['x0']) < 0.02 or abs(a - o['x1']) < 0.02) for o in ops) else sill
        up = top if ceil is None else min(ceil(a), ceil(b)) + 0.1
        if up - lo > 0.15:
            beam(h, a, b, lo, up, 'b', 0.022, ceil=ceil)
    # поля
    for i, (a, b) in enumerate(zip(P, P[1:])):
        L, R = a[1], b[0]
        if R - L < 0.05:
            continue
        o = next((o for o in ops if o['x0'] >= L - 0.02 and o['x1'] <= R + 0.02), None)
        u = top if ceil is None else min(ceil(L), ceil(R)) - 0.12
        if o is None:
            if u < sill + 0.3:
                continue
            if yr < u - 0.25:
                beam(h, L, R, yr - 0.14, yr, 'a', 0.016)
                field(h, L, R, sill, yr - 0.14, under)
                field(h, L, R, yr, u, side, (L + R) / 2 > 0)
            else:
                field(h, L, R, sill, u, under)
            continue
        if o['kind'] in ('window', 'shop'):
            beam(h, L, R, o['y0'] - 0.14, o['y0'], 'a', 0.05)
            h.box(L - 0.06, R + 0.06, o['y0'] - 0.05, o['y0'], -0.1, 0.09, 'timber_b', 0.014, grain='a')
            field(h, L, R, sill, o['y0'] - 0.14, under)
        if o['y1'] + 0.1 < u:
            beam(h, L, R, o['y1'], min(o['y1'] + 0.15, u), 'a', 0.022)
            if o['y1'] + 0.75 < u:
                field(h, L, R, o['y1'] + 0.15, u, 'v' if ceil is None else 'none')
        fill_opening(h, o)
        if o['arch']:
            arch(h, o, -0.01, 'timber_b', ('timber_a', 'timber_b'), 0.03, 0.12)


def plain(h, x0, x1, H, ops, plaster='plaster_a', ceil=None, base=0.0, band=True):
    """Гладкая штукатурка: каменные обрамления, пояс поверху."""
    back_wall(h, x0, x1, H, ops, 0.0, plaster, ceil)
    for o in ops:
        if o['arch']:
            arch(h, o, 0.006, plaster)
        if o['kind'] == 'window':
            stone_surround(h, o)
        elif not o['arch'] and o['kind'] != 'shop':
            h.box(o['x0'] - 0.2, o['x1'] + 0.2, o['y1'], o['y1'] + 0.26, -0.12, 0.05, 'hewn_a', 0.03)
        if o['kind'] in ('door', 'gate'):
            n = 4
            y1 = o['y1'] - rise_of(o)
            for s, e in ((-1, o['x0']), (1, o['x1'])):
                for i in range(n):
                    w = 0.2 + (0.09 if i % 2 else 0)
                    a, b = (e - w, e) if s < 0 else (e, e + w)
                    h.slab(a, b, y1 * i / n + 0.008, y1 * (i + 1) / n - 0.008, -0.12, 0.045, h.rng.choice(['hewn_a', 'hewn_b']), 0.022)
        fill_opening(h, o)
    if band and ceil is None:
        h.box(x0, x1, H - 0.2, H, -0.1, 0.05, 'hewn_b', 0.025, grain='a')


def planks(h, x0, x1, H, ops, ceil=None, sw=('plank_a', 'plank_b', 'plank_b', 'plank_b', 'plank_c'), frame=True, wmin=0.24, wmax=0.38):
    """Доски вертикально, с обвязкой."""
    rng = h.rng
    back_wall(h, x0, x1, H, ops, -0.045, 'plank_in', ceil)
    lo = 0.2 if frame else 0.0
    hi = H - 0.18 if frame and ceil is None else H
    base = [(x0, x1)]
    for o in ops:
        if o['y0'] < 0.01:
            base = walls.minus(base, (o['x0'], o['x1']))
    if frame:
        for (a, b) in base:
            h.box(a, b, 0, 0.2, -0.075, 0.03, 'timber_a', 0.02, grain='a')
        if ceil is None:
            h.box(x0, x1, H - 0.18, H, -0.075, 0.03, 'timber_a', 0.02, grain='a')
    x = x0
    while x < x1 - 0.03:
        w = rng.uniform(wmin, wmax)
        if x1 - (x + w) < 0.14:
            w = x1 - x
        c, d = x + 0.007, x + w - 0.007
        pick, zf, jag = rng.choice(sw), rng.uniform(-0.012, 0.004), rng.uniform(0, 0.03)
        x += w
        segs = [(lo + (jag if not frame else 0), hi)]
        for o in ops:
            if d > o['x0'] and c < o['x1']:
                segs = [s for a, b in segs for s in ((a, min(b, o['y0'])), (max(a, o['y1']), b)) if s[1] - s[0] > 0.04]
        for (a, b) in segs:
            if ceil is not None:
                t = max(ceil(c), ceil(d))
                if t < a + 0.05:
                    continue
                parts = [(c, 0.0), (0.0, d)] if c < -0.02 and d > 0.02 else [(c, d)]
                for (p, q) in parts:
                    h.slab(p, q, a, min(b, t), -0.05, zf, pick, 0.012, grain='b', top=lambda xx, zz: ceil(xx))
            else:
                h.slab(c, d, a, b, -0.05, zf, pick, 0.012, grain='b')
    if ceil is None and H > 2.4:
        girt = [(x0, x1)]
        for o in ops:
            if o['y0'] < 1.45 and o['y1'] > 1.3:
                girt = walls.minus(girt, (o['x0'] - 0.12, o['x1'] + 0.12))
        for (a, b) in girt:
            if b - a > 0.15:
                h.box(a, b, 1.3, 1.45, -0.06, 0.028, 'timber_b', 0.016, grain='a')
    for o in ops:
        for (a, b, c, d, g) in ((o['x0'] - 0.12, o['x0'], o['y0'], o['y1'], 'b'), (o['x1'], o['x1'] + 0.12, o['y0'], o['y1'], 'b'),
                                (o['x0'] - 0.16, o['x1'] + 0.16, o['y1'], o['y1'] + 0.13, 'a')):
            h.box(a, b, c, d, -0.08, 0.035, 'timber_b', 0.014, grain=g)
        if o['kind'] in ('window', 'shop'):
            h.box(o['x0'] - 0.17, o['x1'] + 0.17, o['y0'] - 0.1, o['y0'], -0.08, 0.09, 'timber_a', 0.016, grain='a')
        fill_opening(h, o)


def daub(h, x0, x1, H, ops, plaster='plaster_b', ceil=None, bare=0.35):
    """Мазанка: глина по жердям, местами осыпалась до плетня."""
    rng = h.rng
    back_wall(h, x0, x1, H, ops, 0.0, plaster, ceil)
    n = 0 if ceil else max(2, round((x1 - x0) / 1.6))
    for i in range(n):
        x, y = x0 + (x1 - x0) * (i + rng.uniform(0.25, 0.75)) / n, rng.uniform(0.85, H * 0.78)
        rx, ry = rng.uniform(0.24, 0.42), rng.uniform(0.18, 0.32)
        rolls = [rng.uniform(0.8, 1.15) for _ in range(9)]
        skip = rng.random() > bare * 2 or any(o['x0'] - 0.3 < x + rx and o['x1'] + 0.3 > x - rx and o['y0'] < y + ry + 0.1 and
                                              o['y1'] > y - ry - 0.1 for o in ops)
        if skip or (ceil and ceil(x) < y + ry + 0.2):
            continue
        ring = [(x + rx * k * math.cos(2 * math.pi * j / 9), y + ry * k * math.sin(2 * math.pi * j / 9), 0.004)
                for j, k in enumerate(rolls)]
        h.poly(ring, 'earth', n=(0, 0, 1))
        for j in range(4):  # плетень в проплешине
            yy = y - ry * 0.6 + ry * 0.4 * j
            w = rx * 0.82 * math.sqrt(max(0.1, 1 - ((yy - y) / ry) ** 2))
            h.box(x - w, x + w, yy - 0.028, yy + 0.028, -0.01, 0.022, 'plank_a', 0.01, grain='a')
    for o in ops:
        for (a, b, c, d, g) in ((o['x0'] - 0.1, o['x0'], o['y0'], o['y1'], 'b'), (o['x1'], o['x1'] + 0.1, o['y0'], o['y1'], 'b'),
                                (o['x0'] - 0.2, o['x1'] + 0.2, o['y1'], o['y1'] + 0.13, 'a')):
            h.box(a, b, c, d, -0.1, 0.045, 'timber_b', 0.016, grain=g)
        if o['kind'] == 'window':
            h.box(o['x0'] - 0.14, o['x1'] + 0.14, o['y0'] - 0.09, o['y0'], -0.1, 0.1, 'timber_a', 0.016, grain='a')
        fill_opening(h, o)


WALL = {'stone': masonry, 'timber': timber, 'plain': plain, 'planks': planks, 'daub': daub}


# ------------------------------------------------------------------ части дома
def plinth(h, W, D, top=0.45, tone=('stone_b', 'stone_c', 'stone_c', 'stone_d', 'hewn_d'), out=0.09):
    """Цоколь: уходит на 1 м в землю."""
    h.vol(-W / 2 - out + 0.02, W / 2 + out - 0.02, -1.0, top, -D / 2 - out + 0.02, D / 2 + out - 0.02, 'stone_c')
    if h.lod == 2:
        return
    h.box(-W / 2 + 0.05, W / 2 - 0.05, -1.0, top - 0.01, -D / 2 + 0.05, D / 2 - 0.05, 'mortar', 0)
    ys = [-1.0, -0.05, top]
    for rot, L, off in ((0, W, D / 2), (90, D, W / 2), (180, W, D / 2), (270, D, W / 2)):
        with h.at(rot=rot):
            for r, (a, b) in enumerate(zip(ys, ys[1:])):
                x = -L / 2 - out
                end = L / 2 + (out if rot in (0, 180) else 0)
                if rot in (90, 270):
                    x = -L / 2
                x0 = x
                while x < end - 0.05:
                    w = h.rng.uniform(0.6, 1.15) * (1 if x != x0 else 0.75)
                    if end - (x + w) < 0.4:
                        w = end - x
                    h.slab(x + 0.012, x + w - 0.012, a + 0.01, b - 0.01, off - 0.3, off + out - h.rng.uniform(0, 0.025),
                          h.rng.choice(tone), 0.035)
                    x += w


def steps(h, x, z, w=1.5, top=0.45):
    n = 2
    for i in range(n):
        y = top * (n - i) / (n + 1) + 0.03
        h.box(x - w / 2 - 0.06 * i, x + w / 2 + 0.06 * i, -0.4, y, z + 0.02 + 0.32 * i, z + 0.34 + 0.32 * i, h.rng.choice(['hewn_b', 'hewn_c']),
              0.03)
    h.vol(x - w / 2, x + w / 2, -0.3, top * 0.66, z, z + 0.6, 'hewn_b')


def storey(h, y, H, W, zb, zf, style, south=(), north=(), east=(), west=(), corner=None, sides=None, **kw):
    """Этаж-коробка: четыре стены со своими проёмами. sides — стиль боковых и задней стен, если другой."""
    D, zc = zf - zb, (zf + zb) / 2
    if y > 2 and D < 10:  # дом на краю ряда или у перекрёстка: боковая стена не глухая (в ряду окно закрыто соседом)
        east = east or [win(-1.5, 0.8, 1.05, 1.1), win(1.5, 0.8, 1.05, 1.1)]
        west = west or [win(-1.5, 0.8, 1.05, 1.1), win(1.5, 0.8, 1.05, 1.1)]
    h.vol(-W / 2, W / 2, y, y + H, zb, zf)
    if h.lod == 2:
        return
    sides = sides or {}
    with h.at(0, y, 0):
        for ops, x, z, L, rot in ((south, 0, zf, W, 0), (east, W / 2, zc, D, 90), (north, 0, zb, W, 180), (west, -W / 2, zc, D, 270)):
            st, k = (style, kw) if rot == 0 or not sides else (sides['style'], sides.get('kw', {}))
            with h.at(x, 0, z, rot):
                WALL[st](h, -L / 2, L / 2, H, list(ops), **k)
        for (x, z, rot) in ((W / 2, zf, 0), (W / 2, zb, 90), (-W / 2, zb, 180), (-W / 2, zf, 270)):
            if corner == 'stone':
                corner_stones(h, x, z, H, rot)
            elif corner == 'post':
                corner_post(h, x, z, H, rot)


def jetty(h, y, W, z0, z1, n=None, sw='timber_a'):
    """Вынос этажа: концы балок и резной брус между z0 (стена ниже) и z1 (стена выше)."""
    d = z1 - z0
    if d < 0.05:
        return
    h.box(-W / 2, W / 2, y - 0.02, y + 0.03, z0 - 0.2, z1, 'plank_in', 0, grain='a')
    n = n or max(4, round(W / 0.75))
    for i in range(n):
        x = -W / 2 + 0.12 + (W - 0.24) * i / (n - 1)
        h.box(x - 0.085, x + 0.085, y - 0.24, y - 0.02, z0 - 0.25, z1 + 0.045, sw, 0.03, grain='c')
        if d > 0.3 and i % 2 == 0:
            P = [(x + s * 0.06, yy, zz) for s in (-1, 1) for (yy, zz) in ((y - 0.75, z0 - 0.02), (y - 0.6, z0 + 0.07), (y - 0.24, z0 + d * 0.7), (y - 0.24, z0 + d))]
            P = [P[0], P[1], P[2], P[3], P[4], P[5], P[6], P[7]]
            h.hexa(P, 'timber_b', 0.014, 1, grain='b')


def gable(h, z, top, ceil, style, ops=(), rot=0, x=0.0, **kw):
    """Щипцовая стена. ceil — профиль крыши (Prof или Cut)."""
    with h.at(x, top, z, rot):
        S = ceil.S
        if h.lod == 2:
            n = 8
            with h.solid():
                xs = [-S + 2 * S * i / n for i in range(n + 1)]
                if isinstance(ceil, Cut):
                    a = ceil.lim(ceil.yj - 1e-3)
                    xs = sorted(set(xs) | {-a, a})
                h.poly([(xx, max(0.0, ceil(xx)), 0) for xx in xs][::-1], 'plaster_a', n=(0, 0, 1))
            return
        ops = list(ops)
        H = ceil.rise
        if style == 'timber':
            kw.setdefault('rail', 1.0)
            timber(h, -S, S, H, ops, ceil=ceil, **{'ends': False, 'step': 1.15, 'under': 'none', 'side': 'none', **kw})
            # стропильные брусья по скату
            n = 3 if h.lod else 6
            ys = [0.18 + (H - 0.18) * i / n for i in range(n + 1)]
            for s in (-1, 1):
                for a, b in zip(ys, ys[1:]):
                    xa, xb = ceil.p.lim(a) if isinstance(ceil, Cut) else ceil.lim(a), ceil.p.lim(b) if isinstance(ceil, Cut) else ceil.lim(b)
                    d = 0.2
                    P = [(s * max(0.0, xx - q), yy, zz) for zz in (-0.08, 0.026) for (yy, xx) in ((a, xa), (b, xb)) for q in (d, 0.0)]
                    h.hexa(P, 'timber_a', 0.0, 1, grain='b')
        else:
            WALL[style](h, -S, S, H, ops, ceil=ceil, **kw)


def chimney(h, x, z, y, H, w=0.72, d=0.56, tone='grey', pots=2):
    """Труба от крыши: y — откуда видна, H — высота."""
    h.vol(x - w / 2, x + w / 2, y, y + H, z - d / 2, z + d / 2, 'stone_b')
    if h.lod == 2:
        return
    with h.at(x, y, z):
        rng = h.rng
        yy, r = 0.0, 0
        Hs = H - 0.42
        n = max(2, round(Hs / 0.34))
        for r in range(n):
            e = 0.015 if r % 2 else 0
            h.box(-w / 2 - e, w / 2 + e, Hs * r / n + 0.01, Hs * (r + 1) / n - 0.01, -d / 2 - e, d / 2 + e, rng.choice(STONES[tone]), 0.03)
        h.box(-w / 2 + 0.03, w / 2 - 0.03, 0, Hs, -d / 2 + 0.03, d / 2 - 0.03, 'mortar', 0)
        yy = Hs
        h.box(-w / 2 - 0.09, w / 2 + 0.09, yy, yy + 0.13, -d / 2 - 0.09, d / 2 + 0.09, 'hewn_b', 0.03)
        for i in range(pots):
            px = 0 if pots == 1 else (-0.17 + 0.34 * i)
            h.lathe(px, yy + 0.12, 0, [(0.1, 0), (0.12, 0.05), (0.09, 0.1), (0.085, 0.24), (0.115, 0.3), (0.05, 0.3)],
                    'tile_a' if i else 'tile_b', 10)


def dormer(h, x, y, z, w, H, dz, rise, mat, style='timber', plaster='plaster_a', op=None, ov=0.18, **kw):
    """Слуховое окно на скате +z: передняя стенка w × H в плоскости z, вглубь крыши на dz, своя двускатная крыша."""
    op = op or win(0, min(0.8, w - 0.5), 0.3, H - 0.45)
    with h.at(x, y, z):
        h.vol(-w / 2, w / 2, 0, H, -dz, 0)
        if h.lod != 2:
            WALL[style](h, -w / 2, w / 2, H, [op], **({'plaster': plaster, 'sill': 0.12, 'plate': 0.13, 'under': 'none', **kw} if style == 'timber' else kw))
            for s, rot in ((1, 90), (-1, 270)):
                with h.at(s * w / 2, 0, -dz / 2, rot):
                    back_wall(h, -dz / 2, dz / 2, H, [], 0.0, plaster if style != 'planks' else 'plank_b')
        with h.at(0, H, 0, 270):
            pr = roof(h, w / 2, -dz, 0.0, rise, mat, ('wall', 'gable'), ov, ov + 0.05, 0.3, 0.6)
        gable(h, 0, H, pr, 'plain' if style != 'planks' else 'planks', **({'plaster': plaster} if style != 'planks' else {'frame': False}))
        if h.lod != 2:
            beam(h, -w / 2, w / 2, H - 0.02, H + 0.1, 'a', 0.03)


def oriel(h, x, y, w, d, H, mat, style='timber', plaster='plaster_a', rise=0.75, ops=None, base=0.75, top_roof=True, **kw):
    """Эркер на стене (z = 0): короб с окнами, снизу — ступенчатый кронштейн, сверху — трёхскатная крышка."""
    ops = ops or [win(-w / 4 + 0.03, w / 2 - 0.36, 0.85, H - 1.25), win(w / 4 - 0.03, w / 2 - 0.36, 0.85, H - 1.25)]
    with h.at(x, y, 0):
        h.vol(-w / 2, w / 2, 0, H, -0.1, d)
        if h.lod == 2:
            with h.solid():
                P = [(s * k, yy, zz) for zz, k, yy0 in () for s in ()] or None
                h.poly([(-w / 2, 0, d), (w / 2, 0, d), (w / 4, -base, 0.02), (-w / 4, -base, 0.02)], 'timber_b', n=(0, -0.5, 1))
                for s in (-1, 1):
                    h.poly([(s * w / 2, 0, d), (s * w / 4, -base, 0.02), (s * w / 2, 0, 0)], 'timber_b', n=(s, -0.5, 0))
        else:
            with h.at(0, 0, d):
                WALL[style](h, -w / 2, w / 2, H, ops, **({'plaster': plaster, 'under': 'panel', **kw} if style == 'timber' else kw))
            so = win(0, d - 0.42, ops[0]['y0'], ops[0]['y1'] - ops[0]['y0']) if d > 0.75 else None
            for s, rot in ((1, 90), (-1, 270)):
                with h.at(s * w / 2, 0, d / 2, rot):
                    WALL[style](h, -d / 2, d / 2, H, [so] if so else [], **({'plaster': plaster, 'under': 'panel', 'ends': False, **kw} if style == 'timber' else kw))
                corner_post(h, s * w / 2, d, H, 0 if s > 0 else 270, 0.16)
            n = 4
            for i in range(n):  # ступени кронштейна
                k0 = 1 - (i + 1) / n * 0.62
                h.box(-w / 2 * (k0 + 0.13), w / 2 * (k0 + 0.13), -base * (i + 1) / n + 0.0, -base * i / n + 0.0, -0.1, d * (k0 + 0.13),
                      ['timber_a', 'timber_b'][i % 2], 0.03, grain='a')
        if top_roof:
            with h.at(0, H, 0):
                roof(h, d, -w / 2, w / 2, rise, mat, ('hip', 'hip'), 0.18, 0.18, 0.3, 0.5, back=False, cap=False)


def awning(h, x, y, z, w, d, drop, sw, stripes=True, valance=0.22):
    """Матерчатый навес на рейках, с фестонами."""
    if h.lod == 2:
        with h.solid():
            h.poly([(x - w / 2, y - drop, z + d), (x + w / 2, y - drop, z + d), (x + w / 2, y, z), (x - w / 2, y, z)], sw)
            h.poly([(x - w / 2, y - drop - 0.02, z + d), (x + w / 2, y - drop - 0.02, z + d), (x + w / 2, y - 0.02, z), (x - w / 2, y - 0.02, z)],
                   sw, n=(0, -1, 0))
        return
    n = max(2, round(w / 1.3))
    m = 3 if h.lod else 6
    rows = 2 if h.lod else 5
    verts, faces, fuv = [], [], []
    N = n * m

    def pt(i, j):
        t = j / rows
        u = i / N
        sag = 0.09 * math.sin(math.pi * t) + 0.03 * abs(math.sin(math.pi * u * n)) * t
        return (x - w / 2 + w * u, y - drop * t - sag, z + d * t)
    for j in range(rows + 1):
        for i in range(N + 1):
            verts.append(pt(i, j))
    for j in range(rows):
        for i in range(N):
            a = j * (N + 1) + i
            faces.append([a + N + 1, a + N + 2, a + 1, a])
            u0, u1 = (i % m) / m, (i % m + 1) / m
            fuv.append([uvr(sw, u0, 1 - (j + 1) / rows), uvr(sw, u1, 1 - (j + 1) / rows), uvr(sw, u1, 1 - j / rows), uvr(sw, u0, 1 - j / rows)])
    k = len(verts)
    verts += [(p[0], p[1] - 0.015, p[2]) for p in verts[:]]
    faces += [[q + k for q in f][::-1] for f in faces[:]]
    fuv += [q[::-1] for q in fuv[:]]
    h.add_mesh(verts, faces, fuv)
    # фестоны
    s = n * 4
    for i in range(s):
        a, b = x - w / 2 + w * i / s, x - w / 2 + w * (i + 1) / s
        yy = pt(0, rows)[1]
        c = (a + b) / 2
        q = [(a, yy, z + d), (b, yy, z + d), (b, yy - valance * 0.55, z + d), (c, yy - valance, z + d), (a, yy - valance * 0.55, z + d)]
        uu = [0.0, 0.25] if i % 4 == 0 else [0.25 * (i % 4), 0.25 * (i % 4 + 1)]
        uv = [(uu[0], 0.3), (uu[1], 0.3), (uu[1], 0.1), (sum(uu) / 2, 0.0), (uu[0], 0.1)]
        h.poly(q, sw, n=(0, 0, 1), uvs=uv)
        h.poly([(p[0], p[1], p[2] - 0.01) for p in q], sw, n=(0, 0, -1), uvs=uv)
    for e in (x - w / 2 + 0.04, x + w / 2 - 0.04):
        h.rod((e, y - 0.04, z), (e, y - drop - 0.05, z + d - 0.02), 0.05, 0.05, 'timber_b', 0.01)
        h.rod((e, y - drop - 0.75, z), (e, y - drop - 0.06, z + d * 0.85), 0.045, 0.045, 'iron', 0.008)
    h.rod((x - w / 2, y - drop - 0.03, z + d - 0.03), (x + w / 2, y - drop - 0.03, z + d - 0.03), 0.05, 0.05, 'timber_b', 0.01)


def canopy(h, x, y, z, w, d, mat, rise=0.55, posts=False, floor=0.45):
    """Односкатный навес с кровлей; posts — на столбах, иначе на подкосах."""
    with h.at(x, y - rise, z):
        roof(h, d, -w / 2, w / 2, rise, mat, ('gable', 'gable'), 0.2, 0.12, 0.1, 0.5, back=False, cap=False)
        if h.lod != 2:
            h.box(-w / 2, w / 2, rise - 0.02, rise + 0.16, -0.02, 0.07, 'timber_b', 0.015, grain='a')
            for s in (-1, 1):  # боковые треугольники навеса
                h.poly([(s * w / 2, 0, d), (s * w / 2, 0, 0), (s * w / 2, rise, 0)], 'plank_b', n=(s, 0, 0))
    yb = y - rise - 0.02
    n = max(2, round(w / 2.4) + 1)
    h.box(x - w / 2, x + w / 2, yb - 0.18, yb, z + d - 0.18, z + d, 'timber_a', 0.02, grain='a')
    for i in range(n):
        px = x - w / 2 + 0.12 + (w - 0.24) * i / (n - 1)
        if posts:
            h.vol(px - 0.08, px + 0.08, 0, yb, z + d - 0.17, z + d - 0.01, 'timber_a')
            h.box(px - 0.16, px + 0.16, -0.3, 0.2, z + d - 0.25, z + d + 0.07, 'hewn_c', 0.03)
            h.box(px - 0.09, px + 0.09, 0.2, yb - 0.18, z + d - 0.18, z + d, 'timber_a', 0.02, grain='b')
            for s in (-1, 1):
                if (i == 0 and s < 0) or (i == n - 1 and s > 0):
                    continue
                h.rod((px + s * 0.05, yb - 0.75, z + d - 0.09), (px + s * 0.55, yb - 0.15, z + d - 0.09), 0.09, 0.09, 'timber_b', 0.012)
        else:
            h.rod((px, yb - 0.85, z), (px, yb - 0.1, z + d - 0.12), 0.1, 0.1, 'timber_b', 0.014)
        h.box(px - 0.05, px + 0.05, yb - 0.12, yb, z, z + d - 0.05, 'timber_a', 0.012, grain='c')


def sign(h, x, y, z, sw, rot=0, size=0.8):
    """Вывеска на кованом кронштейне, видна с обеих сторон улицы."""
    with h.at(x, y, z, rot):
        s = size
        h.box(-0.03, 0.03, 0.0, 0.07, 0.0, s + 0.3, 'iron', 0.01)
        h.rod((0, -0.45, 0.02), (0, 0.0, s * 0.62), 0.035, 0.035, 'iron', 0.006)
        details.ring(h, 0, 0.17, s * 0.55, 0.1, 0.016, 'iron_light', 12, 4, 'x')
        for zz in (0.24, 0.24 + s * 0.72):
            h.box(-0.01, 0.01, -0.12, 0.02, zz - 0.01, zz + 0.01, 'iron', 0)
        h.box(-0.035, 0.035, -0.1 - s, -0.1, 0.12, 0.12 + s, {'a+': sw, 'a-': sw, '*': 'timber_a'}, 0.012, grain='c')
        for (a, b, c, d) in ((-0.13 - s, -0.08 - s, 0.09, 0.15 + s), (-0.12, -0.07, 0.09, 0.15 + s),
                             (-0.13 - s, -0.07, 0.08, 0.13), (-0.13 - s, -0.07, 0.11 + s, 0.16 + s)):
            h.box(-0.055, 0.055, a, b, c, d, 'timber_a', 0.01)


def lantern(h, x, y, z, rot=0):
    """Фонарь у двери."""
    with h.at(x, y, z, rot):
        h.rod((0, 0.32, 0), (0, 0.36, 0.3), 0.035, 0.035, 'iron', 0.006)
        h.lathe(0, 0, 0.28, [(0.05, -0.02), (0.1, 0.0), (0.1, 0.03)], 'iron', 6)
        h.lathe(0, 0.03, 0.28, [(0.075, 0), (0.09, 0.2)], 'glow', 6, cap=False)
        h.lathe(0, 0.23, 0.28, [(0.12, 0), (0.05, 0.08), (0.015, 0.12)], 'iron', 6)


def balcony_rail(h, x0, x1, y, z, H=0.95, sw='timber_a'):
    n = max(4, round((x1 - x0) / 0.2))
    h.box(x0, x1, y + H, y + H + 0.09, z - 0.05, z + 0.05, sw, 0.016, grain='a')
    h.box(x0, x1, y + 0.05, y + 0.13, z - 0.04, z + 0.04, sw, 0.012, grain='a')
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        big = i in (0, n)
        w = 0.055 if big else 0.032
        h.box(x - w, x + w, y, y + H + (0.14 if big else 0), z - w, z + w, sw if big else 'plank_a', 0.012, grain='b')


# ------------------------------------------------------------------ мелочь
def barrel(h, x, y, z, r=0.3, H=0.8, sw='plank_b'):
    h.lathe(x, y, z, [(r * 0.82, 0), (r * 0.97, H * 0.25), (r, H * 0.5), (r * 0.97, H * 0.75), (r * 0.82, H), (r * 0.74, H), (r * 0.74, H - 0.05)],
            sw, 12)
    for t in (0.2, 0.78):
        k = r * 0.965
        h.lathe(x, y + H * t, z, [(k + 0.012, 0), (k + 0.014, 0.06)], 'iron', 12, cap=False)


def crate(h, x, y, z, s=0.6, rot=0, H=None):
    H = H or s * 0.8
    with h.at(x, y, z, rot):
        h.box(-s / 2 + 0.02, s / 2 - 0.02, 0.02, H - 0.02, -s / 2 + 0.02, s / 2 - 0.02, 'plank_a', 0.0, grain='a')
        for r in range(4):
            with h.at(rot=90 * r):
                for yy in (0, H - 0.1):
                    h.box(-s / 2, s / 2, yy, yy + 0.1, s / 2 - 0.03, s / 2 + 0.01, 'plank_b', 0.01, grain='a')
                h.box(-s / 2 - 0.01, -s / 2 + 0.07, 0, H, s / 2 - 0.06, s / 2 + 0.02, 'plank_c', 0.01, grain='b')


def sack(h, x, y, z, r=0.26, sw='plaster_in'):
    h.blob(x, y + r * 0.85, z, r, r * 0.95, r * 0.9, sw, 9, 6, 0.06)
    h.lathe(x, y + r * 1.65, z, [(0.05, 0), (0.1, 0.1), (0.07, 0.13)], sw, 7)


def pot(h, x, y, z, r=0.16, H=0.34, sw='tile_a'):
    h.lathe(x, y, z, [(r * 0.55, 0), (r * 0.95, H * 0.35), (r, H * 0.55), (r * 0.62, H * 0.85), (r * 0.72, H), (r * 0.5, H)], sw, 12)


def ivy(h, pts):
    """Плющ: мелкие комья листвы вокруг точек (x, y, радиус) в осях стены."""
    for (x, y, r) in pts:
        for i in range(4):
            a = h.rng.uniform(0, 6.28)
            d = r * h.rng.uniform(0.1, 0.75)
            s = r * h.rng.uniform(0.42, 0.62)
            h.blob(x + d * math.cos(a), y + d * math.sin(a), 0.03, s, s * 0.9, 0.1 + 0.03 * i, ['door_green', 'leaf', 'door_green', 'leaf'][i], 6, 4, 0.2)


def logs(h, x, y, z, n, L=1.0, r=0.1, axis='z'):
    """Поленница: ряды кругляша торцом наружу."""
    k = n
    for row in range(n):
        for i in range(k):
            xx = x + (i - (k - 1) / 2) * r * 2.02
            h.lathe(xx, y + r + row * r * 1.75, z - L / 2, [(r * 0.98, 0), (r * 0.98, L)], h.rng.choice(['plank_b', 'plank_c', 'timber_b']), 7, axis=axis)
            h.poly([(xx + r * 0.86 * math.cos(a), y + r + row * r * 1.75 + r * 0.86 * math.sin(a), z + L / 2 + 0.004)
                    for a in [2 * math.pi * j / 7 for j in range(7)]], 'plank_a', n=(0, 0, 1))
        k -= 1


def ladder(h, x, y, z, H, lean=0.6, w=0.42):
    for s in (-1, 1):
        h.rod((x + s * w / 2, y, z + lean), (x + s * w / 2, y + H, z), 0.06, 0.05, 'plank_c', 0.012)
    n = int(H / 0.32)
    for i in range(1, n):
        t = i / n
        h.box(x - w / 2, x + w / 2, y + H * t - 0.02, y + H * t + 0.02, z + lean * (1 - t) - 0.025, z + lean * (1 - t) + 0.02, 'plank_a', 0.008, grain='a')


__all__ = [n for n in dir() if not n.startswith('_')]
_ = (add, rot_y, Prof)
