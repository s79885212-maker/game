"""Дома Рунгарда: сборка → уровни подробности → файлы.

  python town_run.py OUT [вид_буква …]     (OUT — папка art/models/buildings, без списка — все дома)

Для каждого фасада: lod0 и lod1 (.glb + .obj/.mtl, атлас textures/town_atlas.png) и lod2 — оболочка с запечённой
текстурой. Дома считаются параллельно (JOBS процессов), затем текстуры дальних уровней складываются в общий
textures/town_houses_far.png. Невидимые снаружи грани (внутренность стен, стыки брусьев) удаляются: в дом войти нельзя.
"""
import json
import math
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
TMP = os.environ.get('TMP_OUT', '/tmp/town')
SLOT, COLS = 512, 8


def seed_of(s):
    import zlib
    return zlib.crc32(s.encode()) % 100000


def build(kind, i, lod):
    import town_geo
    import town_houses
    hid = f'{kind}_{chr(97 + i)}'
    h = town_geo.House(f'{hid}_lod{lod}', seed_of(hid), lod)
    town_houses.HOUSES[kind][i](h)
    return h


def to_arrays(h, mat):
    """Сетка дома → (точки, нормали, uv) по углам треугольников, в координатах игры."""
    import bpy
    import numpy as np
    ob = h.to_object(mat)
    dg = bpy.context.evaluated_depsgraph_get()
    me = ob.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    li, vi = np.empty(n * 3, np.int32), np.empty(n * 3, np.int32)
    me.loop_triangles.foreach_get('loops', li)
    me.loop_triangles.foreach_get('vertices', vi)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    nr = np.empty(len(me.loops) * 3, np.float32)
    me.corner_normals.foreach_get('vector', nr)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.uv.foreach_get('vector', uv)
    P, N, U = co.reshape(-1, 3)[vi], nr.reshape(-1, 3)[li], uv.reshape(-1, 2)[li]
    P, N = P[:, [0, 2, 1]] * (1, 1, -1), N[:, [0, 2, 1]] * (1, 1, -1)
    P, N, U = P.reshape(-1, 3, 3), N.reshape(-1, 3, 3), U.reshape(-1, 3, 2)
    area = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1)
    ok = area > 2e-7
    return P[ok], N[ok], U[ok]


def dirs(n):
    out = []
    for i in range(n):  # равномерно по сфере
        y = 1 - 2 * (i + 0.5) / n
        a = i * 2.399963
        r = math.sqrt(1 - y * y)
        out.append((r * math.cos(a), y, r * math.sin(a)))
    return out


def grid(area, cache={}):
    n = min(40, max(3, int(math.sqrt(2 * area / 0.015))))
    if n not in cache:
        cache[n] = [((a + 0.33) / n, (b + 0.33) / n, 1 - (a + b + 0.66) / n) for a in range(n) for b in range(n - a)]
        cache[n].sort(key=lambda w: (w[0] * 7919 + w[1] * 104729) % 0.37)
    return cache[n]


def visible(P, rays=40):
    """Какие треугольники видны снаружи: из точки грани хоть один луч уходит, не встретив дом. Вниз смотрим до −25°."""
    import numpy as np
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    V = P.reshape(-1, 3)
    bvh = BVHTree.FromPolygons([tuple(map(float, v)) for v in V], [(i, i + 1, i + 2) for i in range(0, len(V), 3)])
    fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    ar = np.linalg.norm(fn, axis=1)
    fn /= ar[:, None]
    ar = ar / 2
    D = np.array([d for d in dirs(rays * 2) if d[1] > -0.42])
    keep = np.zeros(len(P), bool)
    W = ((1 / 3, 1 / 3, 1 / 3), (0.8, 0.1, 0.1), (0.1, 0.8, 0.1), (0.1, 0.1, 0.8))
    for i in range(len(P)):
        n = fn[i]
        if P[i, :, 1].max() < -0.95:
            continue
        ds = D[D @ n > 0.06]
        ds = ds[np.argsort(-(ds @ n))]
        # большую грань (штукатурка за балками) проверяем чаще: точка на каждые ~1,5 дм²
        for w in (W if ar[i] < 0.03 else grid(ar[i])):
            o = w[0] * P[i, 0] + w[1] * P[i, 1] + w[2] * P[i, 2] + n * 0.0025
            o = Vector(map(float, o))
            for d in ds:
                if bvh.ray_cast(o, Vector(map(float, d)), 40.0)[0] is None:
                    keep[i] = True
                    break
            if keep[i]:
                break
    return keep


def index(P, N, U):
    import numpy as np
    A = np.concatenate([P.reshape(-1, 3), N.reshape(-1, 3), U.reshape(-1, 2)], axis=1).astype(np.float64)
    q = np.round(A * ([1e4] * 3 + [200] * 3 + [8192] * 2)).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)  # порядок вершин — как в сетке, файл лучше сжимается
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    return A[first[order]], rank[inv.reshape(-1)].reshape(-1, 3)


def write_glb(path, V, F, tex, mat, name):
    import struct
    import numpy as np
    P, N, U = V[:, :3].astype('<f4'), V[:, 3:6].astype('<f4'), V[:, 6:8].astype('<f4').copy()
    N /= np.maximum(np.linalg.norm(N, axis=1), 1e-6)[:, None]
    U[:, 1] = 1 - U[:, 1]
    I = F.reshape(-1).astype('<u4' if len(P) > 65535 else '<u2')
    bufs, views, off = [], [], 0
    for a, tgt in ((P, 34962), (N, 34962), (U, 34962), (I, 34963)):
        b = a.tobytes()
        b += b'\0' * (-len(b) % 4)
        views.append(dict(buffer=0, byteOffset=off, byteLength=a.nbytes, target=tgt))
        bufs.append(b)
        off += len(b)
    j = dict(asset=dict(version='2.0', generator='town_run.py'), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0, name=name)],
             meshes=[dict(name=name, primitives=[dict(attributes=dict(POSITION=0, NORMAL=1, TEXCOORD_0=2), indices=3, material=0)])],
             materials=[dict(name=mat, pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicFactor=0, roughnessFactor=0.88))],
             textures=[dict(sampler=0, source=0)], images=[dict(uri=tex, mimeType='image/png')],
             samplers=[dict(magFilter=9729, minFilter=9987)],
             accessors=[dict(bufferView=0, componentType=5126, count=len(P), type='VEC3', min=[float(x) for x in P.min(0)],
                             max=[float(x) for x in P.max(0)]),
                        dict(bufferView=1, componentType=5126, count=len(P), type='VEC3'),
                        dict(bufferView=2, componentType=5126, count=len(P), type='VEC2'),
                        dict(bufferView=3, componentType=5125 if I.dtype.itemsize == 4 else 5123, count=len(I), type='SCALAR')],
             bufferViews=views, buffers=[dict(byteLength=off)])
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    body = b''.join(bufs)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(body)) + struct.pack('<I4s', len(js), b'JSON') + js +
                struct.pack('<I4s', len(body), b'BIN\0') + body)


def write_obj(path, V, F, tex, mat, name):
    """OBJ + MTL для Unity. Точки, нормали и UV — отдельными списками без повторов: файл втрое меньше."""
    import numpy as np

    def uniq(A, nd):
        q = np.round(A, nd) + 0.0
        u, inv = np.unique(q, axis=0, return_inverse=True)
        return u, inv.reshape(-1) + 1
    p, pi = uniq(V[:, :3], 3)
    n, ni = uniq(V[:, 3:6], 2)
    t, ti = uniq(V[:, 6:8], 4)
    out = [f'# town_run.py\nmtllib {os.path.basename(path)[:-4]}.mtl\no {name}\n']
    out.append(''.join('v %g %g %g\n' % tuple(r) for r in p))
    out.append(''.join('vn %g %g %g\n' % tuple(r) for r in n))
    out.append(''.join('vt %g %g\n' % tuple(r) for r in t))
    out.append(f's 1\nusemtl {mat}\n')
    a, b, c = pi[F], ti[F], ni[F]
    out.append(''.join('f %d/%d/%d %d/%d/%d %d/%d/%d\n' % (x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]) for x, y, z in zip(a, b, c)))
    open(path, 'w').write(''.join(out))
    open(path[:-4] + '.mtl', 'w').write(f'newmtl {mat}\nNs 14.4\nKa 1 1 1\nKd 1 1 1\nKs 0 0 0\nd 1\nillum 2\nmap_Kd {tex}\n')


def one(out, hid, bake=True):
    """Один фасад: три уровня. Дальний — с текстурой в TMP, в общий атлас её сложит pack()."""
    import bpy
    import numpy as np
    import geo
    kind, i = hid[:-2], ord(hid[-1]) - 97
    d = os.path.join(out, 'town')
    os.makedirs(d, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = geo.material(os.path.join(out, 'textures', 'town_atlas.png'))
    rec = dict(id=hid, slot=0)
    for lod in (0, 1):
        t = time.time()
        h = build(kind, i, lod)
        P, N, U = to_arrays(h, mat)
        raw = len(P)
        k = visible(P)
        V, F = index(P[k], N[k], U[k])
        p = os.path.join(d, f'{hid}_lod{lod}')
        write_glb(p + '.glb', V, F, '../textures/town_atlas.png', 'TownKit', h.name)
        write_obj(p + '.obj', V, F, '../textures/town_atlas.png', 'TownKit', h.name)
        rec[f'lod{lod}'] = len(F)
        rec[f'raw{lod}'] = raw
        if lod == 0:
            rec['bounds'] = [[round(float(x), 3) for x in f(P[k].reshape(-1, 3), 0)] for f in (np.min, np.max)]
        rec[f's{lod}'] = round(time.time() - t, 1)
    if bake:
        import town_bake
        town_bake.bake(build(kind, i, 2), f'{hid}_lod0', os.path.join(TMP, hid), rec)
    json.dump(rec, open(os.path.join(TMP, hid + '.json'), 'w'))
    print('OK', rec, flush=True)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    out = os.path.abspath(args[0])
    if '--one' in sys.argv:
        one(out, args[1], '--nobake' not in sys.argv)
        return
    import bpy  # noqa: F401
    import atlas
    import town_houses
    ids = [f'{k}_{chr(97 + i)}' for k, v in town_houses.HOUSES.items() for i in range(len(v))]
    todo = [i for i in ids if len(args) < 2 or any(i.startswith(a) for a in args[1:])]
    if '--atlas' in sys.argv or not os.path.exists(os.path.join(out, 'textures', 'town_atlas.png')):
        atlas.build(os.path.join(out, 'textures', 'town_atlas.png'))
    jobs, run = int(os.environ.get('JOBS', os.cpu_count() or 2)), []
    os.makedirs(TMP, exist_ok=True)
    bad = 0
    while todo or run:
        while todo and len(run) < jobs:
            hid = todo.pop(0)
            log = open(os.path.join(TMP, hid + '.log'), 'w')
            cmd = [sys.executable, os.path.abspath(__file__), out, hid, '--one'] + [a for a in sys.argv if a == '--nobake']
            run.append((hid, subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)))
        for r in run[:]:
            if r[1].poll() is not None:
                run.remove(r)
                txt = open(os.path.join(TMP, r[0] + '.log')).read()
                ok = r[1].returncode == 0 and 'OK {' in txt
                bad += not ok
                print(txt[txt.rfind('OK {'):].strip() if ok else f'ОШИБКА {r[0]}:\n{txt[-1500:]}', flush=True)
        time.sleep(0.1)
    if '--nobake' not in sys.argv and not bad:
        import town_bake
        town_bake.pack(out, ids, TMP, SLOT, COLS)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
