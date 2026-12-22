"""Кадры в духе игры: плоский цвет атласа × ступенька света и цветная тень из data/look.json + контур.

Три быстрых прохода Cycles (цвет, свет на белой модели, нормаль с глубиной) складываются в numpy — так видно, как
постройка будет читаться под cel-шейдером, без Unity."""
import json
import math
import os
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageFilter

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', '..'))
LOOK = json.load(open(os.path.join(ROOT, 'data', 'look.json')))


def hexc(c):
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def lin(c):
    return tuple(((v / 12.92) if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c)


_mats = {}


def override(kind):
    if kind in _mats:
        return _mats[kind]
    m = bpy.data.materials.new('ov_' + kind)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if kind == 'clay':
        s = nt.nodes.new('ShaderNodeBsdfDiffuse')
        s.inputs['Color'].default_value = (1, 1, 1, 1)
        nt.links.new(s.outputs[0], out.inputs[0])
    else:
        g = nt.nodes.new('ShaderNodeNewGeometry')
        cam = nt.nodes.new('ShaderNodeCameraData')
        sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        tr = nt.nodes.new('ShaderNodeVectorTransform')
        tr.vector_type, tr.convert_from, tr.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
        com = nt.nodes.new('ShaderNodeCombineXYZ')
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(g.outputs['Normal'], tr.inputs[0])
        nt.links.new(tr.outputs[0], sep.inputs[0])
        for i, ax in enumerate(('X', 'Y')):
            a = nt.nodes.new('ShaderNodeMath')
            a.operation = 'MULTIPLY_ADD'
            a.inputs[1].default_value = a.inputs[2].default_value = .5
            nt.links.new(sep.outputs[ax], a.inputs[0])
            nt.links.new(a.outputs[0], com.inputs[i])
        nt.links.new(cam.outputs['View Distance'], com.inputs[2])
        nt.links.new(com.outputs[0], em.inputs[0])
        nt.links.new(em.outputs[0], out.inputs[0])
    _mats[kind] = m
    return m


def flat_materials():
    """Материалы сцены → чистый цвет (emission) для прохода цвета."""
    saved = []
    for m in bpy.data.materials:
        if m.name.startswith('ov_') or not m.use_nodes:
            continue
        nt = m.node_tree
        out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not out or not b:
            continue
        em = nt.nodes.get('flat') or nt.nodes.new('ShaderNodeEmission')
        em.name = 'flat'
        inp = b.inputs['Base Color']
        if inp.links:
            nt.links.new(inp.links[0].from_socket, em.inputs[0])
        else:
            em.inputs[0].default_value = inp.default_value
        nt.links.new(em.outputs[0], out.inputs[0])
        saved.append((nt, b, out))
    return saved


def setup():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.diffuse_bounces = 0
    sc.cycles.transparent_max_bounces = 2
    sc.render.use_persistent_data = True
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Raw'
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.image_settings.color_depth = '32'
    w = bpy.data.worlds.get('vw') or bpy.data.worlds.new('vw')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    if not bpy.data.objects.get('vsun'):
        s = bpy.data.lights.new('vsun', 'SUN')
        s.energy = PI = math.pi
        s.angle = math.radians(.6)
        so = bpy.data.objects.new('vsun', s)
        sc.collection.objects.link(so)
    return sc


def sun(az=145, el=42):
    """az — откуда светит: 180 — с юга (в лицо фасаду), 90 — с востока."""
    a, e = math.radians(az), math.radians(el)
    d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))
    bpy.data.objects['vsun'].rotation_euler = d.to_track_quat('Z', 'Y').to_euler()


def cam(target, yaw=-30, pitch=14, dist=60, lens=45, eye=None):
    """target, eye — координаты игры. yaw: 0 — с юга, минус — с запада."""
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


def passes(size, spp):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = size
    vl = sc.view_layers[0]
    out = {}
    tmp = tempfile.mkdtemp()

    def shoot(name, samples):
        sc.cycles.samples = samples
        sc.render.filepath = os.path.join(tmp, name + '.exr')
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath)
        im.colorspace_settings.name = 'Non-Color'
        a = np.empty(size[0] * size[1] * 4, np.float32)
        im.pixels.foreach_get(a)
        bpy.data.images.remove(im)
        return a.reshape(size[1], size[0], 4)[::-1]
    vl.material_override = override('clay')
    out['light'] = shoot('l', spp)
    vl.material_override = override('nz')
    out['nz'] = shoot('n', 4)
    vl.material_override = None
    saved = flat_materials()
    out['color'] = shoot('c', spp)
    for nt, b, o in saved:
        nt.links.new(b.outputs[0], o.inputs[0])
    return out


def shot(path, size=(1400, 1000), spp=4, ss=2, sky=True, outline=1.0):
    p = passes((size[0] * ss, size[1] * ss), spp)
    T = LOOK['toon']
    c, a = p['color'][..., :3], p['color'][..., 3:4]
    c = np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 1e-6, None) ** (1 / 2.4) - .055)
    c = np.where(a > 1e-3, c, 0)
    lum = p['light'][..., 0] / np.maximum(p['light'][..., 3], 1e-3)
    t0, sf = T['threshold'], T['softness']
    k = np.clip((lum - t0) / sf, 0, 1)
    k = (k * k * (3 - 2 * k))[..., None]
    full = hexc(T['lightColor']) * 1.04
    shade = hexc(T['shadowColor']) * .8
    # чуть формы в свету: повёрнутое от солнца спокойнее
    form = (.9 + .12 * np.clip(lum, 0, 1))[..., None]
    img = c * (shade * (1 - k) + full * k * form)
    # контур: разрыв глубины и излом нормали
    nz = p['nz']
    z = np.where(nz[..., 3] > .5, nz[..., 2], 1e4)
    dz = np.zeros_like(z)
    for ax in (0, 1):
        for s in (1, -1):
            r = np.roll(z, s, ax)
            r2 = np.roll(z, -s, ax)
            dz = np.maximum(dz, (r - z) - np.maximum(0, np.minimum(z - r2, 1e3)) * 1.5)
    e = np.clip((dz / np.maximum(z, 1) - .006) / .012, 0, 1) * outline
    if ss == 1:
        e = np.asarray(Image.fromarray((e * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.6)), np.float32) / 255 * 1.35
    e = np.clip(e, 0, .85)[..., None]
    ink = np.array([.17, .13, .2], np.float32)
    img = img * (1 - e) + ink * e
    h = np.linspace(0, 1, img.shape[0])[:, None, None]
    S = LOOK['sky']
    bg = hexc(S['zenith']) * .75 * (1 - h) + hexc(S['horizon']) * (.25 + .75 * h) if sky else np.ones(3, np.float32) * .93
    bg = np.clip(bg * np.ones((*img.shape[:2], 1)), 0, 1)
    img = img + bg * (1 - a)
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    if ss > 1:
        im = im.resize(size, Image.LANCZOS)
    im.save(path)
    return path


def ground(color='#5a9744', size=400, y=0.0, name='vground'):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, y))
    g = bpy.context.active_object
    g.name = name
    g.data.materials.append(plain(color))
    return g


def plain(color):
    m = bpy.data.materials.new('plain')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*lin(hexc(color)), 1)
    return m


def person(x, z, y=0.0, h=1.75, color='#c9824a'):
    """Фигура человека 1,75 м для масштаба."""
    obs = []
    for (kind, r, yy, hh, c) in (('cone', .3, 0, .95 * h * .82, color), ('sphere', .14, h - .15, 0, '#ddd2b8'), ('cyl', .17, h * .42, h * .42, color)):
        loc = (x, -z, y + yy + (hh / 2 if hh else 0))
        if kind == 'cone':
            bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=.12, depth=hh, location=loc, vertices=14)
        elif kind == 'cyl':
            bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=hh, location=loc, vertices=14)
        else:
            bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=16, ring_count=10)
        o = bpy.context.active_object
        o.data.materials.append(plain(c))
        for q in o.data.polygons:
            q.use_smooth = True
        obs.append(o)
    return obs


_kit = {}


def kit_house(hid, mat, x, z, yaw=0, y=0.0):
    """Дом из набора (source/houses.py) рядом с ориентиром — для сравнения масштаба и цвета."""
    import build
    import geo
    import houses
    reg = {r['id']: r for r in build.registry()}
    h = next(q for q in houses.HOUSES if q['id'] == hid)
    root = bpy.data.objects.new('kit_' + hid, None)
    bpy.context.scene.collection.objects.link(root)
    root.location = (x, -z, y)
    root.rotation_euler = (0, 0, math.radians(yaw))
    for p in houses.expand(h):
        if p['part'] not in _kit:
            pc = geo.Piece(p['part'], seed=build.seed_of(p['part']))
            reg[p['part']]['fn'](pc)
            ob = pc.to_object(mat)
            _kit[p['part']] = ob.data
            bpy.data.objects.remove(ob)
        o = bpy.data.objects.new(p['part'], _kit[p['part']])
        bpy.context.scene.collection.objects.link(o)
        o.parent = root
        a, b, c = p['pos']
        o.location = (a, -c, b)
        o.rotation_euler = (0, 0, math.radians(p['rot']))
    return root
