"""Дальний уровень домов Рунгарда: простая оболочка (тот же код дома, lod 2) + цвет, запечённый с полной модели.

bake() — один дом: оболочка без скрытых граней, развёртка, запекание в свою картинку 512 × 512.
pack() — все картинки в один атлас textures/town_houses_far.png и модели *_lod2 с UV в свою клетку.
"""
import math
import os

import numpy as np

SIZE = 512


def bake(h, hi_name, path, rec):
    import bmesh
    import bpy
    import town_run
    # оболочка: только видимые снаружи грани
    P, _n, _u = town_run.to_arrays(h, bpy.data.materials.new('shell'))
    P = P[town_run.visible(P, 60)]
    me = bpy.data.meshes.new('far')
    me.from_pydata([(p[0], -p[2], p[1]) for p in P.reshape(-1, 3).tolist()], [], [(i, i + 1, i + 2) for i in range(0, len(P) * 3, 3)])
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('far', me)
    sc = bpy.context.scene
    sc.collection.objects.link(ob)
    img = bpy.data.images.new('far', SIZE, SIZE, alpha=True)
    img.generated_color = (0, 0, 0, 0)
    mat = bpy.data.materials.new('town_houses_far')
    mat.use_nodes = True
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = img
    mat.node_tree.nodes.active = tex
    me.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(40), island_margin=0.012, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.uv.foreach_get('vector', uv)
    uv = uv.reshape(-1, 2)
    uv = (uv - uv.min(0)) / max(1e-6, float((uv.max(0) - uv.min(0)).max())) * 0.97 + 0.015
    me.uv_layers.active.uv.foreach_set('vector', uv.reshape(-1))
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 6
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 1
    hi = bpy.data.objects[hi_name]
    bpy.ops.object.select_all(action='DESELECT')
    hi.select_set(True)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_selected_to_active=True, cage_extrusion=0.45,
                        max_ray_distance=1.6, margin=0, use_clear=False)
    px = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(px)
    px = fill(px.reshape(SIZE, SIZE, 4))
    # нормали граней: у коробки они плоские
    me.calc_loop_triangles()
    t = me.loop_triangles
    vi, li = np.empty(len(t) * 3, np.int32), np.empty(len(t) * 3, np.int32)
    t.foreach_get('vertices', vi)
    t.foreach_get('loops', li)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    P = co.reshape(-1, 3)[vi][:, [0, 2, 1]] * (1, 1, -1)
    P = P.reshape(-1, 3, 3)
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
    rec['lod2'] = len(P)
    np.savez_compressed(path + '.npz', P=P, N=np.repeat(n[:, None], 3, 1), U=uv[li].reshape(-1, 3, 2), img=(px * 255 + 0.5).astype(np.uint8))


def fill(px):
    """Пустоты (лучи мимо дома) и поля вокруг островов — цветом ближайших соседей, чтобы мипмапы не темнели."""
    a = (px[..., 3] > 0.5).astype(np.float32)
    c = px[..., :3] * a[..., None]
    out, have = c.copy(), a.copy()
    lc, la, levels = c, a, []
    while lc.shape[0] > 1:
        s = lc.shape[0] // 2
        nc = lc.reshape(s, 2, s, 2, 3).sum((1, 3))
        na = la.reshape(s, 2, s, 2).sum((1, 3))
        k = np.maximum(na, 1e-6)
        lc, la = nc / k[..., None] * (na > 0)[..., None], (na > 0).astype(np.float32)
        levels.append((lc, la))
    for i, (lc, la) in enumerate(levels):
        r = SIZE // lc.shape[0]
        up, ua = np.repeat(np.repeat(lc, r, 0), r, 1), np.repeat(np.repeat(la, r, 0), r, 1)
        m = (have < 0.5) & (ua > 0.5)
        out[m], have[m] = up[m], 1
    return np.clip(out, 0, 1)


def pack(out, ids, tmp, slot, cols):
    import json
    import town_run
    from PIL import Image
    rows = 4
    lost = [i for i in ids if not os.path.exists(os.path.join(tmp, i + '.npz'))]
    if lost:  # половинчатый атлас испортил бы остальные дома — не пишем
        print('дальний атлас не собран: нет картинок', ', '.join(lost), '— запустите сборку всех домов')
        return
    A = np.zeros((rows * slot, cols * slot, 3), np.uint8)
    recs = []
    for i, hid in enumerate(ids):
        f = os.path.join(tmp, hid + '.npz')
        d = np.load(f)
        c, r = i % cols, i // cols
        A[r * slot:(r + 1) * slot, c * slot:(c + 1) * slot] = d['img']  # строки снизу вверх, как UV
        U = (d['U'] + (c, r)) / (cols, rows)
        V, F = town_run.index(d['P'], d['N'], U)
        p = os.path.join(out, 'town', hid + '_lod2')
        for w, e in ((town_run.write_glb, '.glb'), (town_run.write_obj, '.obj')):
            w(p + e, V, F, '../textures/town_houses_far.png', 'TownHousesFar', hid + '_lod2')
        rec = json.load(open(os.path.join(tmp, hid + '.json')))
        rec['slot'] = i
        recs.append({k: v for k, v in rec.items() if k in ('id', 'slot', 'lod0', 'lod1', 'lod2', 'bounds')})
    Image.fromarray(A[::-1]).save(os.path.join(out, 'textures', 'town_houses_far.png'), optimize=True)
    json.dump(recs, open(os.path.join(out, 'town', 'town_houses.json'), 'w'), ensure_ascii=False, indent=1)
    print('атлас дальних уровней:', len(recs), 'домов')
