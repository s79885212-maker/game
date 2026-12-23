"""Кадры со светом как в игре (ступенька, холодная тень, контур — data/look.json, формула Shaders/OpenFWToon.hlsl). Это не Unity.

    pip install bpy==5.3.1 pillow numpy OpenEXR
    python shots.py КАДР.png ШИРИНА ВЫСОТА 'yaw,pitch,lens,dist,x,y,z' модель.glb@x,z,поворот[,y[,наклон]] … [--man=x,z] [--ground=earth|grass|cobble|none] [--sun=азимут]
yaw — камера от юга, плюс — восточнее; x, y, z — куда смотрит камера (оси игры).
"""
import json
import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), *['..'] * 4))
LOOK = json.load(open(os.path.join(ROOT, 'data', 'look.json')))
SS = 2
GROUND = {'earth': '#b89a6c', 'grass': '#8dbb5c', 'cobble': '#9c8f7c', 'marsh': '#4f8f94', 'stand': '#8f97a8'}


def lin(c):
    v = np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


def flat(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    return m


def man(x, z):
    """Человек 1,75 м для масштаба."""
    cloth, skin, hair, dark = (flat('m%d' % i, c) for i, c in enumerate(((.36, .06, .03), (.75, .45, .3), (.07, .04, .02), (.06, .045, .04))))

    def cyl(r0, r1, h0, h1, dx, m):
        bpy.ops.mesh.primitive_cone_add(radius1=r0, radius2=r1, depth=h1 - h0, location=(x + dx, -z, (h0 + h1) / 2), vertices=16)
        bpy.ops.object.shade_smooth()
        bpy.context.object.data.materials.append(m)
    for s in (-1, 1):
        cyl(.075, .09, 0, .8, s * .1, dark)
        cyl(.045, .06, .78, 1.4, s * .25, cloth)
    cyl(.24, .13, .72, 1.05, 0, cloth)
    cyl(.14, .2, 1.03, 1.44, 0, cloth)
    cyl(.05, .05, 1.42, 1.52, 0, skin)
    for r, m, y, dz in ((.125, skin, 1.61, .01), (.135, hair, 1.64, -.03)):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=(x, -(z + dz), y), segments=16, ring_count=10)
        bpy.ops.object.shade_smooth()
        bpy.context.object.data.materials.append(m)


def main():
    a = sys.argv[1:]
    out, W, H = a[0], int(a[1]), int(a[2])
    opt = dict((q[2:].split('=') + ['1'])[:2] for q in a[4:] if q.startswith('--'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = int(opt.get('spp', 3))
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.pixel_filter_type = 'BOX'
    sc.render.resolution_x, sc.render.resolution_y = W * SS, H * SS
    vl = sc.view_layers[0]
    vl.use_pass_diffuse_color = vl.use_pass_diffuse_direct = vl.use_pass_normal = vl.use_pass_z = vl.use_pass_material_index = True
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy, sun.angle = math.pi, math.radians(.6)
    so = bpy.data.objects.new('sun', sun)
    sc.collection.objects.link(so)
    el, az = math.radians(LOOK['sun']['elevation']), math.radians(float(opt.get('sun', LOOK['sun']['azimuth'])))
    L = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    so.rotation_euler = L.to_track_quat('Z', 'Y').to_euler()
    if opt.get('ground', 'earth') != 'none':
        bpy.ops.mesh.primitive_plane_add(size=6000)
        bpy.context.object.data.materials.append(flat('ground', lin(GROUND[opt.get('ground', 'earth')])))
    for f in a[4:]:
        if f.startswith('--'):
            continue
        p, _, t = f.partition('@')
        x, z, r, y, tilt, roll = (list(map(float, t.split(','))) + [0] * 6)[:6] if t else [0] * 6
        bpy.ops.import_scene.gltf(filepath=p)
        new = list(bpy.context.selected_objects)
        root = Matrix.Translation((x, -z, y)) @ Euler((math.radians(tilt), 0, math.radians(r))).to_matrix().to_4x4() @ Euler((0, math.radians(roll), 0)).to_matrix().to_4x4()
        for ob in new:
            if ob.parent is None:
                ob.rotation_mode = 'QUATERNION'
                ob.matrix_world = root @ ob.matrix_world
    for m in bpy.data.materials:
        b = m.node_tree and m.node_tree.nodes.get('Principled BSDF')
        if m.name.startswith('ItemsGlow') and b and b.inputs['Emission Strength'].default_value > 0 and b.inputs['Emission Color'].links:
            m.pass_index = 7  # светится: тень его не темнит
            b.inputs['Emission Strength'].default_value = 0
    for q in opt.get('man', '').split(';'):
        if q:
            man(*map(float, q.split(',')))
    yaw, pitch, lens, dist, tx, ty, tz = map(float, a[3].split(','))
    cam = bpy.data.cameras.new('cam')
    cam.lens, cam.clip_end, cam.clip_start = lens, 3000, .02
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    y, p = math.radians(yaw), math.radians(pitch)
    d = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
    co.location = Vector((tx, -tz, ty)) + d * dist
    co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = co
    tmp = tempfile.mktemp(suffix='.exr')
    im = sc.render.image_settings
    if hasattr(im, 'media_type'):
        im.media_type = 'MULTI_LAYER_IMAGE'
    im.file_format, im.color_depth, im.use_exr_interleave = 'OPEN_EXR_MULTILAYER', '32', True
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    shade(tmp, out, W, H, L, d, dist)
    os.remove(tmp)


def shade(exr, out, W, H, L, view, dist):
    import OpenEXR
    ch = OpenEXR.File(exr, separate_channels=True).channels()

    def get(names, axes):
        for name in names:
            r = [next((k for k in ch if k.endswith(f'{name}.{x}')), None) for x in axes]
            if all(r):
                return np.stack([np.asarray(ch[k].pixels, np.float32) for k in r], -1)
        raise KeyError(names)
    alb = get(['Diffuse Color', 'DiffCol'], 'RGB')
    dirl = get(['Diffuse Direct', 'DiffDir'], 'RGB').mean(-1)
    N = get(['Normal'], 'XYZ')
    Z = next(np.asarray(ch[k].pixels, np.float32) for k in ch if k.endswith('Depth.V') or k.endswith('Depth.Z'))
    glow = next((np.asarray(ch[k].pixels, np.float32) for k in ch if 'Material Index' in k or 'IndexMA' in k), np.zeros_like(Z))[..., None] > 3.5
    t = LOOK['toon']
    n = N / np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-4)
    ndl = n @ np.array(L)
    vis = np.clip(dirl / np.maximum(ndl, .02), 0, 1)

    def ss(e0, e1, x):
        x = np.clip((x - e0) / (e1 - e0), 0, 1)
        return x * x * (3 - 2 * x)
    s = t['softness']
    lit = ss(t['threshold'] - s, t['threshold'] + s, ndl) * ss(.5 - s, .5 + s, vis)
    col = lin(t['shadowColor']) * (1 - lit[..., None]) + lin(LOOK['sun']['color']) * lin(t['lightColor']) * lit[..., None]
    sky = np.array([.55, .68, .85]) * (.6 + .4 * n[..., 2:3]) * t['ambient']
    c = alb * (col + sky)
    c = c + (np.clip(1 - np.abs(n @ np.array(view)), 0, 1) ** t['rim']['power'] * t['rim']['strength'] * lit)[..., None] * .35
    c = np.where(glow, alb * 1.35, c)
    bg = Z > 2500
    yy = np.linspace(0, 1, c.shape[0])[:, None, None]
    fog = np.clip((Z - 110) / 250, 0, .9)[..., None]
    c = np.where(bg[..., None], lin('#7fb8ee') * (1 - yy) + lin('#dcefff') * yy, c * (1 - fog) + lin('#cfe4f5') * fog)
    z = np.where(bg, 400, Z)  # контур: перепад глубины
    e = np.zeros_like(z, bool)
    k = .012 + .0012 * dist
    for r in (1, 2):
        for ax in (0, 1):
            for sg in (r, -r):
                q, q2 = np.roll(z, sg, ax), np.roll(z, -sg, ax)
                e |= (q - z > k * z / 3) & (q + q2 - 2 * z > k * z / 4)
    e &= z < 60
    e[:3] = e[-3:] = e[:, :3] = e[:, -3:] = False
    c = np.where(e[..., None], c * .18 + lin('#3a2e34') * .35, c)
    c = c[:H * SS, :W * SS].reshape(H, SS, W, SS, 3).mean((1, 3)).clip(0, 1)
    c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
    Image.fromarray((c * 255 + .5).astype(np.uint8)).save(out, optimize=True)


if __name__ == '__main__':
    main()
