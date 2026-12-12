"""Подсчёт вызовов отрисовки и треугольников для города из 30 домов: было / стало.
python3 bench.py KIT_DIR  (KIT_DIR — папка rpg-buildings)"""
import json, math, random, struct, sys, os

KIT = sys.argv[1]


def glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    return json.loads(b[20:20 + n]), len(b)


def draws_tris(path):
    """Как three.js: один вызов на каждый примитив каждого узла с сеткой."""
    j, size = glb(path)
    calls = tris = 0
    for node in j.get('nodes', []):
        if 'mesh' in node:
            for p in j['meshes'][node['mesh']]['primitives']:
                calls += 1
                tris += j['accessors'][p['indices']]['count'] // 3
    return calls, tris, size


IDS = ['cottage', 'tavern', 'smithy', 'manor', 'farmhouse']
H = {}
for i in IDS:
    H[i] = dict(parts=draws_tris(f'{KIT}/houses/{i}.glb'))
    for k in ['lod0', 'lod1', 'lod2']:
        H[i][k] = draws_tris(f'{KIT}/houses/lod/{i}_{k}.glb')

# город: 30 домов по обе стороны двух улиц, детерминированно
rnd = random.Random(7)
town = []
for s in range(2):
    for side in (-1, 1):
        for k in range(8):
            if len(town) >= 30:
                break
            x = -60 + k * 16 + rnd.uniform(-2, 2)
            z = s * 60 + side * 12
            town.append((rnd.choice(IDS), x, z))
town = town[:30]

LOD1_AT, LOD2_AT = 25.0, 60.0
cams = {'на улице, в середине города': (0, 6), 'на краю города': (-75, 30), 'с холма, весь город вдали': (0, 150)}


def scene(cam):
    r = {}
    near = mid = far = 0
    r['было: дом из отдельных деталей'] = [0, 0]
    r['дом одной сеткой (LOD0)'] = [0, 0]
    r['одна сетка + LOD1/LOD2'] = [0, 0]
    used = set()
    for (hid, x, z) in town:
        d = math.hypot(x - cam[0], z - cam[1])
        c, t, _ = H[hid]['parts']
        r['было: дом из отдельных деталей'][0] += c
        r['было: дом из отдельных деталей'][1] += t
        c, t, _ = H[hid]['lod0']
        r['дом одной сеткой (LOD0)'][0] += c
        r['дом одной сеткой (LOD0)'][1] += t
        k = 'lod0' if d < LOD1_AT else 'lod1' if d < LOD2_AT else 'lod2'
        near += k == 'lod0'; mid += k == 'lod1'; far += k == 'lod2'
        c, t, _ = H[hid][k]
        r['одна сетка + LOD1/LOD2'][0] += c
        r['одна сетка + LOD1/LOD2'][1] += t
        used.add((hid, k))
    r['+ инстансинг одинаковых домов'] = [len(used), r['одна сетка + LOD1/LOD2'][1]]
    return r, (near, mid, far)


out = dict(houses={i: {k: dict(draws=v[0], tris=v[1], kb=round(v[2] / 1024)) for k, v in H[i].items()} for i in IDS},
           thresholds=dict(lod1_from_m=LOD1_AT, lod2_from_m=LOD2_AT), town=[dict(house=h, x=round(x, 1), z=z) for h, x, z in town],
           views={})
for name, cam in cams.items():
    r, bands = scene(cam)
    out['views'][name] = dict(camera=cam, near_mid_far=bands, results={k: dict(draws=v[0], tris=v[1]) for k, v in r.items()})
json.dump(out, open(os.path.join(KIT, 'houses', 'lod', 'benchmark.json'), 'w'), ensure_ascii=False, indent=1)
for i in IDS:
    print(i, {k: v for k, v in out['houses'][i].items()})
for name, v in out['views'].items():
    print('\n' + name, 'близко/средне/далеко =', v['near_mid_far'])
    for k, x in v['results'].items():
        print(f"  {k:36s} {x['draws']:5d} вызовов {x['tris']:9,d} треуг.")
