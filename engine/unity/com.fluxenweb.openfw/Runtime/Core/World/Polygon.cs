// Многоугольник зоны с полосами рёбер (polygonBands из src/world/area.ts): луч из точки пересекают только
// рёбра её горизонтальной полосы. Для рваных контуров (лес, озеро — сотни вершин) это в десятки раз быстрее,
// ответ тот же. В TS полосы лежат в WeakMap по массиву точек, здесь — в самом многоугольнике.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    public sealed class Polygon
    {
        public readonly Vec2[] Points;
        private double _z0, _h;
        private int[][] _bands;

        public Polygon(Vec2[] points)
        {
            Points = points;
        }

        public int Length => Points.Length;

        private void BuildBands()
        {
            var poly = Points;
            double z0 = double.PositiveInfinity, z1 = double.NegativeInfinity;
            foreach (var p in poly)
            {
                z0 = Math.Min(z0, p.Z);
                z1 = Math.Max(z1, p.Z);
            }
            int count = Math.Max(1, Math.Min(256, poly.Length));
            double h = Math.Max((z1 - z0) / count, 1e-6);
            var lists = new List<int>[count];
            for (int k = 0; k < count; k++) lists[k] = new List<int>();
            for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++)
            {
                double lo = Math.Min(poly[i].Z, poly[j].Z);
                double hi = Math.Max(poly[i].Z, poly[j].Z);
                int a = (int)Math.Max(0, Math.Floor((lo - z0) / h));
                int c = (int)Math.Min(count - 1, Math.Floor((hi - z0) / h));
                for (int k = a; k <= c; k++) lists[k].Add(i);
            }
            var bands = new int[count][];
            for (int k = 0; k < count; k++) bands[k] = lists[k].ToArray();
            _z0 = z0;
            _h = h;
            _bands = bands;
        }

        /// <summary>Точка внутри многоугольника (правило чётности пересечений) — pointInPolygon.</summary>
        public bool Contains(double x, double z)
        {
            var poly = Points;
            bool inside = false;
            if (poly.Length > 16)
            {
                if (_bands == null) BuildBands();
                double kf = Math.Floor((z - _z0) / _h);
                if (!(kf >= 0 && kf < _bands.Length)) return false;
                var band = _bands[(int)kf];
                for (int b = 0; b < band.Length; b++)
                {
                    int i = band[b];
                    double xi = poly[i].X, zi = poly[i].Z;
                    var pj = poly[i == 0 ? poly.Length - 1 : i - 1];
                    double xj = pj.X, zj = pj.Z;
                    if ((zi > z) != (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
                }
                return inside;
            }
            for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++)
            {
                double xi = poly[i].X, zi = poly[i].Z, xj = poly[j].X, zj = poly[j].Z;
                if ((zi > z) != (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
            }
            return inside;
        }
    }
}
