"""Мелкие детали: двери и ворота (открываются в игре), ставни, ящик с цветами, труба, балкон,
вывески, столб и балка навеса, перекрытие этажа."""
import math

import geo
import walls


def cyl(pc, cx, cy, cz, r, h, sw, n=10, r_top=None, cap=True):
    r_top = r if r_top is None else r_top
    verts, faces, fuv = [], [], []
    for k, (y, rr) in enumerate(((cy, r), (cy + h, r_top))):
        for i in range(n):
            a = 2 * math.pi * i / n
            verts.append((cx + rr * math.cos(a), y, cz + rr * math.sin(a)))
    for i in range(n):
        j = (i + 1) % n
        faces.append([i, j, n + j, n + i])
        fuv.append([geo.uvr(sw, i / n, 0), geo.uvr(sw, (i + 1) / n, 0), geo.uvr(sw, (i + 1) / n, 1),
                    geo.uvr(sw, i / n, 1)])
    if cap:
        faces.append(list(range(n, 2 * n))[::-1])
        fuv.append([geo.uvr(sw, 0.5 + 0.4 * math.cos(2 * math.pi * i / n), 0.5 + 0.4 * math.sin(2 * math.pi * i / n))
                    for i in range(n)][::-1])
    pc.add_mesh(verts, faces, fuv)


def ring(pc, cx, cy, cz, R, r, sw, n=10, m=5, axis='z'):
    verts, faces, fuv = [], [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        for j in range(m):
            b = 2 * math.pi * j / m
            d = R + r * math.cos(b)
            p = (d * math.cos(a), d * math.sin(a), r * math.sin(b))
            if axis == 'z':
                verts.append((cx + p[0], cy + p[1], cz + p[2]))
            else:
                verts.append((cx + p[2], cy + p[1], cz + p[0]))
    for i in range(n):
        for j in range(m):
            a = i * m + j
            b = ((i + 1) % n) * m + j
            c = ((i + 1) % n) * m + (j + 1) % m
            d = i * m + (j + 1) % m
            faces.append([a, b, c, d])
            fuv.append([geo.uvr(sw, 0.2, 0.2), geo.uvr(sw, 0.8, 0.2), geo.uvr(sw, 0.8, 0.8), geo.uvr(sw, 0.2, 0.8)])
    pc.add_mesh(verts, faces, fuv)


# ------------------------------------------------------------------ двери
def leaf(pc, W, Hh, sw_boards=('door_a', 'door_a', 'plank_b'), handle=True, hinge_x=0.0):
    """Полотно из досок с планками и раскосом с обеих сторон. Петли — у x = 0."""
    rng = pc.rng
    n = max(3, round(W / 0.2))
    bw = W / n
    for i in range(n):
        pc.box(i * bw + 0.004, (i + 1) * bw - 0.004, 0, Hh, -0.022, 0.022, rng.choice(sw_boards), 0.008, grain='b')
    bands = [0.22, Hh / 2, Hh - 0.3]
    for side in (1, -1):
        z0, z1 = (0.022, 0.045) if side > 0 else (-0.045, -0.022)
        for y in bands:
            pc.box(0.05, W - 0.05, y - 0.07, y + 0.07, z0, z1, 'timber_a', 0.01, grain='a')
        for (ya, yb) in ((bands[0] + 0.07, bands[1] - 0.07), (bands[1] + 0.07, bands[2] - 0.07)):
            walls_brace_leaf(pc, 0.06, W - 0.06, ya, yb, z0, z1)
        # кованые петли поверх планок
        for y in bands:
            zz0, zz1 = (z1, z1 + 0.008) if side > 0 else (z0 - 0.008, z0)
            pc.box(0.0, W * 0.62, y - 0.03, y + 0.03, zz0, zz1, 'iron', 0.004)
    if handle:
        ring(pc, W - 0.14, Hh * 0.47, 0.065, 0.06, 0.012, 'iron_light', n=10, m=4)
        pc.box(W - 0.17, W - 0.11, Hh * 0.47 + 0.04, Hh * 0.47 + 0.1, 0.045, 0.06, 'iron', 0.006)
        ring(pc, W - 0.14, Hh * 0.47, -0.065, 0.06, 0.012, 'iron_light', n=10, m=4)


def walls_brace_leaf(pc, L, R, ya, yb, z0, z1, w=0.11):
    ang = math.atan2(yb - ya, R - L)
    bw = w / max(math.sin(ang), 0.2)
    P = []
    for z in (z0, z1):
        for (y, xs) in ((ya, (L, L + bw)), (yb, (R - bw, R))):
            for x in xs:
                P.append((x, y, z))
    pc.hexa(P, 'timber_a', 0.008, 1, grain='b')


def door(pc):
    leaf(pc, 1.0, 2.1)
    pc.meta.update(hinge='x=0 (левый край), полотно вдоль +x', size=[1.0, 2.1])


def gate_leaf(pc):
    leaf(pc, 0.75, 2.5, ('door_b', 'door_b', 'door_a'), handle=True)
    pc.meta.update(hinge='x=0', size=[0.75, 2.5])


# ------------------------------------------------------------------ окна
def shutters(pc, open_=True, sw='door_b'):
    o = walls.WINDOW
    w = (o['x1'] - o['x0']) / 2 + 0.02
    z0, z1 = 0.03, 0.065
    panels = ([(o['x0'] - w - 0.02, o['x0'] - 0.02), (o['x1'] + 0.02, o['x1'] + w + 0.02)] if open_
              else [(o['x0'] - 0.02, o['x0'] + w - 0.02), (o['x1'] - w + 0.02, o['x1'] + 0.02)])
    y0, y1 = o['y0'] - 0.02, o['y1'] + 0.02
    for (a, b) in panels:
        n = 3
        bw = (b - a) / n
        for i in range(n):
            pc.box(a + i * bw + 0.003, a + (i + 1) * bw - 0.003, y0, y1, z0, z1 - 0.012, sw, 0.006, grain='b')
        for y in (y0 + 0.18, y1 - 0.18):
            pc.box(a + 0.03, b - 0.03, y - 0.05, y + 0.05, z1 - 0.012, z1 + 0.006, sw, 0.008, grain='a')
            hx = (a, a + 0.22) if (a < o['x0'] and open_) or (not open_ and a < 0) else (b - 0.22, b)
            if open_:
                hx = (b - 0.22, b + 0.03) if a < 0 else (a - 0.03, a + 0.22)
            else:
                hx = (a - 0.02, a + 0.22) if a < 0 else (b - 0.22, b + 0.02)
            pc.box(hx[0], hx[1], y - 0.025, y + 0.025, z1 + 0.006, z1 + 0.014, 'iron', 0.003)
        # вырез-сердечко заменён ромбом из тёмной доски (без сквозной дыры)
        cx, cy = (a + b) / 2, (y0 + y1) / 2 + 0.1
        P = []
        for z in (z1 - 0.013, z1 - 0.011):
            for (yy, xs) in ((cy - 0.08, (cx - 0.001, cx + 0.001)), (cy + 0.08, (cx - 0.001, cx + 0.001))):
                pass
        pc.box(cx - 0.05, cx + 0.05, cy - 0.05, cy + 0.05, z1 - 0.013, z1 - 0.01, 'soot', 0.0)


def flower_box(pc):
    o = walls.WINDOW
    y0 = o['y0'] + 0.0
    pc.box(-0.5, 0.5, y0 + 0.01, y0 + 0.19, 0.06, 0.3, 'door_b', 0.015, grain='a')
    for x in (-0.38, 0.38):  # кронштейны
        pc.box(x - 0.025, x + 0.025, y0 - 0.2, y0 + 0.01, 0.04, 0.27, 'iron', 0.006)
    rng = pc.rng
    # шапка из цветов и листьев
    verts, faces, fuv = [], [], []
    nx, nz = 9, 3
    for j in range(nz + 1):
        for i in range(nx + 1):
            x = -0.47 + 0.94 * i / nx
            z = 0.08 + 0.2 * j / nz
            edge = i in (0, nx) or j in (0, nz)
            h = y0 + 0.19 + (0.02 if edge else rng.uniform(0.08, 0.17))
            verts.append((x, h, z))
    names = ['flower_red', 'flower_yel', 'leaf']
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append([a, a + 1, a + nx + 2, a + nx + 1])
            nm = names[(i // 3 + j) % 3] if (i + j) % 4 else 'leaf'
            fuv.append([geo.uvr(nm, 0, 0), geo.uvr(nm, 1, 0), geo.uvr(nm, 1, 1), geo.uvr(nm, 0, 1)])
    # обратная сторона шапки, чтобы не было дыр сбоку
    pc.add_mesh(verts, faces, fuv)


# ------------------------------------------------------------------ труба
def chimney(pc, h=3.6):
    rng = pc.rng
    w, d = 0.8, 0.62
    y = 0.0
    r = 0
    g = 0.02
    while y < h - 0.5:
        ch = rng.uniform(0.28, 0.36)
        e = 0.02 if r % 2 else 0.0
        pc.box(-w / 2 - e + g, w / 2 + e - g, y + g / 2, y + ch - g / 2, -d / 2 - e + g, d / 2 + e - g,
               rng.choice(['stone_a', 'stone_b', 'hewn_c', 'stone_b']), 0.025)
        pc.box(-w / 2 + 0.04, w / 2 - 0.04, y, y + ch, -d / 2 + 0.04, d / 2 - 0.04, 'mortar', 0)
        y += ch
        r += 1
    pc.box(-w / 2 - 0.08, w / 2 + 0.08, y, y + 0.14, -d / 2 - 0.08, d / 2 + 0.08, 'hewn_b', 0.03)
    pc.box(-w / 2 + 0.06, w / 2 - 0.06, y + 0.14, y + 0.16, -d / 2 + 0.06, d / 2 - 0.06, 'soot', 0)
    cyl(pc, -0.16, y + 0.14, 0, 0.11, 0.3, 'tile_b', n=10, r_top=0.09)
    cyl(pc, 0.16, y + 0.14, 0, 0.1, 0.22, 'tile_c', n=10, r_top=0.085)
    pc.meta.update(height=round(y + 0.44, 2))


# ------------------------------------------------------------------ балкон
def balcony(pc):
    rng = pc.rng
    D = 1.0
    # балки-консоли из стены и подкосы
    for x in (-0.85, 0.0, 0.85):
        pc.box(x - 0.07, x + 0.07, -0.26, -0.08, -0.3, D + 0.05, 'timber_a', 0.016, grain='c')
        P = []
        for z in (x - 0.06, x + 0.06):
            pass
        # подкос: от стены (низ) к концу балки
        pts = []
        for xx in (x - 0.055, x + 0.055):
            for (y, zz) in ((-1.0, 0.0), (-1.0, 0.13), (-0.26, D * 0.62), (-0.26, D * 0.62 + 0.17)):
                pts.append((xx, y, zz))
        # i — вдоль z (толщина), j — вдоль подкоса, k — по x
        P = [pts[0], pts[1], pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]]
        pc.hexa(P, 'timber_b', 0.012, 1, grain='b')
    # настил
    z = 0.0
    while z < D - 1e-6:
        pc.box(-1.0, 1.0, -0.08, 0.0, z + 0.004, z + 0.16 - 0.004, rng.choice(['plank_a', 'plank_b']), 0.008,
               grain='a')
        z += 0.16
    # перила
    rail_h = 1.0
    for (x, zz) in ((-0.97, D - 0.05), (0.97, D - 0.05), (-0.97, 0.02), (0.97, 0.02)):
        pc.box(x - 0.05, x + 0.05, 0, rail_h + 0.06, zz - 0.05, zz + 0.05, 'timber_a', 0.014, grain='b')
    pc.box(-1.0, 1.0, rail_h, rail_h + 0.08, D - 0.1, D, 'timber_a', 0.016, grain='a')
    for x in (-0.97, 0.97):
        pc.box(x - 0.045, x + 0.045, rail_h, rail_h + 0.08, 0.0, D - 0.1, 'timber_a', 0.016, grain='c')
    pc.box(-1.0, 1.0, 0.0, 0.08, D - 0.09, D - 0.01, 'timber_b', 0.01, grain='a')
    # балясины-доски с вырезом
    n = 11
    for i in range(n):
        x = -0.85 + 1.7 * i / (n - 1)
        pc.box(x - 0.055, x + 0.055, 0.08, rail_h, D - 0.07, D - 0.035, rng.choice(['plank_a', 'plank_c']), 0.01,
               grain='b')
    for x in (-0.97, 0.97):
        for i in range(4):
            zz = 0.18 + i * 0.2
            pc.box(x - 0.018, x + 0.018, 0.08, rail_h, zz - 0.055, zz + 0.055, 'plank_a', 0.008, grain='b')


# ------------------------------------------------------------------ вывеска
def sign(pc, sw='sign_tavern'):
    y = 2.45
    pc.box(-0.12, 0.12, y - 0.42, y + 0.12, 0.0, 0.04, 'iron', 0.01)  # накладка на стену
    pc.box(-0.025, 0.025, y + 0.02, y + 0.07, 0.0, 0.95, 'iron', 0.008)  # кронштейн
    P = []
    for x in (-0.022, 0.022):
        for (yy, zz) in ((y - 0.38, 0.04), (y - 0.3, 0.04), (y + 0.02, 0.7), (y + 0.07, 0.62)):
            P.append((x, yy, zz))
    P = [P[0], P[1], P[2], P[3], P[4], P[5], P[6], P[7]]
    pc.hexa(P, 'iron', 0.006, 1)
    ring(pc, 0.0, y + 0.18, 0.62, 0.1, 0.014, 'iron_light', n=12, m=4, axis='x')
    for zz in (0.32, 0.86):
        pc.box(-0.008, 0.008, y - 0.12, y + 0.02, zz - 0.008, zz + 0.008, 'iron', 0)
    pc.box(-0.03, 0.03, y - 0.66, y - 0.12, 0.26, 0.92, {'a+': sw, 'a-': sw, '*': 'timber_a'}, 0.012, grain='c')
    for (y0, y1, z0, z1) in ((y - 0.69, y - 0.66, 0.23, 0.95), (y - 0.12, y - 0.09, 0.23, 0.95),
                             (y - 0.69, y - 0.09, 0.23, 0.26), (y - 0.69, y - 0.09, 0.92, 0.95)):
        pc.box(-0.04, 0.04, y0, y1, z0, z1, 'timber_a', 0.008)


# ------------------------------------------------------------------ навес, перекрытие
POST_H = 2.05  # под односкатный навес: верх балки 2,27 = низ навеса над z = 2


def post(pc):
    pc.box(-0.17, 0.17, 0, 0.18, -0.17, 0.17, 'hewn_c', 0.03)
    pc.box(-0.1, 0.1, 0.18, POST_H, -0.1, 0.1, 'timber_a', 0.02, grain='b')
    # подкосы к балке вдоль x
    for s in (-1, 1):
        P = []
        for z in (-0.05, 0.05):
            for (y, xs) in ((POST_H - 0.55, (s * 0.1, s * 0.1)), (POST_H, (s * 0.1, s * 0.52))):
                pass
        pts = []
        for z in (-0.05, 0.05):
            for (y, x) in ((POST_H - 0.6, s * 0.1), (POST_H - 0.45, s * 0.1), (POST_H, s * 0.48), (POST_H, s * 0.62)):
                pts.append((x, y, z))
        # i — поперёк подкоса, j — вдоль, k — по z
        P = [pts[0], pts[1], pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]]
        if s < 0:
            P = [P[1], P[0], P[3], P[2], P[5], P[4], P[7], P[6]]
        pc.hexa(P, 'timber_b', 0.012, 1, grain='b')


def beam(pc):
    pc.box(-1.0, 1.0, POST_H, POST_H + 0.22, -0.11, 0.11, 'timber_a', 0.02, grain='a')


def floor_tile(pc):
    rng = pc.rng
    x = -1.0
    while x < 1 - 1e-6:
        pc.box(x + 0.004, x + 0.25 - 0.004, -0.05, 0.0, -1, 1, rng.choice(['floor', 'plank_a']), 0.006, grain='c')
        x += 0.25
    for xx in (-0.5, 0.5):
        pc.box(xx - 0.08, xx + 0.08, -0.3, -0.05, -1, 1, 'timber_a', 0.015, grain='c')
