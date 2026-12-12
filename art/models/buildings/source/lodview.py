import os, sys, math
sys.path.insert(0, '/home/user/kit')
import bpy
import render
bpy.ops.wm.open_mainfile(filepath=os.environ.get('BLEND', '/home/user/lodwork/lod_far.blend'))
OUT = sys.argv[-1]
ids = sys.argv[-2].split(',')
for c in bpy.data.collections:
    if c.name == 'kit':
        c.hide_render = True
render.setup(res=(1800, 700), samples=24)
render.ground()
hc = bpy.data.collections['houses']
for ob in hc.objects:
    ob.hide_render = True
for hid in ids:
    for i, k in enumerate(['lod0', 'lod1', 'lod2']):
        ob = bpy.data.objects[f'{hid}_{k}']
        ob.hide_render = False
        ob.location.x = (i - 1) * 13
    cam = render.camera((0, 0, 3.5), 60, yaw=-25, pitch=18, lens=50)
    render.shot(os.path.join(OUT, f'cmp_{hid}.png'))
    bpy.data.objects.remove(cam)
    for k in ['lod0', 'lod1', 'lod2']:
        o = bpy.data.objects[f'{hid}_{k}']; o.hide_render = True; o.location.x = 0
