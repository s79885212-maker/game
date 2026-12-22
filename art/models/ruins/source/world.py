"""Кусок настоящего мира с моделями на местах: node patch.ts 916 310 40 1 кусок.json; python world.py кусок.json кадр.png 1600x900 ex,ey,ez,tx,ty,tz,линза […]
Глаз и цель — в координатах области, y — над землёй под точкой. Чужие объекты — фигурами parts. SWAP="ore_door=ore_door_open;seal=" — подменить или убрать вид."""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
import run  # noqa: E402
import view  # noqa: E402

E = os.environ.get


def figure(p):
    """Фигура-заглушка props.json → (вершины Blender, грани)."""
    sx, sy, sz = p['size']
    k, n, V, F = p['shape'], 12, [], []
    if k in ('box', 'roof'):
        V = [(x, y, z) for y in (0, 1) for x, z in ((-.5, .5), (.5, .5), (.5, -.5), (-.5, -.5))]
        F = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
        if k == 'roof':
            V = V[:4] + [((v[0] if sx >= sz else 0) * .9, 1, (0 if sx >= sz else v[2]) * .9) for v in V[4:]]
    else:
        prof = {'cylinder': [(.5, 0), (.5, 1), (0, 1)], 'cone': [(.5, 0), (0, 1)]}.get(k, [(.5 * math.sin(math.pi * j / 6), .5 - .5 * math.cos(math.pi * j / 6)) for j in range(7)])
        V = [(r * math.sin(2 * math.pi * i / n), y, r * math.cos(2 * math.pi * i / n)) for r, y in prof for i in range(n)]
        F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(prof) - 1) for i in range(n)]
    return [(v[0] * sx + p.get('x', 0), -(v[2] * sz + p.get('z', 0)), v[1] * sy + p.get('y', 0)) for v in V], F


def main():
    d = json.load(open(sys.argv[1]))
    lod = int(E('LOD', 0))
    view.reset()
    mats = view.ruins(E('TEX', os.path.join(HERE, '..', 'textures')))
    kinds = {k['id']: k for k in json.load(open(os.path.join(view.ROOT, 'data', 'props.json')))['kinds']}
    swap = dict(q.split('=') for q in filter(None, E('SWAP', '').split(';')))
    n, st, X0, Z0 = d['n'], d['step'], d['x'] - d['r'], d['z'] - d['r']

    def height(x, z):
        u, v = min(max((x - X0) / st, 0), n - 1.001), min(max((z - Z0) / st, 0), n - 1.001)
        i, j = int(u), int(v)
        a, b, h = u - i, v - j, d['h']
        return (h[j * n + i] * (1 - a) + h[j * n + i + 1] * a) * (1 - b) + (h[(j + 1) * n + i] * (1 - a) + h[(j + 1) * n + i + 1] * a) * b
    co = [(X0 + i * st - d['x'], -(Z0 + j * st - d['z'])) for j in range(n) for i in range(n)]
    quads = [(j * n + i, (j + 1) * n + i, (j + 1) * n + i + 1, j * n + i + 1) for j in range(n - 1) for i in range(n - 1)]
    me = bpy.data.meshes.new('land')
    me.from_pydata([(*c, h) for c, h in zip(co, d['h'])], [], quads)
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for k, s in enumerate(d['s']):
        col.data[k].color = (*view.lin(view.hexc(s if s != '#3d7fc0' else '#b7a77c')), 1)
    me.materials.append(view.material('land', vcol='Col'))
    me.polygons.foreach_set('use_smooth', [True] * len(quads))
    view.put(me)
    w = d['w']
    wet = [q for q in quads if any(w[i] is not None for i in q)]
    if wet:
        lev = lambda q: next(w[i] for i in q if w[i] is not None)
        V, F = [], []
        for q in wet:
            F.append(tuple(range(len(V), len(V) + 4)))
            V += [(*co[i], lev(q)) for i in q]
        me = bpy.data.meshes.new('water')
        me.from_pydata(V, [], F)
        me.materials.append(view.plain('#7fd0e6'))
        view.put(me)
    cache = {}
    for kind, x, y, z, rot, sc, var in d['props']:
        kind = swap.get(kind, kind)
        if not kind:
            continue
        key = (kind, var if kind in run.KINDS else 0)
        if key not in cache:
            if kind in run.KINDS:
                cache[key] = [view.mesh(run.make(kind, var % len(run.KINDS[kind]), lod), mats)]
            else:
                cache[key] = []
                for p in kinds[kind]['parts']:
                    V, F = figure(p)
                    q = bpy.data.meshes.new(kind)
                    q.from_pydata(V, [], F)
                    q.materials.append(view.plain(p['color']))
                    cache[key].append(q)
        for q in cache[key]:
            view.put(q, x - d['x'], y, z - d['z'], math.degrees(rot), sc)
    view.setup(float(E('AZ', 215)), float(E('EL', 42)))
    for i, q in enumerate(filter(None, E('PEOPLE', '').split(';'))):
        px, pz = [float(v) for v in q.split(',')]
        view.person(px - d['x'], pz - d['z'], height(px, pz), color=['#c9824a', '#7a6bb0', '#7a3b2a'][i % 3])
    a = sys.argv[2:]
    while a:
        out, size, c = a.pop(0), tuple(int(v) for v in a.pop(0).split('x')), [float(v) for v in a.pop(0).split(',')]
        e, t = c[:3], c[3:6]
        view.cam((t[0] - d['x'], t[1] + height(t[0], t[2]), t[2] - d['z']), eye=(e[0] - d['x'], e[1] + height(e[0], e[2]), e[2] - d['z']), lens=c[6])
        view.shot(out, size, ss=int(E('SS', 2)))


if __name__ == '__main__':
    main()
