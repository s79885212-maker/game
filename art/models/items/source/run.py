"""Сборка всех мелких предметов и оружия: атлас, три уровня подробности, items.json.

    pip install numpy pillow
    python run.py                 всё в art/models/items и art/models/weapons
    python run.py chest_a sword   только эти (атлас не трогаем)
"""
import json
import os
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import arms  # noqa: E402
import export  # noqa: E402
import kinds  # noqa: E402
import swatch  # noqa: E402
from shape import Item  # noqa: E402

ROOT = os.environ.get('ITEMS_OUT') or os.path.normpath(os.path.join(HERE, '..', '..'))
HOT = (.9, .9, .9)  # свечение: текстура сама себе свет


def make(name, fn, lod):
    it = Item(name, zlib.crc32(name.encode()) % 99991, lod)
    fn(it)
    return it


def save(it, folder, file, tex, glow):
    d = os.path.join(ROOT, folder)
    os.makedirs(d, exist_ok=True)
    export.glb(it, os.path.join(d, file + '.glb'), tex, glow)
    export.obj(it, os.path.join(d, file + '.obj'), tex, glow)


def main():
    only = sys.argv[1:]
    tex = os.path.join(ROOT, 'items', 'textures')
    os.makedirs(tex, exist_ok=True)
    if not only or not os.path.exists(os.path.join(tex, 'items_atlas.png')):
        swatch.build(os.path.join(tex, 'items_atlas.png'))
    path = os.path.join(ROOT, 'items', 'items.json')
    info = json.load(open(path)) if os.path.exists(path) else {}

    def note(key, its):
        lo, hi = its[0].bounds()
        info[key] = {'tris': [i.tris() for i in its], 'min': [round(float(q), 3) for q in lo], 'max': [round(float(q), 3) for q in hi]}
        print(key, info[key])
    for kind, (fn, names) in kinds.KINDS.items():
        for v in range(len(names)):
            key = f'{kind}_{chr(97 + v)}'
            if only and key not in only and kind not in only:
                continue
            its = [make(key, lambda it: fn(it, v), lod) for lod in range(3)]
            for lod, it in enumerate(its):
                save(it, 'items', f'{key}_lod{lod}', 'textures/items_atlas.png', HOT)
            note(key, its)
    for key, (fn, L) in arms.ARMS.items():
        if only and key not in only:
            continue
        it = make(key, lambda q: fn(q, L), 0)
        save(it, 'weapons', key, '../items/textures/items_atlas.png', HOT if key in arms.GLOW else (0, 0, 0))
        note(key, [it])
    with open(path, 'w') as f:
        json.dump(dict(sorted(info.items())), f, ensure_ascii=False, indent=1)
        f.write('\n')


if __name__ == '__main__':
    main()
