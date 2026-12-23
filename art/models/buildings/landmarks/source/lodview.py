"""Три уровня рядом — из готовых .glb (заодно проверка, что файлы и текстуры читаются).  python lodview.py ПАПКА кадр.png вид [вид …]"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import view  # noqa: E402

out, png, kinds = os.path.abspath(sys.argv[1]), sys.argv[2], sys.argv[3:]
info = {r['id']: r for r in json.load(open(os.path.join(out, 'landmarks.json')))}
for kind in kinds:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    view._mats.clear()
    b = info[kind]['bounds']
    w = max(b[1][0] - b[0][0], b[1][2] - b[0][2]) * 1.25 + 1
    h = b[1][1]
    for i in range(3):
        bpy.ops.import_scene.gltf(filepath=os.path.join(out, 'models', f'{kind}_lod{i}.glb'))
        o = bpy.context.selected_objects[0]
        o.location.x += (i - 1) * w
        o.location.z += 6.6 if kind == 'stone_bridge' else 0
    view.setup()
    view.sun(205)
    view.ground('#7fb058')
    span = max(w * 3, h * 2.3)
    view.cam((0, h * .5, 0), -24, 9, span * 1.35, 45)
    view.shot(png.replace('.png', f'_{kind}.png'), (1500, 640))
