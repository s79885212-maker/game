// Зоны, подготовленные к расчёту рельефа (ZoneShape и EdgeIndex из src/world/terrain.ts):
// рёбра многоугольника разделены на пологие и обрывы и разложены по клеткам, чтобы искать только ближние.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    /// <summary>
    /// Рёбра по клеткам сетки со стороной cell ≥ радиуса поиска: чтобы найти все рёбра ближе radius, хватает своей
    /// клетки и восьми соседних. Дальние рёбра дали бы вес 1, как и «рёбер рядом нет», — ответ тот же.
    /// Рёбра клетки лежат подряд в одном массиве: ax, az, bx, bz.
    /// </summary>
    internal sealed class EdgeIndex
    {
        public double Cell, X0, Z0;
        public int Nx, Nz;
        public double[][] Buckets;

        public static EdgeIndex Build(List<Vec2[]> edges, double radius)
        {
            var index = new EdgeIndex { Cell = Math.Max(radius, 8) };
            if (edges.Count == 0) return index;
            var all = new List<Vec2>(edges.Count * 2);
            foreach (var e in edges) all.AddRange(e);
            var b = Geo.BoxOf(all);
            double cell = index.Cell;
            index.X0 = b.X0;
            index.Z0 = b.Z0;
            index.Nx = (int)Math.Floor((b.X1 - b.X0) / cell) + 1;
            index.Nz = (int)Math.Floor((b.Z1 - b.Z0) / cell) + 1;
            var lists = new List<double>[index.Nx * index.Nz];
            foreach (var e in edges)
            {
                var eb = Geo.BoxOf(e);
                int iz1 = (int)Math.Floor((eb.Z1 - b.Z0) / cell), ix1 = (int)Math.Floor((eb.X1 - b.X0) / cell);
                for (int iz = (int)Math.Floor((eb.Z0 - b.Z0) / cell); iz <= iz1; iz++)
                {
                    for (int ix = (int)Math.Floor((eb.X0 - b.X0) / cell); ix <= ix1; ix++)
                    {
                        int k = ix + iz * index.Nx;
                        if (lists[k] == null) lists[k] = new List<double>();
                        lists[k].Add(e[0].X);
                        lists[k].Add(e[0].Z);
                        lists[k].Add(e[1].X);
                        lists[k].Add(e[1].Z);
                    }
                }
            }
            index.Buckets = new double[lists.Length][];
            for (int k = 0; k < lists.Length; k++) index.Buckets[k] = lists[k] != null ? lists[k].ToArray() : Array.Empty<double>();
            return index;
        }

        /// <summary>Расстояние до ближайшего ребра, если оно ближе Cell; иначе +∞.</summary>
        public double NearDistance(double x, double z)
        {
            double d = double.PositiveInfinity;
            if (Nx == 0) return d;
            double cxf = Math.Floor((x - X0) / Cell);
            double czf = Math.Floor((z - Z0) / Cell);
            if (!(cxf >= -1 && czf >= -1 && cxf <= Nx && czf <= Nz)) return d;
            int cx = (int)cxf, cz = (int)czf;
            int izEnd = Math.Min(Nz - 1, cz + 1), ixEnd = Math.Min(Nx - 1, cx + 1);
            for (int iz = Math.Max(0, cz - 1); iz <= izEnd; iz++)
            {
                for (int ix = Math.Max(0, cx - 1); ix <= ixEnd; ix++)
                {
                    var seg = Buckets[ix + iz * Nx];
                    for (int s = 0; s < seg.Length; s += 4) d = Math.Min(d, Geo.SegmentDistance(x, z, seg[s], seg[s + 1], seg[s + 2], seg[s + 3]));
                }
            }
            return d;
        }
    }

    /// <summary>Зона, подготовленная к расчёту: рёбра многоугольника разделены на пологие и обрывы.</summary>
    internal sealed class ZoneShape
    {
        public Zone Zone;
        /// <summary>Снаружи этого прямоугольника вес зоны — ноль.</summary>
        public Box Box;
        public double Blend;
        public int CliffEdgeCount;
        public EdgeIndex SlopeIndex, CliffIndex;

        private static double Clamp01(double v) => v < 0 ? 0 : v > 1 ? 1 : v;

        public static double Smooth01(double v)
        {
            double t = Clamp01(v);
            return t * t * (3 - 2 * t);
        }

        /// <summary>
        /// Ребро плато — обрыв, если оба его конца лежат на линии обрыва из area.cliffs (с допуском).
        /// Ребро по краю карты (оба конца на одной стороне квадрата) — не край зоны: горы доходят до полосы border
        /// в полную силу, без канавы вдоль края. Остальные рёбра — пологий склон шириной blend[relief].
        /// </summary>
        public static ZoneShape Prepare(Zone zone, Area area, TerrainParams p)
        {
            double blend = zone.Blend ?? p.BlendFor(zone.ReliefName);
            var slope = new List<Vec2[]>();
            var cliff = new List<Vec2[]>();
            var poly = zone.Polygon != null ? zone.Polygon.Points : new Vec2[0];
            bool NearCliff(Vec2 pt)
            {
                foreach (var c in area.Cliffs) if (Geo.PolylineDistance(pt.X, pt.Z, c.Points) <= p.CliffEdgeTolerance) return true;
                return false;
            }
            double size = area.Size;
            bool OnMapEdge(Vec2 a, Vec2 b) =>
                (a.X == 0 && b.X == 0) || (a.Z == 0 && b.Z == 0) || (a.X == size && b.X == size) || (a.Z == size && b.Z == size);
            for (int i = 0; i < poly.Length; i++)
            {
                var edge = new[] { poly[i], poly[(i + 1) % poly.Length] };
                if (OnMapEdge(edge[0], edge[1])) continue;
                if (zone.Relief == Relief.Plateau && NearCliff(edge[0]) && NearCliff(edge[1])) cliff.Add(edge);
                else slope.Add(edge);
            }
            return new ZoneShape
            {
                Zone = zone,
                Box = Geo.ZoneBox(zone),
                Blend = blend,
                CliffEdgeCount = cliff.Count,
                SlopeIndex = EdgeIndex.Build(slope, blend),
                CliffIndex = EdgeIndex.Build(cliff, p.CliffBlend),
            };
        }

        /// <summary>Насколько точка «внутри» зоны: 0 — снаружи или на краю, 1 — полностью во власти зоны.</summary>
        public double Weight(double x, double z, double cliffBlend)
        {
            if (!Box.Contains(x, z)) return 0;
            var circle = Zone.Circle;
            if (circle != null)
            {
                double inside = circle.Radius - Geo.Hypot(x - circle.Center.X, z - circle.Center.Z);
                return inside <= 0 ? 0 : Smooth01(inside / Blend);
            }
            if (!Geo.InZone(x, z, Zone)) return 0;
            double w = Smooth01(SlopeIndex.NearDistance(x, z) / Blend);
            if (CliffEdgeCount > 0) w = Math.Min(w, Smooth01(CliffIndex.NearDistance(x, z) / cliffBlend));
            return w;
        }
    }
}
