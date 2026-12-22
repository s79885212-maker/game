"""Кусок настоящего мира (рельеф, вода, объекты из placeProps) с ориентирами на местах — проверить стыки и склоны.

  node patch.ts 850 1010 60 1 кусок.json; python world.py кусок.json кадр.png 1600x900 ex,ey,ez,tx,ty,tz,линза [...]
Глаз и цель — в координатах области; y — над землёй под этой точкой."""
import json
import math
import os
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mason as M  # noqa: E402
import bpy  # noqa: E402
import geo  # noqa: E402
import landmarks  # noqa: E402
import civic  # noqa: E402
import fort  # noqa: E402
import latlas  # noqa: E402
import view  # noqa: E402

ALL = {**landmarks.KINDS, **civic.KINDS, **fort.KINDS}
KITH = ('cottage', 'tavern', 'smithy', 'manor', 'farmhouse')


def parts_mesh(kind, bank):
    """Вид-заглушка из фигур props.json."""
    out = []
    for p in kind['parts']:
        sx, sy, sz = p['size']
        key = p['shape']
        n = {'cylinder': 14, 'cone': 14, 'sphere': 10, 'rock': 7}.get(key, 4)
        V, F = [], []
        if key in ('box',):
            V = [(x, y, z) for y in (0, 1) for x, z in ((-.5, .5), (.5, .5), (.5, -.5), (-.5, -.5))]
            F = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
        elif key == 'roof':
            V = [(-.5, 0, .5), (.5, 0, .5), (.5, 0, -.5), (-.5, 0, -.5), (-.5, 1, 0), (.5, 1, 0)] if sx >= sz else [(-.5, 0, .5), (.5, 0, .5), (.5, 0, -.5), (-.5, 0, -.5), (0, 1, .5), (0, 1, -.5)]
            F = [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)] if sx >= sz else [(1, 2, 5, 4), (3, 0, 4, 5), (0, 1, 4), (2, 3, 5)]
        elif key == 'cone':
            V = [(.5 * math.sin(2 * math.pi * i / n), 0, .5 * math.cos(2 * math.pi * i / n)) for i in range(n)] + [(0, 1, 0)]
            F = [(i, (i + 1) % n, n) for i in range(n)]
        elif key == 'cylinder':
            V = [(.5 * math.sin(2 * math.pi * i / n), y, .5 * math.cos(2 * math.pi * i / n)) for y in (0, 1) for i in range(n)]
            F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n, 2 * n))]
        else:
            m = 6
            V = [(.5 * math.sin(math.pi * j / m) * math.sin(2 * math.pi * i / n), .5 - .5 * math.cos(math.pi * j / m), .5 * math.sin(math.pi * j / m) * math.cos(2 * math.pi * i / n)) for j in range(m + 1) for i in range(n)]
            F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(m) for i in range(n)]
        me = bpy.data.meshes.new(kind['id'])
        me.from_pydata([(v[0] * sx + p.get('x', 0), -(v[2] * sz + p.get('z', 0)), v[1] * sy + p.get('y', 0)) for v in V], [], F)
        c = p['color']
        if c not in bank:
            bank[c] = view.plain(c)
        me.materials.append(bank[c])
        out.append(me)
    return out


def main():
    d = json.load(open(sys.argv[1]))
    lod = int(os.environ.get('LOD', 0))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    at = os.environ.get('ATLAS', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'textures', 'landmark_atlas.png'))
    if not os.path.exists(at):
        latlas.build(at)
    mat = geo.material(at)
    kinds = {k['id']: k for k in json.load(open(os.path.join(view.ROOT, 'data', 'props.json')))['kinds']}
    n, st, X0, Z0 = d['n'], d['step'], d['x'] - d['r'], d['z'] - d['r']
    base = min(d['h'])

    def height(x, z):
        i, j = min(max(int((x - X0) / st), 0), n - 1), min(max(int((z - Z0) / st), 0), n - 1)
        return d['h'][j * n + i]
    # земля
    me = bpy.data.meshes.new('land')
    me.from_pydata([(X0 + i * st - d['x'], -(Z0 + j * st - d['z']), d['h'][j * n + i]) for j in range(n) for i in range(n)], [],
                   [(j * n + i, (j + 1) * n + i, (j + 1) * n + i + 1, j * n + i + 1) for j in range(n - 1) for i in range(n - 1)])
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for k, s in enumerate(d['s']):
        col.data[k].color = (*view.lin(view.hexc(d['surf'][s][1])), 1)
    m = view.plain('#ffffff')
    a = m.node_tree.nodes.new('ShaderNodeVertexColor')
    a.layer_name = 'Col'
    m.node_tree.links.new(a.outputs[0], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    bpy.context.scene.collection.objects.link(bpy.data.objects.new('land', me))
    w = [q for q in d['w'] if q is not None]
    if w:
        bpy.ops.mesh.primitive_plane_add(size=2 * d['r'], location=(0, 0, sum(w) / len(w)))
        bpy.context.active_object.data.materials.append(view.plain('#7fd0e6'))
    cache, bank = {}, {}
    for (kind, x, y, z, rot, sc) in d['props']:
        lx, lz = x - d['x'], z - d['z']
        if kind in KITH:
            view.kit_house(kind, mat, lx, lz, math.degrees(rot), y)
            continue
        if kind not in cache:
            if kind in ALL:
                pc = M.Mason(kind, zlib.crc32(kind.encode()) % 100000, lod)
                ALL[kind](pc)
                o = pc.to_object(mat)
                cache[kind] = [(o.data, True)]
                bpy.data.objects.remove(o)
            else:
                cache[kind] = [(q, False) for q in parts_mesh(kinds[kind], bank)]
        for (q, smooth) in cache[kind]:
            o = bpy.data.objects.new(kind, q)
            bpy.context.scene.collection.objects.link(o)
            o.location = (lx, -lz, y)
            o.rotation_euler = (0, 0, rot)
            o.scale = (sc,) * 3
    view.setup()
    view.sun(float(os.environ.get('AZ', 215)), float(os.environ.get('EL', 42)))
    for i, q in enumerate(filter(None, os.environ.get('PEOPLE', '').split(';'))):
        px, pz = [float(v) for v in q.split(',')]
        view.person(px - d['x'], pz - d['z'], height(px, pz), color=['#c9824a', '#7a6bb0', '#7a3b2a'][i % 3])
    a = sys.argv[2:]
    while a:
        out, size, c = a.pop(0), tuple(int(v) for v in a.pop(0).split('x')), [float(v) for v in a.pop(0).split(',')]
        e, t = c[:3], c[3:6]
        view.cam((t[0] - d['x'], t[1] + height(t[0], t[2]), t[2] - d['z']), eye=(e[0] - d['x'], e[1] + height(e[0], e[2]), e[2] - d['z']), lens=c[6])
        view.shot(out, size)
        print(out, 'земля от', base)


if __name__ == '__main__':
    main()
