"""Снимки домов со светом как в игре: ступенька света, холодная тень и контур по data/look.json (формула —
Shaders/OpenFWToon.hlsl). Cycles считает только проходы (цвет, нормаль, тень, глубина), свет накладывается здесь.

  python town_shots.py КАДР.png ШИРИНА ВЫСОТА 'yaw,pitch,lens,dist,x,y,z' дом.glb@x,z,поворот … [--man=x,z;x,z] [--ground=cobble|grass]
yaw — от юга, плюс — камера восточнее; (x, y, z) — куда смотрит камера, в метрах, в осях игры.
"""
import json
import math
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
from PIL import Image  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), *['..'] * 4))
LOOK = json.load(open(os.path.join(ROOT, 'data', 'look.json')))
SS = 2  # рисуем крупнее и уменьшаем: контур и границы света без лесенки


def lin(c):
    v = np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def flat(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = 1
    return m


def man(x, z, y=0.0):
    """Человек 1,75 м для масштаба: простая фигура."""
    cloth, skin, hair, dark = (flat('m%d' % i, c) for i, c in enumerate(((0.36, 0.06, 0.03), (0.75, 0.45, 0.3), (0.07, 0.04, 0.02), (0.06, 0.045, 0.04))))

    def cyl(r0, r1, h0, h1, dx, m, dz=0):
        bpy.ops.mesh.primitive_cone_add(radius1=r0, radius2=r1, depth=h1 - h0, location=(x + dx, -(z + dz), y + (h0 + h1) / 2), vertices=16)
        bpy.ops.object.shade_smooth()
        bpy.context.object.data.materials.append(m)
    for s in (-1, 1):
        cyl(0.075, 0.09, 0, 0.8, s * 0.1, dark)
        cyl(0.045, 0.06, 0.78, 1.4, s * 0.25, cloth)
    cyl(0.24, 0.13, 0.72, 1.05, 0, cloth)
    cyl(0.14, 0.2, 1.03, 1.44, 0, cloth)
    cyl(0.05, 0.05, 1.42, 1.52, 0, skin)
    for r, m, dy, dz in ((0.125, skin, 1.61, 0.01), (0.135, hair, 1.64, -0.03)):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=(x, -(z + dz), y + dy), segments=16, ring_count=10)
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
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = int(os.environ.get('TH', os.cpu_count() or 4))
    sc.render.resolution_x, sc.render.resolution_y = W * SS, H * SS
    vl = sc.view_layers[0]
    vl.use_pass_diffuse_color = vl.use_pass_diffuse_direct = vl.use_pass_normal = vl.use_pass_z = True
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy, sun.angle = math.pi, math.radians(0.6)
    so = bpy.data.objects.new('sun', sun)
    sc.collection.objects.link(so)
    el, az = math.radians(LOOK['sun']['elevation']), math.radians(float(opt.get('sun', LOOK['sun']['azimuth'])))
    L = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))  # Blender: y — на север
    so.rotation_euler = L.to_track_quat('Z', 'Y').to_euler()
    ground = opt.get('ground', 'cobble')
    if ground != 'none':
        bpy.ops.mesh.primitive_plane_add(size=600)
        bpy.context.object.data.materials.append(flat('ground', lin('#9c8f7c' if ground == 'cobble' else '#8dbb5c')))
    for f in a[4:]:
        if f.startswith('--'):
            continue
        p, _, t = f.partition('@')
        x, z, rot = (list(map(float, t.split(','))) + [0, 0, 0])[:3] if t else (0, 0, 0)
        bpy.ops.import_scene.gltf(filepath=p)
        for ob in [o for o in bpy.context.selected_objects if o.type == 'MESH']:
            if ground != 'none':  # подземную часть не показываем
                bm = bmesh.new()
                bm.from_mesh(ob.data)
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, -0.02), plane_no=(0, 0, 1), clear_inner=True)
                bm.to_mesh(ob.data)
                bm.free()
            ob.rotation_mode = 'XYZ'
            ob.location, ob.rotation_euler = (x, -z, 0), (0, 0, math.radians(rot))
    for q in opt.get('man', '').split(';'):
        if q:
            man(*map(float, q.split(',')))
    yaw, pitch, lens, dist, tx, ty, tz = map(float, a[3].split(','))
    cam = bpy.data.cameras.new('cam')
    cam.lens, cam.clip_end = lens, 3000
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
    im.file_format = 'OPEN_EXR_MULTILAYER'
    im.color_depth = '32'
    im.use_exr_interleave = True  # все проходы — одной частью файла
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    shade(tmp, out, W, H, L, d)
    os.remove(tmp)


def shade(exr, out, W, H, L, view):
    import OpenEXR
    ch = OpenEXR.File(exr, separate_channels=True).channels()


    def get(name, axes):
        r = []
        for x in axes:
            k = next(k for k in ch if k.endswith(f'{name}.{x}'))
            r.append(np.asarray(ch[k].pixels, np.float32))
        return np.stack(r, -1)
    alb = get('Diffuse Color', 'RGB') if any('Diffuse Color' in k for k in ch) else get('DiffCol', 'RGB')
    dirl = (get('Diffuse Direct', 'RGB') if any('Diffuse Direct' in k for k in ch) else get('DiffDir', 'RGB')).mean(-1)
    N = get('Normal', 'XYZ')
    Z = next(np.asarray(ch[k].pixels, np.float32) for k in ch if k.endswith('Depth.V') or k.endswith('Depth.Z') or k.endswith('.Z') and 'Depth' in k)
    t = LOOK['toon']
    n = N / np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-4)
    ndl = n @ np.array(L)
    vis = np.clip(dirl / np.maximum(ndl, 0.02), 0, 1)

    def ss(e0, e1, x):
        x = np.clip((x - e0) / (e1 - e0), 0, 1)
        return x * x * (3 - 2 * x)
    s = t['softness']
    lit = ss(t['threshold'] - s, t['threshold'] + s, ndl) * ss(0.5 - s, 0.5 + s, vis)
    sun = lin(LOOK['sun']['color']) * lin(t['lightColor']) * 1.0
    col = lin(t['shadowColor']) * (1 - lit[..., None]) + sun * lit[..., None]
    sky = (np.array([0.55, 0.68, 0.85]) * (0.6 + 0.4 * n[..., 2:3])) * t['ambient']
    c = alb * (col + sky)
    rim = np.clip(1 - np.abs(n @ np.array(view)), 0, 1) ** t['rim']['power'] * t['rim']['strength'] * lit
    c = c + rim[..., None] * 0.35
    bg = Z > 2500
    yy = np.linspace(0, 1, c.shape[0])[:, None, None]
    skyc = lin('#7fb8ee') * (1 - yy) + lin('#dcefff') * yy
    fog = np.clip((Z - 110) / 250, 0, 0.9)[..., None]
    c = np.where(bg[..., None], skyc, c * (1 - fog) + lin('#cfe4f5') * fog)
    # контур: перепад глубины, как у «вывернутой» оболочки в шейдере
    z = np.where(bg, 400, Z)
    e = np.zeros_like(z, bool)
    for r in (1, 2):
        for ax in (0, 1):
            for sg in (r, -r):
                q = np.roll(z, sg, ax)
                q2 = np.roll(z, -sg, ax)
                e |= (q - z > 0.16 + 0.004 * z) & (q + q2 - 2 * z > 0.12 + 0.004 * z)
    e &= z < 160
    e[:3] = e[-3:] = False
    e[:, :3] = e[:, -3:] = False
    c = np.where(e[..., None], c * 0.18 + lin('#3a2e34') * 0.35, c)
    c = c[:H * SS, :W * SS].reshape(H, SS, W, SS, 3).mean((1, 3))
    c = np.clip(c, 0, 1)
    c = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    Image.fromarray((c * 255 + 0.5).astype(np.uint8)).save(out, optimize=True)


if __name__ == '__main__':
    main()
