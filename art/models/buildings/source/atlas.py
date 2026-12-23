"""Рисованный атлас набора зданий: одна текстура 2048×2048, 8×8 клеток по 256 px.

Каждая клетка — «мазок» одного материала в цветах палитры docs/art/style-guide.md:
мягкий градиент, пятна соседних тонов, для дерева — волокна, для соломы — стебли.
Никаких фото-текстур и мелкого шума (правило стиля). Освещение не рисуется — его делает cel-шейдер,
но лёгкое затемнение к краю клетки оставлено, чтобы камни и черепица читались по отдельности.
"""
import math
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

CELL = 256
GRID = 8
SIZE = CELL * GRID
MARGIN = 10 / SIZE  # отступ внутри клетки в UV, чтобы мипмапы не тянули соседа


def hx(c):
    c = c.lstrip('#')
    return np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


# Палитра style-guide.md, раздел 4 (только эти цвета)
P = {
    'wood': ['#8a6a3a', '#6b4a2b', '#5e4029', '#4a3b2e'],
    'burnt': ['#4a3b2e', '#3a2e24', '#2b2520', '#1d1915'],
    'stone': ['#b0ada6', '#96928a', '#8a8780', '#6e6b65'],
    'hewn': ['#ddd2b8', '#c9bda2', '#b8ac92', '#a89c83'],
    'metal': ['#9aa6bd', '#6f7f99', '#4b5568', '#353c4a'],
    'warm': ['#c9824a', '#a8865a', '#8a6b4a', '#7a3b2a'],
    'cold': ['#7a6bb0', '#5b3f8f', '#4b3474', '#2f2148'],
    'fire': ['#ffe08a', '#ffd76a', '#f08a2a', '#c2501a'],
    'crystal': ['#e8f3fa', '#b8f0fa', '#9fe6f5', '#7fd0e6'],
    'dry': ['#c9c477', '#a3a35a', '#9a9a52', '#8c8c48'],
    'leaf': ['#7fb058', '#5a9744', '#4f8a3c', '#3d5a2a'],
}

# имя клетки → (палитра, оттенок основы, вид мазка)
SWATCHES = [
    ('stone_a', 'stone', 0, 'block'), ('stone_b', 'stone', 1, 'block'), ('stone_c', 'stone', 2, 'block'),
    ('stone_d', 'stone', 3, 'block'), ('hewn_a', 'hewn', 0, 'block'), ('hewn_b', 'hewn', 1, 'block'),
    ('hewn_c', 'hewn', 2, 'block'), ('hewn_d', 'hewn', 3, 'block'),
    ('mortar', 'stone', 3, 'soft'), ('plaster_a', 'hewn', 0, 'plaster'), ('plaster_b', 'hewn', 1, 'plaster'),
    ('plaster_in', 'hewn', 1, 'soft'), ('timber_a', 'wood', 3, 'grain'), ('timber_b', 'wood', 2, 'grain'),
    ('plank_a', 'wood', 0, 'grain'), ('plank_b', 'wood', 1, 'grain'),
    ('plank_c', 'wood', 2, 'grain'), ('plank_in', 'wood', 1, 'grain_soft'), ('tile_a', 'warm', 0, 'tile'),
    ('tile_b', 'warm', 3, 'tile'), ('tile_c', 'warm', 2, 'tile'), ('tile_ridge', 'warm', 3, 'block'),
    ('thatch_a', 'dry', 0, 'thatch'), ('thatch_b', 'dry', 1, 'thatch'),
    ('thatch_c', 'dry', 2, 'thatch'), ('thatch_ridge', 'dry', 3, 'thatch'), ('shingle_a', 'metal', 1, 'shingle'),
    ('shingle_b', 'metal', 2, 'shingle'), ('shingle_c', 'metal', 1, 'shingle2'), ('iron', 'metal', 3, 'metal'),
    ('iron_light', 'metal', 2, 'metal'), ('glass', 'metal', 2, 'glass'),
    ('door_a', 'wood', 1, 'grain'), ('door_b', 'warm', 3, 'grain'), ('floor', 'wood', 0, 'grain_soft'),
    ('soot', 'burnt', 2, 'soft'), ('sign_tavern', 'wood', 0, 'sign_mug'), ('sign_smith', 'wood', 0, 'sign_anvil'),
    ('flower_red', 'cold', 0, 'flowers'), ('flower_yel', 'fire', 1, 'flowers'),
    ('leaf', 'leaf', 1, 'soft'), ('rope', 'dry', 2, 'grain'), ('earth', 'wood', 1, 'soft'),
    ('cloth_blue', 'cold', 0, 'soft'), ('cloth_red', 'warm', 3, 'soft'), ('shingle_wood', 'wood', 1, 'shingle'),
    ('shingle_wood2', 'wood', 2, 'shingle2'), ('glow', 'fire', 1, 'soft'),
    # --- дома Рунгарда (town_*.py): только в конец, чтобы старые клетки и их UV не сдвинулись.
    # Окраска штукатурки — «разбел»: светлый тёсаный камень палитры, смешанный с другим цветом палитры (WASH).
    ('plaster_yel', 'hewn', 0, 'plaster'), ('plaster_peach', 'hewn', 0, 'plaster'), ('plaster_blue', 'hewn', 0, 'plaster'),
    ('plaster_green', 'hewn', 0, 'plaster'), ('awning_red', 'warm', 3, 'stripes'), ('awning_blue', 'cold', 0, 'stripes'),
    ('awning_green', 'leaf', 2, 'stripes'), ('glass_lead', 'metal', 1, 'lead'),
    ('sign_bread', 'wood', 0, 'sign_bread'), ('sign_scissors', 'wood', 0, 'sign_scissors'),
    ('sign_flask', 'wood', 0, 'sign_flask'), ('sign_boot', 'wood', 0, 'sign_boot'), ('sign_pot', 'wood', 0, 'sign_pot'),
    ('cloth_yel', 'fire', 1, 'soft'), ('hay', 'dry', 0, 'thatch'), ('door_green', 'leaf', 3, 'grain'),
]
# окраска штукатурки: клетка → (группа палитры, оттенок, доля)
WASH = {'plaster_yel': ('fire', 1, 0.42), 'plaster_peach': ('warm', 0, 0.42), 'plaster_blue': ('metal', 0, 0.62),
        'plaster_green': ('leaf', 0, 0.34)}

INDEX = {name: i for i, (name, *_rest) in enumerate(SWATCHES)}


def rect(name):
    """UV-прямоугольник клетки (u0, v0, u1, v1) с отступом. v считается снизу (как в Blender)."""
    i = INDEX[name]
    col, row = i % GRID, i // GRID
    u0 = col / GRID + MARGIN
    u1 = (col + 1) / GRID - MARGIN
    v1 = 1 - row / GRID - MARGIN
    v0 = 1 - (row + 1) / GRID + MARGIN
    return (u0, v0, u1, v1)


def _blur(a, r):
    img = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) / 255


def paint(name, pal, tone, kind, rng):
    cols = [hx(c) for c in P[pal]]
    if name in WASH:
        wp, wt, wk = WASH[name]
        cols = [c * (1 - wk) + hx(P[wp][wt]) * wk for c in cols]
    base = cols[tone]
    lighter = cols[max(0, tone - 1)]
    darker = cols[min(3, tone + 1)]
    y = np.linspace(0, 1, CELL)[:, None] * np.ones((1, CELL))
    x = np.ones((CELL, 1)) * np.linspace(0, 1, CELL)[None, :]
    img = np.ones((CELL, CELL, 3), np.float32) * base
    # мягкий вертикальный градиент: светлее сверху (картинка сверху вниз)
    img = img * (1.06 - 0.12 * y)[..., None]

    def blotches(n, col, alpha, rmin, rmax, blur):
        m = np.zeros((CELL, CELL), np.float32)
        im = Image.fromarray((m * 255).astype(np.uint8))
        d = ImageDraw.Draw(im)
        for _ in range(n):
            cx, cy = rng.uniform(0, CELL), rng.uniform(0, CELL)
            r = rng.uniform(rmin, rmax)
            d.ellipse([cx - r, cy - r * rng.uniform(0.5, 1), cx + r, cy + r * rng.uniform(0.5, 1)], fill=255)
        m = np.asarray(im.filter(ImageFilter.GaussianBlur(blur)), np.float32) / 255
        return m[..., None] * alpha, col

    def mix(img, mc):
        m, col = mc
        return img * (1 - m) + col * m

    def edge_dark(img, amount, width):
        d = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
        k = np.clip(1 - d / width, 0, 1) ** 1.6
        return img * (1 - amount * k)[..., None]

    if kind in ('block', 'soft', 'plaster', 'metal'):
        img = mix(img, blotches(7, lighter, 0.35, 25, 70, 22))
        img = mix(img, blotches(6, darker, 0.30, 20, 60, 22))
        if kind == 'block':
            img = edge_dark(img, 0.22, 0.22)
        if kind == 'plaster':
            img = mix(img, blotches(4, cols[min(3, tone + 2)], 0.18, 15, 45, 14))
        if kind == 'metal':
            img = img * (1.1 - 0.2 * x)[..., None]
    elif kind in ('grain', 'grain_soft'):
        im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
        d = ImageDraw.Draw(im)
        n = 9 if kind == 'grain' else 5
        for _ in range(n):  # волокна вдоль u (по длине доски)
            y0 = rng.uniform(0, CELL)
            amp, ph, fr = rng.uniform(2, 7), rng.uniform(0, 6), rng.uniform(1, 3)
            pts = [(t, y0 + amp * math.sin(ph + fr * t / CELL * 6.28)) for t in range(-10, CELL + 11, 8)]
            col = tuple(int(c) for c in (darker if rng.random() < 0.7 else lighter))
            d.line(pts, fill=col, width=int(rng.uniform(3, 7)))
        if kind == 'grain' and rng.random() < 0.8:  # сучок
            cx, cy = rng.uniform(60, 196), rng.uniform(70, 186)
            d.ellipse([cx - 9, cy - 6, cx + 9, cy + 6], fill=tuple(int(c) for c in darker))
        img = np.asarray(im.filter(ImageFilter.GaussianBlur(2.2)), np.float32)
        img = mix(img, blotches(4, lighter, 0.25, 30, 70, 25))
        img = edge_dark(img, 0.15, 0.12)
    elif kind == 'tile':
        img = mix(img, blotches(5, lighter, 0.35, 25, 60, 20))
        img = mix(img, blotches(4, cols[min(3, tone + 1)] * 0.95, 0.25, 20, 50, 18))
        # нижний край черепицы темнее, верх светлее (рисованный объём)
        img = img * (1.12 - 0.3 * y ** 2)[..., None]
        img = edge_dark(img, 0.12, 0.15)
    elif kind == 'thatch':
        im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
        d = ImageDraw.Draw(im)
        for _ in range(70):  # стебли вдоль v (по скату)
            x0 = rng.uniform(-5, CELL + 5)
            y0 = rng.uniform(-60, CELL)
            ln = rng.uniform(50, 130)
            col = [cols[min(3, tone + 1)], lighter, cols[3]][rng.randrange(3)]
            d.line([(x0, y0), (x0 + rng.uniform(-8, 8), y0 + ln)], fill=tuple(int(c) for c in col),
                   width=int(rng.uniform(3, 6)))
        img = np.asarray(im.filter(ImageFilter.GaussianBlur(1.6)), np.float32)
        img = img * (1.08 - 0.22 * y)[..., None]
    elif kind in ('shingle', 'shingle2'):
        img = mix(img, blotches(6, lighter, 0.3, 20, 55, 18))
        img = mix(img, blotches(4, darker, 0.25, 20, 50, 18))
        img = img * (1.1 - 0.25 * y ** 1.5)[..., None]
        img = edge_dark(img, 0.14, 0.12)
    elif kind == 'glass':
        top, bot = hx(P['metal'][1]), hx(P['metal'][3])
        img = top * (1 - y[..., None]) + bot * y[..., None]
        streak = np.exp(-((x + y - 0.85) ** 2) / 0.006) * 0.8 + np.exp(-((x + y - 1.05) ** 2) / 0.002) * 0.5
        img = img * (1 - streak[..., None]) + hx(P['crystal'][1]) * streak[..., None]
    elif kind == 'stripes':  # полосатый навес: ткань цвета и небелёная, полосы вдоль v
        light = hx(P['hewn'][0])
        k = np.clip((np.abs(((x * 4) % 1) - 0.5) - 0.25) * 40 + 0.5, 0, 1)[..., None]
        img = img * k + light * (1.04 - 0.1 * y)[..., None] * (1 - k)
        img = mix(img, blotches(5, light, 0.12, 30, 70, 25))
    elif kind == 'lead':  # стекло в свинцовом переплёте ромбами
        top, bot = hx(P['metal'][0]), hx(P['metal'][2])
        img = top * (1 - y[..., None]) + bot * y[..., None]
        for n in range(9):  # отдельные ромбы чуть светлее
            i, j = rng.randrange(4), rng.randrange(6)
            cx, cy = (i + 0.5 * (j % 2)) / 4, j / 6
            d = np.abs(x - cx) * 4 + np.abs(y - cy) * 3
            m = (d < 0.5)[..., None] * 0.45
            img = img * (1 - m) + hx(P['crystal'][1]) * m
        a = np.abs(((x * 4 + y * 3) % 1) - 0.5)
        b = np.abs(((x * 4 - y * 3) % 1) - 0.5)
        line = np.clip((np.maximum(a, b) - 0.455) * 60, 0, 1)[..., None]
        img = img * (1 - line) + hx(P['metal'][3]) * line
    elif kind == 'flowers':
        leafc = [hx(c) for c in P['leaf']]
        img = np.ones((CELL, CELL, 3), np.float32) * leafc[2]
        img = mix(img, blotches(10, leafc[0], 0.5, 15, 35, 8))
        im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
        d = ImageDraw.Draw(im)
        for _ in range(26):
            cx, cy, r = rng.uniform(10, 246), rng.uniform(10, 246), rng.uniform(9, 16)
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=tuple(int(c) for c in (base if rng.random() < .75 else lighter)))
            d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=tuple(int(c) for c in hx(P['fire'][0])))
        img = np.asarray(im.filter(ImageFilter.GaussianBlur(1.5)), np.float32)
    elif kind.startswith('sign'):
        img = mix(img, blotches(4, lighter, 0.3, 30, 70, 25))
        img = edge_dark(img, 0.35, 0.1)
        im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
        d = ImageDraw.Draw(im)
        ink = tuple(int(c) for c in hx(P['burnt'][3]))
        gold = tuple(int(c) for c in hx(P['fire'][1]))
        if kind == 'sign_mug':  # кружка
            d.rounded_rectangle([78, 70, 158, 196], 14, fill=gold, outline=ink, width=8)
            d.arc([140, 96, 196, 166], -90, 90, fill=ink, width=12)
            d.ellipse([70, 50, 168, 92], fill=tuple(int(c) for c in hx(P['hewn'][0])), outline=ink, width=6)
            for k in range(3):
                d.line([(96 + k * 22, 110), (96 + k * 22, 180)], fill=ink, width=5)
        elif kind != 'sign_anvil':
            _sign(d, kind, ink, gold, rng)
        else:  # наковальня
            d.polygon([(52, 100), (204, 100), (176, 128), (150, 128), (150, 170), (178, 196), (78, 196),
                       (106, 170), (106, 128), (82, 128)], fill=tuple(int(c) for c in hx(P['metal'][1])), outline=ink)
            d.line([(52, 100), (204, 100), (176, 128), (82, 128), (52, 100)], fill=ink, width=7)
            d.line([(150, 128), (150, 170), (178, 196), (78, 196), (106, 170), (106, 128)], fill=ink, width=7)
            d.ellipse([110, 40, 146, 76], fill=gold)
        img = np.asarray(im.filter(ImageFilter.GaussianBlur(1.0)), np.float32)
    return np.clip(img, 0, 255)


def _sign(d, kind, ink, gold, rng):
    """Рисунки на вывесках лавок: крупный светлый знак с тёмным контуром."""
    c = lambda p, t: tuple(int(v) for v in hx(P[p][t]))  # noqa: E731
    if kind == 'sign_bread':  # каравай с надрезами и колос
        d.ellipse([46, 84, 210, 188], fill=gold, outline=ink, width=8)
        for k in range(3):
            d.arc([74 + k * 36, 92, 124 + k * 36, 172], 200, 330, fill=c('warm', 3), width=9)
    elif kind == 'sign_scissors':  # ножницы
        for s in (-1, 1):
            d.line([(128 - s * 44, 48), (128 + s * 34, 164)], fill=ink, width=24)
            d.line([(128 - s * 44, 48), (128 + s * 34, 164)], fill=c('hewn', 0), width=12)
            d.ellipse([128 + s * 42 - 28, 154, 128 + s * 42 + 28, 210], outline=ink, width=20)
            d.ellipse([128 + s * 42 - 23, 159, 128 + s * 42 + 23, 205], outline=gold, width=10)
    elif kind == 'sign_flask':  # колба с зельем
        d.polygon([(108, 48), (148, 48), (148, 104), (194, 190), (180, 208), (76, 208), (62, 190), (108, 104)],
                  fill=c('hewn', 0), outline=ink)
        d.polygon([(92, 142), (164, 142), (188, 190), (176, 202), (80, 202), (68, 190)], fill=c('leaf', 1))
        d.line([(108, 48), (148, 48), (148, 104), (194, 190), (180, 208), (76, 208), (62, 190), (108, 104), (108, 48)],
               fill=ink, width=8)
        d.rectangle([100, 34, 156, 54], fill=gold, outline=ink, width=6)
    elif kind == 'sign_boot':  # сапог
        pts = [(84, 44), (150, 44), (148, 138), (206, 168), (208, 202), (80, 202)]
        d.polygon(pts, fill=c('warm', 0), outline=ink)
        d.line(pts + [pts[0]], fill=ink, width=8)
        d.rectangle([80, 44, 154, 66], fill=gold, outline=ink, width=6)
        d.line([(78, 206), (210, 206)], fill=ink, width=12)
    else:  # горшок
        d.ellipse([62, 82, 194, 212], fill=c('warm', 0), outline=ink, width=8)
        d.rectangle([90, 58, 166, 92], fill=c('warm', 0), outline=ink, width=8)
        d.line([(72, 140), (184, 140)], fill=gold, width=14)


def build(path):
    rng = random.Random(41)
    atlas = np.zeros((SIZE, SIZE, 3), np.float32)
    for i, (name, pal, tone, kind) in enumerate(SWATCHES):
        col, row = i % GRID, i // GRID
        tile = paint(name, pal, tone, kind, rng)
        atlas[row * CELL:(row + 1) * CELL, col * CELL:(col + 1) * CELL] = tile
    Image.fromarray(atlas.astype(np.uint8)).save(path, optimize=True)
    return path


if __name__ == '__main__':
    import sys
    print(build(sys.argv[1] if len(sys.argv) > 1 else 'town_atlas.png'), len(SWATCHES), 'клеток')
