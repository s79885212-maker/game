"""Презентационный кадр: python present.py вид кадр.png 1100x1100 угол,наклон,даль,x,y,z,линза [ещё кадр…] ; HOUSE="id,x,z,yaw;..." PEOPLE="x,z;..." """
import os
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mason as M, landmarks, civic, view, geo, latlas, bpy; import fort; landmarks.KINDS.update({**civic.KINDS, **fort.KINDS})
kind=sys.argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
mat=geo.material(os.path.join(HERE, '..', 'textures', 'landmark_atlas.png'))
pc=M.Mason(kind, zlib.crc32(kind.encode())%100000, int(os.environ.get('LOD',0))); landmarks.KINDS[kind](pc); pc.to_object(mat); print(kind,pc.tris())
view.setup(); view.sun(float(os.environ.get('AZ',215)),float(os.environ.get('EL',42)))
view.ground(os.environ.get('GROUND','#7fb058'))
for h in filter(None,os.environ.get('HOUSE','').split(';')):
    a=h.split(','); view.kit_house(a[0],mat,*[float(v) for v in a[1:]])
for i,h in enumerate(filter(None,os.environ.get('PEOPLE','').split(';'))):
    view.person(*[float(v) for v in h.split(',')],color=['#c9824a','#7a6bb0','#7a3b2a'][i%3])
a=sys.argv[2:]
while a:
    out=a.pop(0); size=tuple(int(v) for v in a.pop(0).split('x')); yaw,pitch,dist,tx,ty,tz,lens=[float(v) for v in a.pop(0).split(',')]
    view.cam((tx,ty,tz),yaw,pitch,dist,lens); view.shot(out,size); print(out)
