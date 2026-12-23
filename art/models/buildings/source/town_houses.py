"""Дома Рунгарда: 8 видов по 3–4 фасада. Каждый фасад — функция, которая строит дом на House.

Пятно дома — как в плане города (tools/city-gen.ts → FOOT), фасад смотрит в +z, ноль — середина пятна на земле.
Соседи в ряду стоят вплотную, поэтому боковые стены простые и без выступов, а всё интересное — на улице.
"""
import town_parts as tp  # noqa: I001
from town_parts import (awning, back_wall, balcony_rail, barrel, beam, canopy, chimney, corner_post, crate, door, dormer, flowers,
                        gable, gate, glazing, ivy, jetty, ladder, lantern, logs, masonry, oriel, plinth, pot, sack, shop,
                        sign, steps, storey, win)
from town_roofs import Cut, Prof, cone, roof

F = 0.45  # верх цоколя


def front_gable(h, W, zb, zf, top, rise, mat, ov=0.3, ovf=0.45, flare=0.4, Lx=1.4, jy=None, back='gable'):
    """Двускатная крыша щипцом на улицу. Возвращает профиль (потолок фронтонов)."""
    zc, D = (zb + zf) / 2, zf - zb
    with h.at(0, top, zc, 270):  # местный +x → мировой +z
        return roof(h, W / 2, -D / 2, D / 2, rise, mat, (back, 'gable' if jy is None else 'half'), ov, ovf, flare, Lx, jy)


# ================================================================== townhouse_a: узкий, 6,5 × 8, три этажа, конёк 13,3 м
def townhouse_a_a(h):
    """Фахверк: кремовая штукатурка, кресты под окнами, щипец с окном чердака, красная черепица."""
    W, D = 6.5, 8.0
    plinth(h, W, D, F)
    storey(h, F, 3.0, W, -4, 4, 'stone', tone='warm', corner='stone',
           south=[door(-1.75, 1.15, 2.4, arch=True), win(0.35, 0.95, 0.95, 1.4, arch=True), win(1.95, 0.95, 0.95, 1.4, arch=True)],
           north=[win(-1.2), door(1.3)], sides=dict(style='stone', kw=dict(patch=0.18, plaster='plaster_b')))
    steps(h, -1.75, 4.05)
    lantern(h, -0.78, F + 1.75, 4.0)
    y = F + 3.0
    jetty(h, y, W, 4.0, 4.4)
    w3 = [win(x, 0.86, 1.0, 1.3, shutters='door_b', flowers=f) for x, f in ((-2.0, True), (0.0, True), (2.0, True))]
    side = dict(style='timber', kw=dict(plaster='plaster_a', under='none', side='none', step=2.0))
    storey(h, y, 2.8, W, -4, 4.4, 'timber', plaster='plaster_a', under='x', side='none', south=w3, north=[win(-1.5), win(1.5)],
           corner='post', sides=side)
    y += 2.8
    w4 = [win(x, 0.86, 0.95, 1.25) for x in (-1.95, -0.62, 0.62, 1.95)]
    storey(h, y, 2.7, W, -4, 4.4, 'timber', plaster='plaster_a', under='curve', side='none', south=w4, north=[win(-1.5), win(1.5)],
           corner='post', sides=side)
    y += 2.7
    pr = front_gable(h, W, -4, 4.4, y, 13.0 - y, 'tile')
    gable(h, 4.4, y, pr, 'timber', [win(0, 0.86, 1.0, 1.15)], plaster='plaster_a', side='none')
    gable(h, -4, y, pr, 'timber', [], 180, plaster='plaster_a')
    chimney(h, 1.7, -1.9, y + 0.9, 2.95)


def townhouse_a_b(h):
    """Охристый дом с эркером на два этажа и полувальмой, тёмная черепица."""
    W, D = 6.5, 8.0
    plinth(h, W, D, F)
    storey(h, F, 3.0, W, -4, 4, 'stone', tone='grey', corner='stone', patch=0.3, plaster='plaster_yel',
           south=[win(-1.95, 0.95, 0.95, 1.35), door(0.0, 1.2, 2.45, arch=True, sw=('door_b', 'door_b', 'door_a')), win(1.95, 0.95, 0.95, 1.35)],
           north=[win(-1.2), door(1.3)])
    steps(h, 0, 4.05)
    lantern(h, -0.95, F + 1.8, 4.0)
    side = dict(style='timber', kw=dict(plaster='plaster_yel', under='none', side='none', step=2.0))
    y = F + 3.0
    jetty(h, y, W, 4.0, 4.25)
    fr = [win(-2.3, 0.8, 1.0, 1.25, shutters='door_green'), win(2.3, 0.8, 1.0, 1.25, shutters='door_green')]
    storey(h, y, 2.8, W, -4, 4.25, 'timber', plaster='plaster_yel', under='v', side='none', south=fr, north=[win(-1.5), win(1.5)],
           corner='post', sides=side)
    storey(h, y + 2.8, 2.7, W, -4, 4.25, 'timber', plaster='plaster_yel', under='diamond', side='none',
           south=[win(-2.3, 0.8, 0.95, 1.2), win(2.3, 0.8, 0.95, 1.2)], north=[win(-1.5), win(1.5)], corner='post', sides=side)
    with h.at(0, 0, 4.25):
        ow = [win(-0.56, 0.8, 0.95, 1.4), win(0.56, 0.8, 0.95, 1.4)]
        oriel(h, 0, y + 0.1, 2.5, 0.7, 2.75, 'tile_dark', plaster='plaster_yel', top_roof=False, ops=ow)
        oriel(h, 0, y + 2.85, 2.5, 0.7, 2.6, 'tile_dark', plaster='plaster_yel', rise=1.05, base=0.02, ops=ow)
    y += 5.5
    rise = 13.1 - y
    pr = front_gable(h, W, -4, 4.25, y, rise, 'tile_dark', jy=2.35)
    gable(h, 4.25, y, Cut(pr, 2.35), 'timber', [win(-0.55, 0.7, 0.9, 1.05), win(0.55, 0.7, 0.9, 1.05)], plaster='plaster_yel')
    gable(h, -4, y, pr, 'timber', [], 180, plaster='plaster_yel')
    chimney(h, -1.7, -1.6, y + 0.9, 2.95)


def townhouse_a_c(h):
    """Каменный бюргерский дом: ступенчатый щипец, арочные окна, розовая штукатурка."""
    W, D = 6.5, 8.0
    plinth(h, W, D, F)
    pl = 'plaster_peach'
    side = dict(style='plain', kw=dict(plaster=pl, band=False))
    storey(h, F, 3.0, W, -4, 4, 'stone', tone='pale', corner='stone',
           south=[win(-1.9, 1.0, 0.9, 1.5, arch=True), win(-0.35, 1.0, 0.9, 1.5, arch=True), door(1.7, 1.2, 2.45, arch=True, sw=('door_green',) * 3)],
           north=[win(-1.2), door(1.3)], sides=side)
    steps(h, 1.7, 4.05)
    lantern(h, 0.72, F + 1.8, 4.0)
    y = F + 3.0
    storey(h, y, 2.8, W, -4, 4, 'plain', plaster=pl, corner='stone',
           south=[win(x, 0.9, 0.85, 1.55, arch=True, flowers=x == 0) for x in (-2.0, 0, 2.0)], north=[win(-1.5), win(1.5)], sides=side)
    y += 2.8
    storey(h, y, 2.7, W, -4, 4, 'plain', plaster=pl, corner='stone',
           south=[win(x, 0.9, 0.8, 1.45, arch=True) for x in (-2.0, 0, 2.0)], north=[win(-1.5), win(1.5)], sides=side)
    y += 2.7
    rise = 3.55
    with h.at(0, y, 0, 270):
        pr = roof(h, W / 2, -4, 3.72, rise, 'slate', ('gable', 'wall'), 0.3, 0.35, 0.3, 1.2)
    gable(h, -4, y, pr, 'plain', [], 180, plaster=pl)
    stepped(h, W, y, 4.0, rise, pl, [win(0, 0.86, 0.55, 1.3, arch=True)])
    chimney(h, -1.8, -1.9, y + 0.8, 2.9, tone='pale')


def stepped(h, W, y, z, rise, plaster, ops, n=4, t=0.36, finial=True):
    """Ступенчатый щипец: стенка выше крыши, на уступах — тёсаные плиты."""
    sh = (rise + 0.55) / n
    with h.at(0, y, z):
        for i in range(n):
            w = W / 2 - 0.02 - (W / 2 - 0.62) * i / (n - 1)
            y0, y1 = sh * i, sh * (i + 1)
            h.vol(-w, w, y0, y1, -t, 0)
            if h.lod != 2:
                hole = [dict(o, y0=max(o['y0'], y0) - y0, y1=min(o['y1'], y1) - y0) for o in ops if o['y0'] < y1 and o['y1'] > y0]
                with h.at(0, y0, 0):
                    tp.walls.slab(h, -w, w, sh, hole, -t, -0.012, plaster)
                xs = sorted({-w, w} | {min(w, max(-w, o[k])) for o in ops for k in ('x0', 'x1')})
                HH = sh * n
                for xa, xb in zip(xs, xs[1:]):
                    ys = [(y0, y1)]
                    for o in ops:
                        if o['x0'] < (xa + xb) / 2 < o['x1']:
                            ys = tp.walls.minus(ys, (o['y0'], o['y1']))
                    for ya, yb in ys:
                        pts = [(xa, ya), (xb, ya), (xb, yb), (xa, yb)]
                        h.poly([(px, py, 0) for px, py in pts], plaster, n=(0, 0, 1), uvs=[((px + W / 2) / W, py / HH) for px, py in pts])
            for s in (-1, 1):
                xo, xi = s * (w + 0.07), s * (w - (W / 2 - 0.62) / (n - 1) - 0.02) if i < n - 1 else 0
                a, b = min(xo, xi), max(xo, xi)
                h.box(a, b, y1 - 0.02, y1 + 0.12, -t - 0.06, 0.08, h.rng.choice(['hewn_a', 'hewn_b']), 0.03)
                h.box(min(s * (w + 0.03), s * (w - 0.3)), max(s * (w + 0.03), s * (w - 0.3)), y0 + (0.12 if i else 0), y1 - 0.03, -t - 0.01, 0.035, 'hewn_b', 0.025)
        if h.lod != 2:
            for o in ops:
                if o['arch']:
                    tp.arch(h, o, 0.006, plaster)
                tp.stone_surround(h, o)
                tp.fill_opening(h, o)
        if finial:
            h.lathe(0, sh * n + 0.1, -t / 2, [(0.2, 0), (0.2, 0.08), (0.09, 0.16), (0.17, 0.32), (0.17, 0.42), (0.05, 0.56), (0, 0.8)], 'hewn_a', 10)


def townhouse_a_d(h):
    """Голубой фахверк: конёк вдоль улицы, над фасадом — высокий поперечный щипец, сланец."""
    W, D = 6.5, 8.0
    plinth(h, W, D, F)
    pl = 'plaster_blue'
    storey(h, F, 3.0, W, -4, 4, 'stone', tone='grey', corner='stone',
           south=[door(1.75, 1.15, 2.25, sw=('door_b', 'door_b', 'door_a')), win(-1.9, 1.0, 0.95, 1.3), win(-0.3, 1.0, 0.95, 1.3)],
           north=[win(-1.2), door(1.3)], sides=dict(style='stone', kw=dict(patch=0.2, plaster='plaster_blue')))
    steps(h, 1.75, 4.05)
    canopy(h, 1.75, F + 3.0, 4.0, 1.9, 0.95, 'slate', 0.45)
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    y = F + 3.0
    jetty(h, y, W, 4.0, 4.3)
    storey(h, y, 2.8, W, -4, 4.3, 'timber', plaster=pl, under='diamond', side='none', corner='post', sides=side,
           south=[win(x, 0.9, 1.0, 1.3, shutters='door_b') for x in (-2.0, 0.0, 2.0)], north=[win(-1.5), win(1.5)])
    y += 2.8
    storey(h, y, 2.6, W, -4, 4.3, 'timber', plaster=pl, under='x', side='none', corner='post', sides=side,
           south=[win(x, 0.86, 0.95, 1.2) for x in (-2.3, -0.75, 0.75, 2.3)], north=[win(-1.5), win(1.5)])
    y += 2.6
    zc, S = 0.15, 4.15
    with h.at(0, y, zc):
        pr = roof(h, S, -W / 2, W / 2, 3.75, 'slate', ('gable', 'gable'), 0.35, 0.16, 0.4, 1.4)
    side_gables(h, W, zc, y, pr, 'timber', plaster=pl)
    # поперечный щипец
    w = 3.7
    with h.at(0, y, 4.3):
        h.vol(-w / 2, w / 2, 0, 1.2, -3, 0)
        if h.lod != 2:
            tp.timber(h, -w / 2, w / 2, 1.2, [], plaster=pl, under='x', side='none', step=0.9, rail=1.0, sill=0.16)
            for s, rot in ((1, 90), (-1, 270)):
                with h.at(s * w / 2, 0, -1.5, rot):
                    back_wall(h, -1.5, 1.5, 1.2, [], 0, pl)
        with h.at(0, 1.2, 0, 270):
            p2 = roof(h, w / 2, -3.6, 0, 2.35, 'slate', ('wall', 'gable'), 0.25, 0.35, 0.35, 0.9)
        gable(h, 0, 1.2, p2, 'timber', [win(0, 0.8, 0.45, 1.05)], plaster=pl, rail=0.42)
    chimney(h, -2.3, -0.7, y + 2.6, 2.3)


def side_gables(h, W, zc, y, pr, style, ops=((), ()), **kw):
    """Щипцы на торцах дома, чей конёк идёт вдоль улицы."""
    for s, rot, op in ((1, 90, ops[0]), (-1, 270, ops[1])):
        with h.at(s * W / 2, 0, zc):
            gable(h, 0, y, pr, style, list(op), rot, **kw)


# ================================================================== townhouse_b: широкий, 8 × 8, два этажа, конёк вдоль улицы 9,9 м
def b_box(h, pl, front_g, front_u, style_g='stone', gkw=None, ukw=None, zf=4.25, north=True):
    W, D = 8.0, 8.0
    plinth(h, W, D, F)
    storey(h, F, 3.0, W, -4, 4, style_g, corner='stone', south=front_g, north=[win(-2.4), door(0), win(2.4)],
           sides=dict(style='stone', kw=dict(patch=0.16, plaster=pl)), **(gkw or {}))
    y = F + 3.0
    st = (ukw or {}).pop('style', 'timber') if ukw else 'timber'
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0)) if st == 'timber' else \
        dict(style='plain', kw=dict(plaster=pl))
    if st == 'timber':
        jetty(h, y, W, 4.0, zf)
    storey(h, y, 3.0, W, -4, zf, st, plaster=pl, corner='post' if st == 'timber' else 'stone', south=front_u,
           north=[win(-2.4), win(0), win(2.4)], sides=side, **(ukw or {}))
    return y + 3.0


def b_roof(h, y, mat, pl, style='timber', zf=4.25, rise=3.4, ends=('gable', 'gable'), jy=None, flare=0.4):
    zc, S = (zf - 4) / 2, (zf + 4) / 2
    with h.at(0, y, zc):
        pr = roof(h, S, -4, 4, rise, mat, ends, 0.4, 0.16, flare, 1.5, jy)
    side_gables(h, 8.0, zc, y, Cut(pr, jy) if jy else pr, style, plaster=pl)
    return pr


def townhouse_b_a(h):
    """Охра и камень, сланцевая крыша с двумя слуховыми окнами, парадная дверь под аркой."""
    pl = 'plaster_yel'
    y = b_box(h, pl, [win(-2.9, 1.0, 0.95, 1.4, arch=True), win(-1.45, 1.0, 0.95, 1.4, arch=True),
                      door(0.35, 1.3, 2.5, arch=True, sw=('door_b', 'door_b', 'door_a')), win(2.5, 1.5, 0.95, 1.4, bars=2)],
              [win(x, 0.9, 1.0, 1.35, shutters='door_green', flowers=x in (-2.85, 2.85)) for x in (-2.85, -0.95, 0.95, 2.85)],
              gkw=dict(tone='warm'), ukw=dict(under='v', side='none'))
    steps(h, 0.35, 4.05, 1.7)
    lantern(h, -0.62, F + 1.8, 4.0)
    b_roof(h, y, 'slate', pl)
    for x in (-1.95, 1.95):
        dormer(h, x, y + 0.75, 3.55, 1.7, 1.35, 2.6, 0.95, 'slate', plaster=pl)
    chimney(h, -0.2, -1.1, y + 2.1, 2.4)


def townhouse_b_b(h):
    """Кремовый фахверк, посередине широкий щипец с тремя окнами, черепица."""
    pl = 'plaster_a'
    y = b_box(h, pl, [door(-2.75, 1.15, 2.3), win(-0.75, 1.0, 0.95, 1.3, shutters='door_b'), win(1.55, 1.0, 0.95, 1.3, shutters='door_b')],
              [win(-3.1, 0.86, 1.0, 1.3), win(-1.05, 0.8, 0.9, 1.45), win(0, 0.8, 0.9, 1.45), win(1.05, 0.8, 0.9, 1.45), win(3.1, 0.86, 1.0, 1.3)],
              gkw=dict(tone='grey', patch=0.32, plaster=pl), ukw=dict(under='curve', side='none'))
    steps(h, -2.75, 4.05)
    canopy(h, -2.75, F + 2.98, 4.0, 1.8, 0.9, 'tile', 0.42)
    b_roof(h, y, 'tile', pl)
    with h.at(0, y, 4.25):
        pr = None
        with h.at(0, 0.0, 0.02, 270):
            pr = roof(h, 2.0, -4.0, 0, 3.05, 'tile', ('wall', 'gable'), 0.3, 0.4, 0.4, 1.0)
        gable(h, 0.02, 0.0, pr, 'timber', [win(-0.5, 0.72, 0.55, 1.0), win(0.5, 0.72, 0.55, 1.0)], plaster=pl, rail=0.55, under='x')
    chimney(h, 2.9, -0.8, y + 2.2, 2.35)


def townhouse_b_c(h):
    """Зелёная штукатурка с угловым камнем: проездные ворота, полувальмы, три слуховых оконца."""
    pl = 'plaster_green'
    y = b_box(h, pl, [gate(-2.2, 2.3, 2.75, arch=True), door(0.35, 1.05, 2.3, arch=True), win(2.3, 1.0, 0.95, 1.35, arch=True)],
              [win(x, 0.95, 0.85, 1.6, shutters='plank_b') for x in (-2.75, -0.92, 0.92, 2.75)], 'stone',
              gkw=dict(tone='pale', patch=0.45, plaster=pl), ukw=dict(style='plain'), zf=4.0)
    steps(h, 0.35, 4.05, 1.4)
    lantern(h, 1.2, F + 1.75, 4.0)
    b_roof(h, y, 'tile_dark', pl, 'plain', 4.0, 3.5, ('half', 'half'), 1.75)
    for x in (-2.1, 0, 2.1):
        dormer(h, x, y + 0.85, 3.2, 1.15, 1.1, 2.2, 0.62, 'tile_dark', 'plain', op=win(0, 0.62, 0.22, 0.72), plaster=pl, band=False)
    chimney(h, 1.05, -1.0, y + 2.3, 2.3, tone='pale')


def townhouse_b_d(h):
    """Галерея во весь второй этаж под общим свесом, дранка, скамья у двери."""
    pl = 'plaster_peach'
    W = 8.0
    plinth(h, W, W, F)
    storey(h, F, 3.0, W, -4, 4, 'stone', tone='warm', corner='stone', patch=0.34, plaster=pl,
           south=[win(-2.75, 1.0, 0.95, 1.3, shutters='door_b'), door(-0.4, 1.15, 2.3, arch=True), win(2.1, 1.0, 0.95, 1.3, shutters='door_b')],
           north=[win(-2.4), door(0), win(2.4)])
    steps(h, -0.4, 4.05)
    y = F + 3.0
    zf = 3.3
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    storey(h, y, 2.95, W, -4, zf, 'timber', plaster=pl, corner='post', under='diamond', side='none', sides=side,
           south=[win(-2.8, 0.9, 1.0, 1.3), door(-0.9, 1.0, 2.15), win(0.95, 0.9, 1.0, 1.3), win(2.8, 0.9, 1.0, 1.3)],
           north=[win(-2.4), win(0), win(2.4)])
    z1 = 4.5
    jetty(h, y, W, 4.0, z1, 7)
    h.box(-W / 2, W / 2, y - 0.02, y + 0.06, zf - 0.2, z1, 'plank_a', 0.0, grain='a')
    h.vol(-W / 2, W / 2, y - 0.15, y + 0.06, zf, z1)
    h.vol(-W / 2, W / 2, y + 0.06, y + 1.0, z1 - 0.1, z1)
    xs = [-3.88, -1.95, 0.0, 1.95, 3.88]
    for x in xs:
        h.vol(x - 0.09, x + 0.09, y, y + 2.75, z1 - 0.18, z1)
        h.box(x - 0.09, x + 0.09, y, y + 2.75, z1 - 0.18, z1, 'timber_a', 0.02, grain='b')
        for s in (-1, 1):
            if abs(x + s * 0.5) < 3.9:
                h.rod((x + s * 0.06, y + 2.05, z1 - 0.09), (x + s * 0.6, y + 2.68, z1 - 0.09), 0.1, 0.09, 'timber_b', 0.012)
    for a, b in zip(xs, xs[1:]):
        balcony_rail(h, a + 0.09, b - 0.09, y + 0.05, z1 - 0.09)
    h.box(-W / 2, W / 2, y + 2.75, y + 2.97, z1 - 0.2, z1 + 0.02, 'timber_a', 0.02, grain='a')
    yy = y + 2.95
    zc, S = (z1 - 4) / 2, (z1 + 4) / 2
    with h.at(0, yy, zc):
        pr = roof(h, S, -4, 4, 3.5, 'shingle', ('gable', 'gable'), 0.4, 0.16, 0.4, 1.5)
    side_gables(h, W, zc, yy, pr, 'timber', plaster=pl)
    dormer(h, 0, yy + 0.9, 3.5, 2.2, 1.3, 2.7, 1.1, 'shingle', plaster=pl, op=win(0, 1.2, 0.3, 0.8, bars=2))
    chimney(h, -2.6, -0.9, yy + 2.2, 2.4, tone='warm')
    bench(h, 0.95, 4.3)


def bench(h, x, z, w=1.3):
    for s in (-1, 1):
        h.box(x + s * w * 0.38 - 0.05, x + s * w * 0.38 + 0.05, 0, 0.42, z - 0.05, z + 0.3, 'timber_b', 0.015)
    h.box(x - w / 2, x + w / 2, 0.42, 0.49, z - 0.08, z + 0.34, 'plank_a', 0.015, grain='a')


# ================================================================== townhouse_c: фахверк, 7,5 × 8, два этажа с выносом 0,6 м, конёк 11,3 м
def townhouse_c_a(h):
    """Нарядный фахверк: два выноса, кресты и гнутые раскосы, щипец на улицу, дранка."""
    W, pl = 7.5, 'plaster_a'
    plinth(h, W, 8, F)
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    storey(h, F, 3.0, W, -4, 4, 'timber', plaster=pl, corner='post', under='panel', side='none', sides=side,
           south=[win(-2.7, 0.95, 1.0, 1.3), win(-1.35, 0.95, 1.0, 1.3), door(0.3, 1.15, 2.25, sw=('door_green',) * 3), win(2.35, 1.5, 1.0, 1.3, bars=2)],
           north=[win(-2), door(0.4), win(2.4)])
    steps(h, 0.3, 4.05)
    lantern(h, -0.55, F + 1.75, 4.0)
    y = F + 3.0
    jetty(h, y, W, 4.0, 4.55)
    storey(h, y, 3.1, W, -4, 4.55, 'timber', plaster=pl, corner='post', under='x', side='/', sides=side, step=1.0,
           south=[win(x, 0.9, 1.05, 1.35, shutters='door_b', flowers=True) for x in (-2.2, 0, 2.2)], north=[win(-2), win(0), win(2)])
    y += 3.1
    jetty(h, y + 0.02, W, 4.55, 4.8, 9)
    pr = front_gable(h, W, -4, 4.8, y, 4.75, 'shingle', ovf=0.5)
    gable(h, 4.8, y, pr, 'timber', [win(-0.62, 0.8, 0.95, 1.1), win(0.62, 0.8, 0.95, 1.1)], plaster=pl, under='x', side='/', step=1.0)
    gable(h, -4, y, pr, 'timber', [], 180, plaster=pl)
    chimney(h, 1.9, -1.8, y + 1.0, 3.4)


def townhouse_c_b(h):
    """Аркада: первый этаж отступает за деревянные столбы, над ним зелёный фахверк с полувальмой."""
    W, pl = 7.5, 'plaster_green'
    plinth(h, W, 8, 0.3)
    side = dict(style='stone', kw=dict(patch=0.25, plaster=pl))
    zi = 2.55
    storey(h, 0.3, 3.15, W, -4, zi, 'stone', tone='warm', corner=None, sides=side,
           south=[win(-2.3, 1.0, 0.95, 1.4, arch=True), door(-0.35, 1.15, 2.35, arch=True), win(1.35, 1.0, 0.95, 1.4, arch=True),
                  win(2.75, 1.0, 0.95, 1.4, arch=True)], north=[win(-2), door(0.4), win(2.4)])
    y = F + 3.0
    h.box(-W / 2, W / 2, 0.24, 0.31, zi - 0.1, 4.05, 'hewn_c', 0.0)
    xs = [-3.55, -1.2, 1.2, 3.55]
    for x in xs:  # столбы аркады на каменных базах
        h.vol(x - 0.16, x + 0.16, 0.3, y - 0.3, 3.65, 3.97, 'timber_a')
        h.box(x - 0.24, x + 0.24, 0.28, 0.85, 3.56, 4.04, 'hewn_b', 0.04)
        h.box(x - 0.15, x + 0.15, 0.85, y - 0.3, 3.65, 3.95, 'timber_a', 0.035, grain='b')
    for a, b in zip(xs, xs[1:]):  # гнутые подкосы — арки
        for s, x in ((1, a + 0.15), (-1, b - 0.15)):
            pts = [(x, y - 1.35), (x + s * 0.16, y - 0.85), (x + s * 0.48, y - 0.5), (x + s * 0.98, y - 0.32)]
            for p, q in zip(pts, pts[1:]):
                h.rod((p[0], p[1], 3.8), (q[0], q[1], 3.8), 0.2, 0.17, 'timber_b', 0.02, up=(0, 0, 1))
    h.box(-W / 2, W / 2, y - 0.32, y - 0.02, 3.62, 3.98, 'timber_a', 0.03, grain='a')
    h.vol(-W / 2, W / 2, y - 0.32, y, 2.5, 4)
    jetty(h, y, W, zi, 4.45, 9)
    sd = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    storey(h, y, 3.1, W, -4, 4.45, 'timber', plaster=pl, corner='post', under='diamond', side='none', sides=sd,
           south=[win(x, 0.9, 1.0, 1.4) for x in (-2.75, -1.45, 0, 1.45, 2.75)], north=[win(-2), win(0), win(2)])
    y += 3.1
    pr = front_gable(h, W, -4, 4.45, y, 4.75, 'tile', ovf=0.45, jy=2.6)
    gable(h, 4.45, y, Cut(pr, 2.6), 'timber', [win(-0.95, 0.72, 0.95, 1.05), win(0, 0.72, 0.95, 1.05), win(0.95, 0.72, 0.95, 1.05)], plaster=pl, under='x')
    gable(h, -4, y, pr, 'timber', [], 180, plaster=pl)
    chimney(h, -2.0, -1.6, y + 0.9, 3.4)


def townhouse_c_c(h):
    """Конёк вдоль улицы, ворота во двор, эркер и слуховые окна, доски и охра."""
    W, pl = 7.5, 'plaster_yel'
    plinth(h, W, 8, F)
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    storey(h, F, 3.0, W, -4, 4, 'planks', corner='post', sides=side,
           south=[gate(-2.05, 2.2, 2.55), door(0.35, 1.1, 2.25), win(2.35, 1.0, 0.95, 1.3, shutters='door_green')], north=[win(-2), door(0.4), win(2.4)])
    steps(h, 0.35, 4.05, 1.4)
    y = F + 3.0
    jetty(h, y, W, 4.0, 4.5)
    storey(h, y, 3.1, W, -4, 4.5, 'timber', plaster=pl, corner='post', under='x', side='none', sides=side,
           south=[win(-2.75, 0.86, 1.0, 1.35), win(-1.1, 0.86, 1.0, 1.35)], north=[win(-2), win(0), win(2)])
    with h.at(0, 0, 4.5):
        oriel(h, 1.85, y + 0.12, 2.5, 0.72, 2.75, 'shingle', plaster=pl, rise=0.95, base=0.6,
              ops=[win(-0.56, 0.8, 0.9, 1.45), win(0.56, 0.8, 0.9, 1.45)])
    y += 3.1
    zc, S = 0.25, 4.25
    with h.at(0, y, zc):
        pr = roof(h, S, -W / 2, W / 2, 4.55, 'shingle', ('gable', 'gable'), 0.4, 0.16, 0.45, 1.6)
    side_gables(h, W, zc, y, pr, 'timber', plaster=pl)
    for x in (-2.2, -0.35):
        dormer(h, x, y + 0.75, 3.75, 1.35, 1.25, 2.4, 0.85, 'shingle', plaster=pl)
    dormer(h, 1.9, y + 2.2, 2.45, 1.1, 0.85, 1.9, 0.6, 'shingle', 'planks', op=win(0, 0.5, 0.18, 0.5, lead=False), frame=False)
    chimney(h, -2.4, -0.7, y + 3.0, 2.6)


def townhouse_c_d(h):
    """Розовый фахверк с парным щипцом во весь фасад, на углу плющ."""
    W, pl = 7.5, 'plaster_peach'
    plinth(h, W, 8, F)
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    storey(h, F, 3.0, W, -4, 4, 'stone', tone='grey', patch=0.4, plaster=pl, corner='stone',
           south=[door(-2.55, 1.05, 2.2, arch=True), win(-0.75, 0.95, 0.95, 1.3), win(1.05, 0.95, 0.95, 1.3), win(2.7, 0.8, 0.95, 1.3)],
           north=[win(-2), door(0.4), win(2.4)])
    steps(h, -2.55, 4.05, 1.3)
    y = F + 3.0
    jetty(h, y, W, 4.0, 4.3)
    storey(h, y, 3.1, W, -4, 4.3, 'timber', plaster=pl, corner='post', under='curve', side='none', sides=side,
           south=[win(-2.6, 0.86, 1.0, 1.35, shutters='door_b'), win(0.0, 1.5, 1.0, 1.35, bars=2, shutters='door_b', flowers=True), win(2.6, 0.86, 1.0, 1.35, shutters='door_b')],
           north=[win(-2), win(0), win(2)])
    y += 3.1
    zc, S = 0.15, 4.15
    with h.at(0, y, zc):
        pr = roof(h, S, -W / 2, W / 2, 4.0, 'tile_dark', ('gable', 'gable'), 0.4, 0.16, 0.4, 1.5)
    side_gables(h, W, zc, y, pr, 'timber', plaster=pl)
    # парный щипец: два одинаковых поперечных щипца на весь фасад
    for x in (-1.85, 1.85):
        with h.at(x, y, 4.3):
            with h.at(0, 0, 0.03, 270):
                p2 = roof(h, 1.72, -4.0, 0, 2.95, 'tile_dark', ('wall', 'gable'), 0.14, 0.4, 0.35, 0.8)
            gable(h, 0.03, 0.0, p2, 'timber', [win(0, 0.86, 0.6, 1.1)], plaster=pl, rail=0.6, under='v')
    chimney(h, 0.0, -0.8, y + 2.8, 2.5)
    with h.at(0, F, 4.0):
        ivy(h, [(3.45, 0.2, 0.3), (3.3, 0.6, 0.34), (3.5, 1.0, 0.28), (3.35, 1.45, 0.3), (3.2, 1.9, 0.26), (3.45, 2.2, 0.24), (3.0, 2.45, 0.2),
                (3.1, 0.15, 0.25), (2.75, 0.05, 0.2)])


# ================================================================== poor_house: мазанка, 6 × 7, один этаж, конёк 6 м
def crooked(h, k=1.0, lean=0.02):
    """Покосившийся дом: стены чуть «плывут», конёк просел посередине."""
    import math
    a = h.rng.uniform(0, 6)

    def f(p):
        x, y, z = p
        t = max(0.0, y)
        return (x + lean * t * k + 0.035 * k * math.sin(z * 0.9 + a) * min(t, 1.5),
                y - 0.03 * k * t * math.cos(min(1.5, abs(z) * 0.45)) * math.cos(min(1.5, abs(x) * 0.4)) - 0.02 * k * math.sin(x * 1.1 + a) * min(t, 1.0),
                z + 0.03 * k * math.sin(x * 0.8 + a * 2) * min(t, 1.5))
    h.wallseg = 0.75
    return h.bend(f)


def stone_base(h, W, D, H=0.5, tone='grey', doors=()):
    """Низ мазанки из булыжника: защита от воды."""
    h.vol(-W / 2 - 0.05, W / 2 + 0.05, -1, H, -D / 2 - 0.05, D / 2 + 0.05, 'stone_c')
    for rot, L, off in ((0, W, D / 2), (90, D, W / 2), (180, W, D / 2), (270, D, W / 2)):
        with h.at(0, 0, 0, rot):
            with h.at(0, 0, off):
                x = -L / 2 - 0.08
                while x < L / 2 - 0.05:
                    w = h.rng.uniform(0.4, 0.85)
                    if L / 2 + 0.08 - (x + w) < 0.3:
                        w = L / 2 + 0.08 - x
                    top, zz, sw = H - h.rng.uniform(0.0, 0.16), 0.1 - h.rng.uniform(0, 0.04), h.rng.choice(tp.STONES[tone])
                    for a, b in tp.walls.minus([(x, x + w)], doors) if rot == 0 and doors else [(x, x + w)]:
                        if b - a > 0.06:
                            h.box(a + 0.012, b - 0.012, -1.0, top, -0.3, zz, sw, 0.05)
                    x += w


def poor_house_a(h):
    """Соломенный щипец на улицу, глина осыпалась до плетня, бочка у стены."""
    W, D, H = 6.0, 7.0, 2.75
    with crooked(h, 1.0, 0.018):
        stone_base(h, W, D, 0.45, doors=(-0.42, 0.82))
        storey(h, 0.1, H - 0.1, W, -3.5, 3.5, 'daub', plaster='plaster_b', corner='post',
               south=[win(-1.75, 0.8, 0.95, 0.85, shutters='plank_b', lead=False), door(0.2, 1.0, 1.95), win(1.95, 0.7, 0.95, 0.85, lead=False)],
               north=[win(-1.2, 0.7, 0.95, 0.8, lead=False)], east=[win(0.8, 0.7, 0.95, 0.8, lead=False)], west=[win(-0.8, 0.7, 0.95, 0.8, lead=False)])
        pr = front_gable(h, W, -3.5, 3.5, H, 2.95, 'thatch', 0.4, 0.55, 0.3, 1.2)
        gable(h, 3.5, H, pr, 'planks', [win(0, 0.6, 0.55, 0.65, closed='plank_a')], frame=False)
        gable(h, -3.5, H, pr, 'planks', [], 180, frame=False)
        chimney(h, 1.3, -1.2, H + 1.0, 2.5, 0.66, 0.52, pots=1)
    barrel(h, 2.55, 0, 3.95)
    h.box(-0.45, 0.85, -0.3, 0.12, 3.55, 4.05, 'stone_b', 0.04)


def poor_house_b(h):
    """Конёк вдоль улицы, навес с дровами сбоку от двери."""
    W, D, H = 6.0, 7.0, 2.6
    with crooked(h, 1.0, -0.015):
        stone_base(h, W, D, 0.6, 'warm', (-2.32, -1.08))
        storey(h, 0.1, H - 0.1, W, -3.5, 3.1, 'daub', plaster='plaster_yel', corner='post',
               south=[door(-1.7, 1.0, 1.95, sw=('plank_b', 'plank_c', 'plank_a')), win(0.1, 0.8, 0.95, 0.85, shutters='door_green', lead=False)],
               north=[win(-1.2, 0.7, 0.95, 0.8, lead=False)])
        with h.at(0, H, -0.2):
            pr = roof(h, 3.3, -3, 3, 3.1, 'thatch', ('half', 'half'), 0.42, 0.2, 0.3, 1.2, 1.7)
        side_gables(h, W, -0.2, H, Cut(pr, 1.7), 'daub', plaster='plaster_yel')
        chimney(h, -1.6, -0.9, H + 1.6, 2.2, 0.66, 0.52, pots=1)
    canopy(h, 1.95, 2.25, 3.1, 1.9, 0.85, 'shingle', 0.4)
    logs(h, 1.95, 0.02, 3.55, 6, 0.55, 0.115)
    h.box(-2.35, -1.05, -0.3, 0.12, 3.15, 3.65, 'stone_b', 0.04)


def poor_house_c(h):
    """Дощатая хибара: заплаты, дранка вперемешку, лесенка к чердаку."""
    W, D, H = 6.0, 7.0, 2.7
    with crooked(h, 1.1, 0.02):
        stone_base(h, W, D, 0.35, doors=(0.88, 2.12))
        storey(h, 0.1, H - 0.1, W, -3.5, 3.5, 'planks', corner='post',
               south=[door(1.5, 1.0, 1.95, sw=('plank_c', 'plank_b', 'plank_c')), win(-1.3, 0.9, 0.95, 0.9, shutters='plank_a', lead=False)],
               north=[win(-1.2, 0.7, 0.95, 0.8, lead=False)], east=[win(0, 0.7, 0.95, 0.8, lead=False)])
        pr = front_gable(h, W, -3.5, 3.5, H, 3.05, 'shingle', 0.38, 0.45, 0.25, 1.2)
        gable(h, 3.5, H, pr, 'planks', [gate(-0.05, 1.1, 1.35)], frame=False)
        gable(h, -3.5, H, pr, 'planks', [], 180, frame=False)
        for (x, y, rz, w) in ((-2.4, 0.4, 9, 0.8), (-0.2, 2.0, 5, 0.9)):  # заплаты
            h.box(x - w / 2, x + w / 2, y, y + 0.22, 3.5, 3.56, 'plank_a', 0.012, grain='a')
            h.box(x - w / 2 + 0.1, x + w / 2 + 0.06, y + 0.24, y + 0.45, 3.5, 3.555, 'plank_c', 0.012, grain='a')
        chimney(h, 1.5, -1.0, H + 1.1, 2.4, 0.62, 0.5, pots=1)
    ladder(h, -0.05, 0, 3.6, 2.85, 0.75)
    sack(h, 2.5, 0, 3.85, 0.27)
    h.box(0.9, 2.1, -0.3, 0.12, 3.55, 4.0, 'stone_b', 0.04)


def poor_house_d(h):
    """Каменный низ, розоватая глина, соломенная крыша «шапкой» с окошком."""
    W, D, H = 6.0, 7.0, 2.75
    with crooked(h, 0.8, 0.012):
        stone_base(h, W, D, 0.95, 'warm', (-0.97, 0.27))
        storey(h, 0.1, H - 0.1, W, -3.5, 3.5, 'daub', plaster='plaster_peach', corner='post', bare=0.2,
               south=[win(-2.0, 0.75, 1.1, 0.8, lead=False, flowers=True), door(-0.35, 1.0, 1.95, sw=('door_b', 'door_b', 'plank_b')), win(1.6, 0.9, 1.1, 0.8, lead=False, shutters='door_b')],
               north=[win(-1.2, 0.7, 1.05, 0.8, lead=False)], east=[win(0.8, 0.7, 1.05, 0.8, lead=False)])
        with h.at(0, H, 0):
            pr = roof(h, 3.5, -3, 3, 3.0, 'thatch', ('gable', 'gable'), 0.42, 0.22, 0.3, 1.2)
        side_gables(h, W, 0, H, pr, 'daub', plaster='plaster_peach')
        dormer(h, 0.5, H + 0.55, 2.9, 1.3, 0.95, 2.2, 0.75, 'thatch', 'planks', op=win(0, 0.62, 0.22, 0.55, lead=False), ov=0.16, frame=False)
        chimney(h, -1.9, -0.6, H + 2.1, 2.0, 0.66, 0.52, tone='warm', pots=1)
    pot(h, 0.6, 0, 3.85, 0.2, 0.42)
    pot(h, 1.0, 0, 3.8, 0.15, 0.3, 'tile_c')
    h.box(-1.0, 0.3, -0.3, 0.12, 3.55, 4.05, 'stone_b', 0.04)


# ================================================================== corner_house: камень, 8 × 8, три этажа, башенка на углу (+x, +z), 13,8 м
TX, TZ = 3.0, 3.0


def round_wall(h, R, y, H, style, ops, x=TX, z=TZ, **kw):
    """Круглая стена башни. x проёма — дуга от юга к востоку: 0 — юг, R·π/2 — восток."""
    import math
    L = 2 * math.pi * R
    if h.lod == 2:
        with h.solid():
            n = 8
            for i in range(n):
                q = [(x + R * math.sin(t), yy, z + R * math.cos(t)) for t, yy in
                     ((2 * math.pi * i / n, y), (2 * math.pi * (i + 1) / n, y), (2 * math.pi * (i + 1) / n, y + H), (2 * math.pi * i / n, y + H))]
                h.poly(q, 'hewn_b')
        return
    old = getattr(h, 'wallseg', None)
    h.wallseg = 0.7 if h.lod else 0.36
    with h.bend(lambda p: (x + (R + p[2]) * math.sin(p[0] / R), p[1] + y, z + (R + p[2]) * math.cos(p[0] / R))):
        tp.WALL[style](h, -L / 2, L / 2, H, ops, **kw)
    h.wallseg = old


def ring_band(h, R, y, H=0.2, out=0.09, sw='hewn_a', x=TX, z=TZ):
    h.lathe(x, y, z, [(R - 0.1, 0), (R + out * 0.7, 0), (R + out, H * 0.35), (R + out, H * 0.75), (R + out * 0.5, H), (R - 0.1, H)], sw, 24, cap=False)


def corner_body(h, styles, fronts, easts, H=(3.1, 2.75, 2.55), base=0.6, sides=None):
    """Три этажа углового дома; фасады — юг и восток."""
    y = base
    for i, (st, kw) in enumerate(styles):
        storey(h, y, H[i], 8, -4, 4, st, south=fronts[i], east=easts[i], north=[win(-2.2), win(0.6)] if i else [door(1.8), win(-1.4)],
               west=[], corner='stone', **kw)
        y += H[i]
        if i < 2 and h.lod != 2:  # каменный поясок
            for rot in (0, 90, 180, 270):
                with h.at(rot=rot):
                    h.box(-4.06, 4.06, y - 0.1, y + 0.1, 3.8, 4.09, 'hewn_a', 0.03, grain='a')
    return y


def corner_house_a(h):
    """Весь каменный, круглая башня от земли, сланцевые шатры."""
    plinth(h, 8, 8, 0.6)
    s = [win(-2.8, 0.95, 1.0, 1.45, arch=True), door(-1.15, 1.2, 2.5, arch=True, sw=('door_b', 'door_b', 'door_a')), win(0.55, 0.95, 1.0, 1.45, arch=True)]
    e = [win(-0.9, 0.95, 1.0, 1.45, arch=True), win(0.7, 0.95, 1.0, 1.45, arch=True), win(2.4, 0.95, 1.0, 1.45, arch=True)]
    y = corner_body(h, [('stone', dict(tone='warm')), ('stone', dict(tone='pale', patch=0.36, plaster='plaster_a')), ('stone', dict(tone='pale', patch=0.36, plaster='plaster_a'))],
                    [s, [win(x, 0.9, 0.9, 1.35, flowers=x < -2) for x in (-2.8, -1.1, 0.55)], [win(x, 0.86, 0.85, 1.2) for x in (-2.8, -1.1, 0.55)]],
                    [e, [win(x, 0.9, 0.9, 1.35) for x in (-0.9, 0.7, 2.4)], [win(x, 0.86, 0.85, 1.2) for x in (-0.9, 0.7, 2.4)]])
    with h.at(-1.15, 0.0, 4.05):
        steps(h, 0, 0, 1.6, 0.6)
    lantern(h, -2.05, 2.4, 4.0)
    with h.at(0, y, 0):
        roof(h, 4, -4, 4, 3.9, 'slate', ('hip', 'hip'), 0.35, 0.35, 0.4, 1.5)
    dormer(h, -1.4, y + 0.7, 3.25, 1.4, 1.2, 2.2, 0.8, 'slate', 'plain', plaster='plaster_a', band=False, op=win(0, 0.7, 0.25, 0.8))
    R = 1.35
    for i, (yy, H) in enumerate(((-0.3, 4.0), (3.7, 2.75), (6.45, 4.0))):
        k = (0.72, 1.45, 2.2) if i else (0.95, 1.9)
        round_wall(h, R, yy, H, 'stone', [win(x - 0.35, 0.56, (1.35 if i else 1.75) + (0.9 if i == 2 else 0), 1.2, arch=True) for x in k], tone='warm', wmin=0.36, wmax=0.62)
    for yy in (3.65, 6.4, 8.9):
        ring_band(h, R, yy)
    ring_band(h, R, 10.3, 0.24, 0.16)
    cone(h, TX, 10.5, TZ, R + 0.08, 3.3, 'slate')
    chimney(h, -2.4, -1.4, y + 1.6, 3.0)


def corner_house_b(h):
    """Камень внизу, охра выше; гранёный эркер-башенка на кронштейне со второго этажа, красная черепица."""
    pl = 'plaster_yel'
    plinth(h, 8, 8, 0.6)
    y = corner_body(h, [('stone', dict(tone='grey')), ('plain', dict(plaster=pl)), ('plain', dict(plaster=pl))],
                    [[shop_o for shop_o in (win(-2.6, 1.5, 0.95, 1.5, arch=True, bars=2), door(-0.35, 1.2, 2.45, arch=True), win(1.6, 1.0, 0.95, 1.5, arch=True))],
                     [win(x, 0.95, 0.85, 1.45, shutters='door_b') for x in (-2.75, -0.7)] , [win(x, 0.86, 0.8, 1.25) for x in (-2.75, -0.7)]],
                    [[win(-1.6, 1.0, 0.95, 1.5, arch=True), win(0.3, 1.0, 0.95, 1.5, arch=True), door(2.4, 1.1, 2.3, arch=True)],
                     [win(x, 0.95, 0.85, 1.45, shutters='door_b') for x in (0.7, 2.75)], [win(x, 0.86, 0.8, 1.25) for x in (0.7, 2.75)]])
    with h.at(-0.35, 0, 4.05):
        steps(h, 0, 0, 1.6, 0.6)
    with h.at(4.05, 0, -2.4, 90):
        steps(h, 0, 0, 1.4, 0.6)
    lantern(h, 0.55, 2.4, 4.0)
    with h.at(0, y, 0, 270):
        pr = roof(h, 4, -4, 4, 3.9, 'tile', ('half', 'half'), 0.35, 0.3, 0.4, 1.5, 2.1)
    for z, rot in ((4, 0), (-4, 180)):
        gable(h, z, y, Cut(pr, 2.1), 'plain', [win(-0.7, 0.8, 0.5, 1.15, arch=True)] if rot == 0 else [], rot, plaster=pl, band=False)
    R, yb = 1.45, 3.45
    if h.lod == 2:
        with h.solid():
            h.lathe(TX, yb - 1.5, TZ, [(0.3, 0), (0.9, 0.6), (R, 1.5)], 'hewn_b', 8)
    h.lathe(TX, yb - 1.55, TZ, [(0.12, 0), (0.5, 0.12), (0.5, 0.3), (0.82, 0.45), (0.86, 0.68), (1.16, 0.84), (1.2, 1.08), (1.44, 1.22), (R + 0.06, 1.55)], 'hewn_b', 20)
    for i, H in enumerate((2.9, 2.9)):
        round_wall(h, R, yb + 2.9 * i, H, 'timber', [win(x, 0.72, 0.95, 1.3) for x in (-0.02, 1.14, 2.3)] + ([] if i else []), plaster=pl, under='x', side='none', step=1.1, ends=False)
        ring_band(h, R, yb + 2.9 * i - 0.06, 0.18, 0.08, 'timber_a')
    ring_band(h, R, yb + 5.76, 0.22, 0.12, 'timber_b')
    cone(h, TX, yb + 5.95, TZ, R + 0.08, 4.15, 'tile', 0.5)
    chimney(h, -2.0, -1.5, y + 1.7, 3.0)


def corner_house_c(h):
    """Каменный первый этаж с аркой, голубой фахверк выше, башня с колоколенкой и часами-фонарём."""
    pl = 'plaster_blue'
    plinth(h, 8, 8, 0.6)
    tk = dict(plaster=pl, side='none', step=1.3)
    y = 0.6
    storey(h, y, 3.1, 8, -4, 4, 'stone', tone='warm', corner='stone', south=[win(-2.75, 1.0, 0.95, 1.4), door(-1.0, 1.2, 2.45, arch=True, sw=('door_green',) * 3), win(0.75, 1.0, 0.95, 1.4)],
           east=[win(-0.7, 1.0, 0.95, 1.4), win(1.0, 1.0, 0.95, 1.4), win(2.7, 1.0, 0.95, 1.4)], north=[door(1.8), win(-1.4)], west=[])
    y += 3.1
    with h.at(-1.0, 0, 4.05):
        steps(h, 0, 0, 1.6, 0.6)
    canopy(h, -1.0, 3.75, 4.0, 2.1, 0.95, 'slate', 0.5)
    for i, H in enumerate((2.75, 2.55)):
        w, u = (1.35, 'diamond') if i == 0 else (1.2, 'curve')
        storey(h, y, H, 8, -4, 4, 'timber', corner='post', under=u, south=[win(x, 0.86, 0.95, w) for x in (-3.0, -1.7, -0.4, 0.9)],
               east=[win(x, 0.86, 0.95, w) for x in (-0.9, 0.4, 1.7, 3.0)], north=[win(-2.2), win(0.6)], west=[], **tk)
        y += H
    with h.at(0, y, 0):
        pr = roof(h, 4, -4, 4, 3.9, 'slate', ('gable', 'gable'), 0.35, 0.2, 0.4, 1.5)
    side_gables(h, 8, 0, y, pr, 'timber', ((win(0.6, 0.8, 0.7, 1.1),), ()), plaster=pl)
    dormer(h, -2.0, y + 0.7, 3.3, 1.4, 1.25, 2.2, 0.85, 'slate', plaster=pl)
    R = 1.4
    round_wall(h, R, -0.3, 4.0, 'stone', [win(1.1, 0.6, 1.75, 1.2, arch=True)], tone='warm', wmin=0.36, wmax=0.62)
    round_wall(h, R, 3.7, 5.3, 'stone', [win(1.1, 0.6, 0.9, 1.3, arch=True), win(1.1, 0.6, 3.5, 1.3, arch=True)], tone='pale', patch=0.3, plaster='plaster_a', wmin=0.36, wmax=0.62)
    ring_band(h, R, 3.65)
    ring_band(h, R, 8.95, 0.26, 0.2)
    # открытая колоколенка на восьми столбах
    import math
    for i in range(8):
        a = math.pi * (i + 0.5) / 4
        x, z = TX + 1.22 * math.sin(a), TZ + 1.22 * math.cos(a)
        h.vol(x - 0.12, x + 0.12, 9.2, 10.6, z - 0.12, z + 0.12)
        with h.at(x, 9.2, z, math.degrees(a)):
            h.box(-0.12, 0.12, 0, 1.4, -0.12, 0.12, 'timber_a', 0.025, grain='b')
            h.box(-0.5, 0.5, 0.0, 0.42, -0.05, 0.05, 'plank_b', 0.02) if i % 2 else h.box(-0.5, 0.5, 0.0, 0.42, -0.04, 0.04, 'plank_c', 0.02)
    h.lathe(TX, 9.12, TZ, [(R + 0.05, 0), (R + 0.05, 0.1), (0.0, 0.12)], 'plank_a', 16, cap=False)
    h.lathe(TX, 9.6, TZ, [(0.42, 0), (0.36, 0.12), (0.28, 0.45), (0.16, 0.62), (0.05, 0.7), (0.05, 1.0)], 'cloth_yel', 14)  # колокол
    ring_band(h, R, 10.55, 0.22, 0.1, 'timber_b')
    cone(h, TX, 10.72, TZ, R + 0.05, 3.1, 'slate', 0.55)
    chimney(h, 0.2, -1.0, y + 2.3, 3.0)


# ================================================================== shop_house: лавка, 7,5 × 8, конёк 10,9 м
def shopfront(h, o, goods, counter='plank_a', door_sw='plank_b'):
    """Прилавок: широкий проём, откидная доска на цепях, полки внутри и товар."""
    x0, x1, y0, y1 = o['x0'], o['x1'], o['y0'], o['y1']
    w = x1 - x0
    # ниша с полками
    h.poly([(x0, y0, -0.9), (x1, y0, -0.9), (x1, y1, -0.9), (x0, y1, -0.9)], 'plank_c', n=(0, 0, 1))
    for s, x in ((1, x0), (-1, x1)):
        h.poly([(x, y0, -0.9), (x, y0, 0), (x, y1, 0), (x, y1, -0.9)], 'plank_b', n=(s, 0, 0))
    h.poly([(x0, y1, 0), (x1, y1, 0), (x1, y1, -0.9), (x0, y1, -0.9)], 'plank_b', n=(0, -1, 0))
    h.box(x0, x1, y0 - 0.06, y0 + 0.02, -0.9, 0.62, counter, 0.02, grain='a')  # прилавок
    ys = y0 + (y1 - y0) * 0.55
    h.box(x0, x1, ys - 0.03, ys + 0.02, -0.88, -0.5, 'plank_a', 0.012, grain='a')
    for x in (x0 + 0.12, x1 - 0.12):
        h.rod((x, y0 - 0.55, 0.02), (x, y0 - 0.07, 0.5), 0.07, 0.07, 'timber_b', 0.012)
    for x in (x0, x1):
        h.box(x - 0.08, x + 0.08, y0 - 0.06, y1, -0.12, 0.06, 'timber_a', 0.02, grain='b')
    h.box(x0 - 0.12, x1 + 0.12, y1, y1 + 0.2, -0.12, 0.08, 'timber_a', 0.02, grain='a')
    n = max(4, round(w / 0.36))
    for row, (yy, zz) in enumerate(((y0 + 0.02, 0.32), (y0 + 0.02, -0.12), (ys + 0.02, -0.68))):
        for i in range(n):
            x = x0 + 0.22 + (w - 0.44) * i / (n - 1)
            GOODS[goods](h, x, yy, zz, i + row * 3, row)


def g_bread(h, x, y, z, i, row):
    r = h.rng.uniform(0.9, 1.1)
    if i % 3 == 0:
        h.blob(x, y + 0.08, z, 0.17 * r, 0.1, 0.12, 'tile_a', 8, 5)
    elif i % 3 == 1:
        h.blob(x, y + 0.09, z, 0.12 * r, 0.11, 0.12, 'tile_c', 8, 5)
    else:
        for k in (-1, 0, 1):
            h.blob(x + 0.01, y + 0.05, z + k * 0.1, 0.16, 0.05, 0.045, 'tile_a', 6, 4)


def g_cloth(h, x, y, z, i, row):
    sw = ['cloth_red', 'cloth_blue', 'cloth_yel', 'door_green', 'plaster_blue', 'cloth_red', 'plaster_a'][i % 7]
    if row == 0:
        h.lathe(x, y + 0.09, z - 0.22, [(0.09, 0), (0.09, 0.44)], sw, 9, axis='z')
    else:
        for k in range(3):
            h.box(x - 0.15, x + 0.15, y + 0.075 * k, y + 0.075 * k + 0.07, z - 0.13, z + 0.13, ['cloth_blue', 'cloth_yel', 'cloth_red', 'plaster_a'][(i + k) % 4], 0.02)


def g_flask(h, x, y, z, i, row):
    sw = ['leaf', 'cloth_blue', 'cloth_red', 'glass', 'cloth_yel'][i % 5]
    if i % 3 == 2:
        pot(h, x, y, z, 0.11, 0.22, 'tile_c')
    else:
        r = 0.095 if i % 2 else 0.075
        h.lathe(x, y, z, [(r * 0.8, 0), (r, r * 0.8), (r * 0.8, r * 1.7), (0.03, r * 2.2), (0.03, r * 3), (0.045, r * 3.1)], sw, 9)
        h.lathe(x, y + r * 3.05, z, [(0.03, 0), (0.035, 0.05)], 'plank_a', 6)


def g_boot(h, x, y, z, i, row):
    sw = ['plank_b', 'tile_c', 'timber_b'][i % 3]
    for s in (-1, 1):
        h.lathe(x + s * 0.07, y + 0.03, z - 0.06, [(0.052, 0), (0.05, 0.14), (0.062, 0.28)], sw, 7)
        h.blob(x + s * 0.07, y + 0.05, z + 0.03, 0.055, 0.05, 0.12, sw, 7, 4)


GOODS = {'bread': g_bread, 'cloth': g_cloth, 'flask': g_flask, 'boot': g_boot}


def shop_body(h, pl, shop_x, shop_w, door_x, aw, goods, sg, style_g, gkw, sign_x, extra=(), door_kw=None):
    W = 7.5
    plinth(h, W, 8, F)
    so = shop(shop_x, shop_w, 0.75, 1.65)
    storey(h, F, 3.2, W, -4, 4, style_g, corner='stone' if style_g in ('stone', 'plain') else 'post',
           south=[so, door(door_x, 1.1, 2.25, **(door_kw or {}))] + list(extra), north=[win(-2), door(0.4), win(2.4)],
           sides=dict(style='stone', kw=dict(patch=0.18, plaster=pl)), **gkw)
    steps(h, door_x, 4.05, 1.4)
    with h.at(0, F, 4.0):
        if h.lod != 2:
            shopfront(h, so, goods)
        else:
            h.vol(so['x0'], so['x1'], 0.6, 0.8, 0, 0.6, 'plank_a')
        awning(h, shop_x, 2.95, 0.04, shop_w + 0.5, 1.3, 0.62, aw)
    sign(h, sign_x, F + 2.75, 4.0, sg)
    return F + 3.2


def shop_house_a(h):
    """Пекарня: полосатый красный навес, хлеб на прилавке, кремовый фахверк под щипцом."""
    W, pl = 7.5, 'plaster_a'
    y = shop_body(h, pl, -1.3, 3.2, 1.55, 'awning_red', 'bread', 'sign_bread', 'stone', dict(tone='warm', patch=0.4, plaster=pl), 3.0)
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    jetty(h, y, W, 4.0, 4.2)
    storey(h, y, 3.1, W, -4, 4.2, 'timber', plaster=pl, corner='post', under='v', side='none', sides=side,
           south=[win(x, 0.9, 1.0, 1.35, shutters='door_b', flowers=x == 0) for x in (-2.3, 0, 2.3)], north=[win(-2), win(0), win(2)])
    y += 3.1
    pr = front_gable(h, W, -4, 4.2, y, 10.9 - y, 'tile', ovf=0.45)
    gable(h, 4.2, y, pr, 'timber', [win(0, 1.4, 0.95, 1.1, bars=2)], plaster=pl, under='v')
    gable(h, -4, y, pr, 'timber', [], 180, plaster=pl)
    chimney(h, 1.8, -1.0, y + 1.1, 3.2, 0.95, 0.7)
    sack(h, 2.75, 0, 4.35, 0.26)
    sack(h, 3.2, 0, 4.4, 0.24)


def shop_house_b(h):
    """Лавка портного: синий навес, рулоны ткани, розовый дом, конёк вдоль улицы и две люкарны."""
    W, pl = 7.5, 'plaster_peach'
    y = shop_body(h, pl, 1.25, 3.3, -1.7, 'awning_blue', 'cloth', 'sign_scissors', 'plain', dict(plaster=pl), -3.1, door_kw=dict(arch=True, sw=('door_b',) * 3))
    storey(h, y, 3.3, W, -4, 4, 'plain', plaster=pl, corner='stone', sides=dict(style='plain', kw=dict(plaster=pl)),
           south=[win(x, 0.95, 0.9, 1.6, arch=True, flowers=abs(x) > 1) for x in (-2.4, -0.8, 0.8, 2.4)], north=[win(-2), win(0), win(2)])
    y += 3.3
    with h.at(0, y, 0):
        pr = roof(h, 4, -W / 2, W / 2, 3.75, 'slate', ('gable', 'gable'), 0.38, 0.16, 0.4, 1.4)
    side_gables(h, W, 0, y, pr, 'plain', plaster=pl, band=False)
    for x in (-1.75, 1.75):
        dormer(h, x, y + 0.7, 3.35, 1.45, 1.35, 2.4, 0.9, 'slate', 'plain', plaster=pl, band=False, op=win(0, 0.75, 0.25, 0.95, arch=True))
    chimney(h, 0, -0.9, y + 2.6, 2.2, tone='pale')


def shop_house_c(h):
    """Лавка травника: зелёный навес, склянки, дощатый низ, эркер, плющ."""
    W, pl = 7.5, 'plaster_green'
    y = shop_body(h, pl, -1.35, 3.0, 1.45, 'awning_green', 'flask', 'sign_flask', 'planks', {}, 3.05, door_kw=dict(sw=('door_green',) * 3))
    side = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.0))
    jetty(h, y, W, 4.0, 4.25)
    storey(h, y, 3.2, W, -4, 4.25, 'timber', plaster=pl, corner='post', under='curve', side='none', sides=side,
           south=[win(1.1, 0.9, 1.0, 1.4), win(2.65, 0.9, 1.0, 1.4)], north=[win(-2), win(0), win(2)])
    with h.at(0, 0, 4.25):
        oriel(h, -1.6, y + 0.15, 2.7, 0.65, 2.85, 'shingle', plaster=pl, rise=0.9, base=0.35,
              ops=[win(-0.62, 0.86, 0.9, 1.5), win(0.62, 0.86, 0.9, 1.5)])
    y += 3.2
    pr = front_gable(h, W, -4, 4.25, y, 10.9 - y, 'shingle', ovf=0.45, jy=2.5)
    gable(h, 4.25, y, Cut(pr, 2.5), 'timber', [win(0.0, 0.86, 0.95, 1.15), win(1.05, 0.7, 0.95, 1.05)], plaster=pl, under='x')
    gable(h, -4, y, pr, 'timber', [], 180, plaster=pl)
    chimney(h, -1.9, -1.2, y + 0.9, 3.2)
    with h.at(0, F, 4.0):
        ivy(h, [(3.6, 0.2, 0.26), (3.5, 0.7, 0.28), (3.62, 1.2, 0.24), (3.5, 1.7, 0.25), (3.6, 2.2, 0.22)])
    for i, x in enumerate((2.45, 2.85, 3.2)):
        pot(h, x, 0, 4.35, 0.15, 0.3)
        h.blob(x, 0.42, 4.35, 0.17, 0.19, 0.17, ['leaf', 'door_green', 'leaf'][i], 7, 4, 0.15)


def shop_house_d(h):
    """Сапожник: каменный низ, охристый верх со ступенчатым щипцом, сапоги на полке."""
    W, pl = 7.5, 'plaster_yel'
    y = shop_body(h, pl, 1.3, 3.0, -1.6, 'awning_red', 'boot', 'sign_boot', 'stone', dict(tone='grey'), -3.05, door_kw=dict(arch=True))
    side = dict(style='plain', kw=dict(plaster=pl, band=False))
    storey(h, y, 3.2, W, -4, 4, 'plain', plaster=pl, corner='stone', sides=side,
           south=[win(x, 0.95, 0.9, 1.45, shutters='door_green') for x in (-2.35, 0, 2.35)], north=[win(-2), win(0), win(2)])
    y += 3.2
    rise = 3.75
    with h.at(0, y, 0, 270):
        pr = roof(h, W / 2, -4, 3.72, rise, 'tile_dark', ('gable', 'wall'), 0.3, 0.35, 0.3, 1.2)
    gable(h, -4, y, pr, 'plain', [], 180, plaster=pl, band=False)
    stepped(h, W, y, 4.0, rise, pl, [win(-0.75, 0.8, 0.5, 1.25, arch=True), win(0.75, 0.8, 0.5, 1.25, arch=True)], 5)
    chimney(h, 2.0, -1.4, y + 0.8, 3.0)
    crate(h, 3.2, 0, 4.4, 0.55, 8)


# ================================================================== workshop: мастерская, 10 × 8, один этаж, крыша 6,8 м, навес у ворот
def workshop_a(h):
    """Плотник: открытый навес на столбах, брёвна, доски, верстак."""
    W, pl = 10.0, 'plaster_a'
    plinth(h, W, 8, 0.4)
    storey(h, 0.4, 3.35, W, -4, 4, 'timber', plaster=pl, corner='post', under='x', side='none', sides=dict(style='planks', kw={}),
           south=[win(-4.1, 0.86, 1.05, 1.2), gate(-2.2, 2.5, 2.65), win(0.6, 1.4, 1.05, 1.2, bars=2), door(2.4, 1.1, 2.2), win(4.0, 0.86, 1.05, 1.2)],
           north=[win(-3), gate(0.5, 2.2, 2.5), win(3.4)])
    y = 3.75
    canopy(h, 0, y - 0.1, 4.0, 9.8, 1.35, 'shingle', 0.55, posts=True)
    with h.at(0, y, 0):
        pr = roof(h, 4, -5, 5, 3.05, 'shingle', ('gable', 'gable'), 0.35, 0.2, 0.35, 1.4)
    side_gables(h, W, 0, y, pr, 'planks', ((win(0, 0.8, 0.8, 0.9, lead=False),), (win(0, 0.8, 0.8, 0.9, lead=False),)), frame=False)
    dormer(h, -2.2, y + 0.55, 3.2, 1.9, 1.35, 2.6, 0.95, 'shingle', 'planks', op=gate(0, 1.1, 1.2), frame=False)
    chimney(h, 3.3, -1.6, y + 1.2, 2.9)
    logs(h, 4.1, 0.0, 4.55, 5, 0.9, 0.12)
    for i in range(5):  # доски у стены
        h.rod((0.25 + i * 0.17, 0.0, 4.75 - i * 0.03), (0.2 + i * 0.17, 2.5 - 0.12 * (i % 3), 4.14), 0.15, 0.04, ['plank_a', 'plank_b'][i % 2], 0.008, up=(0, 0, 1))
    for s in (-1, 1):  # козлы с бревном
        x = -4.0 + 0.45 * s
        h.rod((x, 0, 4.4), (x, 0.8, 4.75), 0.08, 0.08, 'plank_c')
        h.rod((x, 0, 5.0), (x, 0.8, 4.6), 0.08, 0.08, 'plank_c')
    h.lathe(-4.75, 0.78, 4.68, [(0.13, 0), (0.13, 1.5)], 'plank_b', 9, axis='x')


def workshop_b(h):
    """Гончар: каменная мастерская с круглой обжиговой печью, полки с горшками."""
    W, pl = 10.0, 'plaster_peach'
    plinth(h, W, 8, 0.4)
    storey(h, 0.4, 3.35, W, -4, 4, 'stone', tone='warm', patch=0.42, plaster=pl, corner='stone',
           south=[win(-4.0, 0.9, 1.05, 1.2), gate(-2.2, 2.3, 2.6, arch=True), win(0.35, 1.0, 1.05, 1.25, arch=True), door(2.0, 1.1, 2.25, arch=True)],
           north=[win(-3), gate(0.5, 2.2, 2.5), win(3.4)])
    y = 3.75
    with h.at(0, y, 0):
        pr = roof(h, 4, -5, 5, 3.05, 'tile', ('half', 'half'), 0.35, 0.2, 0.35, 1.4, 1.7)
    side_gables(h, W, 0, y, Cut(pr, 1.7), 'plain', plaster=pl, band=False)
    canopy(h, -2.2, 3.75, 4.0, 3.4, 1.3, 'tile', 0.5)
    for x in (0.4, 2.6):
        dormer(h, x, y + 0.6, 3.15, 1.2, 1.0, 2.0, 0.65, 'tile', 'plain', plaster=pl, band=False, op=win(0, 0.62, 0.2, 0.65))
    # печь-«бутылка» сквозь фасад
    kx, kz = 3.95, 3.55
    prof = [(1.0, -1.0), (1.02, 0.6), (1.0, 1.6), (0.86, 2.7), (0.6, 3.9), (0.42, 5.0), (0.38, 6.6), (0.46, 6.75), (0.46, 7.0), (0.3, 7.0)]
    if h.lod == 2:
        with h.solid():
            h.lathe(kx, 0, kz, [prof[i] for i in (0, 2, 3, 5, 8)], 'tile_b', 8)
    import math
    R = 1.0
    rows = 17
    for r in range(rows):
        ya, yb = -0.2 + 6.8 * r / rows, -0.2 + 6.8 * (r + 1) / rows

        def rad(q):
            for (r0, h0), (r1, h1) in zip(prof, prof[1:]):
                if h0 <= q <= h1:
                    return r0 + (r1 - r0) * (q - h0) / (h1 - h0)
            return prof[-1][0]
        n = max(6, round(6.28 * rad(ya) / 0.55))
        for i in range(n):
            t0, t1 = (6.2832 * (i + (r % 2) * 0.5 + d) / n for d in (0.02, 0.98))
            P = [(kx + (rad(q) + dz) * math.sin(t), q, kz + (rad(q) + dz) * math.cos(t)) for dz in (-0.16, 0.02) for q in (ya + 0.01, yb - 0.01) for t in (t0, t1)]
            h.hexa(P, h.rng.choice(['tile_b', 'tile_b', 'tile_c', 'stone_b', 'tile_ridge']), 0.03)
    h.lathe(kx, 0, kz, [(r - 0.06, q) for r, q in prof[:-2]], 'mortar', 14, cap=False)
    h.lathe(kx, 6.55, kz, [(0.36, 0), (0.5, 0.06), (0.5, 0.26), (0.42, 0.32), (0.3, 0.32), (0.3, 0.1)], 'hewn_b', 14, cap=False)
    ring_band(h, 0.98, 1.75, 0.14, 0.06, 'iron', kx, kz)
    with h.at(kx, 0.35, kz + 0.98):  # устье печи
        o = dict(x0=-0.38, x1=0.38, y0=0.0, y1=0.95, kind='gate', arch=True)
        h.poly([(-0.38, 0, 0.06), (0.38, 0, 0.06), (0.38, 0.95, 0.06), (-0.38, 0.95, 0.06)], 'soot', n=(0, 0, 1))
        h.blob(0, 0.12, 0.06, 0.3, 0.16, 0.05, 'glow', 8, 4)
        tp.arch(h, o, 0.07, 'tile_b', ('hewn_b', 'hewn_c'), 0.05, 0.18)
    for lvl in range(2):  # полка с горшками
        h.box(-0.3, 1.05, 0.5 + lvl * 0.0 + (0 if lvl == 0 else -0.45), 0.55 + (0 if lvl == 0 else -0.45), 4.15, 4.55, 'plank_a', 0.012, grain='a')
        for i in range(4):
            pot(h, -0.12 + i * 0.33, 0.55 + (0 if lvl == 0 else -0.45), 4.35, 0.13, 0.26 + 0.05 * (i % 2), ['tile_a', 'tile_c', 'tile_b'][(i + lvl) % 3])
    for x in (-0.28, 1.03):
        h.box(x - 0.03, x + 0.03, 0, 0.55, 4.2, 4.5, 'timber_b', 0.01)
    sign(h, -0.85, 3.0, 4.0, 'sign_pot')
    chimney(h, -3.2, -1.4, y + 1.3, 2.7, tone='warm')


def workshop_c(h):
    """Красильня: чаны и цветные полотна на жердях под навесом, доски и голубая штукатурка."""
    W, pl = 10.0, 'plaster_blue'
    plinth(h, W, 8, 0.4)
    storey(h, 0.4, 3.35, W, -4, 4, 'timber', plaster=pl, corner='post', under='/', side='/', sides=dict(style='planks', kw={}),
           south=[door(-4.0, 1.1, 2.2, sw=('door_b',) * 3), gate(-1.9, 2.4, 2.65, sw=('door_a', 'plank_b', 'door_a')), win(0.6, 0.95, 1.05, 1.2), win(2.3, 0.95, 1.05, 1.2), win(4.0, 0.95, 1.05, 1.2)],
           north=[win(-3), gate(0.5, 2.2, 2.5), win(3.4)])
    y = 3.75
    with h.at(0, y, 0):
        pr = roof(h, 4, -5, 5, 3.05, 'slate', ('gable', 'gable'), 0.35, 0.2, 0.35, 1.4)
    side_gables(h, W, 0, y, pr, 'planks', frame=False)
    with h.at(-1.9, y, 4.0):  # щипец с балкой-подъёмником над воротами
        with h.at(0, 0.0, 0.03, 270):
            p2 = roof(h, 1.75, -3.8, 0, 2.6, 'slate', ('wall', 'gable'), 0.25, 0.65, 0.3, 0.8)
        gable(h, 0.03, 0.0, p2, 'planks', [gate(0, 1.0, 1.35)], frame=False)
        h.box(-0.08, 0.08, 1.75, 1.93, -0.3, 0.75, 'timber_a', 0.02, grain='c')
        h.rod((0, 1.75, 0.62), (0, 0.9, 0.62), 0.03, 0.03, 'rope', 0.0)
    canopy(h, 2.35, 3.6, 4.0, 5.1, 1.35, 'shingle', 0.5, posts=True)
    cols = ['cloth_red', 'cloth_yel', 'cloth_blue', 'door_green', 'cloth_red']
    for i, c in enumerate(cols):  # полотна сохнут
        x = 0.45 + i * 0.95
        cloth(h, x, 2.72, 4.85 if i % 2 else 4.6, 0.72, 1.35 + 0.2 * (i % 2), c)
    for z in (4.6, 4.85):
        h.rod((-0.05, 2.75, z), (4.75, 2.75, z), 0.06, 0.06, 'plank_a', 0.01)
    for i, (x, c) in enumerate(((0.75, 'cloth_blue'), (1.75, 'cloth_red'))):
        h.lathe(x, 0, 4.55, [(0.34, 0), (0.42, 0.3), (0.43, 0.62), (0.38, 0.62), (0.38, 0.52)], 'plank_b', 14)
        h.lathe(x, 0.5, 4.55, [(0.385, 0), (0.0, 0.03)], c, 14, cap=False)
        for t in (0.12, 0.45):
            h.lathe(x, t, 4.55, [(0.405 + t * 0.05, 0), (0.41 + t * 0.05, 0.06)], 'iron', 14, cap=False)
    chimney(h, 3.4, -1.5, y + 1.2, 2.9)
    chimney(h, 1.0, -1.5, y + 1.2, 2.7)


def cloth(h, x, y, z, w, H, sw):
    """Полотно через жердь, складками."""
    import math
    n, m = (3, 2) if h.lod else (8, 5)
    ph = h.rng.uniform(0, 6)
    if h.lod == 2:
        with h.solid():
            h.poly([(x - w / 2, y - H, z), (x + w / 2, y - H, z), (x + w / 2, y, z), (x - w / 2, y, z)], sw, n=(0, 0, 1))
        return
    for s in (1, -1):
        V, Q, U = [], [], []
        for j in range(m + 1):
            for i in range(n + 1):
                t = j / m
                V.append((x + w * (i / n - 0.5), y + 0.035 - H * (1 if s > 0 else 0.8) * t, z + s * (0.035 + 0.02 * t) + 0.045 * t * math.sin(i / n * 9 + ph)))
        for j in range(m):
            for i in range(n):
                a = j * (n + 1) + i
                q = [a + n + 1, a + n + 2, a + 1, a]
                u = [uv_(sw, i / n, 1 - (j + 1) / m), uv_(sw, (i + 1) / n, 1 - (j + 1) / m), uv_(sw, (i + 1) / n, 1 - j / m), uv_(sw, i / n, 1 - j / m)]
                Q.append(q if s > 0 else q[::-1])
                U.append(u if s > 0 else u[::-1])
        h.add_mesh(V, Q, U)


uv_ = tp.uvr


# ================================================================== warehouse: склад, 10 × 16, стены 7 м, конёк 12 м
def hoist(h, y, z, L=1.5):
    """Балка с блоком и верёвкой над грузовыми дверями."""
    h.vol(-0.12, 0.12, y, y + 0.25, z - 0.2, z + L, 'timber_a')
    h.box(-0.12, 0.12, y, y + 0.26, z - 0.6, z + L, 'timber_a', 0.03, grain='c')
    h.rod((0, y - 0.7, z), (0, y, z + 0.75), 0.13, 0.13, 'timber_b', 0.016)
    h.lathe(-0.06, y - 0.17, z + L - 0.22, [(0.13, 0), (0.09, 0.03), (0.09, 0.09), (0.13, 0.12)], 'iron_light', 12, axis='x')
    h.box(-0.09, 0.09, y - 0.3, y, z + L - 0.26, z + L - 0.18, 'iron', 0.01)
    h.rod((0.0, y - 0.25, z + L - 0.1), (0.0, y - 4.3, z + L - 0.1), 0.035, 0.035, 'rope', 0.0)
    with h.at(0, y - 5.0, z + L - 0.1):
        sack(h, 0, 0, 0, 0.36)


def ware_sides(n=5, y0=1.1, **kw):
    return [win(-6.2 + 12.4 * i / (n - 1), 0.8, y0, 0.95, lead=False, **kw) for i in range(n)]


def warehouse_a(h):
    """Фахверковый склад: три яруса грузовых дверей, балка-подъёмник, черепица."""
    W, pl = 10.0, 'plaster_yel'
    plinth(h, W, 16, 0.5)
    sd = dict(style='timber', kw=dict(plaster=pl, under='none', side='none', step=2.6))
    storey(h, 0.5, 3.6, W, -8, 8, 'stone', tone='warm', corner='stone', south=[win(-3.6, 1.0, 1.3, 1.1), gate(0, 3.0, 3.1, arch=True), win(3.6, 1.0, 1.3, 1.1)],
           north=[gate(0, 2.6, 2.9)], east=ware_sides(), west=ware_sides(), sides=dict(style='stone', kw=dict(patch=0.25, plaster=pl)))
    y = 4.1
    storey(h, y, 3.4, W, -8, 8, 'timber', plaster=pl, corner='post', under='x', side='/', sides=sd,
           south=[win(-3.7, 0.95, 1.1, 1.2), win(-2.1, 0.95, 1.1, 1.2), gate(0, 1.7, 2.3), win(2.1, 0.95, 1.1, 1.2), win(3.7, 0.95, 1.1, 1.2)],
           north=[win(-2.5), win(0), win(2.5)], east=ware_sides(), west=ware_sides())
    y += 3.4
    pr = front_gable(h, W, -8, 8, y, 4.5, 'tile', 0.35, 1.0, 0.35, 1.6)
    gable(h, 8, y, pr, 'timber', [win(-1.75, 0.8, 0.9, 1.0), gate(0, 1.4, 1.9), win(1.75, 0.8, 0.9, 1.0)], plaster=pl, under='x', side='/', rail=0.9)
    gable(h, -8, y, pr, 'timber', [], 180, plaster=pl)
    hoist(h, y + 2.75, 8.0)
    crate(h, -2.6, 0, 8.6, 0.75, 10)
    crate(h, -3.45, 0, 8.55, 0.6, -14)
    barrel(h, 2.4, 0, 8.55, 0.33, 0.9)
    barrel(h, 3.1, 0, 8.6, 0.33, 0.9)


def warehouse_b(h):
    """Каменный склад купца: ступенчатый щипец, арочные ставни в четыре ряда, сланец."""
    W, pl = 10.0, 'plaster_a'
    plinth(h, W, 16, 0.5)
    sd = dict(style='stone', kw=dict(patch=0.25, plaster=pl))
    storey(h, 0.5, 3.6, W, -8, 8, 'stone', tone='grey', corner='stone', south=[win(-3.6, 1.1, 1.0, 1.6, arch=True), gate(0, 3.0, 3.1, arch=True), win(3.6, 1.1, 1.0, 1.6, arch=True)],
           north=[gate(0, 2.6, 2.9)], east=ware_sides(), west=ware_sides(), sides=sd)
    y = 4.1
    ap = dict(arch=True, closed='door_green')
    storey(h, y, 3.4, W, -8, 8, 'stone', tone='grey', patch=0.4, plaster=pl, corner='stone',
           south=[win(-3.6, 1.1, 0.8, 1.7, arch=True), win(-1.9, 1.1, 0.8, 1.7, arch=True), gate(0, 1.6, 2.35, arch=True, sw=('door_green',) * 3), win(1.9, 1.1, 0.8, 1.7, arch=True), win(3.6, 1.1, 0.8, 1.7, arch=True)],
           north=[win(-2.5), win(0), win(2.5)], east=ware_sides(), west=ware_sides(), sides=sd)
    _ = ap
    y += 3.4
    rise = 4.3
    with h.at(0, y, 0, 270):
        pr = roof(h, W / 2, -8, 7.72, rise, 'slate', ('gable', 'wall'), 0.3, 0.35, 0.3, 1.4)
    gable(h, -8, y, pr, 'plain', [], 180, plaster=pl, band=False)
    stepped(h, W, y, 8.0, rise, pl, [win(-1.7, 0.95, 0.6, 1.4, arch=True), win(0, 1.1, 0.5, 1.75, arch=True), win(1.7, 0.95, 0.6, 1.4, arch=True)], 5)
    with h.at(0, 0, 0):
        hoist(h, y + 2.75, 8.0, 1.3)
    for s in (-1, 1):  # контрфорсы боковых стен не выступают за пятно: утоплены в цоколь
        for zz in (-4.65, -1.55, 1.55, 4.65):
            h.box(min(s * 4.8, s * 5.07), max(s * 4.8, s * 5.07), 0.4, 6.9, zz - 0.25, zz + 0.25, 'hewn_c', 0.04)
    crate(h, 2.5, 0, 8.6, 0.75, -8)
    crate(h, 2.45, 0.6, 8.6, 0.55, 14)
    sack(h, 3.4, 0, 8.55, 0.32)
    sack(h, 3.95, 0, 8.5, 0.3)


def warehouse_c(h):
    """Дощатый амбар на каменном низе: полувальма, боковые щипцы-люкарны, наружные раскосы."""
    W = 10.0
    plinth(h, W, 16, 0.5)
    storey(h, 0.5, 2.4, W, -8, 8, 'stone', tone='grey', corner='stone', south=[gate(0, 3.0, 2.4 - 0.02)], north=[gate(0, 2.6, 2.3)],
           east=ware_sides(5, 0.9), west=ware_sides(5, 0.9), sides=dict(style='stone', kw=dict(tone='grey', patch=0.3, plaster='plaster_b')))
    y = 2.9
    jetty(h, y, W, 8.0, 8.3, 11)
    storey(h, y, 4.6, W, -8, 8.3, 'planks', corner='post', south=[win(-3.4, 1.0, 1.2, 1.2, shutters='door_b', lead=False), gate(0, 1.9, 2.4), win(3.4, 1.0, 1.2, 1.2, shutters='door_b', lead=False)],
           north=[win(-2.5), win(0), win(2.5)], east=ware_sides(4, 1.2), west=ware_sides(4, 1.2))
    if h.lod != 2:
        with h.at(0, y, 8.3):  # наружный каркас поверх досок
            for s in (-1, 1):
                beam(h, min(s * 1.6, s * 1.8), max(s * 1.6, s * 1.8), 0.2, 4.4, 'b', 0.07)
                tp.diag(h, s * 1.8, 2.9, s * 4.8, 4.35, 0.18, 0.06)
            beam(h, -4.9, 4.9, 2.72, 2.9, 'a', 0.065)
    y += 4.6
    pr = front_gable(h, W, -8, 8.3, y, 4.5, 'shingle', 0.38, 1.0, 0.35, 1.6, 2.9)
    gable(h, 8.3, y, Cut(pr, 2.9), 'planks', [win(-1.5, 0.8, 0.7, 0.9, lead=False), gate(0, 1.4, 1.8), win(1.5, 0.8, 0.7, 0.9, lead=False)], frame=False)
    gable(h, -8, y, pr, 'planks', [], 180, frame=False)
    hoist(h, y + 2.35, 8.3, 1.45)
    for s, rot in ((1, 90), (-1, 270)):  # люкарны на боковых скатах
        for zz in (-3.6, 3.0):
            with h.at(0, 0, zz, rot):
                dormer(h, 0, y + 0.9, 4.15, 1.9, 1.4, 2.4, 0.95, 'shingle', 'planks', op=gate(0, 1.0, 1.2), frame=False)
    ladder(h, 3.0, 0, 8.45, 3.6, 0.6)
    barrel(h, -2.5, 0, 8.65, 0.33, 0.9)
    crate(h, -3.4, 0, 8.65, 0.8, 7)


HOUSES = {
    'townhouse_a': [townhouse_a_a, townhouse_a_b, townhouse_a_c, townhouse_a_d],
    'townhouse_b': [townhouse_b_a, townhouse_b_b, townhouse_b_c, townhouse_b_d],
    'townhouse_c': [townhouse_c_a, townhouse_c_b, townhouse_c_c, townhouse_c_d],
    'poor_house': [poor_house_a, poor_house_b, poor_house_c, poor_house_d],
    'corner_house': [corner_house_a, corner_house_b, corner_house_c],
    'shop_house': [shop_house_a, shop_house_b, shop_house_c, shop_house_d],
    'workshop': [workshop_a, workshop_b, workshop_c],
    'warehouse': [warehouse_a, warehouse_b, warehouse_c],
}
