// Расстановка объектов мира — перенос placeProps из src/world/props.ts:
//   1) model у точки — объект на месте точки;
//   2) placed — поставлены руками (дома, ряды стен вдоль линии);
//   3) россыпь по поверхностям: карта бьётся на клетки, в клетке не больше одного объекта в случайном месте;
//   4) рощицы (groves): группы вокруг центра по типу места — у воды, на бугре, на склоне; россыпь их обходит.
// Случайность — тот же целочисленный хеш (Noise.Hash), что и в TS: один seed — те же объекты.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    public static class PropPlacer
    {
        private const double Deg = Math.PI / 180;

        private static double Clamp01(double v) => v < 0 ? 0 : v > 1 ? 1 : v;

        /// <summary>
        /// Высота основания: самая низкая земля под объектом (центр и четыре точки на радиусе),
        /// чтобы на склоне низ не висел в воздухе. Над водой — уровень воды.
        /// </summary>
        public static double BaseHeight(Terrain t, double x, double z, double r)
        {
            double h = t.HeightAt(x, z);
            h = Math.Min(h, t.HeightAt(x + r, z + 0));
            h = Math.Min(h, t.HeightAt(x + -r, z + 0));
            h = Math.Min(h, t.HeightAt(x + 0, z + r));
            h = Math.Min(h, t.HeightAt(x + 0, z + -r));
            var w = t.WaterAt(x, z);
            return w.HasValue ? Math.Max(h, w.Value) : h;
        }

        public struct Spot
        {
            public double X, Z, Rot;
        }

        /// <summary>Места ряда вдоль ломаной через spacing метров, от первой точки до последней; поворот — вдоль отрезка.</summary>
        public static List<Spot> AlongLine(Vec2[] points, double spacing)
        {
            var out_ = new List<Spot>();
            double next = 0; // где стоит следующий объект, м от начала текущего отрезка
            for (int k = 1; k < points.Length; k++)
            {
                double ax = points[k - 1].X, az = points[k - 1].Z, bx = points[k].X, bz = points[k].Z;
                double len = Geo.Hypot(bx - ax, bz - az);
                if (len == 0 || double.IsNaN(len)) continue;
                double rot = Math.Atan2(-(bz - az), bx - ax);
                for (; next <= len + 1e-6; next += spacing) out_.Add(new Spot { X = ax + ((bx - ax) * next) / len, Z = az + ((bz - az) * next) / len, Rot = rot });
                next -= len;
            }
            var lp = points[points.Length - 1];
            if (out_.Count > 0)
            {
                var last = out_[out_.Count - 1];
                if (Geo.Hypot(last.X - lp.X, last.Z - lp.Z) > spacing / 2) out_.Add(new Spot { X = lp.X, Z = lp.Z, Rot = last.Rot });
            }
            return out_;
        }

        /// <summary>Пятна рощ и полян: множитель вероятности от 1 − strength до 1 + strength.</summary>
        private static double ClumpFactor(PropsParams p, double x, double z)
        {
            double scale = p.ClumpScale, strength = p.ClumpStrength;
            double n = (Noise.ValueNoise(x / scale, z / scale, p.Seed + 7) * 2 + Noise.ValueNoise((x / scale) * 2.3, (z / scale) * 2.3, p.Seed + 8)) / 3;
            return 1 + strength * (2 * Clamp01((n - 0.5) * 2.5 + 0.5) - 1);
        }

        private static Dictionary<string, PropKind> KindMap(PropsParams p)
        {
            var kinds = new Dictionary<string, PropKind>();
            foreach (var k in p.Kinds) kinds[k.Id] = k;
            return kinds;
        }

        private static PropKind Need(Dictionary<string, PropKind> kinds, string id)
        {
            if (id != null && kinds.TryGetValue(id, out var k)) return k;
            throw new ArgumentException($"Нет вида «{id}» в props.json");
        }

        /// <summary>Самый большой радиус «твёрдой» части среди видов — запас для поиска соседей.</summary>
        public static double MaxSolidRadius(PropsParams p)
        {
            double m = 0;
            foreach (var k in p.Kinds) m = Math.Max(m, k.Radius * k.Scale.Max);
            return m;
        }

        /// <summary>Все объекты области: на точках, поставленные руками и россыпь.</summary>
        public static List<Prop> Place(Area area, Terrain t, PropsParams p)
        {
            var kinds = KindMap(p);
            var fixed_ = new List<Prop>();

            foreach (var pt in area.Points)
            {
                if (string.IsNullOrEmpty(pt.Model)) continue;
                double x = pt.Pos.X, z = pt.Pos.Z;
                fixed_.Add(new Prop { Kind = pt.Model, X = x, Z = z, Y = pt.Y ?? BaseHeight(t, x, z, 0), Rot = (pt.Rot ?? 0) * Deg, Scale = 1, From = "point", Point = pt.Id });
            }
            foreach (var pl in area.Placed ?? new List<Placed>())
            {
                var k = Need(kinds, pl.Kind);
                var spots = pl.Along != null
                    ? AlongLine(pl.Along, pl.Spacing ?? double.NaN)
                    : new List<Spot> { new Spot { X = pl.Pos.Value.X, Z = pl.Pos.Value.Z, Rot = (pl.Rot ?? 0) * Deg } };
                foreach (var s in spots) fixed_.Add(new Prop { Kind = pl.Kind, X = s.X, Z = s.Z, Y = BaseHeight(t, s.X, s.Z, Math.Max(0.3, k.Radius)), Rot = s.Rot, Scale = 1, From = "placed" });
            }

            var surfaceIndex = new Dictionary<string, int>();
            for (int i = 0; i < area.Surfaces.Count; i++) surfaceIndex[area.Surfaces[i].Id] = i;
            var clearZones = new List<Zone>();
            foreach (var z in area.Zones) if (z.Clear == true || p.ClearZones.Contains(z.Id)) clearZones.Add(z);
            double roadMargin = p.ClearRoadMargin, pointRadius = p.ClearPointRadius, maxSlope = p.ClearMaxSlope, waterMargin = p.ClearWaterMargin;
            bool Dry(double x, double z) =>
                !t.IsWet(x, z) && !t.IsWet(x + waterMargin, z + 0) && !t.IsWet(x + -waterMargin, z + 0) && !t.IsWet(x + 0, z + waterMargin) && !t.IsWet(x + 0, z + -waterMargin);

            // Быстрый отсев для большой карты: прямоугольники троп и чистых зон, сетка поставленных объектов.
            double maxSize = MaxSolidRadius(p);
            var roads = area.Roads.ToArray();
            var roadBoxes = new Box[roads.Length];
            for (int k = 0; k < roads.Length; k++) roadBoxes[k] = Geo.BoxOf(roads[k].Points, roads[k].Width / 2 + roadMargin + maxSize);
            var clearBoxes = new Box[clearZones.Count];
            for (int k = 0; k < clearZones.Count; k++) clearBoxes[k] = Geo.ZoneBox(clearZones[k]);
            var fixedIndex = new PropIndex(fixed_, 16);
            var fixedRadius = new Dictionary<Prop, double>();
            double fixedReach = 0;
            foreach (var f in fixed_)
            {
                double r = Need(kinds, f.Kind).Radius * f.Scale;
                fixedRadius[f] = r;
                fixedReach = Math.Max(fixedReach, r);
            }
            fixedReach += maxSize + 1.5;
            var near = new List<Prop>();

            // Общие запреты россыпи и рощиц: круча, вода, тропа, точка, чистая зона, поставленный объект рядом.
            bool Blocked(double x, double z, double size)
            {
                if (t.SlopeAt(x, z) > maxSlope || !Dry(x, z)) return true;
                if (NearRoad(roads, roadBoxes, x, z, roadMargin, size)) return true;
                if (NearPoint(area.Points, x, z, pointRadius)) return true;
                if (InClearZone(clearZones, clearBoxes, x, z)) return true;
                fixedIndex.Near(x, z, fixedReach, near);
                foreach (var f in near) if (Geo.Hypot(x - f.X, z - f.Z) < fixedRadius[f] + size + 1.5) return true;
                return false;
            }

            var groved = PlaceGroves(area, t, p, kinds, surfaceIndex, Blocked);
            var groveIndex = new PropIndex(groved, 16);
            double groveReach = maxSize * 2 + 1.5;

            var scattered = new List<Prop>();
            for (int r = 0; r < p.Scatter.Count; r++)
            {
                var rule = p.Scatter[r];
                if (!surfaceIndex.TryGetValue(rule.Surface, out int si)) continue;
                var items = rule.Items;
                var itemKinds = new PropKind[items.Count];
                for (int k = 0; k < items.Count; k++) itemKinds[k] = Need(kinds, items[k].Key);
                int seed = p.Seed * 1000 + r * 17;
                int n = (int)Math.Ceiling(area.Size / rule.Cell);
                for (int iz = 0; iz < n; iz++)
                {
                    for (int ix = 0; ix < n; ix++)
                    {
                        // Случайное место внутри клетки (с отступом, чтобы соседи не слипались).
                        double x = (ix + 0.1 + 0.8 * Noise.Hash(ix, iz, seed)) * rule.Cell;
                        double z = (iz + 0.1 + 0.8 * Noise.Hash(ix, iz, seed + 1)) * rule.Cell;
                        if (x >= area.Size || z >= area.Size || t.SurfaceAt(x, z) != si) continue;

                        // Какой вид (или пусто): вероятности × пятна рощ.
                        double clump = ClumpFactor(p, x, z);
                        double roll = Noise.Hash(ix, iz, seed + 2);
                        double acc = 0;
                        PropKind kind = null;
                        for (int k = 0; k < items.Count; k++)
                        {
                            acc += items[k].Value * clump;
                            if (roll < acc)
                            {
                                kind = itemKinds[k];
                                break;
                            }
                        }
                        if (kind == null) continue;
                        double scale = kind.Scale.Min + (kind.Scale.Max - kind.Scale.Min) * Noise.Hash(ix, iz, seed + 3);
                        double size = kind.Radius * scale;

                        if (Blocked(x, z, size)) continue;
                        groveIndex.Near(x, z, groveReach, near);
                        bool blocked = false;
                        foreach (var g in near)
                        {
                            if (Geo.Hypot(x - g.X, z - g.Z) < Need(kinds, g.Kind).Radius * g.Scale + size + 1.5)
                            {
                                blocked = true;
                                break;
                            }
                        }
                        if (blocked) continue;

                        scattered.Add(new Prop
                        {
                            Kind = kind.Id,
                            X = x,
                            Z = z,
                            Y = BaseHeight(t, x, z, Math.Max(0.3, size)),
                            Rot = Noise.Hash(ix, iz, seed + 4) * Math.PI * 2,
                            Scale = scale,
                            From = "scatter",
                        });
                    }
                }
            }
            // Рощицы — после россыпи: первые объекты россыпи идут сразу за поставленными (на этом стоят сверки).
            fixed_.AddRange(scattered);
            fixed_.AddRange(groved);
            return fixed_;
        }

        /// <summary>Восемь направлений по кругу (без тригонометрии — одинаково в TS и C#).</summary>
        private static readonly double[,] Dirs8 =
        {
            { 1, 0 }, { 0.7071067811865476, 0.7071067811865476 }, { 0, 1 }, { -0.7071067811865476, 0.7071067811865476 },
            { -1, 0 }, { -0.7071067811865476, -0.7071067811865476 }, { 0, -1 }, { 0.7071067811865476, -0.7071067811865476 },
        };

        /// <summary>Подходит ли место рощице: у воды, на бугре, на ровном или на склоне — как сказано в where.</summary>
        public static bool GroveFits(Terrain t, GroveType g, double x, double z)
        {
            if (g.MaxSlope.HasValue && t.SlopeAt(x, z) > g.MaxSlope.Value) return false;
            if (g.MinSlope.HasValue && t.SlopeAt(x, z) < g.MinSlope.Value) return false;
            if (g.Rise.HasValue)
            {
                double r = g.Radius * 1.5;
                double around = (t.HeightAt(x + r, z) + t.HeightAt(x - r, z) + t.HeightAt(x, z + r) + t.HeightAt(x, z - r)) / 4;
                if (t.HeightAt(x, z) - around < g.Rise.Value) return false;
            }
            if (g.Water.HasValue)
            {
                bool wet = false;
                for (double d = 4; d <= g.Water.Value && !wet; d += 4)
                {
                    for (int k = 0; k < 8; k++)
                    {
                        if (t.IsWet(x + Dirs8[k, 0] * d, z + Dirs8[k, 1] * d))
                        {
                            wet = true;
                            break;
                        }
                    }
                }
                if (!wet) return false;
            }
            return true;
        }

        /// <summary>
        /// Рощицы — перенос placeGroves из src/world/props.ts: сетка на поверхности, тип среди подходящих месту по весу,
        /// объекты по кольцам вокруг центра с теми же запретами, что у россыпи, и без наездов на соседей.
        /// </summary>
        private static List<Prop> PlaceGroves(Area area, Terrain t, PropsParams p, Dictionary<string, PropKind> kinds,
            Dictionary<string, int> surfaceIndex, Func<double, double, double, bool> blocked)
        {
            var out_ = new List<Prop>();
            var types = new Dictionary<string, GroveType>();
            foreach (var g in p.GroveTypes) types[g.Id] = g;
            const double Cell = 8;
            var grid = new Dictionary<long, List<Prop>>();
            long Key(long cx, long cz) => cx * 100003 + cz;
            double maxR = MaxSolidRadius(p);

            bool Free(double x, double z, double size)
            {
                double reach = size + maxR + 1.5;
                for (long cz = (long)Math.Floor((z - reach) / Cell); cz <= (long)Math.Floor((z + reach) / Cell); cz++)
                {
                    for (long cx = (long)Math.Floor((x - reach) / Cell); cx <= (long)Math.Floor((x + reach) / Cell); cx++)
                    {
                        if (!grid.TryGetValue(Key(cx, cz), out var list)) continue;
                        foreach (var q in list)
                        {
                            double qs = Need(kinds, q.Kind).Radius * q.Scale;
                            if (Geo.Hypot(x - q.X, z - q.Z) < qs + size + (qs > 0 && size > 0 ? 1.5 : 0.9)) return false;
                        }
                    }
                }
                return true;
            }

            var fit = new List<GroveType>();
            for (int r = 0; r < p.Groves.Count; r++)
            {
                var rule = p.Groves[r];
                if (!surfaceIndex.TryGetValue(rule.Surface, out int si)) continue;
                var list = new List<GroveType>();
                foreach (var id in rule.Types) list.Add(types[id]);
                int seed = p.Seed * 1000 + 5000 + r * 1009;
                int n = (int)Math.Ceiling(area.Size / rule.Cell);
                for (int iz = 0; iz < n; iz++)
                {
                    for (int ix = 0; ix < n; ix++)
                    {
                        double cx = (ix + 0.2 + 0.6 * Noise.Hash(ix, iz, seed)) * rule.Cell;
                        double cz = (iz + 0.2 + 0.6 * Noise.Hash(ix, iz, seed + 1)) * rule.Cell;
                        if (cx >= area.Size || cz >= area.Size || t.SurfaceAt(cx, cz) != si) continue;
                        if (Noise.Hash(ix, iz, seed + 2) >= rule.Chance * ClumpFactor(p, cx, cz)) continue;
                        fit.Clear();
                        double total = 0;
                        foreach (var c in list)
                        {
                            if (!GroveFits(t, c, cx, cz)) continue;
                            fit.Add(c);
                            total += c.Weight;
                        }
                        if (fit.Count == 0) continue;
                        double roll = Noise.Hash(ix, iz, seed + 3) * total;
                        var g = fit[fit.Count - 1];
                        foreach (var c in fit)
                        {
                            if (roll < c.Weight)
                            {
                                g = c;
                                break;
                            }
                            roll -= c.Weight;
                        }
                        for (int j = 0; j < g.Items.Count; j++)
                        {
                            var it = g.Items[j];
                            var k = Need(kinds, it.Kind);
                            int lo = it.CountMin, hi = it.CountMax;
                            int s0 = seed + 10 + j * 97;
                            int count = lo + Math.Min(hi - lo, (int)Math.Floor(Noise.Hash(ix, iz, s0) * (hi - lo + 1)));
                            for (int m = 0; m < count; m++)
                            {
                                int s = s0 + 1 + m * 5;
                                double a = Noise.Hash(ix, iz, s) * Math.PI * 2;
                                double d = g.Radius * (it.RingFrom + (it.RingTo - it.RingFrom) * Math.Sqrt(Noise.Hash(ix, iz, s + 1)));
                                double x = cx + Math.Cos(a) * d;
                                double z = cz + Math.Sin(a) * d;
                                if (x < 0 || z < 0 || x >= area.Size || z >= area.Size || t.SurfaceAt(x, z) != si) continue;
                                double scale = k.Scale.Min + (k.Scale.Max - k.Scale.Min) * (it.SizeFrom + (it.SizeTo - it.SizeFrom) * Noise.Hash(ix, iz, s + 2));
                                double size = k.Radius * scale;
                                if (blocked(x, z, size) || !Free(x, z, size)) continue;
                                var pr = new Prop
                                {
                                    Kind = k.Id,
                                    X = x,
                                    Z = z,
                                    Y = BaseHeight(t, x, z, Math.Max(0.3, size)),
                                    Rot = Noise.Hash(ix, iz, s + 3) * Math.PI * 2,
                                    Scale = scale,
                                    From = "scatter",
                                };
                                out_.Add(pr);
                                long gk = Key((long)Math.Floor(x / Cell), (long)Math.Floor(z / Cell));
                                if (!grid.TryGetValue(gk, out var cellList)) grid[gk] = cellList = new List<Prop>();
                                cellList.Add(pr);
                            }
                        }
                    }
                }
            }
            return out_;
        }

        private static bool NearRoad(Road[] roads, Box[] boxes, double x, double z, double margin, double size)
        {
            for (int k = 0; k < roads.Length; k++)
            {
                if (boxes[k].Contains(x, z) && Geo.PolylineDistance(x, z, roads[k].Points) < roads[k].Width / 2 + margin + size) return true;
            }
            return false;
        }

        private static bool NearPoint(List<AreaPoint> points, double x, double z, double radius)
        {
            foreach (var pt in points) if (Geo.Hypot(x - pt.Pos.X, z - pt.Pos.Z) < radius) return true;
            return false;
        }

        private static bool InClearZone(List<Zone> zones, Box[] boxes, double x, double z)
        {
            for (int k = 0; k < zones.Count; k++) if (boxes[k].Contains(x, z) && Geo.InZone(x, z, zones[k])) return true;
            return false;
        }
    }
}
