"""Презентационный кадр: python show.py вид[:вариант] кадр.png 1000x1000 угол,наклон,даль,x,y,z,линза [ещё кадр…]
TEX — папка с картинками, LOD — уровень, AZ и EL — солнце, PEOPLE="x,z;…", GROUND — цвет земли."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import run  # noqa: E402
import view  # noqa: E402

E = os.environ.get
kind, _, v = sys.argv[1].partition(':')
view.reset()
mats = view.ruins(E('TEX', os.path.join(HERE, '..', 'textures')))
pc = run.make(kind, int(v or 0), int(E('LOD', 0)))
print(sys.argv[1], 'треугольников', pc.tris(), 'границы', [[round(q, 2) for q in b] for b in pc.bounds()])
view.put(view.mesh(pc, mats))
view.setup(float(E('AZ', 215)), float(E('EL', 42)))
view.ground(E('GROUND', '#7fb058'))
for i, h in enumerate(filter(None, E('PEOPLE', '').split(';'))):
    view.person(*[float(q) for q in h.split(',')], color=['#c9824a', '#7a6bb0', '#7a3b2a'][i % 3])
a = sys.argv[2:]
while a:
    out, size = a.pop(0), tuple(int(q) for q in a.pop(0).split('x'))
    yaw, pitch, dist, x, y, z, lens = [float(q) for q in a.pop(0).split(',')]
    view.cam((x, y, z), yaw, pitch, dist, lens)
    view.shot(out, size, ss=int(E('SS', 2)))
