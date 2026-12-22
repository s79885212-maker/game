"""Сборка руин: python run.py ПАПКА — все виды и варианты, три уровня подробности, атлас, ruins.json. ONLY=shrine,gate — только эти."""
import json
import os
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import magic  # noqa: E402
import ratlas  # noqa: E402
import sculpt  # noqa: E402

KINDS = {**magic.KINDS}
for extra in ('ore', 'fall', 'mill'):
    try:
        KINDS.update(__import__(extra).KINDS)
    except ImportError as e:
        if e.name != extra:
            raise
SETS = {'column', 'crystal'}  # набор вариантов: вид_a_lod0…; остальные — одна модель: вид_lod0


def make(kind, variant=0, lod=0, web=False):
    pc = sculpt.Sculpt(kind, zlib.crc32(f'{kind}{variant}'.encode()) % 100000, lod)
    pc.web = web
    KINDS[kind][variant](pc)
    return pc


def files(kind):
    n = len(KINDS[kind])
    return [(v, f'{kind}_{chr(97 + v)}' if kind in SETS else kind) for v in range(n)]


def main():
    out = os.path.abspath(sys.argv[1])
    only = [k for k in os.environ.get('ONLY', '').split(',') if k] or list(KINDS)
    md, td = os.path.join(out, 'models'), os.path.join(out, 'textures')
    os.makedirs(md, exist_ok=True)
    os.makedirs(td, exist_ok=True)
    ratlas.build(os.path.join(td, sculpt.ATLAS))
    ratlas.build_flow(os.path.join(td, sculpt.FLOW))
    path = os.path.join(out, 'ruins.json')
    info = {r['file']: r for r in json.load(open(path))} if os.path.exists(path) else {}
    for kind in only:
        for v, name in files(kind):
            pcs = [make(kind, v, lod) for lod in range(3)]
            for lod, pc in enumerate(pcs):
                pc.name = f'{name}_lod{lod}'
                own = pc if kind != 'waterfall' else make(kind, v, lod, web=True)
                own.name = pc.name
                sculpt.write_glb(own, os.path.join(md, pc.name + '.glb'))
                sculpt.write_obj(pc, os.path.join(md, pc.name + '.obj'))
            info[name] = dict(file=name, kind=kind, tris=[p.tris() for p in pcs], bounds=[[round(q, 3) for q in b] for b in pcs[0].bounds()])
            print(name, info[name]['tris'], info[name]['bounds'])
    order = [n for k in KINDS for _, n in files(k)]
    json.dump([info[n] for n in order if n in info], open(path, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
