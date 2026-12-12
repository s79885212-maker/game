"""Дома одной сеткой (LOD0 без изменений) + упрощённые LOD1/LOD2.  python lod.py OUT_DIR"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402

import build  # noqa: E402
import houses  # noqa: E402

OUT = sys.argv[-1]
TMP = os.environ.get('TMP_OUT', '/home/user/lodwork')
RATIOS = json.loads(os.environ.get('RATIOS', '{"lod1": 0.3, "lod2": 0.08}'))


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def apply_mods(ob):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def merged_house(objs, plist, coll, name):
    made = []
    for p in plist:
        src = objs[p['part']]
        ob = bpy.data.objects.new(p['part'], src.data.copy())
        coll.objects.link(ob)
        x, y, z = p['pos']
        ob.location = (x, -z, y)
        ob.rotation_euler = (0, 0, math.radians(p['rot']))
        made.append(ob)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in made:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = name
    ob.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def make_lod(src, ratio, name):
    ob = src.copy()
    ob.data = src.data.copy()
    ob.name = name
    src.users_collection[0].objects.link(ob)
    me = ob.data
    if me.has_custom_normals:
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bm.to_mesh(me)
    bm.free()
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = ratio
    m.use_collapse_triangulate = True
    apply_mods(ob)
    w = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
    w.mode = 'FACE_AREA'
    w.keep_sharp = True
    for p in ob.data.polygons:
        p.use_smooth = True
    apply_mods(ob)
    return ob


def export(ob, path_noext):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path_noext + '.glb', export_format='GLB', use_selection=True,
                              export_apply=True, export_keep_originals=True, export_yup=True)
    build.fix_glb(path_noext + '.glb', '../../textures/town_atlas.png')
    bpy.ops.wm.obj_export(filepath=path_noext + '.obj', export_selected_objects=True, apply_modifiers=True,
                          export_materials=True, path_mode='RELATIVE', forward_axis='NEGATIVE_Z', up_axis='Y')


def main():
    objs, info, mat = build.build(TMP, export_files=False)
    for ob in objs.values():
        apply_mods(ob)
    coll = bpy.data.collections.new('houses')
    bpy.context.scene.collection.children.link(coll)
    d = os.path.join(OUT, 'houses', 'lod')
    os.makedirs(d, exist_ok=True)
    stats = []
    for h in houses.HOUSES:
        plist = houses.expand(h)
        h0 = merged_house(objs, plist, coll, h['id'] + '_lod0')
        rec = dict(id=h['id'], parts=len(plist), lod0=tris(h0))
        export(h0, os.path.join(d, h['id'] + '_lod0'))
        for k, r in RATIOS.items():
            o = make_lod(h0, r, f"{h['id']}_{k}")
            rec[k] = tris(o)
            export(o, os.path.join(d, f"{h['id']}_{k}"))
        stats.append(rec)
        print('LOD', rec)
    json.dump(stats, open(os.path.join(d, 'lod_stats.json'), 'w'), indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(TMP, 'lod.blend'))


if __name__ == "__main__":
    main()
