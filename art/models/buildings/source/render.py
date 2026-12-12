"""Превью: Cycles на процессоре, солнце + небо, светлый пол, контур Freestyle.
Камера смотрит с юго-запада сверху (как превью бочек и фонарей)."""
import math

import bpy
from mathutils import Vector


def setup(res=(1600, 1000), samples=48, outline=True):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 4
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'None'
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes['Background']
    bg.inputs['Color'].default_value = (0.78, 0.84, 0.93, 1)
    bg.inputs['Strength'].default_value = 0.55
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 3.6
    sun.angle = math.radians(3)
    sun.color = (1.0, 0.96, 0.88)
    so = bpy.data.objects.new('sun', sun)
    sc.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), math.radians(8), math.radians(-35))
    if outline:
        sc.render.use_freestyle = True
        sc.render.line_thickness_mode = 'ABSOLUTE'
        sc.render.line_thickness = 1.1
        ls = sc.view_layers[0].freestyle_settings.linesets[0]
        ls.select_by_visibility = True
        ls.select_silhouette = True
        ls.select_border = False
        ls.select_crease = False
        if ls.linestyle is None:
            ls.linestyle = bpy.data.linestyles.new('line')
        ls.linestyle.color = (0.16, 0.13, 0.12)
        ls.linestyle.alpha = 0.85
    return sc


def ground(size=200, color=(0.55, 0.6, 0.66), street=False):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, -0.001))
    g = bpy.context.active_object
    m = bpy.data.materials.new('ground')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 1
    g.data.materials.append(m)
    return g


def street():
    if True:
        bpy.ops.mesh.primitive_circle_add(vertices=48, radius=1, fill_type='NGON', location=(0, -2, 0.002))
        s = bpy.context.active_object
        s.scale = (26, 7, 1)
        ms = bpy.data.materials.new('street')
        ms.use_nodes = True
        bs = ms.node_tree.nodes['Principled BSDF']
        bs.inputs['Base Color'].default_value = (0.42, 0.33, 0.22, 1)
        bs.inputs['Roughness'].default_value = 1
        s.data.materials.append(ms)
        return s


def camera(target, dist, yaw=-35, pitch=28, lens=50, ortho=None):
    """target — точка в координатах Blender. yaw от юга (−Y Blender) к западу/востоку."""
    sc = bpy.context.scene
    cam = bpy.data.cameras.new('cam')
    cam.lens = lens
    cam.clip_end = 2000
    if ortho:
        cam.type = 'ORTHO'
        cam.ortho_scale = ortho
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    y, p = math.radians(yaw), math.radians(pitch)
    d = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
    co.location = Vector(target) + d * dist
    co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = co
    return co


def shot(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
