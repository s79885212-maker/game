"""Крыши: секции поперёк всего пролёта, по 2 м вдоль конька.

Пролёт D (4 или 6 м) — расстояние между внешними гранями длинных стен. Начало координат секции:
середина пролёта на уровне верха стен (y = 0), середина модуля по x. Скаты: на +z и −z.
Низ кровли проходит ровно через верхнее внешнее ребро стены: y = (D/2 − |z|)·tan(θ); свес 0,4 м.

Виды секций: mid (середина), end (торец с фронтоном: свес 0,4 м за торцевую стену в сторону +x),
hip (вальмовый торец: третий скат к +x; пролёт 4 м — один модуль, 6 м — два модуля, к −x).
Покрытия: thatch (солома, 40°), tile (черепица, 30°), shingle (дранка, 30°), slate (сланец, 30°).
"""
import math

import geo

OV = 0.4
DECK = 0.07
PITCH = {'thatch': 40, 'tile': 30, 'shingle': 30, 'slate': 30}


class Plane:
    """Скат: точка (u, v, k) → игра. v — вверх по скату от карниза, k — по нормали наружу.
    region(v) → (umin, umax) — ширина ската на высоте v."""

    def __init__(self, f, vmax, region, eave_dir):
        self.f, self.vmax, self.region, self.eave_dir = f, vmax, region, eave_dir


def side_plane(s, D, th, u0, u1, hip_xe=None, hip_x0=None):
    c, sn = math.cos(th), math.sin(th)
    ye = -OV * math.tan(th)
    ze = s * (D / 2 + OV)
    vmax = (D / 2 + OV) / c

    def f(u, v, k=0.0):
        return (u, ye + v * sn + k * c, ze - s * v * c + s * k * sn)

    def region(v):
        lo, hi = u0, u1
        if hip_xe is not None:
            hi = min(hi, hip_xe + OV - v * c)
        if hip_x0 is not None:
            lo = max(lo, hip_x0 - OV + v * c)
        return lo, hi
    return Plane(f, vmax, region, (1, 0, 0))


def hip_plane(D, th, xe):
    """Скат вальмы, смотрит на +x. u идёт вдоль z (от −z к +z)."""
    c, sn = math.cos(th), math.sin(th)
    ye = -OV * math.tan(th)
    vmax = (D / 2 + OV) / c

    def f(u, v, k=0.0):
        return (xe + OV - v * c + k * sn, ye + v * sn + k * c, -u)

    def region(v):
        w = D / 2 + OV - v * c
        return -w, w
    return Plane(f, vmax, region, (0, 0, -1))


# ---------------------------------------------------------------- общая сетка по скату
def strip(pc, pl, us, vs, k_of, uv_of, front=None, thick=0.0):
    """Полоса на скате: узлы us × vs (u обрезается по region(v)), высота k_of(u, v),
    UV — uv_of(i, j) → (u, v) атласа. front — толщина «лба» у нижней кромки (видимый торец)."""
    verts, faces, fuv = [], [], []
    idx = {}
    for j, v in enumerate(vs):
        lo, hi = pl.region(v)
        for i, u in enumerate(us):
            uu = min(max(u, lo), hi)
            idx[(i, j)] = len(verts)
            verts.append(pl.f(uu, v, k_of(uu, v)))
    for j in range(len(vs) - 1):
        for i in range(len(us) - 1):
            q = [idx[(i, j)], idx[(i + 1, j)], idx[(i + 1, j + 1)], idx[(i, j + 1)]]
            faces.append(q)
            fuv.append([uv_of(i, j, 0, 0), uv_of(i, j, 1, 0), uv_of(i, j, 1, 1), uv_of(i, j, 0, 1)])
    if front:
        v = vs[0]
        lo, hi = pl.region(v)
        base = len(verts)
        for i, u in enumerate(us):
            uu = min(max(u, lo), hi)
            verts.append(pl.f(uu, v, k_of(uu, v) - front))
        for i in range(len(us) - 1):
            q = [base + i, base + i + 1, idx[(i + 1, 0)], idx[(i, 0)]]
            faces.append(q)
            fuv.append([uv_of(i, 0, 0, 0), uv_of(i, 0, 1, 0), uv_of(i, 0, 1, 0), uv_of(i, 0, 0, 0)])
    pc.add_mesh(verts, faces, fuv)


def deck(pc, pl, k0=0.0):
    """Обрешётка: плита под покрытием (низ — ровно по линии кровли), обрезана по region."""
    us_lo, us_hi = pl.region(0)
    vs = [0, pl.vmax]
    verts, faces, fuv = [], [], []
    pts = []
    for v in vs:
        lo, hi = pl.region(v)
        pts.append((lo, v))
        pts.append((hi, v))
    poly = [pts[0], pts[1], pts[3], pts[2]]  # трапеция/треугольник
    for k in (k0, k0 + DECK):
        for (u, v) in poly:
            verts.append(pl.f(u, v, k))
    bot = [3, 2, 1, 0]
    top = [4, 5, 6, 7]
    r = 'plank_in'
    faces += [bot, top]
    fuv += [[geo.uvr(r, 0, 1), geo.uvr(r, 1, 1), geo.uvr(r, 1, 0), geo.uvr(r, 0, 0)],
            [geo.uvr(r, 0, 0), geo.uvr(r, 1, 0), geo.uvr(r, 1, 1), geo.uvr(r, 0, 1)]]
    # кромки (карниз и бока)
    for a, b in ((0, 1), (1, 2), (3, 0)):
        faces.append([a, b, b + 4, a + 4])
        fuv.append([geo.uvr('timber_b', 0, 0), geo.uvr('timber_b', 1, 0), geo.uvr('timber_b', 1, 1),
                    geo.uvr('timber_b', 0, 1)])
    pc.add_mesh(verts, faces, fuv, smooth=False)


def uv_tile(names, rng, cells):
    """Своя клетка атласа на каждую черепицу/дранку: cells[(i_tile, j_row)] → имя."""
    def get(key):
        if key not in cells:
            cells[key] = rng.choice(names)
        return cells[key]
    return get


# ---------------------------------------------------------------- покрытия
def cover_tile(pc, pl, phase_u=0.0):
    """Желобчатая черепица рядами: волна поперёк ската, нижняя кромка приподнята."""
    rng = pc.rng
    row, over, w = 0.34, 0.06, 0.25
    seg = 3
    nrows = int(math.ceil((pl.vmax - 0.12) / row))
    lo0, hi0 = pl.region(0)
    n0 = math.floor((lo0 - phase_u) / w)
    n1 = math.ceil((hi0 - phase_u) / w)
    us = [phase_u + (n0 * seg + t) * w / seg for t in range((n1 - n0) * seg + 1)]
    cells = {}
    pick = uv_tile(['tile_a'] * 12 + ['tile_c', 'tile_c', 'tile_b'], rng, cells)
    for r in range(nrows):
        v0 = r * row
        v1 = min(v0 + row + over, pl.vmax - 0.02)
        if v1 - v0 < 0.08:
            continue
        lift = 0.045

        def k_of(u, v, v0=v0, v1=v1):
            ph = ((u - phase_u) % w) / w
            wave = 0.055 * abs(math.sin(math.pi * ph))
            t = (v - v0) / (v1 - v0)
            return DECK + 0.01 + wave + lift * (1 - t)

        vs = [v0, v1]

        def uv_of(i, j, ci, cj, r=r):
            tile = (n0 * seg + i) // seg
            name = pick((tile, r))
            fu = ((i % seg) + ci) / seg
            return geo.uvr(name, fu, [0.05, 0.95][j + cj])
        strip(pc, pl, us, vs, k_of, uv_of, front=0.035)


def cover_shingle(pc, pl, names, row=0.22, wmin=0.15, wmax=0.3, thick=0.03):
    """Дранка/сланец: отдельные пластины со сдвигом рядов, нижняя кромка неровная."""
    rng = pc.rng
    nrows = int(math.ceil((pl.vmax - 0.1) / row))
    lo0, hi0 = pl.region(0)
    for r in range(nrows):
        v0 = r * row - rng.uniform(0, 0.025)
        v0 = max(0.0, v0)
        v1 = min(r * row + row * 1.7, pl.vmax - 0.02)
        if v1 - v0 < 0.06:
            continue
        lo, hi = pl.region(v0)
        u = lo0 + (rng.uniform(0, wmax) if r % 2 else 0) - wmax
        while u < hi0:
            w = rng.uniform(wmin, wmax)
            a, b = u + 0.008, u + w - 0.008
            u += w
            if b < lo0 - 0.01 or a > hi0:
                continue
            vlo = v0 + rng.uniform(-0.02, 0.0) if v0 > 0 else 0.0
            name = rng.choice(names)
            lift = 0.035

            def k_of(uu, vv, vlo=vlo, v1=v1):
                t = (vv - vlo) / max(v1 - vlo, 1e-3)
                return DECK + 0.005 + thick + lift * (1 - t)

            def uv_of(i, j, ci, cj, name=name):
                return geo.uvr(name, ci, cj)
            # верх и лоб пластины; бока закрыты соседями и рядом выше
            strip(pc, pl, [a, b], [vlo, v1], k_of, uv_of, front=thick)


def cover_thatch(pc, pl, phase_u=0.0):
    """Солома: толстые слои внахлёст, нижняя кромка волнистая и скруглённая."""
    rng = pc.rng
    layer = 0.62
    nrows = int(math.ceil((pl.vmax - 0.2) / layer))
    lo0, hi0 = pl.region(0)
    step = 0.15
    n0 = math.floor((lo0 - phase_u) / step)
    n1 = math.ceil((hi0 - phase_u) / step)
    us = [phase_u + i * step for i in range(n0, n1 + 1)]
    names = ['thatch_a', 'thatch_b', 'thatch_a']
    for r in range(nrows):
        v0 = r * layer
        v1 = min(v0 + layer * 1.6, pl.vmax)
        base = 0.08 + 0.045 * r
        thick = 0.2
        name = names[r % 3]

        def edge(u, r=r):
            # волнистая кромка — от мирового u, чтобы соседние секции совпадали
            return 0.035 * math.sin(u * 7.3 + r * 1.7) + 0.025 * math.sin(u * 17.1 + r)

        prof = [(0.0, -0.11), (0.03, -0.03), (0.09, 0.0), (0.25, 0.0), (1.0, 0.0)]

        def k_of(u, v, v0=v0, v1=v1, base=base):
            e = edge(u)
            t = v - (v0 + e)
            span = v1 - v0
            if t <= 0.0:
                bump = -0.11
            elif t < 0.03:
                bump = -0.11 + 0.08 * t / 0.03
            elif t < 0.09:
                bump = -0.03 + 0.03 * (t - 0.03) / 0.06
            else:
                bump = 0.0
            tt = max(0.0, min(1.0, t / max(span, 1e-3)))
            return DECK + base + thick * (1 - tt) * 0.35 + bump + 0.06

        verts_v = [v0 + 0.0, v0 + 0.03, v0 + 0.09, v0 + 0.3, v1]

        # кромка волнистая: сдвигаем узлы по v на edge(u) — делаем сетку вручную
        verts, faces, fuv = [], [], []
        idx = {}
        for j, vv in enumerate(verts_v):
            for i, u in enumerate(us):
                v = vv + edge(u) if j < 3 else vv
                v = max(0.0, min(v, pl.vmax))
                lo, hi = pl.region(v)
                uu = min(max(u, lo), hi)
                idx[(i, j)] = len(verts)
                verts.append(pl.f(uu, v, k_of(u, v)))
        for j in range(len(verts_v) - 1):
            for i in range(len(us) - 1):
                faces.append([idx[(i, j)], idx[(i + 1, j)], idx[(i + 1, j + 1)], idx[(i, j + 1)]])
                cu0 = ((i % 4) / 4)
                cu1 = cu0 + 1 / 4
                cv = [0.0, 0.08, 0.2, 0.45, 1.0]
                fuv.append([geo.uvr(name, cu0, 1 - cv[j]), geo.uvr(name, cu1, 1 - cv[j]),
                            geo.uvr(name, cu1, 1 - cv[j + 1]), geo.uvr(name, cu0, 1 - cv[j + 1])])
        pc.add_mesh(verts, faces, fuv)
    return 0.08 + 0.045 * (nrows - 1) + 0.2 * 0.35 + DECK + 0.06


# ---------------------------------------------------------------- коньки, вальмы, ветровые доски
def sweep(pc, A, B, up, side, profile, name, segs_along=1, closed_ends=True, uv_len=1.0):
    """Протяжка профиля (список (s, t): s — вбок, t — вверх) вдоль отрезка A→B."""
    A = [A[0], A[1], A[2]]
    verts, faces, fuv = [], [], []
    n = len(profile)
    for a in range(segs_along + 1):
        t = a / segs_along
        P = [A[i] + (B[i] - A[i]) * t for i in range(3)]
        for (s, h) in profile:
            verts.append(tuple(P[i] + side[i] * s + up[i] * h for i in range(3)))
    for a in range(segs_along):
        for p in range(n - 1):
            i0 = a * n + p
            faces.append([i0, i0 + 1, i0 + n + 1, i0 + n])
            fuv.append([geo.uvr(name, a / segs_along, p / (n - 1)), geo.uvr(name, a / segs_along, (p + 1) / (n - 1)),
                        geo.uvr(name, (a + 1) / segs_along, (p + 1) / (n - 1)),
                        geo.uvr(name, (a + 1) / segs_along, p / (n - 1))])
    if closed_ends:
        for a in (0, segs_along):
            ring = [a * n + p for p in range(n)]
            if a == 0:
                ring = ring[::-1]
            faces.append(ring)
            fuv.append([geo.uvr(name, 0.5 + 0.4 * profile[p][0] / 0.3, 0.5 + 0.4 * profile[p][1] / 0.3)
                        for p in range(n)][::(-1 if a == 0 else 1)])
    pc.add_mesh(verts, faces, fuv)


def norm(v):
    l = math.sqrt(sum(c * c for c in v))
    return tuple(c / l for c in v)


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def ridge_cap(pc, mat, A, B, up, th, closed=True):
    d = norm(tuple(B[i] - A[i] for i in range(3)))
    side = norm(cross(up, d))
    if mat == 'thatch':
        r = 0.3
        prof = [(-0.34, -0.14), (-0.29, -0.02), (-0.18, 0.08), (0, 0.12), (0.18, 0.08), (0.29, -0.02), (0.34, -0.14)]
        L = math.dist(A, B)
        n = max(1, int(L / 0.5))
        sweep(pc, A, B, up, side, prof, 'thatch_ridge', n, closed_ends=closed)
        # перевязки поверх валика
        for t in [i / n + 0.5 / n for i in range(n)]:
            P = tuple(A[i] + (B[i] - A[i]) * t for i in range(3))
            Q = tuple(P[i] + d[i] * 0.05 for i in range(3))
            band = [(s * 1.04, h + 0.012) for (s, h) in prof[1:-1]]
            sweep(pc, P, Q, up, side, band, 'timber_b', 1, closed_ends=False)
    elif mat == 'tile':
        # полукруглые коньковые черепицы по 0,4 м внахлёст
        L = math.dist(A, B)
        n = max(1, int(round(L / 0.38)))
        prof = [(math.cos(a) * 0.13, math.sin(a) * 0.1) for a in [math.pi * i / 6 for i in range(7)]]
        prof = [(-0.15, -0.03)] + prof[::-1] + [(0.15, -0.03)]
        prof = [(s, h) for (s, h) in prof]
        prof.sort(key=lambda p: p[0])
        for i in range(n):
            t0, t1 = i / n, (i + 1) / n + 0.03
            P = tuple(A[k] + (B[k] - A[k]) * t0 for k in range(3))
            Q = tuple(A[k] + (B[k] - A[k]) * min(t1, 1.0) for k in range(3))
            sc = 1.0 + 0.08 * (i % 2)
            pr = [(s * sc, h * sc + 0.03) for (s, h) in prof]
            sweep(pc, P, Q, up, side, pr, 'tile_ridge', 1)
    else:
        name = 'timber_a' if mat == 'shingle' else 'iron'
        a = math.radians(PITCH[mat])
        w = 0.2
        prof = [(-w * math.cos(a), -w * math.sin(a)), (-w * math.cos(a), -w * math.sin(a) + 0.035), (0, 0.05),
                (w * math.cos(a), -w * math.sin(a) + 0.035), (w * math.cos(a), -w * math.sin(a))]
        sweep(pc, A, B, up, side, prof, name, 1, closed_ends=closed)


def rafter_tails(pc, pl, us, th):
    """Концы стропил под свесом."""
    c, sn = math.cos(th), math.sin(th)
    vmax = OV / c + 0.02
    for u in us:
        lo, hi = pl.region(vmax)
        if u - 0.06 < lo or u + 0.06 > hi:
            continue
        P = []
        for k_ in (0, 1):
            for j, v in enumerate((0.03, vmax)):
                for i in (0, 1):
                    uu = u - 0.05 + 0.1 * i
                    kk = -0.13 if k_ == 0 else -0.0
                    P.append(pl.f(uu, v, kk))
        # углы: i — вдоль u, j — вдоль v, k — по нормали
        PP = [P[k_ * 4 + j * 2 + i] for k_ in (0, 1) for j in (0, 1) for i in (0, 1)]
        pc.hexa(PP, 'timber_a', 0.012, 1, grain='b')


def fascia(pc, pl, mat):
    lo, hi = pl.region(0)
    P = []
    for k_, kk in enumerate((-0.16, DECK + 0.02)):
        for j, v in enumerate((0.0, 0.05)):
            for i, u in enumerate((lo, hi)):
                P.append(pl.f(u, v - 0.05 * (1 - j) * 0 - (0.05 if j == 0 else 0), kk))
    pc.hexa(P, 'timber_b', 0.012, 1, grain='a')


def barge(pc, D, th, x, top_k):
    """Ветровые доски по торцу (x — внешняя плоскость торцевого свеса)."""
    c, sn = math.cos(th), math.sin(th)
    for s in (-1, 1):
        pl = side_plane(s, D, th, -10, 10)
        P = []
        for k_, kk in enumerate((-0.12, top_k)):
            for j, v in enumerate((0.0, pl.vmax)):
                for i, xx in enumerate((x - 0.06, x)):
                    P.append(pl.f(xx, v, kk))
        pc.hexa(P, 'timber_b', 0.015, 1, grain='b')


# ---------------------------------------------------------------- сборка секции
def section(pc, mat, D, kind, length=1):
    """kind: 'mid' | 'end' | 'hip' | 'lean'. Секция по x от −1 до 1 (hip 6 м — от −3 до 1)."""
    th = math.radians(PITCH[mat])
    tn = math.tan(th)
    if kind == 'lean':
        return lean(pc, mat)
    x0, x1 = -1.0, 1.0
    xe = 1.0
    planes = []
    if kind == 'mid':
        planes = [side_plane(s, D, th, x0, x1) for s in (1, -1)]
    elif kind == 'end':
        planes = [side_plane(s, D, th, x0, x1 + OV + 0.05) for s in (1, -1)]
    elif kind == 'hip':
        x0 = 1.0 - 2.0 * math.ceil((D / 2) / 2.0)
        planes = [side_plane(s, D, th, x0, 99, hip_xe=xe) for s in (1, -1)] + [hip_plane(D, th, xe)]
    for pl in planes:
        deck(pc, pl)
    # покрытие
    top = DECK + 0.11
    for pl in planes:
        if mat == 'tile':
            cover_tile(pc, pl)
        elif mat == 'shingle':
            cover_shingle(pc, pl, ['shingle_wood', 'shingle_wood', 'shingle_wood2'])
        elif mat == 'slate':
            cover_shingle(pc, pl, ['shingle_a', 'shingle_b', 'shingle_c'], row=0.2, wmin=0.2, wmax=0.34,
                          thick=0.025)
        else:
            top = cover_thatch(pc, pl)
        if mat != 'thatch':
            us = [u for u in [x0 + 0.25 + 0.5 * i for i in range(int((x1 - x0) / 0.5) + 2)]]
            if pl.eave_dir == (1, 0, 0):
                rafter_tails(pc, pl, us, th)
            else:
                rafter_tails(pc, pl, [-D / 2 + 0.25 + 0.5 * i for i in range(int(D / 0.5))], th)
            fascia(pc, pl, mat)
    # конёк
    yr = (D / 2) * tn
    up = (0, 1, 0)
    cap_k = {'thatch': top - 0.1, 'tile': DECK + 0.09, 'shingle': DECK + 0.06, 'slate': DECK + 0.05}[mat]
    lift = cap_k / math.cos(th)
    if kind == 'mid':
        ridge_cap(pc, mat, (x0, yr + lift, 0), (x1, yr + lift, 0), up, th, closed=False)
    elif kind == 'end':
        ridge_cap(pc, mat, (x0, yr + lift, 0), (x1 + OV + 0.02, yr + lift, 0), up, th)
        barge(pc, D, th, x1 + OV, (DECK + 0.1) if mat == 'thatch' else cap_k + 0.03)
    else:
        xr = xe + OV - (D / 2 + OV)
        # вальма: точка конька (xr, yr) и углы свеса
        if xr > x0 + 1e-6:
            ridge_cap(pc, mat, (x0, yr + lift, 0), (xr, yr + lift, 0), up, th)
        ye = -OV * tn
        for s in (1, -1):
            A = (xe + OV, ye + lift * 0.9, s * (D / 2 + OV))
            B = (xr, yr + lift, 0)
            nu = norm((math.sin(th), math.cos(th) * 2, s * math.sin(th)))
            ridge_cap(pc, mat, B, A, nu, th)
    pc.meta.update(span=D, pitch=PITCH[mat], kind=kind, ridge=round(yr, 3))


def lean(pc, mat):
    """Односкатный навес 2×2 м, уклон 20°: высокий край у стены (z = 0, y = 0), низкий — над балкой z = 2."""
    th = math.radians(20)
    c, sn = math.cos(th), math.sin(th)
    vmax = (2.0 + OV) / c
    ye = -(2.0 + OV) * math.tan(th)

    def f(u, v, k=0.0):
        return (u, ye + v * sn + k * c, 2.0 + OV - v * c + k * sn)
    pl = Plane(f, vmax, lambda v: (-1.0, 1.0), (1, 0, 0))
    deck(pc, pl)
    if mat == 'tile':
        cover_tile(pc, pl)
    elif mat == 'shingle':
        cover_shingle(pc, pl, ['shingle_wood', 'shingle_wood', 'shingle_wood2'])
    elif mat == 'slate':
        cover_shingle(pc, pl, ['shingle_a', 'shingle_b', 'shingle_c'], row=0.2, wmin=0.2, wmax=0.34, thick=0.025)
    else:
        cover_thatch(pc, pl)
    fascia(pc, pl, mat)
    # примыкание к стене
    pc.box(-1, 1, -0.02, 0.16, -0.02, 0.08, 'timber_b', 0.015, grain='a')
    pc.meta.update(pitch=20, kind='lean')
