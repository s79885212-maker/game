"""LOD2: простая оболочка дома + запечённая текстура из полной модели.  python far.py OUT_DIR"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402

import houses  # noqa: E402
import walls  # noqa: E402
import build  # noqa: E402

OUT = sys.argv[-1]
KIT = json.load(open(os.environ.get('KIT_JSON', '/home/user/out2/kit.json')))
B = {p['id']: p['bounds'] for p in KIT['pieces']}
SLOT, GRID, ROWS = 512, 4, 2  # атлас 2048×1024, 8 мест по 512


def g2b(x, y, z):
    return (x, -z, y)


def shell(h):
    L, Dm = h['size']
    W, D = 2 * L, 2 * Dm
    top = walls.FOUND_TOP + walls.H * len(h['floors'])
    rf = h['roof']
    m, kind = rf['material'], rf['type']
    th = math.radians(houses.PITCH[m])
    mid = B[f'roof_{m}_mid_{D}m']
    zr = mid[1][2]
    ye, yr = top + mid[0][1] + 0.12, top + mid[1][1] - 0.06
    bm = bmesh.new()

    def poly(pts):
        vs = [bm.verts.new(g2b(*p)) for p in pts]
        bm.faces.new(vs)

    def box(x0, x1, y0, y1, z0, z1):
        P = lambda x, y, z: (x, y, z)  # noqa: E731
        poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)])
        poly([P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)])
        poly([P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)])
        poly([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)])
        poly([P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)])

    x0, x1, z0, z1 = -W / 2, W / 2, -D / 2, D / 2
    # стены: юг, север, восток, запад (на торцах — с треугольником фронтона)
    poly([(x0, 0, z1), (x1, 0, z1), (x1, top, z1), (x0, top, z1)])
    poly([(x1, 0, z0), (x0, 0, z0), (x0, top, z0), (x1, top, z0)])
    peak = top + D / 2 * math.tan(th)
    if kind == 'gable':
        poly([(x1, 0, z1), (x1, 0, z0), (x1, top, z0), (x1, peak, 0), (x1, top, z1)])
        poly([(x0, 0, z0), (x0, 0, z1), (x0, top, z1), (x0, peak, 0), (x0, top, z0)])
        xe0, xe1 = x0 - (B[f'roof_{m}_end_{D}m'][1][0] - 1), x1 + (B[f'roof_{m}_end_{D}m'][1][0] - 1)
        # скаты, торцы свеса, низ свеса
        poly([(xe0, ye, zr), (xe1, ye, zr), (xe1, yr, 0), (xe0, yr, 0)])
        poly([(xe1, ye, -zr), (xe0, ye, -zr), (xe0, yr, 0), (xe1, yr, 0)])
        poly([(xe1, ye, zr), (xe1, ye, -zr), (xe1, yr, 0)])
        poly([(xe0, ye, -zr), (xe0, ye, zr), (xe0, yr, 0)])
        poly([(xe0, ye, -zr), (xe1, ye, -zr), (xe1, ye, zr), (xe0, ye, zr)])
    else:
        poly([(x1, 0, z1), (x1, 0, z0), (x1, top, z0), (x1, top, z1)])
        poly([(x0, 0, z0), (x0, 0, z1), (x0, top, z1), (x0, top, z0)])
        xo = B[f'roof_{m}_hip_{D}m'][1][0] - 1
        xe0, xe1 = x0 - xo, x1 + xo
        r0, r1 = min(xe0 + zr, 0), max(xe1 - zr, 0)
        poly([(xe0, ye, zr), (xe1, ye, zr), (r1, yr, 0), (r0, yr, 0)])
        poly([(xe1, ye, -zr), (xe0, ye, -zr), (r0, yr, 0), (r1, yr, 0)])
        poly([(xe1, ye, zr), (xe1, ye, -zr), (r1, yr, 0)])
        poly([(xe0, ye, -zr), (xe0, ye, zr), (r0, yr, 0)])
        poly([(xe0, ye, -zr), (xe1, ye, -zr), (xe1, ye, zr), (xe0, ye, zr)])
    # трубы
    cb = B['chimney']
    for e in h.get('extras', []):
        if e['part'] == 'chimney':
            cx, cz = e['at'][0] - W / 2, e['at'][1] - D / 2
            box(cx + cb[0][0], cx + cb[1][0], top + 0.3, top + cb[1][1], cz + cb[0][2], cz + cb[1][2])
    # веранда: пол, навес, столбы
    if h.get('porch'):
        y1 = walls.FOUND_TOP + walls.H
        lb = B[f"roof_{h['porch']['material']}_lean"]
        box(x0, x1, 0, walls.FOUND_TOP, z1, z1 + 2)
        za, zb = z1, z1 + lb[1][2]
        ya, yb = y1 + lb[1][1] - 0.04, y1 + lb[0][1] + 0.08
        poly([(x0, yb, zb), (x1, yb, zb), (x1, ya, za), (x0, ya, za)])
        poly([(x1, yb - 0.1, zb), (x0, yb - 0.1, zb), (x0, ya - 0.1, za), (x1, ya - 0.1, za)])
        poly([(x0, yb - 0.1, zb), (x1, yb - 0.1, zb), (x1, yb, zb), (x0, yb, zb)])
        for k in range(L + 1):
            px = min(max(2 * k, 0.14), W - 0.14) - W / 2
            box(px - 0.09, px + 0.09, walls.FOUND_TOP, yb - 0.1, z1 + 2 - 0.09, z1 + 2 + 0.09)
    me = bpy.data.meshes.new(h['id'] + '_lod2')
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    return me


def main():
    bpy.ops.wm.open_mainfile(filepath='/home/user/lodwork/lod.blend')
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 4
    os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)
    atlas_path = os.path.join(OUT, 'textures', 'town_far_atlas.png')
    img = bpy.data.images.new('town_far_atlas', GRID * SLOT, ROWS * SLOT, alpha=False)
    img.generated_color = (0.5, 0.5, 0.5, 1)
    mat = bpy.data.materials.new('town_far')
    mat.use_nodes = True
    nt = mat.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.88
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.nodes.active = tex
    coll = bpy.data.collections['houses']
    d = os.path.join(OUT, 'houses', 'lod')
    stats = json.load(open(os.path.join(d, 'lod_stats.json')))
    for i, h in enumerate(houses.HOUSES):
        old = bpy.data.objects.get(h['id'] + '_lod2')
        if old:
            bpy.data.objects.remove(old)
        me = shell(h)
        ob = bpy.data.objects.new(h['id'] + '_lod2', me)
        coll.objects.link(ob)
        me.materials.append(mat)
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(30), island_margin=0.03, scale_to_bounds=True)
        bpy.ops.object.mode_set(mode='OBJECT')
        su, sv = (i % GRID) / GRID, (i // GRID) / ROWS
        for lp in me.uv_layers.active.data:
            u, v = lp.uv
            lp.uv = (su + (0.01 + u * 0.98) / GRID, sv + (0.01 + v * 0.98) / ROWS)
        hi = bpy.data.objects[h['id'] + '_lod0']
        hi.hide_render = False
        bpy.ops.object.select_all(action='DESELECT')
        hi.select_set(True)
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_selected_to_active=True,
                            cage_extrusion=1.3, max_ray_distance=2.8, margin=6, use_clear=False)
        stats[i]['lod2'] = sum(len(p.vertices) - 2 for p in me.polygons)
        print('FAR', h['id'], stats[i]['lod2'])
    img.filepath_raw = atlas_path
    img.file_format = 'PNG'
    img.save()
    tex.image = bpy.data.images.load(atlas_path, check_existing=False)
    tex.image.name = 'town_far_atlas'
    for h in houses.HOUSES:
        ob = bpy.data.objects[h['id'] + '_lod2']
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        p = os.path.join(d, h['id'] + '_lod2')
        bpy.ops.export_scene.gltf(filepath=p + '.glb', export_format='GLB', use_selection=True,
                                  export_apply=True, export_keep_originals=True, export_yup=True)
        build.fix_glb(p + '.glb', '../../textures/town_far_atlas.png')
        bpy.ops.wm.obj_export(filepath=p + '.obj', export_selected_objects=True, export_materials=True,
                              path_mode='RELATIVE', forward_axis='NEGATIVE_Z', up_axis='Y')
    json.dump(stats, open(os.path.join(d, 'lod_stats.json'), 'w'), indent=1)
    bpy.ops.wm.save_as_mainfile(filepath='/home/user/lodwork/lod_far.blend')


main()
