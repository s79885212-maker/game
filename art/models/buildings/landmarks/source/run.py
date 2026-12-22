"""Все ориентиры: сетки трёх уровней подробности, атлас, запечённый дальний атлас, landmarks.json.

    pip install bpy pillow numpy          (Blender как модуль Python; проверено на 5.3.1, Python 3.13)
    python run.py ПАПКА                   всё; ONLY=temple,city_gate — только эти (дальний атлас дополняется)
"""
import json
import math
import os
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mason as M  # noqa: E402
import bpy  # noqa: E402
import bmesh  # noqa: E402
import build  # noqa: E402  (набор: fix_glb)
import civic  # noqa: E402
import fort  # noqa: E402
import geo  # noqa: E402
import landmarks  # noqa: E402
import latlas  # noqa: E402

KINDS = {**landmarks.KINDS, **civic.KINDS, **fort.KINDS}
NAMES = {'temple': 'Храм Рун', 'town_hall': 'Ратуша', 'guild_hall': 'Большая палата', 'barracks': 'Казармы стражи', 'castle_keep': 'Донжон замка',
         'city_wall': 'Городская стена, отрезок', 'wall_tower': 'Башня стены', 'city_gate': 'Надвратная башня', 'stone_bridge': 'Каменный мост'}
FAR = 2048
SLOTS = {  # место в дальнем атласе: x, y, сторона (px, от левого нижнего угла)
    'temple': (0, 1024, 1024), 'castle_keep': (1024, 1024, 1024), 'town_hall': (0, 512, 512), 'barracks': (512, 512, 512), 'guild_hall': (1024, 512, 512),
    'stone_bridge': (1536, 512, 512), 'city_gate': (0, 0, 512), 'wall_tower': (512, 0, 512), 'city_wall': (1024, 0, 512),
}


def make(kind, lod, mat, coll):
    pc = M.Mason(f'{kind}_lod{lod}', zlib.crc32(kind.encode()) % 100000, lod)
    KINDS[kind](pc)
    return pc, pc.to_object(mat, coll)


def bounds(pc):
    x, y, z = [v[0] for v in pc.V], [v[2] for v in pc.V], [-v[1] for v in pc.V]
    return [[round(f(q), 3) for q in (x, y, z)] for f in (min, max)]


def select(*obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[-1]


def export(ob, path, tex):
    select(ob)
    bpy.ops.export_scene.gltf(filepath=path + '.glb', export_format='GLB', use_selection=True, export_apply=True,
                              export_keep_originals=True, export_yup=True)
    build.fix_glb(path + '.glb', tex)
    bpy.ops.wm.obj_export(filepath=path + '.obj', export_selected_objects=True, apply_modifiers=True, export_materials=True,
                          path_mode='RELATIVE', forward_axis='NEGATIVE_Z', up_axis='Y')


def far_uv(ob, slot):
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.004)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(me)
    bm.free()
    select(ob)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    me.polygons.foreach_set('use_smooth', [False] * len(me.polygons))
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(40), island_margin=.004, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = me.uv_layers.active.data
    us, vs = [q.uv[0] for q in uv], [q.uv[1] for q in uv]
    u0, v0, k = min(us), min(vs), max(max(us) - min(us), max(vs) - min(vs))
    x, y, s = slot
    e = 3
    for q in uv:
        q.uv = ((x + e + (q.uv[0] - u0) / k * (s - 2 * e)) / FAR, (y + e + (q.uv[1] - v0) / k * (s - 2 * e)) / FAR)


def main():
    out = os.path.abspath(sys.argv[-1])
    only = [k for k in os.environ.get('ONLY', '').split(',') if k] or list(KINDS)
    md, td = os.path.join(out, 'models'), os.path.join(out, 'textures')
    os.makedirs(md, exist_ok=True)
    os.makedirs(td, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    atlas_path = os.path.join(td, 'landmark_atlas.png')
    latlas.build(atlas_path)
    mat = geo.material(atlas_path)
    mat.name = 'Landmarks'
    # дальний атлас
    far_path = os.path.join(td, 'landmark_far_atlas.png')
    if os.path.exists(far_path) and len(only) < len(KINDS):
        img = bpy.data.images.load(far_path)
    else:
        img = bpy.data.images.new('landmark_far_atlas', FAR, FAR, alpha=False)
        img.generated_color = (.55, .52, .46, 1)
    far = bpy.data.materials.new('LandmarksFar')
    far.use_nodes = True
    nt = far.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = .88
    nt.links.new(tex.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    nt.nodes.active = tex
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 8
    coll = bpy.data.collections.new('landmarks')
    sc.collection.children.link(coll)
    info_path = os.path.join(out, 'landmarks.json')
    info = {r['id']: r for r in json.load(open(info_path))} if os.path.exists(info_path) else {}
    lows = []
    for kind in only:
        p0, hi = make(kind, 0, mat, coll)
        p1, mid = make(kind, 1, mat, coll)
        p2, low = make(kind, 2, far, coll)
        export(hi, os.path.join(md, f'{kind}_lod0'), '../textures/landmark_atlas.png')
        export(mid, os.path.join(md, f'{kind}_lod1'), '../textures/landmark_atlas.png')
        mid.hide_render = True
        far_uv(low, SLOTS[kind])
        select(hi, low)
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_selected_to_active=True, cage_extrusion=.9, max_ray_distance=2.2,
                            margin=5, use_clear=False)
        hi.hide_render = True
        lows.append((kind, low))
        info[kind] = dict(id=kind, name=NAMES[kind], tris=[p0.tris(), p1.tris(), p2.tris()], bounds=bounds(p0), bounds_far=bounds(p2))
        print('OK', kind, info[kind]['tris'], info[kind]['bounds'])
    img.filepath_raw = far_path
    img.file_format = 'PNG'
    img.save()
    tex.image = bpy.data.images.load(far_path, check_existing=False)
    for kind, low in lows:
        export(low, os.path.join(md, f'{kind}_lod2'), '../textures/landmark_far_atlas.png')
    json.dump([info[k] for k in KINDS if k in info], open(info_path, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
