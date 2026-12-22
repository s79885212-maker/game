"""Укрепления: донжон замка, городская стена, башня стены, надвратная башня, каменный мост."""
import math

import mason as M
from mason import Open, PI
from landmarks import coping
import geo

ST = 'castle'
QS = ('hewn_b', 'hewn_c', 'stone_a')
SL = lambda u, y, h=1.4: Open(u, .42, y, y + h, 0, .17, .3, 'soot')  # noqa: E731  бойница


# =================================================================== ДОНЖОН, 18 × 18
def castle_keep(pc):
    h = 7.6                                # полуширина тела; башни по углам доводят до пятна 18 × 18
    T = 19.5
    hall = lambda u: Open(u, 1.5, 8.6, 12.0, 1.35, .28, .5, M.tracery('glass_warm', bars=1, ring=False, sw='hewn_a'), n=6)  # noqa: E731
    small = lambda u, y: Open(u, .85, y, y + 1.3, .42, .22, .35, 'glass_warm')  # noqa: E731
    body = dict(M.STYLE[ST], row=(.72, .92), w=(1.1, 1.9))
    faces = {
        0: [hall(-3.6), hall(3.6), small(-4.0, 15.6), small(0, 15.6), small(4.0, 15.6)],
        90: [hall(-2.6), hall(2.6), small(-3.4, 15.6), small(3.4, 15.6), SL(0, 5.0)],
        180: [small(-3.4, 9.4), small(3.4, 9.4), small(0, 15.6), SL(-3.4, 5), SL(3.4, 5)],
        270: [hall(-2.6), hall(2.6), small(-3.4, 15.6), small(3.4, 15.6), SL(0, 5.0)],
    }
    for yaw, ops in faces.items():
        with pc.at(0, 0, 0, yaw):
            with pc.at(0, 0, h):
                with pc.at(0, 0, 0, 0, M.batter(3.6, .8)):  # откос основания
                    M.masonry(pc, -h, h, -1.2, 3.6, (), dict(body, sw=['stone_a', 'stone_b', 'hewn_d', 'stone_b'], keep=-.5))
                M.masonry(pc, -h, h, 3.6, T, ops, body)
                M.parapet(pc, h, T, out=.55, h=.95, t=.5, step=.95, mh=1.0, wm=1.1, gap=.75, corb=.95)
    for y in (7.4, 14.6):
        M.ring_band(pc, M.rect(-h, h, -h, h), M.STRING, 'hewn_a', y=y)

    # ---- вход: каменная пристройка с воротами, стрельчатый портал и герб
    with pc.at(0, 0, h):
        d, w = 1.35, 2.55
        with pc.at(0, 0, d):
            M.masonry(pc, -w, w, -.8, 6.6, [Open(0, 2.6, .4, 3.0, 1.8, .36, .6, M.plank_door(sw=('door_a',)), n=8, sill=False)], ST)
            g = lambda v: max(0, w * (1 - (v - 6.6) / 2.6))  # noqa: E731
            M.masonry(pc, lambda v: -g(v), g, 6.6, 9.2, (), ST)
            coping(pc, w, 6.6, 2.6, n=5)
            with pc.at(0, 6.75, .02):
                M.crest(pc, .8, 'gold', 'crest_river')
            M.finial(pc, 0, -.1, 9.45, 1.1, .11)
            M.steps(pc, 4.2, .4, 2, .3)
            for u in (-2.05, 2.05):
                M.lantern(pc, u, 3.3, .05)
        for s in (-1, 1):
            with pc.at(s * w, 0, d / 2, 90 * s):
                M.masonry(pc, -d / 2, d / 2, -.8, 6.6, (), ST)
            M.quoins(pc, s * w, d, -.8, 6.5, 0 if s > 0 else 270, QS, .7, .42)
            q = [(s * (w + .3), 6.35, d - .1), (s * (w + .3), 6.35, -.1), (0, 9.25, -.1), (0, 9.25, d - .1)]
            M.cover(pc, M.quad_plane(*(q if s > 0 else (q[1], q[0], q[3], q[2]))))
        M.banner(pc, 0, 14.3, 2.0, 4.6, 'banner_river', k=.2)

    # ---- угловые башни: три одинаковые и одна выше — маяк замка
    c = 6.95
    for (sx, sz, top) in ((-1, 1, 23.5), (1, 1, 23.5), (1, -1, 23.5), (-1, -1, 30.5)):
        corner_tower(pc, sx * c, sz * c, top, math.degrees(math.atan2(sx, sz)), beacon=top > 25)

    # ---- верхний дом под крутой крышей со слуховыми окнами
    k = 5.4
    H0, H1 = T + .1, 22.8
    pc.add_mesh([(-h, T + .05, h), (h, T + .05, h), (h, T + .05, -h), (-h, T + .05, -h)], [[0, 1, 2, 3]], [[geo.uvr('cobble', *q) for q in ((0, 0), (1, 0), (1, 1), (0, 1))]])
    for yaw in (0, 90, 180, 270):
        with pc.at(0, 0, 0, yaw):
            with pc.at(0, 0, k):
                M.masonry(pc, -k, k, H0, H1, [small(u, H0 + 1.1) for u in (-2.6, 0, 2.6)], ST)
        M.quoins(pc, *{0: (k, k), 90: (k, -k), 180: (-k, -k), 270: (-k, k)}[yaw], H0, H1, yaw, QS, .7, .42)
    pyramid(pc, k, H1, 9.4, 3.2)
    for yaw in (0, 90, 180, 270):
        with pc.at(0, 0, 0, yaw):
            for u in ((-1.7, 1.7) if yaw in (0, 180) else (0,)):
                with pc.at(u, H1 + 2.2, k - (1.0 if yaw in (0, 180) else 1.6)):
                    M.dormer(pc, 1.5, 1.3, 1.6, 1.2)
    M.chimney(pc, 3.0, H1 + 3.0, -2.4, 5.0, 1.2, .9, 3)


def pyramid(pc, k, y, rise, ridge):
    """Вальмовая крыша: конёк длиной ridge вдоль x, отлив у карниза."""
    ov = .6
    r = ridge / 2
    lv = [(k + ov, k + ov, y - .25), (k * .8, k * .8 + r * .1, y + rise * .16), (.02, r, y + rise)]
    for (z0, x0, y0), (z1, x1, y1) in zip(lv, lv[1:]):
        M.cover(pc, M.quad_plane((-x0, y0, z0), (x0, y0, z0), (x1, y1, z1), (-x1, y1, z1)))
        M.cover(pc, M.quad_plane((x0, y0, -z0), (-x0, y0, -z0), (-x1, y1, -z1), (x1, y1, -z1)))
        M.cover(pc, M.quad_plane((x0, y0, z0), (x0, y0, -z0), (x1, y1, -z1), (x1, y1, z1)))
        M.cover(pc, M.quad_plane((-x0, y0, -z0), (-x0, y0, z0), (-x1, y1, z1), (-x1, y1, -z1)))
        for sx in (-1, 1):
            for sz in (-1, 1):
                M.ridge(pc, (sx * x0, y0 + .1, sz * z0), (sx * x1, y1 + .1, sz * z1), w=.16)
    M.ridge(pc, (-r, y + rise + .1, 0), (r, y + rise + .1, 0), w=.2)
    for s in (-1, 1):
        M.finial(pc, s * r, 0, y + rise + .1, 1.7, .16)


def round_wall(pc, R, y0, y1, ops=(), style=ST, seg=16, a0=-PI, a1=PI, frames=True):
    """Круглая стена: лист (u — дуга) гнётся в цилиндр."""
    if pc.lod == 1:
        seg = 12
    if pc.lod >= 2:
        seg = 8
    st = dict(M.STYLE[style]) if isinstance(style, str) else dict(style)
    w = 2 * PI * R / seg
    st['w'] = (min(st['w'][0], w * .8), min(st['w'][1], w * 1.15))
    M.masonry(pc, a0 * R, a1 * R, y0, y1, ops, st, frames=frames, wrap=w)


def corner_tower(pc, cx, cz, top, out, beacon=False):
    """Круглая башня на углу; out — угол наружу (лицо бойниц)."""
    R = 2.05
    with pc.at(cx, 0, cz, out):
        with pc.at(0, 0, 0, 0, M.chain(M.batter(5.0, .6), M.cyl(R))):
            ops = [SL(u * R, y) for y, u in ((6.2, 0), (11.0, .5), (16.4, -.4))]
            st = dict(M.STYLE[ST], row=(.72, .9), w=(1.0, 1.6))
            round_wall(pc, R, -1.0, 19.6, ops, st, frames=pc.lod == 0, a0=-.68 * PI, a1=.68 * PI)  # остальное — внутри донжона
            round_wall(pc, R, 19.6, top - 2.6, (), st)
        # пояс и верхний ярус на кронштейнах
        R2 = R + .42
        with pc.at(0, 0, 0, 0, M.cyl(R)):
            M.corbels(pc, -PI * R, PI * R, top - 2.55, step=.8, w=.26, out=.42, h=.75, sw=QS)
        M.lathe(pc, 0, 0, [(R - .1, top - 2.6), (R2 + .06, top - 2.6), (R2 + .06, top - 2.4), (R2, top - 2.38)], 'hewn_b', 16, cap=False)
        with pc.at(0, 0, 0, 0, M.cyl(R2)):
            win = [Open(k * 2 * PI * R2 / 6, .6, top - 1.9, top - .95, .3, .18, .25, 'glass_warm' if beacon else 'soot') for k in range(-2, 4) if k < 3]
            round_wall(pc, R2, top - 2.4, top, win, frames=pc.lod == 0)
        M.lathe(pc, 0, 0, [(R2, top - .1), (R2 + .16, top), (R2 + .16, top + .16), (R2 - .1, top + .2)], 'hewn_a', 16, cap=False)
        sp = 6.0 if not beacon else 7.4
        M.spire(pc, 0, 0, [(R2 + .55, top + .12), (R2 - .25, top + .95), (.06, top + sp)], 12, row=.36, w=(.3, .5), ribs=False)
        M.finial(pc, 0, 0, top + sp - .15, 1.5, .13)
        if beacon:
            M.pennant(pc, 0, top + sp + 1.1, 0, 2.2, 1.0, 'banner_river', yaw=out - 20)


# =================================================================== СТЕНА: отрезок, шаг 3 м (в форте 3,2)
def city_wall(pc):
    """Одинаковая с обеих сторон: ряды стен обходят город и замок в разные стороны. Камни занимают ровно ±1,5 м,
    сердцевина чуть длиннее — на шаге 3,2 м щели нет, стык читается как шов кладки."""
    w, t, T = 1.5, 1.2, 6.4
    core = 1.72
    if pc.lod >= 2:  # вдали — сердцевина с зубцами
        core = 1.62  # и на шаге 3,2 м без щели
        for yaw in (0, 180):
            with pc.at(0, 0, 0, yaw), pc.at(0, 0, t + .3):
                M.merlons(pc, -w, w, T + .92, 1.1, .92, .58, -.42, 0, half_ends=True)
    for yaw in (0, 180) if pc.lod < 2 else ():
        with pc.at(0, 0, 0, yaw):
            with pc.at(0, 0, t):
                with pc.at(0, 0, 0, 0, M.batter(2.4, .38)):
                    M.masonry(pc, -w, w, -1.0, 2.4, (), dict(M.STYLE['castle'], sw=['stone_a', 'stone_b', 'hewn_d', 'stone_b', 'stone_c'], keep=-9, row=(.62, .78), w=(.8, 1.4)))
                pc.box(-w, w, 2.38, 2.6, -.1, .1, 'hewn_b', .03, drop=('c-', 'a-', 'a+'))
                M.masonry(pc, -w, w, 2.6, T, (), dict(M.STYLE['castle'], keep=-.35))
                M.corbels(pc, -w, w, T + .02, step=.75, out=.3, h=.5, sw=('hewn_b', 'hewn_c'))
            with pc.at(0, 0, t + .3):
                pc.box(-w, w, T, T + .18, -.4, .05, 'hewn_b', .03, drop=('c-', 'a-', 'a+'))
                M.masonry(pc, -w, w, T + .18, T + .95, (), dict(M.STYLE['castle'], keep=-9))
                pc.box(-w, w, T + .93, T + 1.05, -.46, .04, 'hewn_a', .02, drop=('a-', 'a+'))
                M.merlons(pc, -w, w, T + 1.05, .85, .92, .58, -.42, 0, ('hewn_b', 'hewn_c'), half_ends=True)
                with pc.at(0, 0, -.42, 180):
                    pc.panel(-w, w, T, T + .95, 0, 'hewn_c')
    if pc.lod < 2:
        pc.add_mesh([(-core, T + .1, t), (core, T + .1, t), (core, T + .1, -t), (-core, T + .1, -t)], [[0, 1, 2, 3]], [[geo.uvr('cobble', *q) for q in ((0, 0), (1, 0), (1, 1), (0, 1))]])
    # сердцевина на всю длину: видна в швах кладки и там, где рельеф поднимает соседний отрезок
    e = .012
    prof = [(-t - .36, -1.0), (t + .36, -1.0), (t - e, 2.4), (t - e, T), (t + .3 - e, T + .05), (t + .3 - e, T + .92), (t - .12 + e, T + .92), (t - .12 + e, T + .09),
            (-t + .12 - e, T + .09), (-t + .12 - e, T + .92), (-t - .3 + e, T + .92), (-t - .3 + e, T + .05), (-t + e, T), (-t + e, 2.4)]
    with pc.at(0, 0, 0, 90):
        core_prism(pc, prof, core)


def core_prism(pc, prof, k):
    n = len(prof)
    V = [(u, v, k) for u, v in prof] + [(u, v, -k) for u, v in prof]
    uv = lambda p: geo.uvr('hewn_c', (p[0] + 1.6) / 3.2, (p[1] + 1) / 8.4)  # noqa: E731
    F = [list(range(n)), list(range(n, 2 * n))[::-1]]
    U = [[uv(p) for p in prof], [uv(p) for p in prof][::-1]]
    for i in range(n - 0):
        j = (i + 1) % n
        F.append([i, n + i, n + j, j])
        U.append([geo.uvr('hewn_c', .1, .1), geo.uvr('hewn_c', .9, .1), geo.uvr('hewn_c', .9, .9), geo.uvr('hewn_c', .1, .9)])
    pc.add_mesh(V, F, U)


# =================================================================== БАШНЯ СТЕНЫ
def wall_tower(pc):
    R, T = 2.75, 9.2
    ops = [SL(k * PI / 2 * R, y) for y, ks in ((3.4, (0, 2)), (6.6, (-1, 1))) for k in ks if k != 2]
    ops += [SL(-.98 * PI * R + .5, 3.4)]
    with pc.at(0, 0, 0, 0, M.chain(M.batter(3.0, .45), M.cyl(R))):
        round_wall(pc, R, -1.2, T, ops, frames=pc.lod == 0)
    with pc.at(0, 0, 0, 0, M.cyl(R)):
        M.corbels(pc, -PI * R, PI * R, T + .02, step=.86, w=.28, out=.5, h=.8, sw=QS)
    R2 = R + .5
    M.lathe(pc, 0, 0, [(R - .1, T), (R2 + .07, T), (R2 + .07, T + .2), (R2, T + .24)], 'hewn_b', 18, cap=False)
    st = dict(M.STYLE[ST], keep=-9)
    n = 8
    U = 2 * PI * R2 / n
    with pc.at(0, 0, 0, 0, M.cyl(R2)):
        M.masonry(pc, -PI * R2, PI * R2, T + .2, T + 1.1, (), st, wrap=2 * PI * R2 / (16 if pc.lod < 2 else 8))
        # зубцы держат крышу: между ними — бойницы боевого яруса
        for i in range(n):
            u = -PI * R2 + U * (i + .5)
            pc.box(u - U * .3, u + U * .3, T + 1.08, T + 2.5, -.4, .0, pc.rng.choice(QS), .04, drop=('b-', 'b+'))
            if pc.lod < 2:
                pc.box(u - U * .5, u - U * .3 + .0, T + 1.06, T + 1.18, -.44, .04, 'hewn_a', .02)
                pc.box(u + U * .3, u + U * .5, T + 1.06, T + 1.18, -.44, .04, 'hewn_a', .02)
    M.lathe(pc, 0, 0, [(R2 - .42, T + .2), (R2 - .42, T + 2.6)], 'soot', 12, cap=False)
    with pc.at(0, 0, 0):
        M.lathe(pc, 0, 0, [(R2 - .5, T + 2.42), (R2 + .1, T + 2.44), (R2 + .12, T + 2.62), (R2 - .3, T + 2.66)], 'timber_a', 16, cap=False)
    M.spire(pc, 0, 0, [(R2 + .6, T + 2.35), (R2 - .35, T + 3.25), (.06, T + 7.9)], 12, row=.38, w=(.32, .54), ribs=False)
    M.finial(pc, 0, 0, T + 7.75, 1.4, .14, 'iron_light')
    M.pennant(pc, 0, T + 8.85, 0, 1.5, .7, 'banner_guard', yaw=-20)


# =================================================================== НАДВРАТНАЯ БАШНЯ
def city_gate(pc):
    """Проезд 7 м в свету и 6 м под решёткой: опоры стоят там, где башни (±6,5 м) уже не пускают героя."""
    hw, d = 4.7, 1.75
    T = 8.0
    for yaw in (0, 180):
        with pc.at(0, 0, 0, yaw):
            with pc.at(0, 0, d):
                g2 = Open(0, 7.0, -1.0, 3.6, 3.0, .55, .01, None, n=9, sill=False, proud=.09, stones=7)
                M.masonry(pc, -hw, hw, -1.0, T, [g2], ST)
                M.parapet(pc, hw, T, out=.4, h=.75, t=.45, step=.8, mh=.8, wm=.95, gap=.62, inner=False, ends=0)
            # верхний дом со стрельчатым окном-гербом
            with pc.at(0, 0, d - .35):
                M.masonry(pc, -3.6, 3.6, T, 11.2, [Open(u, .8, T + 1.35, T + 2.25, .4, .2, .3, 'glass_warm') for u in (-2.4, 2.4)], ST)
                with pc.at(0, T + 1.95, .02):
                    M.crest(pc, .95, 'gold', 'crest_river')
    # свод проезда и внутренние щёки
    o = Open(0, 7.0, -1.0, 3.6, 3.0, .55, .01, None, n=9)
    out = o.outline(0, 9)
    if pc.lod >= 2:  # те же высоты, что у выреза в стене (mason.masonry)
        vs = [-1.0, o.ys] + [o.ys + o.rise * t for t in M.FAR_ARC]
        out = [(-o.half(vs[0]), vs[0])] + [(o.half(v), v) for v in vs] + [(0, o.top())] + [(-o.half(v), v) for v in vs[:0:-1]]
    V = [(p[0], p[1], d) for p in out] + [(p[0], p[1], -d) for p in out]
    n = len(out)
    F, U = [], []
    for i in range(1, n):
        j = (i + 1) % n
        F.append([j, n + j, n + i, i])
        U.append([geo.uvr('hewn_c', .05, .05), geo.uvr('hewn_c', .95, .05), geo.uvr('hewn_c', .95, .95), geo.uvr('hewn_c', .05, .95)])
    pc.add_mesh(V, F, U)
    # торцы (у городских ворот прячутся в башнях, у ворот старого форта — открыты)
    for s in (-1, 1):
        with pc.at(s * hw, 0, 0, 90 * s):
            M.masonry(pc, -d, d, -1.0, T, (), ST)
            with pc.at(0, 0, 0):
                pc.panel(-d - .4, d + .4, T, T + .85, 0, 'hewn_b')
        with pc.at(s * 3.6, 0, 0, 90 * s):
            tent = lambda v: 1.4 if v < 11.2 else max(0, 1.4 * (1 - (v - 11.2) / 2.6))  # noqa: E731
            M.masonry(pc, lambda v: -tent(v), tent, T, 13.8, (), ST)
        for sz in (-1, 1):
            M.quoins(pc, s * hw, sz * d, -1.0, T - .5, {(1, 1): 0, (1, -1): 90, (-1, -1): 180, (-1, 1): 270}[(s, sz)], QS, .75, .46)
    pc.add_mesh([(-hw, T + .06, d + .35), (hw, T + .06, d + .35), (hw, T + .06, -d - .35), (-hw, T + .06, -d - .35)], [[0, 1, 2, 3]], [[geo.uvr('cobble', *q) for q in ((0, 0), (1, 0), (1, 1), (0, 1))]])
    with pc.at(0, 0, 0, 90):
        M.gable_roof(pc, -1.4, 1.4, -3.6, 3.6, 11.2, 2.7, ov=.55, kick=.2, ends=(.4, .4))
        for z, yaw in ((4.0, 0), (-4.0, 180)):
            with pc.at(0, 0, 0, yaw):
                M.barge(pc, -1.4, 1.4, 11.25, 2.7, 3.92, ov=.55, kick=.2)
    for s in (-1, 1):
        M.finial(pc, s * 3.7, 0, 14.0, 1.2, .12)
    # поднятая решётка: только зубья под сводом
    if pc.lod < 2:
        for i in range(11):
            u = -2.75 + .55 * i
            top = M.ceil_at(o, u) + .2
            lo = 5.05
            if top - lo < .3:
                continue
            pc.box(u - .06, u + .06, lo + .25, top, -.06, .06, 'iron', .012, drop=('b+',))
            pc.hexa([(u - .012, lo, -.012), (u + .012, lo, -.012), (u - .06, lo + .27, -.06), (u + .06, lo + .27, -.06),
                     (u - .012, lo, .012), (u + .012, lo, .012), (u - .06, lo + .27, .06), (u + .06, lo + .27, .06)], 'iron_light', 0)
        for y in (5.5, 6.05):
            w = o.half(y) or 0
            pc.box(-w, w, y - .05, y + .05, -.09, .09, 'iron', .012)
    for yaw in (0, 180):
        with pc.at(0, 0, 0, yaw):
            for u in (-4.12, 4.12):
                M.lantern(pc, u, 3.0, d + .1)


# =================================================================== МОСТ, 34 × 9
def deck_y(x):
    """Верх настила: повторяет землю под мостом (в рельефе — насыпь дороги), чтобы ноги героя стояли на камне."""
    pts = [(-17.4, -.33), (-14, -.27), (-10, -.2), (-6, -.09), (-2, .03), (2, .12), (6, .19), (10, .21), (17.4, .21)]
    for (a, ya), (b, yb) in zip(pts, pts[1:]):
        if x <= b:
            return ya + (yb - ya) * (x - a) / (b - a)
    return pts[-1][1]


ARCHES = [(-8.6, 2.75, -5.6, 2.7), (.95, 4.3, -5.6, 4.0), (10.5, 2.75, -5.6, 2.7)]  # середина, полуширина, низ, подъём


def stone_bridge(pc):
    """Борта — с откосом: в рельефе под мостом лежит насыпь дороги, и откос накрывает её до самой воды. Поэтому
    арки не сквозные: глубокие тёмные ниши, вода и тень у берега дорисовывают остальное."""
    W, TOP, BOT = 3.78, -.35, -6.4
    X = 17.0
    ht = TOP - BOT
    lean = 2.45
    for side in (0, 180):
        with pc.at(0, 0, 0, side):
            sg = 1 if side == 0 else -1
            warp = lambda p: (p[0], p[1], p[2] + lean * max(0.0, min(1.0, (TOP - p[1]) / ht)))  # noqa: E731
            with pc.at(0, 0, W, 0, warp):
                ops = [Open(sg * c, 2 * a, y, y + 1.95, r, .5, .28, 'soot', n=9, sill=False, proud=.12, stones=7 if a > 3 else 5) for c, a, y, r in ARCHES]
                M.masonry(pc, -X, X, BOT, TOP, ops, dict(M.STYLE['castle'], sw=['stone_a', 'stone_b', 'hewn_c', 'hewn_d', 'stone_b'], keep=-.3, row=(.55, .72)))
                # мокрый низ с мхом у воды
                for i in range(20 if pc.lod < 2 else 0):
                    u = -X + 2 * X * (i + .5) / 20
                    if any(abs(u - o.u) < o.a + .9 for o in ops):
                        continue
                    pc.prism([(u - .8, -4.9), (u + .8, -4.9), (u + .8, -3.7), (u - .8, -3.7)], 0, .06, 'moss', .03)
            # быки с ледорезами
            for c in (-4.6, 6.5):
                cutwater(pc, sg * c, W, TOP)
    # парапеты: чуть горбатые, со столбиками и фонарями
    n = 12 if pc.lod < 2 else 4
    for s in (-1, 1):
        for i in range(n):
            x0, x1 = -X + 2 * X * i / n, -X + 2 * X * (i + 1) / n
            hump = lambda x: deck_y(x) + .95 + .35 * math.cos(x / X * PI / 2)  # noqa: E731
            P = []
            for z in (s * W - .28, s * W + .28):
                for t in (0, 1):
                    for x in (x0 + .006, x1 - .006):
                        P.append((x, TOP - .02 if t == 0 else hump(x), z))
            pc.hexa(P, pc.rng.choice(('hewn_b', 'hewn_c', 'hewn_c')), .04)
            P = []
            for z in (s * W - .36, s * W + .36):
                for t in (0, .16):
                    for x in (x0 + .006, x1 - .006):
                        P.append((x, hump(x) - .02 + t, z))
            pc.hexa(P, 'hewn_a', .035)
        for x in (-X, -4.6, 6.5, X):
            y = deck_y(x)
            pc.box(x - .42, x + .42, TOP - .1 if abs(x) < 16 else -1.4, y + 1.75, s * W - .42, s * W + .42, 'hewn_b', .05)
            pc.box(x - .52, x + .52, y + 1.73, y + 1.93, s * W - .52, s * W + .52, 'hewn_a', .04)
            if abs(x) > 16:
                M.lathe(pc, x, s * W, [(.2, 0), (.36, .2), (.4, .4), (.28, .68), (.06, .86)], 'hewn_a', 10, y=y + 1.9)
            else:
                post_lamp(pc, x, y + 1.93, s * W)
    # полка под парапетом
    for s in (0, 180):
        with pc.at(0, 0, W, s) if s == 0 else pc.at(0, 0, -W, s):
            pc.box(-X, X, TOP - .14, TOP + .06, -.1, .34, 'hewn_a', .03, drop=('c-',))
    # настил: брусчатка полосами по высоте земли
    m = 24 if pc.lod == 0 else 12 if pc.lod == 1 else 4
    for i in range(m):
        x0, x1 = -X - .35 + 2 * (X + .35) * i / m, -X - .35 + 2 * (X + .35) * (i + 1) / m
        k = 4 if pc.lod == 0 else 2 if pc.lod == 1 else 1
        for j in range(k):
            z1, z0 = W - .2 - 2 * (W - .2) * j / k, W - .2 - 2 * (W - .2) * (j + 1) / k
            pc.add_mesh([(x0, deck_y(x0), z1), (x1, deck_y(x1), z1), (x1, deck_y(x1), z0), (x0, deck_y(x0), z0)], [[0, 1, 2, 3]],
                        [[geo.uvr('cobble', 0, 0), geo.uvr('cobble', .92, 0), geo.uvr('cobble', .92, 1), geo.uvr('cobble', 0, 1)]])
    for s in (-1, 1):  # торцы настила уходят в дорогу
        with pc.at(s * X, 0, 0, 90 * s):
            pc.panel(-W, W, -1.4, TOP + .4, .3, 'hewn_c', 2)


def post_lamp(pc, x, y, z):
    if pc.lod >= 2:  # вдали — столбик и огонёк: ритм фонарей на мосту виден издалека
        M.lathe(pc, x, z, [(.08, 0), (.08, 1.08)], 'iron', 3, y=y, cap=False)
        M.lathe(pc, x, z, [(.2, 1.06), (.23, 1.54), (.0, 1.92)], 'glow', 4, y=y, cap=False)
        return
    M.lathe(pc, x, z, [(.1, 0), (.06, .12), (.05, 1.0), (.09, 1.06)], 'iron', 7, y=y)
    M.lathe(pc, x, z, [(.1, 1.06), (.19, 1.14), (.21, 1.5), (.24, 1.54)], 'glow', 6, y=y)
    M.lathe(pc, x, z, [(.27, 1.52), (.05, 1.78), (.0, 1.92)], 'iron', 6, y=y, cap=False)


def cutwater(pc, x, W, TOP):
    """Бык: треугольный ледорез с каменной шапкой."""
    a = 1.15
    y0, y1 = -6.6, -1.5
    n = 7 if pc.lod == 0 else 3 if pc.lod == 1 else 1
    for i in range(n):
        ya, yb = y0 + (y1 - y0) * i / n, y0 + (y1 - y0) * (i + 1) / n
        sw = 'moss' if ya < -3.9 and pc.lod < 2 else pc.rng.choice(('stone_a', 'hewn_c', 'stone_b'))
        g = .012 if pc.lod < 2 else 0
        b = .045 if pc.lod == 0 else 0
        z = lambda y: W + 3.3 + .1 * (y1 - y) / (y1 - y0)  # noqa: E731
        V = []
        for (yy, q) in ((ya + g, b), (ya + g + b, 0), (yb - g - b, 0), (yb - g, b)):
            V += [(x - a + q, yy, W - .1), (x, yy, z(yy) - q * 1.6), (x + a - q, yy, W - .1)]
        F, U = [], []
        for r in range(3):
            for k in range(2):
                F.append([r * 3 + k, r * 3 + k + 1, r * 3 + k + 4, r * 3 + k + 3])
                v = ((0, .1), (.1, .9), (.9, 1))[r]
                U.append([geo.uvr(sw, 0, v[0]), geo.uvr(sw, 1, v[0]), geo.uvr(sw, 1, v[1]), geo.uvr(sw, 0, v[1])])
        F.append([9, 10, 11])
        U.append([geo.uvr(sw, .2, .2), geo.uvr(sw, .5, .8), geo.uvr(sw, .8, .2)])
        pc.add_mesh(V, F, U)
    V = [(x - a - .1, y1, W - .1), (x, y1, W + 3.45), (x + a + .1, y1, W - .1), (x, TOP - .1, W - .05)]
    pc.add_mesh(V, [[0, 1, 3], [1, 2, 3], [2, 1, 0]], [[geo.uvr('hewn_b', 0, 0), geo.uvr('hewn_b', 1, 0), geo.uvr('hewn_b', .5, 1)]] * 3)


KINDS = {'castle_keep': castle_keep, 'city_wall': city_wall, 'wall_tower': wall_tower, 'city_gate': city_gate, 'stone_bridge': stone_bridge}
