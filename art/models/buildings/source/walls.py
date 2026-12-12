"""Стены, углы, фронтоны и фундамент трёх стилей: камень, фахверк (каркас + штукатурка), доски.

Деталь стены: x ∈ [-1, 1] (модуль 2 м), y ∈ [0, H], внешняя грань — на линии сетки z = 0,
тело стены уходит внутрь дома (z < 0). Угловая деталь стоит в вершине сетки и закрывает стык.
"""
import math

H = 3.0
T = {'stone': 0.4, 'timber': 0.25, 'wood': 0.25}

# Проёмы одинаковы во всех стилях — ставни, ящики с цветами и двери подходят к любой стене
WINDOW = dict(x0=-0.45, x1=0.45, y0=0.95, y1=2.15, kind='window')
DOOR = dict(x0=-0.55, x1=0.55, y0=0.0, y1=2.2, kind='door')
GATE = dict(x0=-0.8, x1=0.8, y0=0.0, y1=2.6, kind='gate')
DOOR_Z = -0.12        # плоскость полотна двери/ворот
THRESH = 0.04         # высота порога


class Tent:
    """Потолок фронтона: y ≤ (W/2 − |x|)·tan(θ)."""

    def __init__(self, W, pitch):
        self.W = W
        self.tan = math.tan(math.radians(pitch))
        self.rise = W / 2 * self.tan

    def __call__(self, x, z=0.0):
        return (self.W / 2 - abs(x)) * self.tan

    def lim(self, y):
        return self.W / 2 - y / self.tan


def subtract(rects, hole):
    out = []
    hx0, hx1, hy0, hy1 = hole['x0'], hole['x1'], hole['y0'], hole['y1']
    for (x0, x1, y0, y1) in rects:
        if hx1 <= x0 or hx0 >= x1 or hy1 <= y0 or hy0 >= y1:
            out.append((x0, x1, y0, y1))
            continue
        if hx0 > x0:
            out.append((x0, hx0, y0, y1))
        if hx1 < x1:
            out.append((hx1, x1, y0, y1))
        cx0, cx1 = max(x0, hx0), min(x1, hx1)
        if hy0 > y0:
            out.append((cx0, cx1, y0, hy0))
        if hy1 < y1:
            out.append((cx0, cx1, hy1, y1))
    return out


def minus(intervals, cut):
    a, b = cut
    out = []
    for (x0, x1) in intervals:
        if b <= x0 or a >= x1:
            out.append((x0, x1))
            continue
        if a > x0:
            out.append((x0, a))
        if b < x1:
            out.append((b, x1))
    return out


def split_tent(x0, x1, y0, ceil):
    """Отрезок по x, обрезанный фронтоном на высоте y0 и разбитый в коньке (x = 0)."""
    if ceil is None:
        return [(x0, x1)]
    lim = ceil.lim(y0 + 0.04)
    if lim <= 0.02:
        return []
    a, b = max(x0, -lim), min(x1, lim)
    if b - a < 0.03:
        return []
    if a < 0 < b:
        return [(a, 0.0), (0.0, b)]
    return [(a, b)]


def slab(pc, x0, x1, H, openings, z0, z1, sw, ceil=None, grain=None):
    rects = [(x0, x1, 0.0, H)]
    for o in openings:
        rects = subtract(rects, o)
    top = (lambda x, z: ceil(x)) if ceil else None
    for (a, b, y0, y1) in rects:
        for (c, d) in split_tent(a, b, y0, ceil):
            pc.box(c, d, y0, y1, z0, z1, sw, bevel=0, top=top, grain=grain)


def courses(rng, H, lo=0.3, hi=0.44):
    ys = [0.0]
    while ys[-1] < H - 1e-6:
        h = rng.uniform(lo, hi)
        if H - (ys[-1] + h) < lo * 0.7:
            h = H - ys[-1]
        ys.append(min(H, ys[-1] + h))
    return ys


def window_frame(pc, o, zc, sw='timber_b', glass=True):
    fw, fd = 0.07, 0.09
    z0, z1 = zc - fd / 2, zc + fd / 2
    pc.box(o['x0'], o['x0'] + fw, o['y0'], o['y1'], z0, z1, sw, 0.012, grain='b')
    pc.box(o['x1'] - fw, o['x1'], o['y0'], o['y1'], z0, z1, sw, 0.012, grain='b')
    pc.box(o['x0'] + fw, o['x1'] - fw, o['y1'] - fw, o['y1'], z0, z1, sw, 0.012, grain='a')
    pc.box(o['x0'] + fw, o['x1'] - fw, o['y0'], o['y0'] + fw, z0, z1, sw, 0.012, grain='a')
    xm = (o['x0'] + o['x1']) / 2
    pc.box(xm - 0.025, xm + 0.025, o['y0'] + fw, o['y1'] - fw, zc - 0.03, zc + 0.03, sw, 0.008, grain='b')
    yt = o['y0'] + (o['y1'] - o['y0']) * 0.64
    pc.box(o['x0'] + fw, o['x1'] - fw, yt - 0.025, yt + 0.025, zc - 0.03, zc + 0.03, sw, 0.008, grain='a')
    if glass:
        pc.box(o['x0'] + fw, o['x1'] - fw, o['y0'] + fw, o['y1'] - fw, zc - 0.006, zc + 0.006, 'glass', 0)


def door_frame(pc, o, sw='timber_a'):
    fw = 0.05
    z0, z1 = DOOR_Z - 0.07, DOOR_Z + 0.07
    pc.box(o['x0'], o['x0'] + fw, THRESH, o['y1'], z0, z1, sw, 0.01, grain='b')
    pc.box(o['x1'] - fw, o['x1'], THRESH, o['y1'], z0, z1, sw, 0.01, grain='b')
    pc.box(o['x0'], o['x1'], o['y1'] - fw, o['y1'], z0, z1, sw, 0.01, grain='a')


def threshold(pc, o, t, sw='hewn_b'):
    pc.box(o['x0'] - 0.04, o['x1'] + 0.04, 0.0, THRESH, -t, 0.05, sw, 0.012)


# ------------------------------------------------------------------ камень
STONE_SW = ['stone_a', 'stone_a', 'stone_b', 'stone_b', 'stone_c', 'hewn_c']


def stone_wall(pc, x0, x1, H, openings, ceil=None, t=T['stone']):
    rng = pc.rng
    g = 0.024
    slab(pc, x0, x1, H, openings, -t, -0.035, {'c+': 'mortar', 'c-': 'plaster_in', '*': 'mortar'}, ceil)
    ys = courses(rng, H)
    # зоны перемычек и подоконников выровнены по рядам кладки — без щелей
    zones = []
    for o in openings:
        top = next((y for y in ys if y >= o['y1'] + 0.24), H)
        bot = o['y0'] if o['y0'] <= 0.01 else max([y for y in ys if y <= o['y0'] - 0.1] or [0.0])
        zones.append((o, bot, top))
        ext = 0.16
        # перемычка (у дверей — с замковым камнем)
        if top - o['y1'] > 0.1:
            if o['kind'] in ('door', 'gate'):
                xm = (o['x0'] + o['x1']) / 2
                kw = 0.14
                pc.box(o['x0'] - ext + g / 2, xm - kw - g / 2, o['y1'] + g / 2, top - g / 2, -t + 0.004, 0.02,
                       'hewn_b', 0.03)
                pc.box(xm + kw + g / 2, o['x1'] + ext - g / 2, o['y1'] + g / 2, top - g / 2, -t + 0.004, 0.02,
                       'hewn_b', 0.03)
                pc.box(xm - kw + g / 2, xm + kw - g / 2, o['y1'] - 0.06, top - g / 2 + 0.03, -t + 0.004, 0.045,
                       'hewn_a', 0.03)
            else:
                pc.box(o['x0'] - ext + g / 2, o['x1'] + ext - g / 2, o['y1'] + g / 2, top - g / 2, -t + 0.004, 0.02,
                       'hewn_b', 0.03)
        if o['kind'] == 'window':
            pc.box(o['x0'] - 0.12, o['x1'] + 0.12, bot + g / 2, o['y0'], -t + 0.05, 0.075, 'hewn_a', 0.025)
            window_frame(pc, o, -0.16)
        else:
            threshold(pc, o, t)
            door_frame(pc, o)
    for r in range(len(ys) - 1):
        ya, yb = ys[r], ys[r + 1]
        intervals = [(x0, x1)]
        jambs = []
        for (o, bot, top) in zones:
            if ya < top - 1e-6 and yb > bot + 1e-6:
                if ya < o['y1'] - 1e-6 and yb > o['y0'] + 1e-6:
                    intervals = minus(intervals, (o['x0'], o['x1']))
                    jambs += [o['x0'], o['x1']]
                else:
                    intervals = minus(intervals, (o['x0'] - 0.16, o['x1'] + 0.16))
        for (a, b) in intervals:
            for (c, d) in split_tent(a, b, ya, ceil):
                x = c
                first = rng.uniform(0.25, 0.6)
                while x < d - 0.05:
                    w = first if x == c else rng.uniform(0.36, 0.7)
                    if d - (x + w) < 0.24:
                        w = d - x
                    bx0, bx1 = x + g / 2, x + w - g / 2
                    jamb = any(abs(bx0 - g / 2 - j) < 1e-6 or abs(bx1 + g / 2 - j) < 1e-6 for j in jambs)
                    zf = rng.uniform(-0.004, 0.014)
                    zb = -t + 0.004 if jamb else -0.075
                    top = (lambda xx, zz: ceil(xx) - g / 2) if ceil else None
                    pc.box(bx0, bx1, ya + g / 2, yb - g / 2, zb, zf, rng.choice(STONE_SW), 0.028, top=top)
                    x += w


def stone_corner(pc, H=H, inner=False, t=T['stone']):
    rng = pc.rng
    ys = courses(rng, H, 0.32, 0.42)
    g = 0.024
    for r in range(len(ys) - 1):
        if inner:
            a = b = t
        else:
            a, b = (0.66, 0.44) if r % 2 == 0 else (0.44, 0.66)
        pc.box(-a, 0.04, ys[r] + g / 2, ys[r + 1] - g / 2, -b, 0.04, rng.choice(['hewn_b', 'hewn_c', 'stone_a']),
               0.03)


# ------------------------------------------------------------------ фахверк
TW = 0.16  # ширина бруса каркаса


def member(pc, x0, x1, y0, y1, grain, ceil=None):
    top = (lambda x, z: ceil(x)) if ceil else None
    sw = pc.rng.choice(['timber_a', 'timber_a', 'timber_b'])
    pc.box(x0, x1, y0, y1, -0.08, 0.014, sw, 0.018, grain=grain, top=top)


def brace(pc, L, R, ya, yb, rising=True, w=0.15):
    ang = math.atan2(yb - ya, R - L)
    bw = min(w / max(math.sin(ang), 0.2), (R - L) * 0.45)
    z0, z1 = -0.08, 0.01
    if rising:
        lo = (L, L + bw)
        hi = (R - bw, R)
    else:
        lo = (R - bw, R)
        hi = (L, L + bw)
    P = []
    for k, z in enumerate((z0, z1)):
        for j, (y, xs) in enumerate(((ya, lo), (yb, hi))):
            for i in (0, 1):
                P.append((xs[i], y, z))
    sw = pc.rng.choice(['timber_a', 'timber_b'])
    pc.hexa(P, sw, 0.016, 1, grain='b')


def timber_wall(pc, x0, x1, H, openings, ceil=None, t=T['timber']):
    rng = pc.rng
    plaster = rng.choice(['plaster_a', 'plaster_b'])
    slab(pc, x0, x1, H, openings, -t, -0.03, {'c+': plaster, 'c-': 'plaster_in', '*': 'plaster_in'}, ceil)
    if ceil is not None:
        timber_gable(pc, x0, x1, ceil)
        return
    plate = 0.18
    # нижний брус (с разрывом под двери) и верхний брус
    sill = [(x0, x1)]
    for o in openings:
        if o['y0'] < 0.01:
            sill = minus(sill, (o['x0'], o['x1']))
    for (a, b) in sill:
        member(pc, a, b, 0, plate, 'a')
    member(pc, x0, x1, H - plate, H, 'a')
    # стойки: краевые половинки, у проёмов, в середине глухой стены
    posts = [(x0, x0 + TW / 2), (x1 - TW / 2, x1)]
    for o in openings:
        posts += [(o['x0'] - TW, o['x0']), (o['x1'], o['x1'] + TW)]
    if not openings:
        posts.append((-TW / 2, TW / 2))
    posts.sort()
    for (a, b) in posts:
        y0 = 0.0 if any(o['y0'] < 0.01 and (abs(b - o['x0']) < 1e-6 or abs(a - o['x1']) < 1e-6) for o in openings) \
            else plate
        member(pc, a, b, y0, H - plate, 'b')
    for o in openings:
        member(pc, o['x0'], o['x1'], o['y1'], o['y1'] + 0.15, 'a')  # ригель над проёмом
        if o['kind'] == 'window':
            member(pc, o['x0'], o['x1'], o['y0'] - 0.15, o['y0'], 'a')
            pc.box(o['x0'] - 0.1, o['x1'] + 0.1, o['y0'] - 0.05, o['y0'], -0.1, 0.07, 'timber_b', 0.012, grain='a')
            window_frame(pc, o, -0.12, 'timber_b')
        else:
            threshold(pc, o, t)
            door_frame(pc, o)
    # поля между стойками: ригель посередине и раскосы
    mid0, mid1 = 1.36, 1.5
    if H < 2:
        mid0 = mid1 = None
    for p in range(len(posts) - 1):
        L, R = posts[p][1], posts[p + 1][0]
        if R - L < 0.3:
            continue
        if any(o['x0'] >= L - 1e-6 and o['x1'] <= R + 1e-6 for o in openings):
            continue
        toward_center = (L + R) / 2 < 0
        if mid0 is None:
            brace(pc, L, R, plate, H - plate, toward_center)
            continue
        member(pc, L, R, mid0, mid1, 'a')
        brace(pc, L, R, plate, mid0, toward_center)
        brace(pc, L, R, mid1, H - plate, not toward_center)


def timber_gable(pc, x0, x1, ceil):
    W, r = ceil.W, ceil.rise
    member(pc, x0, 0.0, 0, 0.16, 'a')
    member(pc, 0.0, x1, 0, 0.16, 'a')
    member(pc, -TW / 2, 0.0, 0.16, r, 'b', ceil)
    member(pc, 0.0, TW / 2, 0.16, r, 'b', ceil)
    # стропила по скату
    tn = ceil.tan
    d = 0.17
    for s in (-1, 1):
        xs = W / 2 - (0.16 + d) / tn
        xt = W / 2 - 0.16 / tn
        P = []
        for z in (-0.08, 0.014):
            for (y, xa, xb) in ((0.16, xs, xt), (r - d, 0.0, 0.0)):
                pass
        # углы: i — поперёк (низ/верх кромки), j — вдоль ската
        pts = {(0, 0): (s * xs, 0.16), (1, 0): (s * xt, 0.16), (0, 1): (s * TW / 2, r - d - TW / 2 * tn),
               (1, 1): (s * TW / 2, ceil(TW / 2))}
        for k, z in enumerate((-0.08, 0.014)):
            for j in (0, 1):
                for i in (0, 1):
                    x, y = pts[(i, j)]
                    P.append((x, y, z))
        pc.hexa(P, 'timber_a', 0.016, 1, grain='b')
    # ригель и подкосы
    yc = r * 0.42
    lim = ceil.lim(yc + 0.15) - 0.05
    if lim > 0.5:
        member(pc, -lim, -TW / 2, yc, yc + 0.15, 'a', ceil)
        member(pc, TW / 2, lim, yc, yc + 0.15, 'a', ceil)
        brace(pc, -lim + 0.15, -TW / 2, 0.16, yc, False)
        brace(pc, TW / 2, lim - 0.15, 0.16, yc, True)


def timber_corner(pc, H=H, inner=False, t=T['timber']):
    a = t if inner else t + 0.02
    pc.box(-a, 0.025, 0, H, -a, 0.025, 'timber_a', 0.025, grain='b')


# ------------------------------------------------------------------ доски
def wood_wall(pc, x0, x1, H, openings, ceil=None, t=T['wood']):
    rng = pc.rng
    slab(pc, x0, x1, H, openings, -t, -0.045, 'plank_in', ceil, grain='b')
    gable = ceil is not None
    yb0 = 0.0 if gable else 0.22
    yb1 = H if gable else H - 0.2
    if not gable:
        base = [(x0, x1)]
        for o in openings:
            if o['y0'] < 0.01:
                base = minus(base, (o['x0'] - 0.11, o['x1'] + 0.11))
        for (a, b) in base:
            pc.box(a, b, 0, 0.22, -0.075, 0.016, 'timber_a', 0.02, grain='a')
        pc.box(x0, x1, H - 0.2, H, -0.075, 0.016, 'timber_a', 0.02, grain='a')
    else:
        pc.box(x0, 0, 0, 0.14, -0.075, 0.016, 'timber_a', 0.02, grain='a')
        pc.box(0, x1, 0, 0.14, -0.075, 0.016, 'timber_a', 0.02, grain='a')
        yb0 = 0.14
    # вертикальные доски
    g = 0.014
    spans = [(x0, x1)] if not gable else [(x0, 0.0), (0.0, x1)]
    top = (lambda x, z: ceil(x)) if gable else None
    for (a, b) in spans:
        x = a
        while x < b - 0.04:
            w = rng.uniform(0.17, 0.26)
            if b - (x + w) < 0.12:
                w = b - x
            c, d = x + g / 2, x + w - g / 2
            segs = [(yb0, yb1)]
            for o in openings:
                if d > o['x0'] - 0.11 and c < o['x1'] + 0.11:
                    new = []
                    for (s0, s1) in segs:
                        lo, hi = o['y0'] - (0.11 if o['kind'] == 'window' else 0), o['y1'] + 0.11
                        if s0 < lo:
                            new.append((s0, min(s1, lo)))
                        if s1 > hi:
                            new.append((max(s0, hi), s1))
                    segs = new
            for (s0, s1) in segs:
                if s1 - s0 < 0.05:
                    continue
                if gable and ceil(c if c > 0 else d) < s0 + 0.06:
                    # доска целиком выше ската — обрежем по x
                    pass
                cc, dd = c, d
                if gable:
                    lim = ceil.lim(s0 + 0.05)
                    cc, dd = max(c, -lim), min(d, lim)
                    if dd - cc < 0.04:
                        continue
                zf = -0.008 + rng.uniform(0, 0.008)
                pc.box(cc, dd, s0, s1, -0.045, zf, rng.choice(['plank_a', 'plank_b', 'plank_b', 'plank_b', 'plank_c']),
                       0.012, grain='b', top=top)
            x += w
    if not gable and H > 2:
        # горизонтальная обвязка посередине (разрывается у проёмов)
        girt = [(x0, x1)]
        for o in openings:
            girt = minus(girt, (o['x0'] - 0.11, o['x1'] + 0.11))
        for (a, b) in girt:
            if b - a > 0.1:
                pc.box(a, b, 1.25, 1.4, -0.06, 0.018, 'timber_b', 0.016, grain='a')
    for o in openings:  # наличники
        cw = 0.11
        y0 = o['y0'] if o['kind'] == 'window' else THRESH
        pc.box(o['x0'] - cw, o['x0'], y0, o['y1'] + cw, -0.05, 0.026, 'timber_b', 0.014, grain='b')
        pc.box(o['x1'], o['x1'] + cw, y0, o['y1'] + cw, -0.05, 0.026, 'timber_b', 0.014, grain='b')
        pc.box(o['x0'], o['x1'], o['y1'], o['y1'] + cw, -0.05, 0.026, 'timber_b', 0.014, grain='a')
        if o['kind'] == 'window':
            pc.box(o['x0'] - 0.16, o['x1'] + 0.16, o['y0'] - 0.11, o['y0'], -0.08, 0.08, 'timber_a', 0.016,
                   grain='a')
            window_frame(pc, o, -0.12, 'plank_c')
        else:
            threshold(pc, o, t, 'timber_a')
            door_frame(pc, o)


def wood_corner(pc, H=H, inner=False, t=T['wood']):
    a = t + 0.01 if inner else t + 0.05
    pc.box(-a, 0.03, 0, H, -a, 0.03, 'timber_a', 0.035, grain='b')


WALL = {'stone': stone_wall, 'timber': timber_wall, 'wood': wood_wall}
CORNER = {'stone': stone_corner, 'timber': timber_corner, 'wood': wood_corner}


# ------------------------------------------------------------------ фундамент (камень, общий)
FOUND_TOP = 0.4
FOUND_BOTTOM = -1.0


def found_tile(pc):
    pc.box(-1, 1, FOUND_BOTTOM, FOUND_TOP - 0.05, -1, 1, 'stone_d', 0)
    rng = pc.rng
    x = -1.0
    while x < 1 - 1e-6:  # половицы
        w = 0.25
        pc.box(x + 0.004, x + w - 0.004, FOUND_TOP - 0.05, FOUND_TOP, -1, 1, rng.choice(['floor', 'plank_a']),
               0.006, grain='c')
        x += w


def found_edge(pc, corner=False):
    rng = pc.rng
    g = 0.024
    ys = [FOUND_BOTTOM, -0.35, 0.05, FOUND_TOP + 0.05]
    if corner:
        for r in range(len(ys) - 1):
            a, b = (0.62, 0.5) if r % 2 == 0 else (0.5, 0.62)
            pc.box(-a, 0.1, ys[r] + g / 2, ys[r + 1] - g / 2, -b, 0.1, rng.choice(['stone_b', 'stone_c', 'hewn_c']),
                   0.035)
        return
    for r in range(len(ys) - 1):
        x = -1.0
        first = rng.uniform(0.3, 0.7)
        while x < 1 - 0.05:
            w = first if x == -1.0 else rng.uniform(0.45, 0.8)
            if 1 - (x + w) < 0.3:
                w = 1 - x
            pc.box(x + g / 2, x + w - g / 2, ys[r] + g / 2, ys[r + 1] - g / 2, -0.5, 0.08 + rng.uniform(0, 0.02),
                   rng.choice(['stone_b', 'stone_c', 'stone_c', 'stone_d', 'hewn_d']), 0.035)
            x += w


def found_steps(pc):
    rng = pc.rng
    # две ступени к порогу 0.4 м; ширина 1.6 м — под дверь и ворота
    pc.box(-0.8, 0.8, -0.3, 0.27, 0.06, 0.44, rng.choice(['hewn_b', 'hewn_c']), 0.03)
    pc.box(-0.85, 0.85, -0.3, 0.13, 0.44, 0.8, rng.choice(['hewn_c', 'hewn_d']), 0.03)
