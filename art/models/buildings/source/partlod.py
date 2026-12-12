"""LOD1 для отдельных деталей (для домов, которые игра собирает сама).  python partlod.py OUT_DIR"""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa
import build, houses  # noqa
import lod  # noqa: E402  (функции make_lod, apply_mods, export)

OUT = sys.argv[-1]
objs, info, mat = build.build('/home/user/lodwork', export_files=False)
for ob in objs.values():
    lod.apply_mods(ob)
res = {}
for r in info:
    src = objs[r['id']]
    t0 = lod.tris(src)
    if t0 > 400:
        ob = lod.make_lod(src, max(0.3, 200 / t0), r['id'] + '_lod1')
    else:
        ob = src
    d = os.path.join(OUT, 'models_lod1', r['kit'])
    os.makedirs(d, exist_ok=True)
    lod.export(ob, os.path.join(d, r['id']))
    res[r['id']] = [t0, lod.tris(ob)]
    print('PL', r['id'], t0, lod.tris(ob))
json.dump(res, open(os.path.join(OUT, 'models_lod1', 'lod1_tris.json'), 'w'), indent=1)
# проверка: таверна из деталей LOD1
coll = bpy.data.collections.new('chk')
bpy.context.scene.collection.children.link(coll)
lobjs = {k: bpy.data.objects.get(k + '_lod1') or objs[k] for k in objs}
h = [x for x in houses.HOUSES if x['id'] == 'tavern'][0]
ob = lod.merged_house(lobjs, houses.expand(h), coll, 'tavern_partlod1')
print('PL tavern from part lod1', lod.tris(ob))
bpy.ops.wm.save_as_mainfile(filepath='/home/user/lodwork/partlod.blend')
