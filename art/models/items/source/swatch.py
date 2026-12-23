"""Атлас мелких предметов и оружия: 2048 × 2048, 8 × 8 клеток по 256 px.

Дерево, камень, железо, солома — те же мазки, что у домов (../../buildings/source/atlas.py → paint), чтобы прилавок стоял
рядом с лавкой в одних красках. Остальное — свои рисунки: клинки, пламя, полосатые навесы, щит, плетень, товар.
Цвета — палитра docs/art/style-guide.md. Свет не рисуется: его делает cel-шейдер.
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(1, os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'buildings', 'source')))
import atlas  # noqa: E402

CELL, GRID = 256, 8
SIZE = CELL * GRID
M = 8 / CELL  # отступ внутри клетки: мип-уровни не тянут соседа
SS = 3

KIT = [  # имя, палитра, тон, мазок — как у набора домов
    ('plank_a', 'wood', 0, 'grain'), ('plank_b', 'wood', 1, 'grain'), ('plank_c', 'wood', 2, 'grain'), ('timber_a', 'wood', 3, 'grain'),
    ('timber_b', 'wood', 2, 'grain'), ('bark', 'wood', 2, 'thatch'), ('char', 'burnt', 1, 'grain'), ('soot', 'burnt', 2, 'soft'),
    ('stone_a', 'stone', 0, 'block'), ('stone_b', 'stone', 1, 'block'), ('stone_c', 'stone', 3, 'block'), ('hewn_a', 'hewn', 0, 'block'),
    ('hewn_b', 'hewn', 1, 'block'), ('hewn_c', 'hewn', 3, 'block'), ('iron', 'metal', 3, 'metal'), ('iron_light', 'metal', 2, 'metal'),
    ('steel', 'metal', 0, 'metal'), ('gold', 'fire', 1, 'metal'), ('bronze', 'warm', 1, 'metal'), ('straw_a', 'dry', 0, 'thatch'),
    ('straw_b', 'dry', 1, 'thatch'), ('straw_c', 'dry', 3, 'thatch'), ('tile_a', 'warm', 0, 'tile'), ('tile_b', 'warm', 3, 'tile'),
    ('shingle', 'wood', 1, 'shingle'), ('canvas_a', 'warm', 1, 'soft'), ('canvas_b', 'warm', 2, 'soft'), ('canvas_in', 'warm', 3, 'soft'),
    ('linen', 'hewn', 0, 'soft'), ('cloth_red', 'warm', 3, 'soft'), ('cloth_violet', 'cold', 0, 'soft'), ('cloth_deep', 'cold', 1, 'soft'),
    ('leaf', 'leaf', 1, 'soft'), ('leaf_light', 'leaf', 0, 'soft'), ('moss', 'leaf', 2, 'soft'), ('orange', 'fire', 2, 'soft'),
    ('apple', 'fire', 3, 'soft'), ('cheese', 'fire', 0, 'soft'), ('bread', 'warm', 0, 'soft'), ('clay', 'warm', 0, 'soft'),
]
OWN = ['wood_end', 'rope', 'leather', 'grip', 'straw_gold', 'wattle', 'shingle_row', 'tile_row',
       'awn_green', 'awn_red', 'awn_violet', 'awn_ochre', 'shield', 'emblem', 'flame', 'ember',
       'blade', 'blade_great', 'blade_flame', 'blade_frost', 'blade_storm', 'spark', 'crystal_green', 'water']
NAMES = [k[0] for k in KIT] + OWN
INDEX = {n: i for i, n in enumerate(NAMES)}
assert len(NAMES) <= GRID * GRID, 'в атласе нет места'


def uv(name, u, v):
    i = INDEX[name]
    u, v = min(max(u, 0.0), 1.0), min(max(v, 0.0), 1.0)
    return ((i % GRID + M + (1 - 2 * M) * u) / GRID, 1 - (i // GRID + 1 - M - (1 - 2 * M) * v) / GRID)


def col(group, tone, k=1.0):
    return tuple(int(min(255, c * k)) for c in atlas.hx(atlas.P[group][tone]))


def mixc(a, b, t):
    return tuple(int(p + (q - p) * t) for p, q in zip(a, b))


def ramp(stops, t):
    """Цвет по остановкам [(t, цвет)]; t — массив."""
    ts = [s[0] for s in stops]
    return np.stack([np.interp(t, ts, [s[1][k] for s in stops]) for k in range(3)], -1)


def river_sign(d, cx, cy, R, fill, width):
    """Герб Рунгарда (как на ратуше): росток с круглыми листьями над тремя волнами."""
    d.line([(cx, cy - R * .95), (cx, cy + R * .1)], fill=fill, width=width)
    for s in (-1, 1):
        d.line([(cx, cy - R * .12), (cx + s * R * .55, cy - R * .62)], fill=fill, width=width)
        r = R * .16
        d.ellipse([cx + s * R * .58 - r, cy - R * .66 - r, cx + s * R * .58 + r, cy - R * .66 + r], fill=fill)
    r = R * .17
    d.ellipse([cx - r, cy - R - r, cx + r, cy - R + r], fill=fill)
    for k in range(3):
        y0, w = cy + R * (.28 + .27 * k), R * (.95 - .2 * k)
        d.line([(cx - w + 2 * w * t / 40, y0 + R * .075 * math.sin(t / 40 * PI4)) for t in range(41)], fill=fill, width=int(width * .85), joint='curve')


PI4 = math.pi * 4


def own(name, rng):
    S = CELL * SS
    y, x = np.mgrid[0:S, 0:S] / (S - 1)  # y — сверху вниз
    v = 1 - y
    img = lambda a: Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))  # noqa: E731
    base = lambda g, t, kind='soft': Image.fromarray(atlas.paint('x', g, t, kind, rng).astype(np.uint8)).resize((S, S), Image.BICUBIC)  # noqa: E731
    blur = 0.8
    if name == 'wood_end':  # торец бревна: кольца
        im = base('wood', 0)
        d = ImageDraw.Draw(im)
        for k in range(6, 0, -1):
            r = S * .5 * k / 6
            d.ellipse([S / 2 - r, S / 2 - r * .97, S / 2 + r, S / 2 + r * .97], fill=col('wood', 0, 1.12) if k % 2 else col('wood', 1, 1.12))
        blur = 1.6
    elif name in ('rope', 'grip', 'leather'):
        g, t = {'rope': ('dry', 1), 'grip': ('wood', 2), 'leather': ('warm', 2)}[name]
        im = base(g, t)
        if name != 'leather':
            d = ImageDraw.Draw(im)
            n = 7
            for k in range(-n, 2 * n):  # косые витки
                x0 = S * k / n
                d.line([(x0, S), (x0 + S * .55, 0)], fill=col(*{'rope': ('dry', 3), 'grip': ('burnt', 1)}[name]), width=S // 26)
                d.line([(x0 + S * .05, S), (x0 + S * .6, 0)], fill=col(*{'rope': ('dry', 0), 'grip': ('wood', 1)}[name]), width=S // 50)
    elif name == 'straw_gold':  # свежее сено: светлее соломы крыш
        gold = lambda t, k=1.0: mixc(col('dry', t, k), col('fire', 1, k), .38)  # noqa: E731  (цвет фигур стога в props.json)
        im = img(ramp([(0, gold(1)), (1, gold(0, 1.04))], v))
        d = ImageDraw.Draw(im)
        for _ in range(110):
            x0, y0, a, ln = rng.uniform(-20, S), rng.uniform(-60, S), rng.gauss(0, .22), rng.uniform(.18, .42) * S
            c = rng.choice([gold(0, 1.12), gold(1), gold(2, .95), col('fire', 0)])
            d.line([(x0, y0), (x0 + ln * math.sin(a), y0 + ln * math.cos(a))], fill=c, width=int(rng.uniform(7, 14)))
        blur = 1.2
    elif name == 'wattle':  # плетень вдали: 2 периода плетения на звено, 8 рядов
        im = Image.new('RGB', (S, S), col('burnt', 1))
        d = ImageDraw.Draw(im)
        for r in range(8):
            y0 = S * (r + .5) / 8
            for k in range(4):
                a = (k + r) % 2
                c = col('wood', 0 if a else 1, .98)
                x0, x1 = S * k / 4, S * (k + 1) / 4
                d.rounded_rectangle([x0 - 4, y0 - S * .056, x1 + 4, y0 + S * .056], S * .05, fill=mixc(c, col('burnt', 0), 0 if a else .35))
                if a:
                    d.line([(x0 + 20, y0 - S * .02), (x1 - 20, y0 - S * .02)], fill=col('wood', 0, 1.2), width=S // 60)
        blur = 2
    elif name in ('shingle_row', 'tile_row'):  # кровля вдали: ряды дранки или черепицы
        g, tones = ('wood', (1, 2, 1, 3)) if name == 'shingle_row' else ('warm', (0, 3, 0, 2))
        im = Image.new('RGB', (S, S), col('burnt', 2))
        d = ImageDraw.Draw(im)
        for r in range(6):
            for k in range(-1, 8):
                x0 = S * (k + (.5 if r % 2 else 0)) / 7
                c = mixc(col(g, rng.choice(tones)), col(g, 0), .35)
                d.rounded_rectangle([x0 + 3, S * r / 6 - 20, x0 + S / 7 - 3, S * (r + 1) / 6 - 5], 14, fill=c)
        blur = 1.5
    elif name.startswith('awn_'):  # навесы — полосы, как у лавок в домах; v — от верха к кромке
        c = {'awn_green': col('leaf', 2), 'awn_red': col('warm', 3, 1.18), 'awn_violet': col('cold', 0), 'awn_ochre': mixc(col('fire', 2), col('warm', 0), .55)}[name]
        cream = col('hewn', 0, 1.06)
        a = np.where((np.floor(x * 4) % 2 == 0)[..., None], np.array(c, float), np.array(cream, float))
        a = a * (.93 + .1 * v)[..., None]
        im = img(a)
        blur = .9
    elif name == 'shield':  # лицо щита: доски, цветное поле и герб — картинка на весь круг
        im = base('hewn', 0)
        d = ImageDraw.Draw(im)
        c, R = S / 2, S * .5
        d.rectangle([0, 0, S, S], fill=col('metal', 1))
        quarter = [(col('cold', 1), 180, 270), (col('hewn', 0), 270, 360), (col('cold', 1), 0, 90), (col('hewn', 0), 90, 180)]
        for f, a0, a1 in quarter:
            d.pieslice([c - R, c - R, c + R, c + R], a0, a1, fill=f)
        for k in range(1, 7):  # стыки досок
            d.line([(S * k / 7, 0), (S * k / 7, S)], fill=col('burnt', 0), width=S // 110)
        o = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        q = ImageDraw.Draw(o)
        for _ in range(16):  # потёртости краски
            x0, y0 = rng.uniform(0, S), rng.uniform(0, S)
            q.line([(x0, y0), (x0 + rng.uniform(-14, 14), y0 + rng.uniform(40, 130))], fill=(*col('wood', 0), 120), width=int(rng.uniform(4, 10)))
        im.paste(o, (0, 0), o)
        blur = 1.1
    elif name == 'emblem':
        im = base('fire', 1, 'metal')
        d = ImageDraw.Draw(im)
        c = S / 2
        d.ellipse([c - S * .47, c - S * .47, c + S * .47, c + S * .47], outline=col('warm', 2), width=S // 26)
        river_sign(d, c, c + S * .02, S * .3, col('burnt', 0), S // 20)
    elif name == 'flame':  # пламя: снизу светлое, к кончику оранжевое
        im = img(ramp([(0, col('fire', 0, 1.05)), (.35, col('fire', 1)), (.7, col('fire', 2)), (1, col('fire', 3, 1.08))], np.clip(v + .1 * np.sin(x * 12 + v * 5), 0, 1)))
        blur = 4
    elif name == 'ember':  # угли: тёмная корка, светящиеся трещины
        im = base('burnt', 1)
        d = ImageDraw.Draw(im)
        for w, c in ((S // 14, col('fire', 3)), (S // 28, col('fire', 2)), (S // 70, col('fire', 0))):
            rr = random.Random(5)
            for _ in range(11):
                p = [(rr.uniform(0, S), rr.uniform(0, S))]
                for _ in range(4):
                    p.append((p[-1][0] + rr.uniform(-.2, .2) * S, p[-1][1] + rr.uniform(-.2, .2) * S))
                d.line(p, fill=c, width=w, joint='curve')
        blur = 3
    elif name.startswith('blade'):  # клинок: u — от лезвия к лезвию, v — от гарды к острию; лезвие светлее середины
        e = np.abs(x - .5) * 2  # 0 — середина, 1 — кромка
        m0, m1, m2, m3 = (col('metal', k) for k in range(4))
        w = col('crystal', 0)
        if name == 'blade':
            a = ramp([(0, mixc(m1, m0, .35)), (.55, m0), (.72, mixc(m0, w, .45)), (1, w)], e)
        elif name == 'blade_great':
            a = ramp([(0, m2), (.34, m1), (.38, mixc(m1, m0, .3)), (.74, m0), (.8, mixc(m0, w, .5)), (1, w)], e)
        elif name == 'blade_flame':
            q = np.clip(e + .13 * np.sin(v * 38) * (1 - e), 0, 1)
            a = ramp([(0, col('burnt', 2)), (.22, col('fire', 3, .8)), (.5, col('fire', 2)), (.8, col('fire', 1)), (1, col('fire', 0, 1.05))], q)
        elif name == 'blade_frost':
            # лёд: левая грань тёмная, правая светлая, поперёк — косые сколы
            k = np.floor((v * 5 + np.where(x < .5, x, 1 - x) * 1.6)) % 3 / 3
            q = np.clip(np.where(x < .5, .12, .62) + .3 * k + .18 * e * (x >= .5) + .12 * v, 0, 1)
            a = ramp([(0, mixc(col('crystal', 3), m1, .5)), (.35, col('crystal', 3)), (.7, col('crystal', 1)), (1, (255, 255, 255))], q)
        else:
            a = ramp([(0, col('cold', 1)), (.45, col('cold', 0)), (.8, mixc(col('cold', 0), w, .55)), (1, w)], e)
        im = img(a * (.94 + .09 * v)[..., None])
        d = ImageDraw.Draw(im)
        if name in ('blade', 'blade_great'):  # рисованные блики наискосок
            o = Image.new('RGBA', (S, S), (0, 0, 0, 0))
            q = ImageDraw.Draw(o)
            for y0, h in ((.2, .05), (.29, .02), (.62, .07)):
                q.polygon([(0, S * (y0 + .12)), (S, S * y0), (S, S * (y0 + h)), (0, S * (y0 + h + .12))], fill=(*w, 90))
            im.paste(o, (0, 0), o)
        if name == 'blade_storm':
            p = [(S * (.5 + (.16 if k % 2 else -.16)), S * k / 9) for k in range(10)]
            d.line(p, fill=(255, 255, 255), width=S // 26, joint='curve')
        blur = 1.4
    elif name == 'spark':  # ток между клинками
        e = np.abs(x - .5) * 2
        im = img(ramp([(0, (255, 255, 255)), (.4, mixc(col('cold', 0), (255, 255, 255), .6)), (1, col('cold', 0, 1.15))], e))
    elif name == 'crystal_green':  # навершие посоха: зелень листвы, осветлённая кристаллом
        g, w = col('leaf', 0), col('crystal', 0)
        im = img(ramp([(0, col('leaf', 1)), (.5, mixc(g, w, .4)), (1, mixc(g, w, .85))], np.clip(v + .1 * np.sign(np.sin(x * 14)), 0, 1)))
    elif name == 'water':
        im = img(ramp([(0, col('metal', 3)), (.6, col('metal', 2)), (1, col('metal', 1))], y))
        d = ImageDraw.Draw(im)
        for y0, x0, x1 in ((.3, .2, .62), (.42, .4, .84), (.63, .16, .5), (.72, .5, .7)):
            d.line([(S * x0, S * y0), (S * x1, S * y0)], fill=col('crystal', 3), width=S // 44)
        blur = 2.5
    im = im.resize((CELL, CELL), Image.LANCZOS)
    return im.filter(ImageFilter.GaussianBlur(blur))


def build(path):
    sheet = Image.new('RGB', (SIZE, SIZE))
    for i, name in enumerate(NAMES):
        rng = random.Random(1000 + i)
        if i < len(KIT):
            _, g, t, kind = KIT[i]
            im = Image.fromarray(atlas.paint(name, g, t, kind, rng).astype(np.uint8))
        else:
            im = own(name, rng)
        sheet.paste(im, (i % GRID * CELL, i // GRID * CELL))
    sheet.save(path, optimize=True)
    return path


if __name__ == '__main__':
    print(build(sys.argv[1]), len(NAMES), 'клеток')
