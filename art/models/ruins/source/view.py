"""Кадры в духе игры на Blender (bpy): цвет атласа × ступенька света и цветная тень из data/look.json, контур, сияние светящегося.

Быстрые проходы Cycles (цвет, свет, нормаль с глубиной) складываются в numpy. Это не Unity: контур и небо — самого просмотрщика.
"""
import json
import math
import os
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..'))
LOOK = json.load(open(os.path.join(ROOT, 'data', 'look.json')))
GLOW = 2.0


def hexc(c):
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def lin(c):
    return tuple(float((v / 12.92) if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _plain.clear()


# ------------------------------------------------------------------ материалы: у каждого три выхода — цвет, свет, нормаль с глубиной
def material(name, image=None, color=None, glow=False, alpha=False, vcol=None, shift=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    out = N('ShaderNodeOutputMaterial')
    col, al = None, None
    if image:
        t = N('ShaderNodeTexImage')
        t.image = bpy.data.images.load(image, check_existing=True)
        col, al = t.outputs['Color'], t.outputs['Alpha']
        if shift:
            uv, mp = N('ShaderNodeTexCoord'), N('ShaderNodeMapping')
            mp.inputs['Location'].default_value = (0, shift, 0)
            nt.links.new(uv.outputs['UV'], mp.inputs[0])
            nt.links.new(mp.outputs[0], t.inputs[0])
    elif vcol:
        t = N('ShaderNodeVertexColor')
        t.layer_name = vcol
        col = t.outputs['Color']

    def through(shader):
        if not alpha:
            return shader
        mx, tr = N('ShaderNodeMixShader'), N('ShaderNodeBsdfTransparent')
        nt.links.new(al, mx.inputs[0])
        nt.links.new(tr.outputs[0], mx.inputs[1])
        nt.links.new(shader, mx.inputs[2])
        return mx.outputs[0]
    e = N('ShaderNodeEmission')
    if col:
        nt.links.new(col, e.inputs[0])
    else:
        e.inputs[0].default_value = (*lin(color), 1)
    socks = {'color': through(e.outputs[0])}
    if glow:
        g = N('ShaderNodeEmission')
        lp, mu = N('ShaderNodeLightPath'), N('ShaderNodeMath')
        mu.operation, mu.inputs[1].default_value = 'MULTIPLY', GLOW
        nt.links.new(lp.outputs['Is Camera Ray'], mu.inputs[0])
        nt.links.new(mu.outputs[0], g.inputs[1])  # светится само, соседей не подсвечивает — как в игре, и без зерна
    else:
        g = N('ShaderNodeBsdfDiffuse')
        g.inputs[0].default_value = (1, 1, 1, 1)
    socks['light'] = through(g.outputs[0])
    geo, cam, sep, tr, com, em = [N('ShaderNode' + q) for q in ('NewGeometry', 'CameraData', 'SeparateXYZ', 'VectorTransform', 'CombineXYZ', 'Emission')]
    tr.vector_type, tr.convert_from, tr.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
    nt.links.new(geo.outputs['Normal'], tr.inputs[0])
    nt.links.new(tr.outputs[0], sep.inputs[0])
    for i, ax in enumerate('XY'):
        nt.links.new(sep.outputs[ax], com.inputs[i])
    nt.links.new(cam.outputs['View Distance'], com.inputs[2])
    nt.links.new(com.outputs[0], em.inputs[0])
    socks['nz'] = em.outputs[0] if 'flow' in m.name.lower() else through(em.outputs[0])
    m.cycles.emission_sampling = 'NONE'
    _socks[m.name] = (nt, out, socks)
    return m


_socks, _plain = {}, {}


def plain(color):
    if color not in _plain:
        _plain[color] = material('plain' + color, color=hexc(color))
    return _plain[color]


def ruins(tex, shift=0.0):
    a = os.path.join(tex, 'ruins_atlas.png')
    return {'stone': material('Ruins', a), 'glow': material('RuinsGlow', a, glow=True),
            'flow': material('RuinsFlow', os.path.join(tex, 'waterfall.png'), alpha=True, shift=shift)}


def mesh(pc, mats):
    """Sculpt → сетка Blender с теми же нормалями, что уйдут в файлы."""
    pos, nor, uv, tri = pc.arrays()
    me = bpy.data.meshes.new(pc.name)
    keys = list(tri)
    T = [t for k in keys for t in tri[k]]
    me.from_pydata([(p[0], -p[2], p[1]) for p in pos], [], T)
    lay = me.uv_layers.new(name='UVMap')
    lay.data.foreach_set('uv', np.array([uv[i] for t in T for i in t], np.float32).ravel())
    for k in keys:
        me.materials.append(mats[k])
    me.polygons.foreach_set('material_index', [i for i, k in enumerate(keys) for _ in tri[k]])
    me.polygons.foreach_set('use_smooth', [True] * len(T))
    me.normals_split_custom_set_from_vertices([(n[0], -n[2], n[1]) for n in nor])
    return me


def put(me, x=0.0, y=0.0, z=0.0, yaw=0.0, scale=1.0):
    o = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location, o.rotation_euler, o.scale = (x, -z, y), (0, 0, math.radians(yaw)), (scale,) * 3
    return o


# ------------------------------------------------------------------ сцена
def setup(az=215, el=42):
    """az — откуда светит солнце: 180 — с юга (в лицо), 90 — с востока, 270 — с запада."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.transparent_max_bounces = 6
    sc.render.use_persistent_data = True
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Raw'
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.image_settings.color_depth = '32'
    w = bpy.data.worlds.new('vw')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    s = bpy.data.lights.new('vsun', 'SUN')
    s.energy, s.angle = math.pi, math.radians(.12)
    so = bpy.data.objects.new('vsun', s)
    sc.collection.objects.link(so)
    a, e = math.radians(az), math.radians(el)
    so.rotation_euler = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))).to_track_quat('Z', 'Y').to_euler()


def cam(target, yaw=-30, pitch=12, dist=10, lens=45, eye=None):
    c = bpy.data.objects.get('vcam')
    if not c:
        c = bpy.data.objects.new('vcam', bpy.data.cameras.new('vcam'))
        bpy.context.scene.collection.objects.link(c)
    c.data.lens, c.data.clip_end = lens, 3000
    t = Vector((target[0], -target[2], target[1]))
    if eye:
        p = Vector((eye[0], -eye[2], eye[1]))
    else:
        y, q = math.radians(yaw), math.radians(pitch)
        p = t + Vector((math.sin(y) * math.cos(q), -math.cos(y) * math.cos(q), math.sin(q))) * dist
    c.location = p
    c.rotation_euler = (p - t).to_track_quat('Z', 'Y').to_euler()
    bpy.context.scene.camera = c


def _pass(name, size, spp):
    for m in bpy.data.materials:
        if m.name in _socks:
            nt, out, socks = _socks[m.name]
            nt.links.new(socks[name], out.inputs[0])
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.cycles.samples = spp
    sc.render.filepath = os.path.join(tempfile.gettempdir(), f'v{os.getpid()}_{name}.exr')
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(sc.render.filepath)
    im.colorspace_settings.name = 'Non-Color'
    a = np.empty(size[0] * size[1] * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    os.remove(sc.render.filepath)
    return a.reshape(size[1], size[0], 4)[::-1]


def shot(path, size=(1000, 1000), spp=4, ss=2, outline=1.0):
    big = (size[0] * ss, size[1] * ss)
    light, nz, color = _pass('light', big, spp), _pass('nz', big, 2), _pass('color', big, spp)
    T, S = LOOK['toon'], LOOK['sky']
    c, a = color[..., :3], np.clip(color[..., 3:4], 0, 1)
    c = np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 1e-6, None) ** (1 / 2.4) - .055)
    lum = light[..., 0] / np.maximum(light[..., 3], 1e-3)
    g = np.clip((lum - 1.25) / .5, 0, 1)[..., None]  # светящееся
    k = np.clip((lum - T['threshold']) / T['softness'], 0, 1)
    k = (k * k * (3 - 2 * k))[..., None]
    full, shade = hexc(T['lightColor']) * 1.04, hexc(T['shadowColor']) * .8
    form = (.9 + .12 * np.clip(lum, 0, 1))[..., None]
    img = c * (shade * (1 - k) + full * k * form) * (1 - g) + c * 1.04 * g
    z = np.where(nz[..., 3] > .5, nz[..., 2], 1e4)
    dz = np.zeros_like(z)
    for ax in (0, 1):
        for s in (1, -1):
            r, r2 = np.roll(z, s, ax), np.roll(z, -s, ax)
            dz = np.maximum(dz, (r - z) - np.maximum(0, np.minimum(z - r2, 1e3)) * 1.5)
    e = np.clip((dz / np.maximum(z, 1) - .006) / .012, 0, 1) * outline
    e = np.clip(e, 0, .85)[..., None] * (1 - .65 * g)
    img = img * (1 - e) + np.array([.17, .13, .2], np.float32) * e
    h = np.linspace(0, 1, img.shape[0])[:, None, None]
    bg = hexc(S['zenith']) * .75 * (1 - h) + hexc(S['horizon']) * (.25 + .75 * h)
    img = img + np.clip(bg * np.ones((*img.shape[:2], 1)), 0, 1) * (1 - a)
    if g.max() > .5:  # мягкое сияние вокруг
        q = Image.fromarray((np.clip(c * g * a, 0, 1) * 255).astype(np.uint8))
        for r, w in ((size[1] * ss * .008, .30), (size[1] * ss * .035, .42)):
            img = 1 - (1 - np.clip(img, 0, 1)) * (1 - w * np.asarray(q.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255)
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    im = im.resize(size, Image.LANCZOS) if ss > 1 else im
    im.save(path)
    return path


def ground(color='#7fb058', size=300):
    me = bpy.data.meshes.new('ground')
    s = size / 2
    me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    me.materials.append(plain(color))
    return put(me)


def person(x, z, y=0.0, h=1.75, color='#c9824a'):
    """Фигура человека 1,75 м для масштаба."""
    for kind, r, y0, y1, c in (('cone', .28, 0, .8 * h, color), ('ball', .14, h - .29, h - .01, '#ddd2b8')):
        n, m = 14, 8
        if kind == 'cone':
            V = [(q * math.sin(2 * math.pi * i / n), q * math.cos(2 * math.pi * i / n), t) for q, t in ((r, y0), (r * .55, y1 * .72), (r * .62, y1 * .82), (.09, y1)) for i in range(n)]
            m = 3
        else:
            V = [(r * math.sin(math.pi * j / m) * math.sin(2 * math.pi * i / n), r * math.sin(math.pi * j / m) * math.cos(2 * math.pi * i / n), (y0 + y1) / 2 - r * math.cos(math.pi * j / m)) for j in range(m + 1) for i in range(n)]
        F = [(j * n + (i + 1) % n, j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n) for j in range(m) for i in range(n)]
        me = bpy.data.meshes.new('person')
        me.from_pydata(V, [], F)
        me.polygons.foreach_set('use_smooth', [True] * len(F))
        me.materials.append(plain(c))
        put(me, x, y, z)
