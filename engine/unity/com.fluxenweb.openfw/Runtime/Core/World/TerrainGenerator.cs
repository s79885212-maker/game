// Генератор рельефа — перенос generateTerrain из src/world/terrain.ts: схема области + параметры → сетка высот,
// воды и поверхностей. Числа совпадают с TS: высоты считаются в double и хранятся во float (Float32Array),
// порядок сложений тот же. Быстрые отсевы (прямоугольники зон и рек, рёбра по клеткам, полосы многоугольников) —
// как в TS: тот же результат, только без перебора заведомо далёкого.
//
// Порядок построения:
//   1. высота основы (base) по шуму;
//   2. зоны по порядку плавно перекрывают высоту (у плато у линии обрыва — отвесная стена);
//   3. горы по краю;
//   4. лёгкое сглаживание, тропы врезаются в склоны;
//   5. реки прорезают русла, вода в руслах и в зонах relief "water";
//   6. поверхности: зоны (с рваными краями) → крутые склоны в скалу → тропы → вода.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    public static partial class TerrainGenerator
    {
        /// <summary>Свой номер шума для каждого типа рельефа, чтобы холмы и плато не повторяли друг друга.</summary>
        private const int SeedGentle = 1, SeedHills = 2, SeedPlateau = 3, SeedBorder = 4, SeedJitterX = 5, SeedJitterZ = 6, SeedMountains = 7;

        private static double Clamp01(double v) => v < 0 ? 0 : v > 1 ? 1 : v;
        private static double Smooth01(double v) => ZoneShape.Smooth01(v);
        private static double Lerp(double a, double b, double t) => a + (b - a) * t;

        private static int ReliefSeed(Relief r)
        {
            switch (r)
            {
                case Relief.Gentle: return SeedGentle;
                case Relief.Hills: return SeedHills;
                case Relief.Plateau: return SeedPlateau;
                default: return 0;
            }
        }

        private static double ReliefHeight(Relief relief, MinMax range, double x, double z, TerrainParams p)
        {
            double lo = range.Min, hi = range.Max;
            if (relief == Relief.Flat || relief == Relief.Water || relief == Relief.Keep) return (lo + hi) / 2;
            if (relief == Relief.Mountains)
            {
                // Гребни в целой степени (умножением, как в TS): острые хребты, широкие долины между ними.
                var m = p.NoiseMountains;
                double r = Noise.Ridged(x / m.Scale, z / m.Scale, p.Seed * 31 + SeedMountains, m.Octaves);
                double k = 1;
                for (int i = 0; i < m.Power; i++) k *= r;
                return lo + (hi - lo) * k;
            }
            var layer = p.Layer(relief);
            if (layer == null) throw new ArgumentException($"Неизвестный relief у зоны: {relief}");
            double n = Noise.Fbm(x / layer.Scale, z / layer.Scale, p.Seed * 31 + ReliefSeed(relief), layer.Octaves);
            return lo + (hi - lo) * Clamp01((n - 0.5) * p.NoiseContrast + 0.5);
        }

        /// <summary>Расстояние до края карты.</summary>
        private static double EdgeDistance(double x, double z, double size) => Math.Min(Math.Min(x, z), Math.Min(size - x, size - z));

        private static double BorderWeight(Area area, double x, double z)
        {
            double w = area.Border.Width;
            return Smooth01((w - EdgeDistance(x, z, area.Size)) / w);
        }

        private static void Smooth(float[] h, int res)
        {
            var src = (float[])h.Clone();
            for (int iz = 1; iz < res - 1; iz++)
            {
                for (int ix = 1; ix < res - 1; ix++)
                {
                    double s = 0;
                    for (int dz = -1; dz <= 1; dz++) for (int dx = -1; dx <= 1; dx++) s += src[ix + dx + (iz + dz) * res];
                    h[ix + iz * res] = (float)(s / 9);
                }
            }
        }

        /// <summary>Билинейная высота прямо из массива (во время генерации, когда Terrain ещё не собран).</summary>
        private static double SampleGrid(float[] h, int res, double cell, double x, double z)
        {
            double fx = Math.Min(res - 1.000001, Math.Max(0, x / cell));
            double fz = Math.Min(res - 1.000001, Math.Max(0, z / cell));
            double flx = Math.Floor(fx), flz = Math.Floor(fz);
            int i = (int)flx + (int)flz * res;
            double ax = fx - flx, az = fz - flz;
            return Lerp(Lerp(h[i], h[i + 1], ax), Lerp(h[i + res], h[i + res + 1], ax), az);
        }

        /// <summary>Общие буферы для врезки троп: лучшая точка профиля для узла (как Map в TS, но без выделений).</summary>
        private sealed class RoadScratch
        {
            public readonly double[] BestD2;
            public readonly int[] BestK;
            public readonly List<int> Touched = new List<int>();

            public RoadScratch(int n)
            {
                BestD2 = new double[n];
                BestK = new int[n];
                for (int i = 0; i < n; i++) BestK[i] = -1;
            }
        }

        /// <summary>
        /// Врезает тропу в рельеф. Высота вдоль тропы — рельеф, сглаженный так, чтобы уклон нигде не превышал
        /// maxSlope (проход вперёд и назад с ограничением шага). Полотно ровно по этому профилю, по бокам — откос.
        /// </summary>
        private static void GradeRoad(float[] h, int res, double cell, Road road, TerrainParams p, RoadScratch scratch)
        {
            // Профиль: точки через ~1 м с накопленной длиной.
            var sx = new List<double>();
            var sz = new List<double>();
            var ss = new List<double>();
            double s = 0;
            var pts = road.Points;
            for (int k = 1; k < pts.Length; k++)
            {
                double ax = pts[k - 1].X, az = pts[k - 1].Z, bx = pts[k].X, bz = pts[k].Z;
                double len = Geo.Hypot(bx - ax, bz - az);
                int steps = (int)Math.Max(1, Math.Ceiling(len));
                for (int j = k == 1 ? 0 : 1; j <= steps; j++)
                {
                    sx.Add(ax + ((bx - ax) * j) / steps);
                    sz.Add(az + ((bz - az) * j) / steps);
                    ss.Add(s + (len * j) / steps);
                }
                s += len;
            }
            int count = sx.Count;
            var prof = new double[count];
            for (int k = 0; k < count; k++) prof[k] = SampleGrid(h, res, cell, sx[k], sz[k]);
            double grade = Math.Tan((p.RoadMaxSlope * Math.PI) / 180);
            for (int k = 1; k < count; k++)
            {
                double ds = ss[k] - ss[k - 1];
                prof[k] = Math.Min(Math.Max(prof[k], prof[k - 1] - grade * ds), prof[k - 1] + grade * ds);
            }
            for (int k = count - 2; k >= 0; k--)
            {
                double ds = ss[k + 1] - ss[k];
                prof[k] = Math.Min(Math.Max(prof[k], prof[k + 1] - grade * ds), prof[k + 1] + grade * ds);
            }

            // Клетки рядом с тропой: каждая точка профиля «штампует» клетки в квадрате reach вокруг себя и запоминает,
            // ближе ли она прежней лучшей (при равенстве — более ранняя). Работа растёт с длиной тропы, а не с площадью.
            double half = road.Width / 2;
            double reach = half + p.RoadShoulder;
            double reach2 = reach * reach;
            var bestD2 = scratch.BestD2;
            var bestK = scratch.BestK;
            var touched = scratch.Touched;
            for (int k = 0; k < count; k++)
            {
                double qx = sx[k], qz = sz[k];
                int ix0 = (int)Math.Max(0, Math.Floor((qx - reach) / cell));
                int ix1 = (int)Math.Min(res - 1, Math.Ceiling((qx + reach) / cell));
                int iz0 = (int)Math.Max(0, Math.Floor((qz - reach) / cell));
                int iz1 = (int)Math.Min(res - 1, Math.Ceiling((qz + reach) / cell));
                for (int iz = iz0; iz <= iz1; iz++)
                {
                    double dz = qz - iz * cell;
                    for (int ix = ix0; ix <= ix1; ix++)
                    {
                        double dx = qx - ix * cell;
                        double d2 = dx * dx + dz * dz;
                        if (d2 >= reach2) continue;
                        int i = ix + iz * res;
                        if (bestK[i] < 0)
                        {
                            bestK[i] = k;
                            bestD2[i] = d2;
                            touched.Add(i);
                        }
                        else if (d2 < bestD2[i])
                        {
                            bestD2[i] = d2;
                            bestK[i] = k;
                        }
                    }
                }
            }
            foreach (int i in touched)
            {
                double d = Math.Sqrt(bestD2[i]);
                int k = bestK[i];
                bestK[i] = -1;
                if (d >= reach) continue;
                h[i] = (float)Lerp(prof[k], h[i], Smooth01((d - half) / p.RoadShoulder));
            }
            touched.Clear();
        }

        public static Terrain Generate(Area area, TerrainParams p)
        {
            int res = p.Resolution;
            double size = area.Size;
            double cell = size / (res - 1);
            int n = res * res;
            var heights = new float[n];
            var water = new float[n];
            for (int i = 0; i < n; i++) water[i] = float.NaN;
            var surface = new byte[n];

            // 1–3. Основа, зоны, горы по краю.
            double blo = area.Border.Height.Min, bhi = area.Border.Height.Max;
            var shapes = new List<ZoneShape>();
            foreach (var z in area.Zones) if (z.Relief != Relief.Keep && z.Height.HasValue) shapes.Add(ZoneShape.Prepare(z, area, p));
            var shapeArr = shapes.ToArray();
            var border = p.NoiseBorder;
            int borderSeed = p.Seed * 31 + SeedBorder;
            for (int iz = 0; iz < res; iz++)
            {
                double z = iz * cell;
                for (int ix = 0; ix < res; ix++)
                {
                    double x = ix * cell;
                    double h = ReliefHeight(area.Base.Relief, area.Base.Height, x, z, p);
                    foreach (var s in shapeArr)
                    {
                        double a = s.Weight(x, z, p.CliffBlend);
                        if (a > 0) h = Lerp(h, ReliefHeight(s.Zone.Relief, s.Zone.Height.Value, x, z, p), a);
                    }
                    double tb = BorderWeight(area, x, z);
                    if (tb > 0)
                    {
                        double r = Noise.Ridged(x / border.Scale, z / border.Scale, borderSeed, border.Octaves);
                        h = Lerp(h, blo + (bhi - blo) * r, tb);
                    }
                    heights[ix + iz * res] = (float)h;
                }
            }

            // 4. Сглаживание лесенки от сетки.
            for (int k = 0; k < p.SmoothPasses; k++) Smooth(heights, res);

            // 4б. Тропы врезаются в склоны (до рек: русло потом прорежет дорогу у моста).
            var scratch = new RoadScratch(n);
            foreach (var road in area.Roads) GradeRoad(heights, res, cell, road, p, scratch);

            // 5. Русла рек и вода; берега не круче bankSlope.
            var deck = BridgeDecks(area, res, cell, p.RiverBank + 2);
            CarveRivers(area, p, heights, water, res, cell, deck);
            FillWaterZones(area, heights, water, res, cell);
            LimitShores(area, heights, water, res, cell, p, deck);
            // Вода не может стоять ниже дна.
            for (int i = 0; i < n; i++) if (!float.IsNaN(water[i]) && water[i] <= heights[i]) water[i] = float.NaN;

            var t = new Terrain { Size = size, Res = res, Cell = cell, Heights = heights, Water = water, Surface = surface };
            PaintSurfaces(area, p, t);
            return t;
        }
    }
}
