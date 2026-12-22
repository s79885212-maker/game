"""Атлас руин: одна картинка 2048×2048, 8×8 клеток по 256 px, и бегущая вода waterfall.png.

Краски и мазок — из набора домов (../../buildings/source/atlas.py), цвета — только палитра docs/art/style-guide.md.
Новое: старый камень с потёками и трещинами, мох, рунные плиты, золото и кристаллы с внутренним светом, руда с прожилками.
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

KIT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'buildings', 'source'))
if KIT not in sys.path:
    sys.path.append(KIT)

import atlas  # noqa: E402

CELL, GRID, SIZE = 256, 8, 2048
MARGIN = 10 / SIZE
P, hx = atlas.P, atlas.hx
SS = 4

# Руны древних строителей: (штрихи, кольца (x, y, r)) в клетке 0..1, y — вниз. Родня знакам на постройках Рунгарда (кольца
# и ломаные), но свои: кольцо всегда внутри знака или внизу, а не «головой» над штрихами — иначе руна похожа на человечка.
RUNES = [
    ([((.22, 0), (.22, 1)), ((.22, .06), (.85, .34)), ((.22, .42), (.85, .70))], [(.72, .90, .07)]),
    ([((.12, 0), (.12, 1)), ((.88, 0), (.88, 1)), ((.12, .5), (.30, .5)), ((.70, .5), (.88, .5))], [(.5, .5, .14)]),
    ([((.5, .12), (.92, .5)), ((.92, .5), (.5, .88)), ((.5, .88), (.08, .5)), ((.08, .5), (.5, .12)), ((.5, .34), (.5, .66))], []),
    ([((.08, .36), (.5, .04)), ((.5, .04), (.92, .36)), ((.08, .70), (.5, .38)), ((.5, .38), (.92, .70)), ((.12, .97), (.88, .97))], []),
    ([((.12, 1), (.12, 0)), ((.12, 0), (.88, 0)), ((.88, 0), (.88, .66)), ((.88, .66), (.45, .66)), ((.45, .66), (.45, .32))], []),
    ([((.5, 0), (.5, .26)), ((.5, .74), (.5, 1)), ((.02, .5), (.20, .5)), ((.80, .5), (.98, .5))], [(.5, .5, .19)]),
    ([((.10, 0), (.90, .24)), ((.90, .24), (.10, .50)), ((.10, .50), (.90, .76)), ((.90, .76), (.10, 1))], []),
    ([((.14, 0), (.14, .62)), ((.14, .62), (.86, .62)), ((.86, .62), (.86, 0)), ((.5, 0), (.5, .36))], [(.5, .88, .09)]),
]

# клетка → (палитра, тон, мазок набора) или None — рисуется здесь (draw)
CELLS = [
    ('hewn_a', ('hewn', 0, 'block')), ('hewn_b', ('hewn', 1, 'block')), ('hewn_c', ('hewn', 2, 'block')), ('hewn_d', ('hewn', 3, 'block')),
    ('old_a', None), ('old_b', None), ('old_c', None), ('hi', None),
    ('stone_a', ('stone', 0, 'block')), ('stone_b', ('stone', 1, 'block')), ('stone_c', ('stone', 2, 'block')), ('stone_d', ('stone', 3, 'block')),
    ('crack_a', None), ('crack_b', None), ('joint', None), ('carve', None),
    ('moss', None), ('moss_edge', None), ('moss_rock', None), ('grass', None), ('leaf_a', None), ('leaf_b', None), ('leaf_c', None), ('stem', ('wood', 1, 'soft')),
    ('frieze_a', None), ('frieze_b', None), ('panel_0', None), ('panel_2', None), ('panel_4', None), ('panel_7', None), ('emblem', None), ('wet', None),
    ('cr_a', None), ('cr_b', None), ('cr_c', None), ('cr_d', None), ('au_a', None), ('au_b', None), ('au_c', None), ('lamp', None),
    ('iron', ('metal', 3, 'metal')), ('iron_light', ('metal', 2, 'metal')), ('steel', ('metal', 1, 'metal')), ('ore_a', None), ('ore_b', None), ('copper', None), ('copper_dark', None), ('dark', None),
    ('timber_a', ('wood', 3, 'grain')), ('timber_b', ('wood', 2, 'grain')), ('plank_a', ('wood', 0, 'grain')), ('plank_b', ('wood', 1, 'grain')), ('plank_c', ('wood', 2, 'grain')),
    ('shingle_a', ('warm', 3, 'shingle')), ('shingle_b', ('warm', 2, 'shingle2')), ('shingle_c', ('wood', 1, 'shingle')),
    ('plaster_a', ('hewn', 0, 'plaster')), ('plaster_b', ('hewn', 1, 'plaster')), ('door', ('warm', 3, 'grain')), ('glass', ('metal', 2, 'glass')),
    ('sail_a', None), ('sail_b', None), ('foam', None), ('water', None),
]
INDEX = {n: i for i, (n, _) in enumerate(CELLS)}
assert len(CELLS) <= GRID * GRID


def uv(name, u, v):
    """Точка (u, v) клетки (v — снизу вверх) в координатах атласа, с отступом от соседей."""
    i = INDEX[name]
    c, r = i % GRID, i // GRID
    s = 1 / GRID - 2 * MARGIN
    u, v = min(max(u, 0.0), 1.0), min(max(v, 0.0), 1.0)
    return (c / GRID + MARGIN + s * u, 1 - (r + 1) / GRID + MARGIN + s * v)


def col(g, t):
    return tuple(int(c) for c in hx(P[g][t]))


def paint(g, t, kind, rng):
    return atlas.paint('x', g, t, kind, rng).astype(np.float32)


def big(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((CELL * SS, CELL * SS), Image.BICUBIC)


def small(im, blur=0.0):
    im = im.resize((CELL, CELL), Image.LANCZOS)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(blur)) if blur else im, np.float32)


def blots(rng, n, r0, r1, blur, where=None):
    m = Image.new('L', (CELL, CELL), 0)
    d = ImageDraw.Draw(m)
    for _ in range(n):
        x, y = where(rng) if where else (rng.uniform(0, CELL), rng.uniform(0, CELL))
        r = rng.uniform(r0, r1)
        d.ellipse([x - r, y - r * .7, x + r, y + r * .7], fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(blur)), np.float32)[..., None] / 255


def mix(a, c, m):
    return a * (1 - m) + np.asarray(c, np.float32) * m


def ramp(stops, bend=1.0):
    """Вертикальный переход: stops — цвета сверху вниз."""
    y = np.linspace(0, 1, CELL) ** bend * (len(stops) - 1)
    i = np.minimum(y.astype(int), len(stops) - 2)
    S = np.array([hx(c) for c in stops], np.float32)
    row = S[i] * (1 - (y - i))[:, None] + S[i + 1] * (y - i)[:, None]
    return np.repeat(row[:, None], CELL, 1)


def rune(d, i, x, y, w, h, fill, width):
    lines, rings = RUNES[i % len(RUNES)]
    r = width / 2
    for a, b in lines:
        d.line([(x + a[0] * w, y + a[1] * h), (x + b[0] * w, y + b[1] * h)], fill=fill, width=width)
        for p in (a, b):
            d.ellipse([x + p[0] * w - r, y + p[1] * h - r, x + p[0] * w + r, y + p[1] * h + r], fill=fill)
    for cx, cy, rr in rings:
        q = rr * h + r
        d.ellipse([x + cx * w - q, y + cy * h - q, x + cx * w + q, y + cy * h + q], outline=fill, width=width)


def carved(im, marks, w):
    """Резьба: светлая кромка снизу-справа и тёмный паз."""
    S = CELL * SS
    d = ImageDraw.Draw(im)
    for off, c, k in ((S * .014, col('hewn', 0), 1.0), (0, col('stone', 3), .95), (-S * .004, tuple(int(q * .82) for q in col('stone', 3)), .45)):
        for i, x, y, ww, hh in marks:
            rune(d, i, x * S + off, y * S + off, ww * S, hh * S, c, max(2, int(w * S * k)))
    return d


def crack(rng, img, n):
    S = CELL * SS
    im = big(img)
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = rng.uniform(.15, .85) * S, rng.choice((-.02, .3)) * S
        a = PI2 = math.pi / 2 + rng.uniform(-.4, .4)
        w = S * .032
        pts = [(x, y)]
        while w > S * .004 and y < S * 1.02:
            a = PI2 + rng.uniform(-.95, .95)
            l = rng.uniform(.07, .15) * S
            nx, ny = x + math.cos(a) * l, y + math.sin(a) * l
            d.line([(x + S * .007, y), (nx + S * .007, ny)], fill=col('hewn', 0), width=int(w * 1.1) + 1)
            d.line([(x, y), (nx, ny)], fill=tuple(int(q * .78) for q in col('stone', 3)), width=int(w) + 1)
            if rng.random() < .35:
                b = a + rng.choice((-1, 1)) * rng.uniform(.6, 1.0)
                q = rng.uniform(.06, .12) * S
                d.line([(nx, ny), (nx + math.cos(b) * q, ny + math.sin(b) * q)], fill=tuple(int(t * .82) for t in col('stone', 3)), width=int(w * .5) + 1)
            x, y = nx, ny
            w *= rng.uniform(.68, .9)
    return small(im, .8)


def draw(name, rng):
    S = CELL * SS
    yy = np.linspace(0, 1, CELL)[:, None, None]
    if name == 'hi':  # рисованный блик на фаске
        return np.ones((CELL, CELL, 3), np.float32) * np.minimum(hx(P['hewn'][0]) * 1.07, 255)
    if name == 'joint':
        return paint('stone', 3, 'soft', rng) * .72 + hx(P['cold'][3]) * .12
    if name == 'carve':
        return np.ones((CELL, CELL, 3), np.float32) * hx(P['stone'][3]) * .84
    if name.startswith('old_'):  # старый камень: холоднее, с потёками сверху и зеленью у земли
        t = 'abc'.index(name[-1])
        a = paint('hewn', t + 1, 'block', rng)
        a = mix(a, paint('stone', t, 'soft', rng), .42)
        run = blots(rng, 7, 16, 40, 15, lambda r: (r.uniform(0, CELL), r.uniform(0, 60)))
        a = mix(a, hx(P['stone'][3]), run * .30)
        return mix(a, hx(P['leaf'][3]), blots(rng, 9, 14, 40, 16, lambda r: (r.uniform(0, CELL), CELL - abs(r.gauss(0, 26)))) * .40)
    if name.startswith('crack_'):
        return crack(rng, paint('hewn', 1 if name[-1] == 'a' else 2, 'block', rng), 2)
    if name == 'moss':
        a = paint('leaf', 1, 'soft', rng)
        a = mix(a, hx(P['leaf'][0]), blots(rng, 26, 8, 22, 5) * .55)
        return mix(a, hx(P['leaf'][3]), blots(rng, 14, 6, 16, 5) * .35)
    if name in ('moss_edge', 'moss_rock'):  # мох лёг сверху и стекает
        a = paint('hewn', 2, 'block', rng) if name == 'moss_edge' else paint('stone', 1, 'block', rng)
        m = blots(rng, 22, 14, 34, 6, lambda r: (r.uniform(0, CELL), abs(r.gauss(0, CELL * .16))))
        g = mix(paint('leaf', 1, 'soft', rng), hx(P['leaf'][0]), blots(rng, 16, 8, 20, 5) * .5)
        a = mix(a, hx(P['leaf'][3]), np.roll(m, 9, 0) * .5)
        return mix(a, g, np.clip(m * 1.35, 0, 1))
    if name == 'grass':
        return ramp([P['leaf'][0], P['leaf'][1], P['leaf'][2]])
    if name.startswith('leaf_'):
        t = 'abc'.index(name[-1])
        im = big(ramp([P['leaf'][max(0, t - 1)], P['leaf'][min(t + 1, 2)]]))
        d = ImageDraw.Draw(im)
        d.line([(S * .5, 0), (S * .5, S)], fill=col('leaf', 0 if t else 3), width=S // 26)
        return small(im, 2)
    if name.startswith('frieze_'):
        a = paint('hewn', 1, 'soft', rng)
        im = big(a)
        ids = [0, 5, 3, 4] if name[-1] == 'a' else [6, 1, 2, 7]
        d = carved(im, [(q, .05 + i * .25, .2, .15, .6) for i, q in enumerate(ids)], .03)
        for y in (.055, .945):
            d.line([(0, S * y), (S, S * y)], fill=col('hewn', 3), width=S // 36)
        return small(im, .8)
    if name.startswith('panel_'):
        im = big(paint('hewn', 0, 'block', rng))
        d = ImageDraw.Draw(im)
        d.rectangle([S * .10, S * .07, S * .90, S * .93], outline=col('hewn', 3), width=S // 40)
        carved(im, [(int(name[-1]), .27, .2, .46, .6)], .06)
        return small(im, .8)
    if name == 'emblem':  # кольцо с ромбом — знак древних строителей рун
        im = big(paint('hewn', 0, 'soft', rng))
        d = ImageDraw.Draw(im)
        c = S / 2
        for off, q in ((S * .012, col('hewn', 0)), (0, tuple(int(t * .86) for t in col('stone', 3)))):
            for r, w in ((.44, .03), (.25, .035)):
                d.ellipse([c - r * S + off, c - r * S + off, c + r * S + off, c + r * S + off], outline=q, width=int(w * S))
            r = .15 * S
            d.polygon([(c + off, c - r * 1.15 + off), (c + r * .8 + off, c + off), (c + off, c + r * 1.15 + off), (c - r * .8 + off, c + off)], fill=q)
            for i in range(12):
                t = math.radians(i * 30 + 15)
                x, y = c + math.cos(t) * S * .345 + off, c + math.sin(t) * S * .345 + off
                d.ellipse([x - S * .018, y - S * .018, x + S * .018, y + S * .018], fill=q)
        return small(im, .8)
    if name == 'wet':
        return mix(paint('stone', 3, 'block', rng), hx(P['metal'][2]), .45 + .25 * yy) * .92
    if name.startswith('cr_'):  # кристалл: у корня гуще, к острию светлее, внутри — косой блик
        t = 'abcd'.index(name[-1])
        c = P['crystal']
        a = ramp([[c[0], c[1], c[2], c[3]], [c[1], c[2], c[3], c[3]], [c[2], c[3], c[3], P['metal'][0]], [c[3], P['metal'][0], P['metal'][1], P['metal'][1]]][t], .9)
        im = big(a)
        d = ImageDraw.Draw(im)
        for k in range(2):
            x = rng.uniform(-.1, .6) * S
            w = rng.uniform(.14, .28) * S
            y0, y1 = rng.uniform(-.1, .3) * S, rng.uniform(.6, 1.1) * S
            d.polygon([(x, y0), (x + w, y0), (x + w + S * .22, y1), (x + S * .22, y1)], fill=tuple(int(q) for q in hx(c[max(0, t - 1)])))
        b = small(im, 9)
        return a * .45 + b * .55
    if name.startswith('au_'):
        f = P['fire']
        a = ramp([[f[0], f[0], f[1]], [f[0], f[1], f[1]], [f[1], f[1], f[2]]]['abc'.index(name[-1])])
        return mix(a, hx(f[0]), blots(rng, 6, 20, 50, 18) * .5)
    if name == 'lamp':
        return ramp([P['fire'][1], P['fire'][0], P['fire'][1]])
    if name.startswith('ore_'):  # сине-серая руда с яркими прожилками
        im = big(paint('metal', 2 if name[-1] == 'a' else 1, 'block', rng))
        d = ImageDraw.Draw(im)
        for _ in range(4):
            x, y = rng.uniform(-.1, .4) * S, rng.uniform(0, 1) * S
            pts = [(x, y)]
            for _ in range(7):
                x, y = x + rng.uniform(.08, .22) * S, y + rng.uniform(-.14, .14) * S
                pts.append((x, y))
            d.line(pts, fill=col('metal', 0), width=int(S * .035), joint='curve')
            d.line(pts, fill=col('crystal', 1), width=int(S * .011), joint='curve')
        return small(im, 1.6)
    if name in ('copper', 'copper_dark'):
        a = paint('warm', 0 if name == 'copper' else 2, 'metal', rng)
        return mix(a, hx(P['fire'][0]), blots(rng, 4, 14, 40, 14) * .35) if name == 'copper' else mix(a, hx(P['warm'][3]), .35)
    if name == 'dark':  # проём в скалу: книзу темнее
        return ramp([P['metal'][3], P['cold'][3], P['burnt'][3]])
    if name.startswith('sail_'):  # холст крыльев
        a = paint('hewn', 0, 'plaster', rng)
        im = big(a)
        d = ImageDraw.Draw(im)
        for k in range(5):
            y = (k + .5) / 5 * S
            d.line([(0, y), (S, y)], fill=col('hewn', 2), width=S // 70)
        if name[-1] == 'b':  # заплата
            d.rectangle([S * .3, S * .42, S * .72, S * .78], fill=col('warm', 1))
            for k in range(9):
                for y in (.42, .78):
                    d.line([(S * (.32 + k * .047), S * (y - .02)), (S * (.32 + k * .047), S * (y + .02))], fill=col('wood', 2), width=S // 100)
        return small(im, 1)
    if name == 'foam':
        a = np.ones((CELL, CELL, 3), np.float32) * hx(P['crystal'][0])
        return mix(a, hx(P['crystal'][1]), blots(rng, 14, 12, 34, 9) * .6)
    if name == 'water':
        a = ramp([P['crystal'][1], P['crystal'][3]])
        return mix(a, hx(P['crystal'][0]), blots(rng, 8, 8, 30, 10) * .6)
    raise KeyError(name)


def build(path):
    img = np.zeros((SIZE, SIZE, 3), np.float32)
    for i, (name, kit) in enumerate(CELLS):
        rng = random.Random(1009 + i * 31)
        r, c = i // GRID, i % GRID
        img[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = paint(*kit, rng) if kit else draw(name, rng)
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path, optimize=True)
    return path


def build_flow(path, w=512, h=1024):
    """Струи водопада, RGBA. По вертикали и по горизонтали картинка повторяется без шва: игра двигает её вниз."""
    rng = random.Random(5)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    wob = lambda x: x + 7 * np.sin(yy / h * 2 * math.pi + x * 0) + 4 * np.sin(yy / h * 6 * math.pi + 1.7)
    light = np.zeros((h, w), np.float32)
    deep = np.zeros((h, w), np.float32)

    def streak(buf, x0, y0, wd, ln, k):
        dx = (wob(xx) - x0 + w / 2) % w - w / 2
        t = ((yy - y0) % h) / ln
        body = np.where(t < 1, np.maximum(np.sin(np.clip(t, 0, 1) * math.pi), 0) ** .6, 0)
        ww = wd * (.35 + .65 * np.clip(t, 0, 1))  # каплей: вверху тоньше, внизу шире
        np.maximum(buf, k * body * np.clip((1 - np.abs(dx) / np.maximum(ww, 1)) * 3, 0, 1), out=buf)
    for _ in range(26):
        streak(deep, rng.uniform(0, w), rng.uniform(0, h), rng.uniform(10, 30), rng.uniform(.35, .95) * h, rng.uniform(.5, 1))
    for _ in range(44):
        streak(light, rng.uniform(0, w), rng.uniform(0, h), rng.uniform(4, 15), rng.uniform(.18, .8) * h, rng.uniform(.6, 1))
    c = [hx(q) for q in P['crystal']]
    a = np.ones((h, w, 3), np.float32) * c[2]
    a = mix(a, c[3], deep[..., None] * .85)
    a = mix(a, c[0], light[..., None])
    al = np.clip(.70 + .10 * deep + .30 * light, 0, 1) * 255
    Image.fromarray(np.dstack([a, al]).clip(0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)
    return path


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    print(build(os.path.join(out, 'ruins_atlas.png')), build_flow(os.path.join(out, 'waterfall.png')))
