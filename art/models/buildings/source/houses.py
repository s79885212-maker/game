"""Сборщик дома из записи данных (формат из docs/art/building-kit.md, раздел 4) в список деталей.

Запись → [{"part": id, "pos": [x, y, z], "rot": градусы вокруг y}] в координатах игры,
начало — центр пятна дома на земле. Тот же алгоритм перенесётся в игру (Unity и песочница).

Правила:
- size = [длина вдоль x, глубина вдоль z] в модулях по 2 м; конёк идёт вдоль x, пролёт = 2·глубина (4 или 6 м).
- Стороны перечисляются слева направо, если смотреть на сторону снаружи.
- Этаж f: пол на высоте 0,4 + 3·f. Крыша и фронтоны — на верхе последнего этажа.
"""
import math

import walls

SIDES = ('south', 'east', 'north', 'west')
ROT = {'south': 0, 'east': 90, 'north': 180, 'west': 270}
TOKEN = {'wall': 'wall', 'window': 'wall_window', 'door': 'wall_door', 'gate': 'wall_gate', 'half': 'wall_half'}
PITCH = {'thatch': 40, 'tile': 30, 'shingle': 30, 'slate': 30}


def rot_y(p, deg):
    a = math.radians(deg)
    x, y, z = p
    return (x * math.cos(a) + z * math.sin(a), y, -x * math.sin(a) + z * math.cos(a))


def side_modules(side, L, Dm):
    """Центры модулей стороны (x, z) слева направо, если смотреть снаружи."""
    W, D = 2 * L, 2 * Dm
    if side == 'south':
        return [(2 * i + 1, D) for i in range(L)]
    if side == 'north':
        return [(W - 2 * i - 1, 0) for i in range(L)]
    if side == 'east':
        return [(W, D - 2 * i - 1) for i in range(Dm)]
    return [(0, 2 * i + 1) for i in range(Dm)]


def expand(h):
    L, Dm = h['size']
    W, D = 2 * L, 2 * Dm
    out = []

    def put(part, pos, rot=0, local=None):
        if local is not None:
            off = rot_y(local, rot)
            pos = (pos[0] + off[0], pos[1] + off[1], pos[2] + off[2])
        out.append(dict(part=part, pos=[round(pos[0] - W / 2, 4), round(pos[1], 4), round(pos[2] - D / 2, 4)],
                        rot=rot % 360))

    porch = h.get('porch')
    porch_side = porch['side'] if porch else None
    # ---- фундамент: клетки дома (+ веранда) и их край
    cells = {(i, j) for i in range(L) for j in range(Dm)}
    if porch:
        assert porch_side == 'south', 'веранда в примере — с юга'
        cells |= {(i, Dm) for i in range(L)}
    for (i, j) in cells:
        put('found_tile', (2 * i + 1, 0, 2 * j + 1))
    Dp = Dm + (1 if porch else 0)
    for side in SIDES:
        for (x, z) in side_modules(side, L, Dp):
            put('found_edge', (x, 0, z), ROT[side])
    put('found_corner', (W, 0, 2 * Dp), 0)
    put('found_corner', (W, 0, 0), 90)
    put('found_corner', (0, 0, 0), 180)
    put('found_corner', (0, 0, 2 * Dp), 270)
    # ---- этажи
    floors = h['floors']
    for f, fl in enumerate(floors):
        y = walls.FOUND_TOP + walls.H * f
        st = fl['walls']
        for side in SIDES:
            mods = fl[side]
            centers = side_modules(side, L, Dm)
            assert len(mods) == len(centers), f"{h['id']}: сторона {side} — {len(centers)} модулей"
            for k, ((x, z), tok) in enumerate(zip(centers, mods)):
                put(f'{st}_{TOKEN[tok]}', (x, y, z), ROT[side])
                if tok == 'door':
                    put('door', (x, y, z), ROT[side], (-0.5, walls.THRESH, walls.DOOR_Z))
                if tok == 'gate':
                    put('gate_leaf', (x, y, z), ROT[side], (-0.75, walls.THRESH, walls.DOOR_Z))
                    put('gate_leaf', (x, y, z), ROT[side] + 180, (0.75, walls.THRESH, walls.DOOR_Z))
                if tok in ('door', 'gate') and f == 0:
                    if side == porch_side:
                        put('found_steps', (x, 0, z + 2), ROT[side])
                    else:
                        put('found_steps', (x, 0, z), ROT[side])
                if tok == 'window':
                    if fl.get('shutters'):
                        put(f"shutters_{fl['shutters']}", (x, y, z), ROT[side])
                    if side in fl.get('flowers', []):
                        put('flower_box', (x, y, z), ROT[side])
        put(f'{st}_corner', (W, y, D), 0)
        put(f'{st}_corner', (W, y, 0), 90)
        put(f'{st}_corner', (0, y, 0), 180)
        put(f'{st}_corner', (0, y, D), 270)
        if f > 0:
            for (i, j) in [(i, j) for i in range(L) for j in range(Dm)]:
                put('floor_2x2', (2 * i + 1, y, 2 * j + 1))
    top = walls.FOUND_TOP + walls.H * len(floors)
    # ---- крыша
    rf = h['roof']
    m, kind = rf['material'], rf['type']
    span = D
    assert span in (4, 6), 'пролёт 4 или 6 м'
    pitch = PITCH[m]
    hip_mods = 1 if span == 4 else 2
    for i in range(L):
        x = 2 * i + 1
        if kind == 'gable':
            part = 'end' if i in (0, L - 1) else 'mid'
            put(f'roof_{m}_{part}_{span}m', (x, top, D / 2), 180 if i == 0 else 0)
        else:
            if i == 0:
                put(f'roof_{m}_hip_{span}m', (x, top, D / 2), 180)
            elif i == L - 1:
                put(f'roof_{m}_hip_{span}m', (x, top, D / 2), 0)
            elif hip_mods <= i <= L - 1 - hip_mods:
                put(f'roof_{m}_mid_{span}m', (x, top, D / 2), 0)
    if kind == 'gable':
        gst = h.get('gable', floors[-1]['walls'])
        put(f'{gst}_gable_{span}m_{pitch}', (W, top, D / 2), 90)
        put(f'{gst}_gable_{span}m_{pitch}', (0, top, D / 2), 270)
    # ---- веранда: навес на верхе первого этажа, балка и столбы на полу
    if porch:
        y1 = walls.FOUND_TOP + walls.H
        for (x, z) in side_modules('south', L, Dm):
            put(f"roof_{porch['material']}_lean", (x, y1, z), 0)
            put('beam', (x, walls.FOUND_TOP, z + 2 - 0.0), 0)
        for k in range(L + 1):
            x = 2 * k
            x = min(max(x, 0.14), W - 0.14)
            put('post', (x, walls.FOUND_TOP, D + 2), 0)
    # ---- остальное
    for e in h.get('extras', []):
        p = e['part']
        if p == 'chimney':
            put('chimney', (e['at'][0], top, e['at'][1]), e.get('rot', 0))
        else:
            side = e['side']
            f = e.get('floor', 0)
            (x, z) = side_modules(side, L, Dm)[e['module']]
            y = walls.FOUND_TOP + walls.H * f
            put(p, (x, y, z), ROT[side], tuple(e.get('offset', (0, 0, 0))))
    return out


HOUSES = [
    {
        'id': 'cottage', 'name': 'Домик селянина', 'size': [3, 2],
        'floors': [{'walls': 'timber', 'south': ['window', 'door', 'window'], 'north': ['wall', 'window', 'wall'],
                    'east': ['window', 'wall'], 'west': ['wall', 'window'], 'shutters': 'open_red',
                    'flowers': ['south']}],
        'roof': {'type': 'gable', 'material': 'thatch'},
        'extras': [{'part': 'chimney', 'at': [1.0, 1.4]}],
    },
    {
        'id': 'tavern', 'name': 'Таверна', 'size': [4, 3],
        'floors': [{'walls': 'stone', 'south': ['window', 'door', 'window', 'window'],
                    'north': ['wall', 'window', 'door', 'wall'], 'east': ['window', 'wall', 'window'],
                    'west': ['window', 'wall', 'window'], 'flowers': ['south']},
                   {'walls': 'timber', 'south': ['window', 'door', 'window', 'window'],
                    'north': ['window', 'wall', 'window', 'window'], 'east': ['window', 'window', 'window'],
                    'west': ['window', 'wall', 'window'], 'shutters': 'open_green'}],
        'roof': {'type': 'gable', 'material': 'tile'},
        'extras': [{'part': 'chimney', 'at': [7.0, 1.7]},
                   {'part': 'balcony', 'side': 'south', 'module': 1, 'floor': 1},
                   {'part': 'sign_tavern', 'side': 'south', 'module': 0, 'floor': 0, 'offset': [1.0, 0, 0]}],
    },
    {
        'id': 'smithy', 'name': 'Кузня с навесом', 'size': [2, 2],
        'floors': [{'walls': 'wood', 'south': ['gate', 'window'], 'north': ['wall', 'wall'],
                    'east': ['window', 'wall'], 'west': ['wall', 'wall'], 'shutters': 'closed_blue'}],
        'roof': {'type': 'gable', 'material': 'shingle'},
        'porch': {'side': 'south', 'material': 'shingle'},
        'extras': [{'part': 'chimney', 'at': [3.0, 2.8]},
                   {'part': 'sign_smith', 'side': 'east', 'module': 0, 'floor': 0, 'offset': [0.0, 0, 0]}],
    },
    {
        'id': 'manor', 'name': 'Каменный дом с вальмовой крышей', 'size': [4, 2],
        'floors': [{'walls': 'stone', 'south': ['window', 'window', 'door', 'window'],
                    'north': ['window', 'wall', 'wall', 'window'], 'east': ['window', 'window'],
                    'west': ['window', 'window'], 'shutters': 'open_green', 'flowers': ['south']},
                   {'walls': 'stone', 'south': ['window', 'window', 'window', 'window'],
                    'north': ['window', 'wall', 'wall', 'window'], 'east': ['window', 'wall'],
                    'west': ['wall', 'window'], 'shutters': 'open_green'}],
        'roof': {'type': 'hip', 'material': 'slate'},
        'extras': [{'part': 'chimney', 'at': [2.0, 1.4]}, {'part': 'chimney', 'at': [6.0, 2.6]}],
    },
    {
        'id': 'farmhouse', 'name': 'Фахверковый дом на каменном этаже', 'size': [3, 3],
        'floors': [{'walls': 'stone', 'south': ['window', 'door', 'window'], 'north': ['wall', 'window', 'wall'],
                    'east': ['window', 'wall', 'window'], 'west': ['wall', 'door', 'wall'],
                    'flowers': ['south']},
                   {'walls': 'timber', 'south': ['window', 'window', 'window'],
                    'north': ['window', 'wall', 'window'], 'east': ['window', 'window', 'wall'],
                    'west': ['wall', 'window', 'window'], 'shutters': 'open_red'}],
        'roof': {'type': 'gable', 'material': 'thatch'},
        'extras': [{'part': 'chimney', 'at': [1.2, 2.2]}],
    },
]
