"""Три уровня подробности рядом: python lodview.py кадр.png вид[:вариант] … — слева LOD0, справа LOD2, по строке на вид."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from PIL import Image  # noqa: E402
import run  # noqa: E402
import view  # noqa: E402

rows = []
for arg in sys.argv[2:]:
    kind, _, v = arg.partition(':')
    view.reset()
    mats = view.ruins(os.environ.get('TEX', os.path.join(HERE, '..', 'textures')))
    lods = [run.make(kind, int(v or 0), k) for k in range(3)]
    lo, hi = lods[0].bounds()
    step = max(hi[0] - lo[0], 1.5) * 1.12
    for k, pc in enumerate(lods):
        view.put(view.mesh(pc, mats), (k - 1) * step)
    view.setup()
    view.ground()
    h = max(hi[1], step)
    view.cam((0, hi[1] * .5, 0), -14, 10, max(step * 3, hi[1] * 2.6) * 1.75, 50)
    p = sys.argv[1] + f'.{len(rows)}.png'
    rows.append(Image.open(view.shot(p, (1200, 420), ss=1, spp=8)).convert('RGB'))
    os.remove(p)
out = Image.new('RGB', (1200, 420 * len(rows)))
for i, im in enumerate(rows):
    out.paste(im, (0, 420 * i))
out.save(sys.argv[1])
