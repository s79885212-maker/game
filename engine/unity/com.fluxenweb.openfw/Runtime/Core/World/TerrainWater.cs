// Вода в генераторе рельефа (src/world/terrain.ts): настилы мостов, русла рек, вода в зонах relief "water",
// пологие берега (limitShores) и поверхности (шаг 6).

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    public static partial class TerrainGenerator
    {
        private static int Lo(double v, double cell) => (int)Math.Max(0, Math.Floor(v / cell));
        private static int Hi(double v, double cell, int res) => (int)Math.Min(res - 1, Math.Ceiling(v / cell));

        /// <summary>
        /// Клетки под настилами мостов: полоса дороги с road.bridge шириной width/2 + 1 м — там, где она идёт над руслом
        /// (ближе половины ширины реки + bank). Остальная дорога — как обычно.
        /// </summary>
        private static byte[] BridgeDecks(Area area, int res, double cell, double bank)
        {
            var deck = new byte[res * res];
            foreach (var road in area.Roads)
            {
                if (road.Bridge != true) continue;
                double half = road.Width / 2 + 1;
                var b = Geo.BoxOf(road.Points, half);
                for (int iz = Lo(b.Z0, cell); iz <= Hi(b.Z1, cell, res); iz++)
                {
                    for (int ix = Lo(b.X0, cell); ix <= Hi(b.X1, cell, res); ix++)
                    {
                        double x = ix * cell, z = iz * cell;
                        if (Geo.PolylineDistance(x, z, road.Points) >= half) continue;
                        foreach (var r in area.Rivers)
                        {
                            if (Geo.PolylineDistance(x, z, r.Points) < r.Width / 2 + bank)
                            {
                                deck[ix + iz * res] = 1;
                                break;
                            }
                        }
                    }
                }
            }
            return deck;
        }

        /// <summary>Русла рек и вода в них. Под мостами (road.bridge) русло не режется: настил остаётся на высоте дороги.</summary>
        private static void CarveRivers(Area area, TerrainParams p, float[] heights, float[] water, int res, double cell, byte[] deck)
        {
            double bankTan = Math.Tan((p.RiverBankSlope * Math.PI) / 180);
            foreach (var river in area.Rivers)
            {
                double level = river.WaterLevel ?? area.WaterLevel;
                double half = river.Width / 2;
                double reach = half + p.RiverBank;
                var shallows = river.Shallows ?? new Vec2[0];
                // Только клетки в прямоугольнике русла с берегами — остальным река ничего не делает.
                var b = Geo.BoxOf(river.Points, reach);
                int ix0 = Lo(b.X0, cell), ix1 = Hi(b.X1, cell, res), iz0 = Lo(b.Z0, cell), iz1 = Hi(b.Z1, cell, res);
                for (int iz = iz0; iz <= iz1; iz++)
                {
                    for (int ix = ix0; ix <= ix1; ix++)
                    {
                        int i = ix + iz * res;
                        if (deck[i] != 0) continue;
                        double x = ix * cell, z = iz * cell;
                        double d = Geo.PolylineDistance(x, z, river.Points);
                        if (d >= reach) continue;
                        bool shallow = false;
                        foreach (var s in shallows)
                        {
                            if (Geo.Hypot(x - s.X, z - s.Z) < river.Width)
                            {
                                shallow = true;
                                break;
                            }
                        }
                        double depth = shallow ? p.RiverShallowDepth : river.Depth;
                        double target;
                        if (d < half)
                        {
                            // Дно: самое глубокое посередине, у кромки — чуть ниже воды и почти ровно (S-кривая).
                            double k = Smooth01(1 - d / half);
                            target = level - p.RiverShoreAbove - (depth - p.RiverShoreAbove) * k;
                            water[i] = float.IsNaN(water[i]) ? (float)level : (float)Math.Max(water[i], level);
                        }
                        else
                        {
                            // Берег: не круче bankSlope от кромки воды; срезаем только то, что выше этого склона.
                            target = level + p.RiverShoreAbove + (d - half) * bankTan;
                        }
                        heights[i] = (float)Math.Min(heights[i], target);
                    }
                }
            }
        }

        /// <summary>Вода в зонах relief "water" — там, где земля ниже уровня воды области.</summary>
        private static void FillWaterZones(Area area, float[] heights, float[] water, int res, double cell)
        {
            foreach (var zone in area.Zones)
            {
                if (zone.Relief != Relief.Water) continue;
                var b = Geo.ZoneBox(zone);
                for (int iz = Lo(b.Z0, cell); iz <= Hi(b.Z1, cell, res); iz++)
                {
                    for (int ix = Lo(b.X0, cell); ix <= Hi(b.X1, cell, res); ix++)
                    {
                        int i = ix + iz * res;
                        double x = ix * cell, z = iz * cell;
                        // insideDistance > 0 только внутри зоны: сначала дешёвая проверка «внутри», потом расстояние.
                        if (heights[i] < area.WaterLevel && Geo.InZone(x, z, zone) && Geo.InsideDistance(zone, x, z) > 0) water[i] = (float)area.WaterLevel;
                    }
                }
            }
        }

        /// <summary>
        /// Расстояние (м) от каждой клетки до ближайшей клетки набора from и уровень воды той клетки.
        /// Два прохода «фаской» по сетке (соседи по стороне и по диагонали). Массивы float — как Float32Array в TS.
        /// </summary>
        private static void DistanceTo(Func<int, bool> from, float[] level, int res, double cell, out float[] dist, out float[] lvl)
        {
            int n = res * res;
            var dd = new float[n];
            var ll = new float[n];
            for (int i = 0; i < n; i++)
            {
                dd[i] = from(i) ? 0 : float.PositiveInfinity;
                ll[i] = level[i];
            }
            double diag = cell * Math.Sqrt(2);
            void Relax(int i, int jx, int jz, double w)
            {
                if (jx < 0 || jz < 0 || jx >= res || jz >= res) return;
                int j = jx + jz * res;
                double cand = dd[j] + w;
                if (cand < dd[i])
                {
                    dd[i] = (float)cand;
                    ll[i] = ll[j];
                }
            }
            for (int iz = 0; iz < res; iz++)
            {
                for (int ix = 0; ix < res; ix++)
                {
                    int i = ix + iz * res;
                    Relax(i, ix - 1, iz, cell);
                    Relax(i, ix - 1, iz - 1, diag);
                    Relax(i, ix, iz - 1, cell);
                    Relax(i, ix + 1, iz - 1, diag);
                }
            }
            for (int iz = res - 1; iz >= 0; iz--)
            {
                for (int ix = res - 1; ix >= 0; ix--)
                {
                    int i = ix + iz * res;
                    Relax(i, ix + 1, iz, cell);
                    Relax(i, ix + 1, iz + 1, diag);
                    Relax(i, ix, iz + 1, cell);
                    Relax(i, ix - 1, iz + 1, diag);
                }
            }
            dist = dd;
            lvl = ll;
        }

        /// <summary>
        /// Берега любой воды не круче river.bankSlope: сушу у кромки срезаем по этому склону, дно у кромки поднимаем
        /// до пологого. Иначе герой спустится к воде и не выберется. У обрывов не трогаем — там стена нужна.
        /// </summary>
        private static void LimitShores(Area area, float[] heights, float[] water, int res, double cell, TerrainParams p, byte[] deck)
        {
            double tan = Math.Tan((p.RiverBankSlope * Math.PI) / 180);
            bool Wet(int i) => !float.IsNaN(water[i]) && water[i] > heights[i];
            DistanceTo(Wet, water, res, cell, out var outDist, out var outLvl); // от суши до воды
            DistanceTo(i => !Wet(i), water, res, cell, out var inDist, out _); // от воды до суши
            double cliffGap = p.CliffEdgeTolerance + 6;
            bool NearCliff(int i)
            {
                double x = (i % res) * cell, z = (i / res) * cell;
                foreach (var c in area.Cliffs) if (Geo.PolylineDistance(x, z, c.Points) < cliffGap) return true;
                return false;
            }
            // Кромка воды лежит посередине между последним сухим и первым мокрым узлом — расстояния считаем от неё.
            double edge = cell / 2;
            int n = res * res;
            for (int i = 0; i < n; i++)
            {
                if (deck[i] != 0) continue; // настил моста — не берег
                if (Wet(i))
                {
                    double floor = water[i] - (inDist[i] - edge) * tan;
                    if (heights[i] < floor && !NearCliff(i)) heights[i] = (float)floor;
                }
                else if (outDist[i] < p.RiverBank)
                {
                    double ceil = outLvl[i] + (outDist[i] - edge) * tan;
                    if (heights[i] > ceil && !NearCliff(i)) heights[i] = (float)ceil;
                }
            }
        }

        /// <summary>6. Поверхности: зоны с рваными краями → крутые склоны и горы в скалу → тропы → вода.</summary>
        private static void PaintSurfaces(Area area, TerrainParams p, Terrain t)
        {
            int res = t.Res;
            double cell = t.Cell;
            var ids = new Dictionary<string, int>();
            for (int k = 0; k < area.Surfaces.Count; k++) ids[area.Surfaces[k].Id] = k;
            int Id(string s) => s != null && ids.TryGetValue(s, out var v) ? v : -1;
            int rock = Id(area.Border.Surface);
            int earth = Id("earth");
            int waterSurf = Id("water");
            int baseSurf = Id(area.Base.Surface);
            int shore = Id(p.SurfaceShore);
            if (shore < 0) shore = baseSurf;
            double js = p.SurfaceJitterScale;
            int seedX = p.Seed * 31 + SeedJitterX, seedZ = p.Seed * 31 + SeedJitterZ;

            var zones = area.Zones.ToArray();
            var zoneBoxes = new Box[zones.Length];
            var zoneSurf = new int[zones.Length];
            for (int k = 0; k < zones.Length; k++)
            {
                zoneBoxes[k] = Geo.ZoneBox(zones[k]);
                zoneSurf[k] = Id(zones[k].Surface);
            }
            var roads = area.Roads.ToArray();
            var roadSurface = new int[roads.Length];
            var roadBoxes = new Box[roads.Length];
            for (int k = 0; k < roads.Length; k++)
            {
                int rs = roads[k].Surface != null ? Id(roads[k].Surface) : -1;
                roadSurface[k] = rs >= 0 ? rs : earth;
                roadBoxes[k] = Geo.BoxOf(roads[k].Points, roads[k].Width / 2);
            }

            var water = t.Water;
            for (int iz = 0; iz < res; iz++)
            {
                double z = iz * cell;
                for (int ix = 0; ix < res; ix++)
                {
                    double x = ix * cell;
                    int i = ix + iz * res;
                    // Рваные края зон: проверяем зону в слегка сдвинутой точке.
                    double jx = x + (Noise.ValueNoise(x / js, z / js, seedX) - 0.5) * 2 * p.SurfaceJitter;
                    double jz = z + (Noise.ValueNoise(x / js, z / js, seedZ) - 0.5) * 2 * p.SurfaceJitter;
                    int s = baseSurf;
                    Zone top = null;
                    for (int k = 0; k < zones.Length; k++)
                    {
                        if (zoneBoxes[k].Contains(jx, jz) && Geo.InZone(jx, jz, zones[k]))
                        {
                            s = zoneSurf[k];
                            top = zones[k];
                        }
                    }
                    if ((top == null || top.Relief != Relief.Keep) && (t.SlopeAtIndex(i) > p.SurfaceRockSlope || BorderWeight(area, x, z) > 0.5)) s = rock;
                    if (earth >= 0)
                    {
                        for (int k = 0; k < roads.Length; k++)
                        {
                            if (roadBoxes[k].Contains(x, z) && Geo.PolylineDistance(x, z, roads[k].Points) < roads[k].Width / 2) s = roadSurface[k];
                        }
                    }
                    if (waterSurf >= 0)
                    {
                        if (!float.IsNaN(water[i])) s = waterSurf;
                        else if (s == waterSurf) s = shore; // зона «вода», а здесь сухо — берег
                    }
                    t.Surface[i] = (byte)(s < 0 ? 0 : s & 255);
                }
            }
        }
    }
}
