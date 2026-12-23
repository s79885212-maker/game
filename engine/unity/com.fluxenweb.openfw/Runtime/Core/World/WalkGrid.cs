// Поиск путей по сетке клеток на правиле шага (перенос второй половины src/world/walk.ts): кто куда дойдёт и за сколько.
// Ловушки и отчёт по квестам (findTraps, routes.ts) остались в TypeScript — это проверка данных (npm run walk), а не игра.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    /// <summary>Результат поиска: длины путей, откуда пришли, достигнутая цель.</summary>
    public sealed class Reach
    {
        /// <summary>Длина пути до каждой клетки, м; бесконечность — не дойти.</summary>
        public double[] Dist;
        /// <summary>Откуда пришли; −1 — начало или не дошли.</summary>
        public int[] Prev;
        /// <summary>Клетка-цель, на которой поиск остановился, или −1.</summary>
        public int Reached = -1;
    }

    /// <summary>Сетка клеток Step × Step м по всей области; клетка i — (i % N, i / N).</summary>
    public sealed class WalkGrid
    {
        private static readonly (int dx, int dz, double len)[] Neighbours =
        {
            (1, 0, 1), (-1, 0, 1), (0, 1, 1), (0, -1, 1),
            (1, 1, Sqrt2), (1, -1, Sqrt2), (-1, 1, Sqrt2), (-1, -1, Sqrt2),
        };
        private const double Sqrt2 = 1.4142135623730951;

        public int N { get; }
        public double Step { get; }
        public Walker Walker { get; }

        public WalkGrid(Area area, Walker walker, double step = 1)
        {
            N = (int)Math.Ceiling(area.Size / step);
            Step = step;
            Walker = walker;
        }

        private int Axis(double v) => (int)Math.Min(N - 1, Math.Max(0, Math.Floor(v / Step)));

        public int CellOf(Vec2 p) => Axis(p.X) + Axis(p.Z) * N;
        public Vec2 CenterOf(int i) => new Vec2((i % N + 0.5) * Step, (i / N + 0.5) * Step);

        /// <summary>
        /// Дейкстра от sources путём героя (он лазает и прыгает). reverse — искать, откуда можно дойти до sources.
        /// goals — остановиться на первой достигнутой клетке; maxDist — дальше этого пути не искать.
        /// </summary>
        public Reach Search(IEnumerable<int> sources, HashSet<int> goals = null, double maxDist = double.PositiveInfinity, bool reverse = false)
        {
            var r = new Reach { Dist = new double[N * N], Prev = new int[N * N] };
            for (int i = 0; i < r.Dist.Length; i++)
            {
                r.Dist[i] = double.PositiveInfinity;
                r.Prev[i] = -1;
            }
            var heap = new MinHeap();
            foreach (int s in sources)
            {
                r.Dist[s] = 0;
                heap.Push(s, 0);
            }
            while (heap.Count > 0)
            {
                int i = heap.Pop(out double d);
                if (d > r.Dist[i]) continue;
                if (goals != null && goals.Contains(i))
                {
                    r.Reached = i;
                    return r;
                }
                int ix = i % N, iz = i / N;
                var c = CenterOf(i);
                foreach (var (dx, dz, len) in Neighbours)
                {
                    int jx = ix + dx, jz = iz + dz;
                    if (jx < 0 || jz < 0 || jx >= N || jz >= N) continue;
                    int j = jx + jz * N;
                    double nd = d + len * Step;
                    if (nd >= r.Dist[j] || nd > maxDist) continue;
                    double tx = (jx + 0.5) * Step, tz = (jz + 0.5) * Step;
                    if (!(reverse ? Walker.CanStep(tx, tz, c.X, c.Z, true, true) : Walker.CanStep(c.X, c.Z, tx, tz, true, true))) continue;
                    r.Dist[j] = nd;
                    r.Prev[j] = i;
                    heap.Push(j, nd);
                }
            }
            return r;
        }

        /// <summary>Путь до клетки: центры клеток от начала до конца.</summary>
        public List<Vec2> PathTo(Reach r, int cell)
        {
            var out_ = new List<Vec2>();
            for (int i = cell; i != -1; i = r.Prev[i]) out_.Add(CenterOf(i));
            out_.Reverse();
            return out_;
        }

        /// <summary>Клетки, где можно стоять, не дальше radius м от точки.</summary>
        public List<int> CellsNear(Vec2 p, double radius)
        {
            var out_ = new List<int>();
            int r = (int)Math.Ceiling(radius / Step);
            int c = CellOf(p), cx = c % N, cz = c / N;
            for (int jz = Math.Max(0, cz - r); jz <= Math.Min(N - 1, cz + r); jz++)
            {
                for (int jx = Math.Max(0, cx - r); jx <= Math.Min(N - 1, cx + r); jx++)
                {
                    int j = jx + jz * N;
                    var q = CenterOf(j);
                    if (Geo.Hypot(q.X - p.X, q.Z - p.Z) <= radius && Walker.CanStand(q.X, q.Z)) out_.Add(j);
                }
            }
            return out_;
        }

        /// <summary>Куча по расстоянию (порядок равных — как в TS, от него зависит выбор одного из равных путей).</summary>
        internal sealed class MinHeap
        {
            private readonly List<(int i, double key)> _a = new List<(int, double)>();

            public int Count => _a.Count;

            public void Push(int i, double key)
            {
                int c = _a.Count;
                _a.Add((i, key));
                while (c > 0)
                {
                    int parent = (c - 1) >> 1;
                    if (_a[parent].key <= key) break;
                    _a[c] = _a[parent];
                    c = parent;
                }
                _a[c] = (i, key);
            }

            public int Pop(out double key)
            {
                var top = _a[0];
                var last = _a[_a.Count - 1];
                _a.RemoveAt(_a.Count - 1);
                int n = _a.Count;
                if (n > 0)
                {
                    int c = 0;
                    while (true)
                    {
                        int l = 2 * c + 1;
                        if (l >= n) break;
                        int r = l + 1;
                        int m = r < n && _a[r].key < _a[l].key ? r : l;
                        if (_a[m].key >= last.key) break;
                        _a[c] = _a[m];
                        c = m;
                    }
                    _a[c] = last;
                }
                key = top.key;
                return top.i;
            }
        }
    }
}
