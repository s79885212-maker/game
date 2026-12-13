// Готовый рельеф и запросы к нему (heightAt, slopeAt, waterAt…) — src/world/terrain.ts.
// Сетка res × res узлов с шагом cell метров; индекс узла = ix + iz * res.
// Высоты и вода хранятся во float, как Float32Array в TS: значения совпадают бит в бит.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class Terrain
    {
        /// <summary>Сторона области в метрах.</summary>
        public double Size;
        /// <summary>Точек по стороне.</summary>
        public int Res;
        /// <summary>Шаг сетки в метрах.</summary>
        public double Cell;
        /// <summary>Высота земли, м.</summary>
        public float[] Heights;
        /// <summary>Высота поверхности воды, м; NaN — воды нет.</summary>
        public float[] Water;
        /// <summary>Номер поверхности в area.surfaces.</summary>
        public byte[] Surface;

        private static double Lerp(double a, double b, double t) => a + (b - a) * t;

        /// <summary>Крутизна склона в градусах в узле i (центральные разности).</summary>
        public double SlopeAtIndex(int i)
        {
            int res = Res;
            int ix = i % res;
            int iz = i / res;
            double x0 = Heights[Math.Max(ix - 1, 0) + iz * res];
            double x1 = Heights[Math.Min(ix + 1, res - 1) + iz * res];
            double z0 = Heights[ix + Math.Max(iz - 1, 0) * res];
            double z1 = Heights[ix + Math.Min(iz + 1, res - 1) * res];
            double gx = (x1 - x0) / (2 * Cell);
            double gz = (z1 - z0) / (2 * Cell);
            return (Math.Atan(Geo.Hypot(gx, gz)) * 180) / Math.PI;
        }

        /// <summary>Ближайший узел сетки к точке.</summary>
        public int ToIndex(double x, double z)
        {
            int ix = (int)Math.Min(Res - 1, Math.Max(0, Js.Round(x / Cell)));
            int iz = (int)Math.Min(Res - 1, Math.Max(0, Js.Round(z / Cell)));
            return ix + iz * Res;
        }

        /// <summary>Высота земли в любой точке (билинейно между узлами сетки).</summary>
        public double HeightAt(double x, double z)
        {
            double fx = Math.Min(Res - 1.000001, Math.Max(0, x / Cell));
            double fz = Math.Min(Res - 1.000001, Math.Max(0, z / Cell));
            double flx = Math.Floor(fx);
            double flz = Math.Floor(fz);
            double ax = fx - flx;
            double az = fz - flz;
            int i = (int)flx + (int)flz * Res;
            var h = Heights;
            return Lerp(Lerp(h[i], h[i + 1], ax), Lerp(h[i + Res], h[i + Res + 1], ax), az);
        }

        /// <summary>Крутизна склона в градусах в ближайшем узле.</summary>
        public double SlopeAt(double x, double z) => SlopeAtIndex(ToIndex(x, z));

        /// <summary>Уровень воды в точке или null, если там суша.</summary>
        public double? WaterAt(double x, double z)
        {
            float w = Water[ToIndex(x, z)];
            return float.IsNaN(w) ? (double?)null : w;
        }

        /// <summary>Есть ли вода в точке (waterAt(...) !== null) — без выделения памяти.</summary>
        public bool IsWet(double x, double z) => !float.IsNaN(Water[ToIndex(x, z)]);

        /// <summary>Номер поверхности (индекс в area.surfaces) в точке.</summary>
        public int SurfaceAt(double x, double z) => Surface[ToIndex(x, z)];

        /// <summary>Метки земли в точке — по ним работают реакции заклинаний с миром.</summary>
        public List<string> TagsAt(Area area, double x, double z) => area.Surfaces[SurfaceAt(x, z)].Tags;

        /// <summary>
        /// Самый крутой подъём вдоль ломаной (в градусах), шагом step метров.
        /// Участки, где под ногами вода, пропускаются: там мост или брод.
        /// </summary>
        public double MaxPathSlope(Vec2[] points, out Vec2 at, double step = 1)
        {
            double worst = 0;
            at = points[0];
            for (int k = 1; k < points.Length; k++)
            {
                double ax = points[k - 1].X, az = points[k - 1].Z, bx = points[k].X, bz = points[k].Z;
                double len = Geo.Hypot(bx - ax, bz - az);
                int steps = (int)Math.Max(1, Math.Ceiling(len / step));
                for (int s = 0; s < steps; s++)
                {
                    double x0 = ax + ((bx - ax) * s) / steps;
                    double z0 = az + ((bz - az) * s) / steps;
                    double x1 = ax + ((bx - ax) * (s + 1)) / steps;
                    double z1 = az + ((bz - az) * (s + 1)) / steps;
                    if (IsWet(x0, z0) || IsWet(x1, z1)) continue;
                    double rise = Math.Abs(HeightAt(x1, z1) - HeightAt(x0, z0));
                    double slope = (Math.Atan(rise / (len / steps)) * 180) / Math.PI;
                    if (slope > worst)
                    {
                        worst = slope;
                        at = new Vec2(x0, z0);
                    }
                }
            }
            return worst;
        }
    }
}
