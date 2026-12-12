// Геометрия области: зоны, полоса гор по краю, расстояния до отрезков и ломаных, прямоугольники для
// быстрого отсева — из src/world/area.ts и src/world/terrain.ts. Числа — как в JS, вплоть до Math.hypot.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    /// <summary>Прямоугольник [minX, minZ, maxX, maxZ] (Box в terrain.ts).</summary>
    public struct Box
    {
        public double X0, Z0, X1, Z1;

        public Box(double x0, double z0, double x1, double z1)
        {
            X0 = x0;
            Z0 = z0;
            X1 = x1;
            Z1 = z1;
        }

        public bool Contains(double x, double z) => x >= X0 && z >= Z0 && x <= X1 && z <= Z1;
    }

    public static class Geo
    {
        /// <summary>
        /// Math.hypot(a, b) из V8: нормировка на больший модуль и сумма Каэна. Отличается от Math.Sqrt(a*a + b*b)
        /// в последнем бите — а от него зависит, попала ли точка ровно на границу.
        /// </summary>
        public static double Hypot(double a, double b)
        {
            a = Math.Abs(a);
            b = Math.Abs(b);
            if (double.IsPositiveInfinity(a) || double.IsPositiveInfinity(b)) return double.PositiveInfinity;
            if (double.IsNaN(a) || double.IsNaN(b)) return double.NaN;
            double max = a > b ? a : b;
            if (max == 0) return 0;
            double na = a / max, nb = b / max;
            // Сумма Каэна из V8 для двух слагаемых сводится к этому: поправка после первого слагаемого — ровно ноль.
            return Math.Sqrt(na * na + nb * nb) * max;
        }

        private static double Clamp01(double v) => v < 0 ? 0 : v > 1 ? 1 : v;

        /// <summary>Расстояние от точки до отрезка.</summary>
        public static double SegmentDistance(double x, double z, double ax, double az, double bx, double bz)
        {
            double dx = bx - ax;
            double dz = bz - az;
            double len2 = dx * dx + dz * dz;
            double t = len2 == 0 ? 0 : Clamp01(((x - ax) * dx + (z - az) * dz) / len2);
            return Hypot(x - (ax + t * dx), z - (az + t * dz));
        }

        public static double SegmentDistance(double x, double z, Vec2 a, Vec2 b) => SegmentDistance(x, z, a.X, a.Z, b.X, b.Z);

        /// <summary>Расстояние до ломаной (реки, тропы, обрыва).</summary>
        public static double PolylineDistance(double x, double z, Vec2[] pts)
        {
            double d = double.PositiveInfinity;
            for (int i = 1; i < pts.Length; i++) d = Math.Min(d, SegmentDistance(x, z, pts[i - 1].X, pts[i - 1].Z, pts[i].X, pts[i].Z));
            return d;
        }

        /// <summary>Длина ломаной в метрах.</summary>
        public static double PathLength(Vec2[] pts)
        {
            double len = 0;
            for (int i = 1; i < pts.Length; i++) len += Hypot(pts[i].X - pts[i - 1].X, pts[i].Z - pts[i - 1].Z);
            return len;
        }

        /// <summary>Прямоугольник вокруг точек, расширенный на pad метров.</summary>
        public static Box BoxOf(IReadOnlyList<Vec2> pts, double pad = 0)
        {
            double x0 = double.PositiveInfinity, z0 = double.PositiveInfinity, x1 = double.NegativeInfinity, z1 = double.NegativeInfinity;
            for (int i = 0; i < pts.Count; i++)
            {
                var p = pts[i];
                if (p.X < x0) x0 = p.X;
                if (p.Z < z0) z0 = p.Z;
                if (p.X > x1) x1 = p.X;
                if (p.Z > z1) z1 = p.Z;
            }
            return new Box(x0 - pad, z0 - pad, x1 + pad, z1 + pad);
        }

        /// <summary>Прямоугольник вокруг зоны: снаружи него зона точно не действует.</summary>
        public static Box ZoneBox(Zone zone, double pad = 0)
        {
            if (zone.Circle != null)
            {
                double cx = zone.Circle.Center.X, cz = zone.Circle.Center.Z;
                double r = zone.Circle.Radius + pad;
                return new Box(cx - r, cz - r, cx + r, cz + r);
            }
            return BoxOf(zone.Polygon != null ? zone.Polygon.Points : new Vec2[0], pad);
        }

        public static bool PointInPolygon(Vec2 p, Polygon poly) => poly.Contains(p.X, p.Z);

        public static bool InZone(double x, double z, Zone zone)
        {
            if (zone.Polygon != null) return zone.Polygon.Contains(x, z);
            if (zone.Circle != null) return Hypot(x - zone.Circle.Center.X, z - zone.Circle.Center.Z) <= zone.Circle.Radius;
            return false;
        }

        public static bool InZone(Vec2 p, Zone zone) => InZone(p.X, p.Z, zone);

        /// <summary>Верхняя зона в точке (зоны перекрывают друг друга по порядку) или null — тогда действует base.</summary>
        public static Zone ZoneAt(Area area, Vec2 p)
        {
            for (int i = area.Zones.Count - 1; i >= 0; i--) if (InZone(p, area.Zones[i])) return area.Zones[i];
            return null;
        }

        /// <summary>Точка в полосе гор по краю карты.</summary>
        public static bool InBorder(Area area, Vec2 p)
        {
            double w = area.Border.Width;
            return p.X < w || p.Z < w || p.X > area.Size - w || p.Z > area.Size - w;
        }

        /// <summary>Насколько глубоко точка внутри зоны, в метрах: &gt; 0 внутри, &lt; 0 снаружи.</summary>
        public static double InsideDistance(Zone zone, double x, double z)
        {
            if (zone.Circle != null) return zone.Circle.Radius - Hypot(x - zone.Circle.Center.X, z - zone.Circle.Center.Z);
            var poly = zone.Polygon.Points;
            double d = double.PositiveInfinity;
            for (int i = 0; i < poly.Length; i++) d = Math.Min(d, SegmentDistance(x, z, poly[i], poly[(i + 1) % poly.Length]));
            return InZone(x, z, zone) ? d : -d;
        }
    }
}
