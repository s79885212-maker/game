"""Ядро сетки для набора зданий (Blender bpy/bmesh).

Все размеры — метры, в координатах игры: x — вправо, y — вверх, z — на юг («лицо» детали).
В Blender (z вверх) точка игры (x, y, z) хранится как (x, -z, y); экспорт glTF возвращает её обратно.

Деталь (Piece) собирается из элементов:
- hexa — шестигранник по 8 углам (брусок, камень, доска, раскос) со скруглённой фаской и UV в клетку атласа;
- add_grid / add_mesh — свои сетки (черепица, солома, валики) с UV в клетку атласа.
"""
import math
import random

import bmesh
import bpy
from mathutils import Vector

import atlas

AXES = ('a', 'b', 'c')


def to_bl(p):
    return Vector((p[0], -p[2], p[1]))


class Piece:
    def __init__(self, name, seed=1):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.rng = random.Random(seed)
        self.meta = {}

    # ---------- элементы ----------
    def hexa(self, P, sw, bevel=0.02, seg=1, grain=None, sharp_cut=None):
        """P — 8 углов: P[i + 2*j + 4*k], i — вдоль a, j — вдоль b, k — вдоль c (0/1).
        sw — имя клетки атласа или словарь {'c+': 'mortar', '*': 'stone_a'} по сторонам.
        grain — ось ('a', 'b' или 'c'), вдоль которой идут волокна (ложится на u клетки).
        """
        bm = bmesh.new()
        vs = [bm.verts.new(to_bl(p)) for p in P]
        quads = [(0, 2, 6, 4), (1, 5, 7, 3), (0, 4, 5, 1), (2, 3, 7, 6), (0, 1, 3, 2), (4, 6, 7, 5)]
        for q in quads:
            try:
                bm.faces.new([vs[i] for i in q])
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=bevel, offset_type='OFFSET',
                            segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        o = Vector(to_bl(P[0]))
        A = to_bl(P[1]) - o
        B = to_bl(P[2]) - o
        C = to_bl(P[4]) - o
        L = {'a': A.length, 'b': B.length, 'c': C.length}
        Ax = {'a': A.normalized(), 'b': B.normalized(), 'c': C.normalized()}
        self._merge(bm, lambda f: self._hexa_uv(f, o, Ax, L, sw, grain))
        bm.free()

    def _hexa_uv(self, face, o, Ax, L, sw, grain):
        n = face.normal
        dots = {k: n.dot(Ax[k]) for k in AXES}
        main = max(AXES, key=lambda k: abs(dots[k]))
        side = main + ('+' if dots[main] > 0 else '-')
        if isinstance(sw, dict):
            name = sw.get(side, sw.get('*'))
        else:
            name = sw
        inplane = [k for k in AXES if k != main]
        if grain in inplane:
            uax = grain
        else:
            uax = max(inplane, key=lambda k: L[k])
        vax = [k for k in inplane if k != uax][0]
        r = atlas.rect(name)
        out = []
        for loop in face.loops:
            d = loop.vert.co - o
            u = d.dot(Ax[uax]) / max(L[uax], 1e-6)
            v = d.dot(Ax[vax]) / max(L[vax], 1e-6)
            u = min(max(u, 0), 1)
            v = min(max(v, 0), 1)
            out.append((r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * v))
        return out

    def box(self, x0, x1, y0, y1, z0, z1, sw, bevel=0.02, seg=1, grain=None, top=None):
        """Брусок по осям. top(x, z) -> высота верха в этой точке (для фронтонов и скосов)."""
        P = []
        for k in (0, 1):
            for j in (0, 1):
                for i in (0, 1):
                    x = (x0, x1)[i]
                    y = (y0, y1)[j]
                    z = (z0, z1)[k]
                    if j == 1 and top is not None:
                        y = max(min(y, top(x, z)), y0 + 0.01)
                    P.append((x, y, z))
        # порядок: i + 2*j + 4*k
        P = [P[k * 4 + j * 2 + i] for k in (0, 1) for j in (0, 1) for i in (0, 1)]
        self.hexa(P, sw, bevel, seg, grain)

    def add_mesh(self, verts, faces, face_uvs, smooth=True):
        """verts — точки игры, faces — индексы, face_uvs — для каждой грани список (u, v) атласа."""
        bm = bmesh.new()
        vs = [bm.verts.new(to_bl(p)) for p in verts]
        made = []
        for f, uvs in zip(faces, face_uvs):
            if len(set(f)) < 3:
                continue
            try:
                face = bm.faces.new([vs[i] for i in f])
            except ValueError:
                continue
            made.append((face, uvs))
        lut = {id(face): uvs for face, uvs in made}
        bm.verts.index_update()
        self._merge(bm, lambda face: lut.get(id(face)) or [(0.5, 0.5)] * len(face.loops), smooth=smooth)
        bm.free()

    def _merge(self, src, uvfun, smooth=False):
        dst = self.bm
        vmap = {}
        for v in src.verts:
            vmap[v] = dst.verts.new(v.co)
        for f in src.faces:
            uvs = uvfun(f)
            fv = [vmap[l.vert] for l in f.loops]
            if len(set(fv)) < len(fv):
                continue
            try:
                nf = dst.faces.new([vmap[l.vert] for l in f.loops])
            except ValueError:
                continue
            nf.smooth = True
            for loop, uv in zip(nf.loops, uvs):
                loop[self.uv].uv = uv

    # ---------- итог ----------
    def tris(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def to_object(self, mat, collection=None):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.dissolve_degenerate(self.bm, edges=self.bm.edges, dist=1e-5)
        self.bm.to_mesh(me)
        me.materials.append(mat)
        ob = bpy.data.objects.new(self.name, me)
        (collection or bpy.context.scene.collection).objects.link(ob)
        mod = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
        mod.mode = 'FACE_AREA'
        mod.weight = 80
        mod.keep_sharp = True
        return ob


def frame(o, e, d, n):
    """Точка плоскости ската: O + u·e + v·d + k·n."""
    def f(u, v, k=0.0):
        return (o[0] + u * e[0] + v * d[0] + k * n[0],
                o[1] + u * e[1] + v * d[1] + k * n[1],
                o[2] + u * e[2] + v * d[2] + k * n[2])
    return f


def uvr(name, u, v):
    r = atlas.rect(name)
    u = min(max(u, 0.0), 1.0)
    v = min(max(v, 0.0), 1.0)
    return (r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * v)


def material(atlas_path):
    mat = bpy.data.materials.new('TownKit')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(atlas_path)
    tex.interpolation = 'Linear'
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.88
    bsdf.inputs['Metallic'].default_value = 0.0
    return mat
