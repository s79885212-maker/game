"""Атлас ориентиров: первые клетки — городской атлас один в один (atlas.py набора), на остальных местах — новое:
витражи, часы, знамёна, рунный фриз, позолота, мох, мостовая.

Поэтому ориентиры стоят рядом с домами набора в тех же красках: первые 48 клеток совпадают с town_atlas.png.
Цвета — только из палитры docs/art/style-guide.md. Рисунки (руны, герб реки, часы) — свои.
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

KIT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'source'))
if KIT not in sys.path:
    sys.path.insert(1, KIT)

import atlas  # noqa: E402

CELL, GRID, SIZE = atlas.CELL, atlas.GRID, atlas.SIZE
TOWN = list(atlas.SWATCHES)[:48]  # общие клетки — порядок и рисунок не меняем; дальше в городском атласе — вывески и
#                                   навесы домов Рунгарда, у ориентиров на этих местах свои клетки (EXTRA)
EXTRA = ['gold', 'gold_dark', 'glass_rose', 'glass_lancet', 'clock', 'banner_river', 'banner_guard', 'frieze_rune',
         'moss', 'cobble', 'glass_warm', 'crest_river', 'hewn_wet', 'bronze', 'ashlar', 'parchment']
assert len(TOWN) + len(EXTRA) <= GRID * GRID, 'в атласе нет места'
for _i, _n in enumerate(EXTRA):
    atlas.INDEX[_n] = len(TOWN) + _i

SS = 4  # рисуем крупнее и уменьшаем — ровные края


def col(group, tone):
    return tuple(int(c) for c in atlas.hx(atlas.P[group][tone]))


def soft(group, tone, rng, seed_kind='soft'):
    return Image.fromarray(atlas.paint('x', group, tone, seed_kind, rng).astype(np.uint8)).resize((CELL * SS, CELL * SS), Image.BICUBIC)


def down(im, blur=0.0):
    im = im.resize((CELL, CELL), Image.LANCZOS)
    return im.filter(ImageFilter.GaussianBlur(blur)) if blur else im


# Свои руны: штрихи и колечки в клетке 0..1. Придуманы для игры — нарочно не похожи на настоящие
# рунические алфавиты: у каждого знака есть кольцо или спираль. (штрихи, кольца (x, y, r))
RUNES = [
    ([((.5, .3), (.5, 1)), ((.5, .68), (.12, .9))], [(.5, .15, .15)]),
    ([((.12, 0), (.12, 1)), ((.88, 0), (.88, 1))], [(.5, .5, .2)]),
    ([((.08, .95), (.5, .48)), ((.5, .48), (.92, .95))], [(.5, .2, .17)]),
    ([((.1, 0), (.5, .42)), ((.5, .42), (.9, 0)), ((.1, 1), (.9, 1))], [(.5, .72, .12)]),
    ([((.12, 1), (.12, 0)), ((.12, 0), (.88, 0)), ((.88, 0), (.88, .66)), ((.88, .66), (.45, .66)), ((.45, .66), (.45, .32))], []),
    ([((.5, .6), (.5, 1)), ((.36, .38), (.05, .1)), ((.64, .38), (.95, .1))], [(.5, .45, .16)]),
]


def rune(d, i, x, y, w, h, fill, width):
    lines, rings = RUNES[i % len(RUNES)]
    r = width / 2
    for (a, b) in lines:
        d.line([(x + a[0] * w, y + a[1] * h), (x + b[0] * w, y + b[1] * h)], fill=fill, width=width)
        for p in (a, b):
            d.ellipse([x + p[0] * w - r, y + p[1] * h - r, x + p[0] * w + r, y + p[1] * h + r], fill=fill)
    for (cx, cy, rr) in rings:
        q = rr * h + r
        d.ellipse([x + cx * w - q, y + cy * h - q, x + cx * w + q, y + cy * h + q], outline=fill, width=width)


def river_sign(d, cx, cy, R, fill, width):
    """Герб Рунгарда: росток с круглыми листьями над тремя волнами."""
    d.line([(cx, cy - R * .95), (cx, cy + R * .1)], fill=fill, width=width)
    for s in (-1, 1):
        d.line([(cx, cy - R * .12), (cx + s * R * .55, cy - R * .62)], fill=fill, width=width)
        r = R * .16
        d.ellipse([cx + s * R * .58 - r, cy - R * .66 - r, cx + s * R * .58 + r, cy - R * .66 + r], fill=fill)
    r = R * .17
    d.ellipse([cx - r, cy - R * 1.0 - r, cx + r, cy - R * 1.0 + r], fill=fill)
    for k in range(3):
        y0 = cy + R * (.28 + .27 * k)
        w = R * (.95 - .2 * k)
        pts = [(cx - w + 2 * w * t / 40, y0 + R * .075 * math.sin(t / 40 * math.pi * 4)) for t in range(41)]
        d.line(pts, fill=fill, width=int(width * .85), joint='curve')


def draw_extra(name, rng):
    S = CELL * SS
    ink = col('burnt', 2)
    lead = col('metal', 3)
    if name == 'gold':
        return down(soft('fire', 1, rng, 'metal'))
    if name == 'gold_dark':
        a = np.asarray(down(soft('fire', 2, rng, 'metal')), np.float32) * .6 + atlas.hx(atlas.P['warm'][0]) * .4
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if name == 'bronze':
        a = np.asarray(down(soft('warm', 1, rng, 'metal')), np.float32)
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if name == 'ashlar':
        return down(soft('hewn', 0, rng, 'soft'))
    if name == 'parchment':
        im = soft('hewn', 0, rng, 'soft')
        d = ImageDraw.Draw(im)
        for k in range(6):
            y = S * (.2 + k * .11)
            d.line([(S * .16, y), (S * (.84 - .2 * (k % 3 == 2)), y)], fill=col('warm', 2), width=S // 60)
        return down(im, .6)
    if name == 'glass_rose':  # круглое окно-роза: восемь лепестков вокруг руны реки
        im = Image.new('RGB', (S, S), lead)
        d = ImageDraw.Draw(im)
        c, R = S / 2, S * .5
        blues = [col('crystal', 3), col('metal', 0), col('cold', 0), col('crystal', 2)]
        for i in range(16):
            a0, a1 = i * 22.5 + 1.6, (i + 1) * 22.5 - 1.6
            d.pieslice([c - R * .97, c - R * .97, c + R * .97, c + R * .97], a0, a1, fill=blues[i % 2 * 2])
        d.ellipse([c - R * .74, c - R * .74, c + R * .74, c + R * .74], fill=lead)
        for i in range(8):
            a = math.radians(i * 45 + 22.5)
            x, y, r = c + math.cos(a) * R * .52, c + math.sin(a) * R * .52, R * .185
            d.ellipse([x - r, y - r, x + r, y + r], fill=[col('fire', 1), col('crystal', 1)][i % 2])
            r *= .45
            d.ellipse([x - r, y - r, x + r, y + r], fill=[col('fire', 2), col('crystal', 3)][i % 2])
        d.ellipse([c - R * .31, c - R * .31, c + R * .31, c + R * .31], fill=col('fire', 0), outline=lead, width=S // 70)
        river_sign(d, c, c + R * .02, R * .22, col('cold', 2), S // 60)
        return down(im, .7)
    if name in ('glass_lancet', 'glass_warm'):  # высокое окно: ромбы в свинце и цепочка рун
        im = Image.new('RGB', (S, S), lead)
        d = ImageDraw.Draw(im)
        pal = ([col('crystal', 3), col('metal', 0), col('crystal', 2), col('cold', 0)] if name == 'glass_lancet'
               else [col('fire', 0), col('hewn', 0), col('fire', 1), col('hewn', 1)])
        nx, ny = (4, 7) if name == 'glass_lancet' else (4, 5)
        w, h = S / nx, S / ny
        for j in range(-1, ny * 2 + 1):
            for i in range(-1, nx + 1):
                x = i * w + (w / 2 if j % 2 else 0) + w / 2
                y = j * h / 2 + h / 2
                g = S * .010
                shade = pal[(i * 3 + j * 5 + (i * j) % 3) % (4 if name == 'glass_lancet' else 4)]
                d.polygon([(x, y - h / 2 + g * 1.6), (x + w / 2 - g, y), (x, y + h / 2 - g * 1.6), (x - w / 2 + g, y)], fill=shade)
        if name == 'glass_lancet':
            for k in range(3):
                y = S * (.2 + k * .28)
                r = S * .125
                d.ellipse([S / 2 - r, y - r, S / 2 + r, y + r], fill=col('fire', 1 if k != 1 else 0), outline=lead, width=S // 56)
                rune(d, k * 2, S / 2 - r * .5, y - r * .6, r, r * 1.2, col('cold', 2), S // 64)
        im = down(im, .8)
        a = np.asarray(im, np.float32)
        yy = np.linspace(1.08, .9, CELL)[:, None, None]
        return Image.fromarray(np.clip(a * yy, 0, 255).astype(np.uint8))
    if name == 'clock':
        im = soft('hewn', 3, rng, 'soft')
        d = ImageDraw.Draw(im)
        c, R = S / 2, S * .49
        d.ellipse([c - R, c - R, c + R, c + R], fill=col('fire', 1))
        d.ellipse([c - R * .93, c - R * .93, c + R * .93, c + R * .93], fill=col('metal', 3))
        d.ellipse([c - R * .88, c - R * .88, c + R * .88, c + R * .88], fill=col('hewn', 0))
        d.ellipse([c - R * .56, c - R * .56, c + R * .56, c + R * .56], fill=col('metal', 0))
        d.ellipse([c - R * .53, c - R * .53, c + R * .53, c + R * .53], fill=col('metal', 2))
        for i in range(12):
            a = math.radians(i * 30 - 90)
            x, y = c + math.cos(a) * R * .72, c + math.sin(a) * R * .72
            s = R * (.17 if i % 3 == 0 else .10)
            rune(d, i, x - s * .7, y - s, s * 1.4, s * 2, col('cold', 2), S // (56 if i % 3 == 0 else 80))
        river_sign(d, c, c + R * .02, R * .33, col('metal', 1), S // 70)
        for ang, ln, wd in ((-60, .5, .055), (50, .8, .038)):  # без четверти два
            a = math.radians(ang)
            n = (-math.sin(a), math.cos(a))
            tip = (c + math.cos(a) * R * ln, c + math.sin(a) * R * ln)
            b = (c - math.cos(a) * R * .12, c - math.sin(a) * R * .12)
            d.polygon([(b[0] + n[0] * R * wd, b[1] + n[1] * R * wd), tip, (b[0] - n[0] * R * wd, b[1] - n[1] * R * wd)], fill=col('fire', 1))
        d.ellipse([c - R * .07, c - R * .07, c + R * .07, c + R * .07], fill=col('fire', 2))
        return down(im, .5)
    if name in ('banner_river', 'banner_guard'):
        im = soft('cold' if name == 'banner_river' else 'warm', 2 if name == 'banner_river' else 3, rng, 'soft')
        d = ImageDraw.Draw(im)
        gold = col('fire', 1)
        d.rectangle([S * .05, 0, S * .085, S], fill=gold)
        d.rectangle([S * .915, 0, S * .95, S], fill=gold)
        if name == 'banner_river':
            river_sign(d, S / 2, S * .47, S * .3, gold, S // 26)
        else:  # стража: щит с волной
            x0, x1, y0, y1 = S * .24, S * .76, S * .2, S * .76
            pts = [(x0, y0), (x1, y0), (x1, y0 + (y1 - y0) * .5), (S / 2, y1), (x0, y0 + (y1 - y0) * .5)]
            d.polygon(pts, fill=gold)
            k = S * .035
            pts = [(x0 + k, y0 + k), (x1 - k, y0 + k), (x1 - k, y0 + (y1 - y0) * .5 - k * .3), (S / 2, y1 - k * 1.5), (x0 + k, y0 + (y1 - y0) * .5 - k * .3)]
            d.polygon(pts, fill=col('warm', 3))
            river_sign(d, S / 2, S * .44, S * .17, gold, S // 36)
        return down(im, .7)
    if name == 'crest_river':
        im = soft('hewn', 1, rng, 'block')
        d = ImageDraw.Draw(im)
        for off, c_ in ((S * .012, col('hewn', 0)), (0, col('hewn', 3))):
            river_sign(d, S / 2 + off, S * .5 + off, S * .33, c_, S // 18)
        river_sign(d, S / 2 + S * .004, S * .5 + S * .004, S * .33, col('stone', 3), S // 30)
        return down(im, .8)
    if name == 'frieze_rune':  # пояс с резными рунами, повторяется по горизонтали
        im = soft('hewn', 1, rng, 'soft')
        d = ImageDraw.Draw(im)
        for i in range(4):
            x = S * (.045 + i * .25)
            for off, c_, w in ((S * .012, col('hewn', 0), S // 30), (0, col('stone', 3), S // 34)):
                rune(d, [0, 2, 3, 4][i], x + off, S * .2 + off, S * .16, S * .6, c_, w)
        for y in (.06, .94):
            d.line([(0, S * y), (S, S * y)], fill=col('hewn', 3), width=S // 40)
        return down(im, .8)
    if name == 'moss':
        im = np.asarray(down(soft('stone', 2, rng, 'block')), np.float32)
        m = Image.new('L', (CELL, CELL), 0)
        d = ImageDraw.Draw(m)
        for _ in range(26):
            x, r = rng.uniform(0, CELL), rng.uniform(14, 40)
            y = CELL - abs(rng.gauss(0, CELL * .32))
            d.ellipse([x - r, y - r * .6, x + r, y + r * .6], fill=255)
        k = np.asarray(m.filter(ImageFilter.GaussianBlur(7)), np.float32)[..., None] / 255 * .72
        g = np.asarray(down(soft('leaf', 2, rng, 'soft')), np.float32)
        return Image.fromarray(np.clip(im * (1 - k) + g * k, 0, 255).astype(np.uint8))
    if name == 'hewn_wet':
        a = np.asarray(down(soft('stone', 3, rng, 'block')), np.float32)
        k = np.linspace(0, .5, CELL)[:, None, None]
        return Image.fromarray(np.clip(a * (1 - k) + atlas.hx(atlas.P['leaf'][3]) * k, 0, 255).astype(np.uint8))
    if name == 'cobble':
        im = Image.new('RGB', (S, S), col('stone', 3))
        d = ImageDraw.Draw(im)
        n = 6
        for j in range(n):
            for i in range(-1, n + 1):
                x = (i + (.5 if j % 2 else 0)) * S / n
                y = j * S / n
                g = S * .012
                c_ = [col('stone', 0), col('stone', 1), col('hewn', 3), col('stone', 2)][rng.randrange(4)]
                d.rounded_rectangle([x + g, y + g, x + S / n - g, y + S / n - g], S * .035, fill=c_)
        return down(im, 1.6)
    raise KeyError(name)


def build(path):
    atlas.build(path)  # городские клетки — те же пиксели
    img = Image.open(path).convert('RGB')
    rng = random.Random(77)
    for name in EXTRA:
        i = atlas.INDEX[name]
        img.paste(draw_extra(name, rng), ((i % GRID) * CELL, (i // GRID) * CELL))
    img.save(path, optimize=True)
    return path


if __name__ == '__main__':
    print(build(sys.argv[1]))
