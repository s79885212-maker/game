"""Всё целиком: детали → файлы, дома-примеры → файлы, превью.  python run.py OUT_DIR"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402
from mathutils import Vector  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

import build  # noqa: E402
import houses  # noqa: E402
import render  # noqa: E402

OUT = sys.argv[-1]
ONLY = os.environ.get('ONLY')  # для быстрых проб: только дома / только листы
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'


def apply_mods(objs):
    for ob in objs.values():
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        if ob.data.users > 1:
            ob.data = ob.data.copy()
        for m in list(ob.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)


def place(objs, plist, coll, origin=(0, 0, 0), yaw=0):
    made = []
    for p in plist:
        src = objs[p['part']]
        ob = bpy.data.objects.new(p['part'], src.data)
        coll.objects.link(ob)
        x, y, z = p['pos']
        if yaw:
            x, y, z = houses.rot_y((x, y, z), yaw)
        ob.location = (x + origin[0], -(z + origin[2]), y + origin[1])
        ob.rotation_euler = (0, 0, math.radians(p['rot'] + yaw))
        made.append(ob)
    return made


def hide_all_but(coll):
    for c in bpy.context.scene.collection.children:
        c.hide_render = c is not coll
        c.hide_viewport = c is not coll


def label(img_path, items, title=None):
    im = Image.open(img_path).convert('RGB')
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, 17)
    for (txt, (px, py)) in items:
        w = d.textlength(txt, font=f)
        d.rounded_rectangle([px - w / 2 - 6, py - 2, px + w / 2 + 6, py + 22], 6, fill=(250, 250, 252))
        d.text((px - w / 2, py), txt, fill=(40, 40, 48), font=f)
    if title:
        ft = ImageFont.truetype(FONT, 30)
        d.text((24, 18), title, fill=(30, 30, 40), font=ft)
    im.save(img_path)


def proj(cam, p):
    sc = bpy.context.scene
    v = world_to_camera_view(sc, cam, Vector(p))
    return v.x * sc.render.resolution_x, (1 - v.y) * sc.render.resolution_y


def sheet(objs, info, kit, title, path, row_w, gap=1.6, yaw=-16, pitch=26, res=(2000, 1250)):
    coll = bpy.data.collections.new('sheet_' + kit)
    bpy.context.scene.collection.children.link(coll)
    ids = [r for r in info if r['kit'] == kit]
    # раскладка по рядам
    rows = []
    if kit == 'roof':
        for mat in ['thatch', 'tile', 'shingle', 'slate']:
            rows.append([r for r in ids if r['id'].split('_')[1] == mat])
    else:
        cur, cx = [], 0.0
        for r in ids:
            (mn, mx) = r['bounds']
            w = mx[0] - mn[0]
            if cur and cx + w > row_w:
                rows.append(cur)
                cur, cx = [], 0.0
            cur.append(r)
            cx += w + gap
        rows.append(cur)
    anchors = []
    cz, maxx, prev_h = 0.0, 0.0, 0.0
    cot = 1 / math.tan(math.radians(pitch))
    for row in rows:
        if prev_h:
            cz -= prev_h * cot + 2.8
        cx, row_d, row_h = 0.0, 0.0, 0.0
        for r in row:
            (mn, mx) = r['bounds']
            rot = 90 if kit == 'roof' else 0
            if rot:
                mn, mx = (mn[2], mn[1], -mx[0]), (mx[2], mx[1], -mn[0])
            w, d = mx[0] - mn[0], mx[2] - mn[2]
            x = cx - mn[0]
            z = cz - mx[2]
            place(objs, [dict(part=r['id'], pos=[x, 0, z], rot=rot)], coll)
            anchors.append((r['id'], (x + (mn[0] + mx[0]) / 2, -(z + mx[2] + 0.35), min(mn[1], 0) - 0.05)))
            cx += w + gap
            row_d = max(row_d, d)
            row_h = max(row_h, mx[1] - min(mn[1], 0))
        maxx = max(maxx, cx - gap)
        cz -= row_d
        prev_h = row_h
    hide_all_but(coll)
    minz = cz
    tgt = (maxx / 2, -(minz / 2), 1.5)
    cam = render.camera(tgt, 150, yaw=yaw, pitch=pitch, ortho=1.0)
    bpy.context.scene.render.resolution_x, bpy.context.scene.render.resolution_y = res
    # подбираем масштаб, чтобы всё влезло
    cam.data.ortho_scale = 1.0
    bpy.context.view_layer.update()
    pts = []
    for ob in coll.objects:
        pts += [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    xs, ys = [], []
    for p in pts:
        v = world_to_camera_view(bpy.context.scene, cam, p)
        xs.append(v.x - 0.5)
        ys.append(v.y - 0.5)
    dx = (max(xs) + min(xs)) / 2
    dy = (max(ys) + min(ys)) / 2
    aspect = res[1] / res[0]
    m = cam.matrix_world.to_3x3()
    cam.location += m @ Vector((dx, dy * aspect, 0))
    cam.data.ortho_scale = max(max(xs) - min(xs), max(ys) - min(ys)) * 1.15
    bpy.context.view_layer.update()
    render.shot(path)
    pre = ('roof' if kit == 'roof' else kit) + '_'
    label(path, [(a[len(pre):] if a.startswith(pre) else a, proj(cam, p)) for a, p in anchors], title)
    bpy.data.objects.remove(cam)


def export_house(made, path_noext):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in made:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    bpy.ops.export_scene.gltf(filepath=path_noext + '.glb', export_format='GLB', use_selection=True,
                              export_apply=True, export_keep_originals=True, export_yup=True)
    build.fix_glb(path_noext + '.glb', '../textures/town_atlas.png')
    bpy.ops.wm.obj_export(filepath=path_noext + '.obj', export_selected_objects=True, apply_modifiers=True,
                          export_materials=True, path_mode='RELATIVE', forward_axis='NEGATIVE_Z', up_axis='Y')


def main():
    objs, info, mat = build.build(OUT, export_files=not ONLY)
    json.dump(dict(grid=2.0, storey=3.0, foundation_top=0.4, pieces=info),
              open(os.path.join(OUT, 'kit.json'), 'w'), ensure_ascii=False, indent=1)
    apply_mods(objs)
    kit_coll = bpy.data.collections['kit']
    kit_coll.hide_render = True
    kit_coll.hide_viewport = True
    render.setup(res=(2000, 1200), samples=int(os.environ.get('SAMPLES', 40)))
    g = render.ground()
    pv = os.path.join(OUT, 'previews')
    os.makedirs(pv, exist_ok=True)
    hd = os.path.join(OUT, 'houses')
    os.makedirs(hd, exist_ok=True)
    if ONLY != 'sheets':
        data = []
        for h in houses.HOUSES:
            plist = houses.expand(h)
            data.append(dict(id=h['id'], name=h['name'], spec=h, parts=plist))
            coll = bpy.data.collections.new('house_' + h['id'])
            bpy.context.scene.collection.children.link(coll)
            made = place(objs, plist, coll)
            hide_all_but(coll)
            L, Dm = h['size']
            hgt = 0.4 + 3 * len(h['floors']) + 3
            cam = render.camera((0, 0, hgt * 0.42), 150, yaw=-32, pitch=24,
                                ortho=max(2 * L + 5, (2 * Dm + 3) * 1.2, hgt * 1.75))
            bpy.context.scene.render.resolution_x, bpy.context.scene.render.resolution_y = (1400, 1100)
            p = os.path.join(pv, f"house_{h['id']}.png")
            render.shot(p)
            label(p, [], h['name'])
            bpy.data.objects.remove(cam)
            if not ONLY:
                export_house(made, os.path.join(hd, h['id']))
            tris = sum(next(r['tris'] for r in info if r['id'] == q['part']) for q in plist)
            data[-1]['tris'] = tris
            print('house', h['id'], len(plist), 'деталей', tris, 'тр.')
        json.dump(data, open(os.path.join(hd, 'houses.json'), 'w'), ensure_ascii=False, indent=1)
        # деревня: все дома вокруг улицы
        coll = bpy.data.collections.new('village')
        bpy.context.scene.collection.children.link(coll)
        spots = {'cottage': ((-19, 0, -1), 30), 'manor': ((-10, 0, -9), 14), 'tavern': ((1.5, 0, -11), 0),
                 'farmhouse': ((13, 0, -8.5), -16), 'smithy': ((21, 0, 0), -34)}
        for h, rec in zip(houses.HOUSES, data):
            o, yaw = spots[h['id']]
            place(objs, rec['parts'], coll, o, yaw)
        hide_all_but(coll)
        g.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.36, 0.55, 0.25, 1)
        gs = render.street()
        cam = render.camera((1, 5, 4), 52, yaw=-6, pitch=20, lens=30)
        bpy.context.scene.render.resolution_x, bpy.context.scene.render.resolution_y = (2000, 1200)
        p = os.path.join(pv, 'village.png')
        render.shot(p)
        label(p, [], 'Деревня из набора: 5 домов')
        bpy.data.objects.remove(cam)
        g.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.55, 0.6, 0.66, 1)
        bpy.data.objects.remove(gs)
    if ONLY != 'houses':
        S = [('foundation', 'Фундамент', 9),
             ('stone', 'Камень: стены, углы, фронтоны', 17),
             ('timber', 'Фахверк: стены, углы, фронтоны', 17),
             ('wood', 'Доски: стены, углы, фронтоны', 17),
             ('roof', 'Крыши: солома, черепица, дранка, сланец', 30),
             ('details', 'Двери, ставни, труба, балкон, вывески, навес', 14)]
        for kit, title, row_w in S:
            sheet(objs, info, kit, title, os.path.join(pv, f'kit_{kit}.png'), row_w)


main()
