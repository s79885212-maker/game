// Быстрый поиск объектов рядом с точкой (indexProps и solidAt из src/world/props.ts): сетка клеток по cell метров.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    public sealed class PropIndex
    {
        private readonly double _cell;
        private readonly Dictionary<long, List<Prop>> _grid = new Dictionary<long, List<Prop>>();
        /// <summary>Рабочий список SolidAt: правило шага зовёт его много раз за кадр — без новых списков.</summary>
        private readonly List<Prop> _near = new List<Prop>();

        public PropIndex(IEnumerable<Prop> props, double cell = 8)
        {
            _cell = cell;
            foreach (var pr in props)
            {
                long k = Key((long)Math.Floor(pr.X / cell), (long)Math.Floor(pr.Z / cell));
                if (!_grid.TryGetValue(k, out var list)) _grid[k] = list = new List<Prop>();
                list.Add(pr);
            }
        }

        private static long Key(long cx, long cz) => (cx << 32) ^ (cz & 0xffffffffL);

        /// <summary>Объекты, чьи центры могут быть ближе r (с запасом по клетке), — в out_ (он очищается). Дальше фильтруйте расстоянием.</summary>
        public void Near(double x, double z, double r, List<Prop> out_)
        {
            out_.Clear();
            long cz1 = (long)Math.Floor((z + r) / _cell), cx1 = (long)Math.Floor((x + r) / _cell);
            for (long cz = (long)Math.Floor((z - r) / _cell); cz <= cz1; cz++)
            {
                for (long cx = (long)Math.Floor((x - r) / _cell); cx <= cx1; cx++)
                {
                    if (_grid.TryGetValue(Key(cx, cz), out var list)) out_.AddRange(list);
                }
            }
        }

        public List<Prop> Near(double x, double z, double r)
        {
            var out_ = new List<Prop>();
            Near(x, z, r, out_);
            return out_;
        }

        /// <summary>
        /// «Твёрдый» объект (radius &gt; 0), чья твёрдая часть ближе extra к точке, — ближайший из таких.
        /// kindOf — текущий вид с учётом магии (null — объекта нет, например сгорел); не задан — вид из данных.
        /// </summary>
        public Prop SolidAt(Dictionary<string, PropKind> kinds, double x, double z, double extra, double reach, Func<Prop, PropKind> kindOf = null)
        {
            Prop best = null;
            double bestGap = double.PositiveInfinity;
            Near(x, z, reach + extra, _near);
            foreach (var pr in _near)
            {
                PropKind k;
                if (kindOf != null) k = kindOf(pr);
                else kinds.TryGetValue(pr.Kind, out k);
                if (k == null || k.Radius <= 0) continue;
                double gap = Geo.Hypot(x - pr.X, z - pr.Z) - k.Radius * pr.Scale;
                if (gap < extra && gap < bestGap)
                {
                    best = pr;
                    bestGap = gap;
                }
            }
            return best;
        }
    }
}
