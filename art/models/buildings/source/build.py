"""Собирает весь набор: детали → GLB + OBJ/MTL, общий атлас, kit.json со списком деталей.

Запуск: python build.py OUT_DIR
"""
import json
import os
import shutil
import struct
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import atlas  # noqa: E402
import details  # noqa: E402
import geo  # noqa: E402
import roofs  # noqa: E402
import walls  # noqa: E402

TAGS = {
    'stone': ['solid', 'heavy'], 'timber': ['flammable', 'solid'], 'wood': ['flammable', 'organic'],
    'thatch': ['flammable', 'dry'], 'tile': ['solid', 'brittle'], 'shingle': ['flammable'], 'slate': ['solid'],
    'found': ['solid', 'heavy'], 'detail': ['flammable'],
}
STYLE_RU = {'stone': 'камень', 'timber': 'фахверк', 'wood': 'доски'}
ROOF_RU = {'thatch': 'солома', 'tile': 'черепица', 'shingle': 'дранка', 'slate': 'сланец'}


def registry():
    R = []

    def add(pid, folder, fn, name, tags, snap):
        R.append(dict(id=pid, folder=folder, fn=fn, name=name, tags=tags, snap=snap))

    add('found_tile', 'foundation', walls.found_tile, 'Фундамент: клетка 2×2 с полом', TAGS['found'],
        'центр клетки; пол на высоте 0,4')
    add('found_edge', 'foundation', lambda p: walls.found_edge(p), 'Фундамент: цоколь вдоль края', TAGS['found'],
        'середина края модуля, лицо наружу (как стена)')
    add('found_corner', 'foundation', lambda p: walls.found_edge(p, True), 'Фундамент: угол цоколя', TAGS['found'],
        'вершина сетки, как угол стены')
    add('found_steps', 'foundation', walls.found_steps, 'Крыльцо: две ступени', TAGS['found'],
        'как стена с дверью, на землю (y = 0)')
    for st in ('stone', 'timber', 'wood'):
        W, C = walls.WALL[st], walls.CORNER[st]
        ru = STYLE_RU[st]
        tg = TAGS[st]
        snap = 'середина модуля на линии стены, лицо наружу; низ на полу этажа'
        add(f'{st}_wall', st, lambda p, W=W: W(p, -1, 1, walls.H, []), f'Стена глухая ({ru})', tg, snap)
        add(f'{st}_wall_window', st, lambda p, W=W: W(p, -1, 1, walls.H, [walls.WINDOW]), f'Стена с окном ({ru})',
            tg, snap)
        add(f'{st}_wall_door', st, lambda p, W=W: W(p, -1, 1, walls.H, [walls.DOOR]), f'Стена с дверью ({ru})',
            tg, snap)
        add(f'{st}_wall_gate', st, lambda p, W=W: W(p, -1, 1, walls.H, [walls.GATE]),
            f'Стена с воротами ({ru})', tg, snap)
        add(f'{st}_wall_half', st, lambda p, W=W: W(p, -1, 1, 1.2, []), f'Низкая стена 1,2 м ({ru})', tg, snap)
        add(f'{st}_corner', st, lambda p, C=C: C(p), f'Угол наружный ({ru})', tg,
            'вершина сетки; дом — в сторону −x и −z от неё')
        add(f'{st}_corner_in', st, lambda p, C=C: C(p, inner=True), f'Угол внутренний ({ru})', tg,
            'вершина сетки; снаружи — сторона +x и +z')
        add(f'{st}_corner_half', st, lambda p, C=C: C(p, H=1.2), f'Угол низкой стены ({ru})', tg,
            'как наружный угол')
        for span in (4, 6):
            for pitch in (30, 40):
                add(f'{st}_gable_{span}m_{pitch}', st,
                    lambda p, W=W, span=span, pitch=pitch: W(p, -span / 2, span / 2, walls.Tent(span, pitch).rise,
                                                             [], ceil=walls.Tent(span, pitch)),
                    f'Фронтон {span} м, {pitch}° ({ru})', tg,
                    'середина торцевой стены на её верхе (уровень верха стен), лицо наружу')
    for m in ('thatch', 'tile', 'shingle', 'slate'):
        ru = ROOF_RU[m]
        for span in (4, 6):
            add(f'roof_{m}_mid_{span}m', 'roof', lambda p, m=m, span=span: roofs.section(p, m, span, 'mid'),
                f'Крыша {ru}: середина, пролёт {span} м', TAGS[m],
                'середина модуля вдоль конька, середина пролёта, на верхе стен')
            add(f'roof_{m}_end_{span}m', 'roof', lambda p, m=m, span=span: roofs.section(p, m, span, 'end'),
                f'Крыша {ru}: торец с фронтоном, пролёт {span} м', TAGS[m],
                'как середина, крайний модуль; свес 0,4 м к +x (второй торец — поворот 180°)')
            add(f'roof_{m}_hip_{span}m', 'roof', lambda p, m=m, span=span: roofs.section(p, m, span, 'hip'),
                f'Крыша {ru}: вальма, пролёт {span} м', TAGS[m],
                'как торец; при 6 м занимает два крайних модуля')
        add(f'roof_{m}_lean', 'roof', lambda p, m=m: roofs.section(p, m, 4, 'lean'), f'Навес {ru}: 2×2 м, 20°',
            TAGS[m], 'середина модуля на линии стены, на её верхе; низкий край над балкой на 2 м от стены')
    D = details
    add('door', 'details', D.door, 'Дверь 1×2,1 м (открывается)', TAGS['detail'],
        'петли: (−0,5; 0,04; −0,12) в координатах стены с дверью; поворот вокруг y')
    add('gate_leaf', 'details', D.gate_leaf, 'Створка ворот 0,75×2,5 м', TAGS['detail'],
        'левая: петли (−0,75; 0,04; −0,12), правая: (0,75; 0,04; −0,12) и поворот 180°')
    add('shutters_open_red', 'details', lambda p: D.shutters(p, True, 'door_b'), 'Ставни открытые, красные',
        TAGS['detail'], 'та же точка и поворот, что у стены с окном')
    add('shutters_closed_red', 'details', lambda p: D.shutters(p, False, 'door_b'), 'Ставни закрытые, красные',
        TAGS['detail'], 'та же точка и поворот, что у стены с окном')
    add('shutters_open_green', 'details', lambda p: D.shutters(p, True, 'leaf'), 'Ставни открытые, зелёные',
        TAGS['detail'], 'та же точка и поворот, что у стены с окном')
    add('shutters_closed_blue', 'details', lambda p: D.shutters(p, False, 'cloth_blue'), 'Ставни закрытые, синие',
        TAGS['detail'], 'та же точка и поворот, что у стены с окном')
    add('flower_box', 'details', D.flower_box, 'Ящик с цветами под окном', ['flammable', 'organic'],
        'та же точка и поворот, что у стены с окном')
    add('chimney', 'details', D.chimney, 'Труба 4 м', TAGS['stone'],
        'на уровне верха стен, внутри дома; выходит сквозь крышу')
    add('balcony', 'details', D.balcony, 'Балкон 2×1 м', TAGS['detail'],
        'как стена (обычно с дверью) второго этажа, низ — на полу этажа')
    add('sign_tavern', 'details', lambda p: D.sign(p, 'sign_tavern'), 'Вывеска таверны', TAGS['detail'],
        'точка на внешней грани стены, на полу этажа')
    add('sign_smith', 'details', lambda p: D.sign(p, 'sign_smith'), 'Вывеска кузни', TAGS['detail'],
        'точка на внешней грани стены, на полу этажа')
    add('post', 'details', D.post, 'Столб навеса 2,05 м', TAGS['detail'], 'на полу (0,4), под балкой')
    add('beam', 'details', D.beam, 'Балка навеса 2 м', TAGS['detail'], 'на полу (0,4), над столбами')
    add('floor_2x2', 'details', D.floor_tile, 'Перекрытие этажа 2×2', TAGS['detail'], 'центр клетки, на полу этажа')
    return R


def fix_glb(path, uri):
    """Картинка атласа — внешним файлом (uri), без копии в каждом GLB."""
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    rest = b[20 + jl:]
    for im in j.get('images', []):
        im.pop('bufferView', None)
        im['uri'] = uri
        im['mimeType'] = 'image/png'
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<I4s', len(js), b'JSON') + js + rest
    open(path, 'wb').write(out)


def export(ob, path_noext, tex_rel):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path_noext + '.glb', export_format='GLB', use_selection=True,
                              export_apply=True, export_keep_originals=True, export_yup=True)
    fix_glb(path_noext + '.glb', tex_rel)
    bpy.ops.wm.obj_export(filepath=path_noext + '.obj', export_selected_objects=True, apply_modifiers=True,
                          export_materials=True, path_mode='RELATIVE', forward_axis='NEGATIVE_Z', up_axis='Y')


def seed_of(s):
    return zlib.crc32(s.encode()) % 100000


def build(out, export_files=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(os.path.join(out, 'textures'), exist_ok=True)
    atlas_path = os.path.join(out, 'textures', 'town_atlas.png')
    atlas.build(atlas_path)
    mat = geo.material(atlas_path)
    coll = bpy.data.collections.new('kit')
    bpy.context.scene.collection.children.link(coll)
    objs, info = {}, []
    for r in registry():
        pc = geo.Piece(r['id'], seed=seed_of(r['id']))
        r['fn'](pc)
        ob = pc.to_object(mat, coll)
        objs[r['id']] = ob
        bb = [ob.matrix_world @ __import__('mathutils').Vector(c) for c in ob.bound_box]
        # в координатах игры: x, y = blender z, z = −blender y
        mn = [min(v.x for v in bb), min(v.z for v in bb), min(-v.y for v in bb)]
        mx = [max(v.x for v in bb), max(v.z for v in bb), max(-v.y for v in bb)]
        rec = dict(id=r['id'], kit=r['folder'], name=r['name'], tris=pc.tris(), tags=r['tags'], snap=r['snap'],
                   file=f"models/{r['folder']}/{r['id']}", bounds=[[round(v, 3) for v in mn], [round(v, 3) for v in mx]])
        rec.update({k: v for k, v in pc.meta.items()})
        info.append(rec)
        if export_files:
            d = os.path.join(out, 'models', r['folder'])
            os.makedirs(d, exist_ok=True)
            export(ob, os.path.join(d, r['id']), '../../textures/town_atlas.png')
        print(f"{r['id']:28s} {pc.tris():6d}")
    return objs, info, mat


if __name__ == '__main__':
    out = sys.argv[-1]
    objs, info, mat = build(out)
    json.dump(dict(grid=2.0, storey=3.0, foundation_top=0.4, pieces=info), open(os.path.join(out, 'kit.json'), 'w'),
              ensure_ascii=False, indent=1)
