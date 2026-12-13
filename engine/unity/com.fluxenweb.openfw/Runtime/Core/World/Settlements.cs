// Поселения в мире — перенос функций src/world/settlement.ts: перевод из локальных координат поселения
// в мировые, участки в мире, проверка данных (те же сообщения) и expandSettlements — город становится
// обычными зонами, тропами, placed и точками области.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public static class Settlements
    {
        private const double Deg = Math.PI / 180;

        private static double Round3(double v) => Js.Round(v * 1000) / 1000;

        /// <summary>Перевод из локальных координат поселения в мировые (поворот против часовой сверху, округление до мм).</summary>
        public static Func<Vec2, Vec2> Transform(Settlement s)
        {
            double a = (s.Rot ?? 0) * Deg;
            double c = Math.Cos(a);
            double n = Math.Sin(a);
            double ox = s.At.X, oz = s.At.Z;
            // Ось x поворачивается в (cos, −sin), ось z — в (sin, cos): так же поворачивает three.js и Unity (вокруг y).
            return p => new Vec2(Round3(ox + p.X * c + p.Z * n), Round3(oz - p.X * n + p.Z * c));
        }

        private static MinMax LotSize(Lot lot) => lot.Size ?? new MinMax(double.NaN, double.NaN);

        /// <summary>Углы прямоугольника участка (локально): левый передний, правый передний, правый задний, левый задний.</summary>
        public static Vec2[] LotCorners(Lot lot)
        {
            var size = LotSize(lot);
            double w = size.Min, d = size.Max;
            double a = (lot.Rot ?? 0) * Deg;
            double c = Math.Cos(a);
            double n = Math.Sin(a);
            var local = new[] { new Vec2(-w / 2, d / 2), new Vec2(w / 2, d / 2), new Vec2(w / 2, -d / 2), new Vec2(-w / 2, -d / 2) };
            var out_ = new Vec2[4];
            for (int i = 0; i < 4; i++) out_[i] = new Vec2(lot.Center.X + local[i].X * c + local[i].Z * n, lot.Center.Z - local[i].X * n + local[i].Z * c);
            return out_;
        }

        /// <summary>Середина переднего края участка (там вход и табличка).</summary>
        private static Vec2 LotFront(Lot lot)
        {
            double a = (lot.Rot ?? 0) * Deg;
            double d = LotSize(lot).Max / 2;
            return new Vec2(lot.Center.X + d * Math.Sin(a), lot.Center.Z + d * Math.Cos(a));
        }

        private static Vec2[] Map(Vec2[] pts, Func<Vec2, Vec2> tf)
        {
            var out_ = new Vec2[pts.Length];
            for (int i = 0; i < pts.Length; i++) out_[i] = tf(pts[i]);
            return out_;
        }

        /// <summary>Проверка data/settlements.json. kinds — виды из props.json, surfaces — id поверхностей. Пустой список — всё хорошо.</summary>
        public static List<string> Validate(SettlementsData data, IEnumerable<string> kinds, IEnumerable<string> surfaces)
        {
            var problems = new List<string>();
            var kindSet = new HashSet<string>(kinds);
            var surfaceSet = new HashSet<string>(surfaces);
            var uses = new Dictionary<string, LotUse>();
            foreach (var u in data.Uses) uses[u.Id ?? "undefined"] = u;
            void NeedKind(string where, string k)
            {
                if (string.IsNullOrEmpty(k) || !kindSet.Contains(k)) problems.Add($"{where}: нет вида «{Js.Str(k)}» в props.json");
            }
            bool SizeOk(MinMax? s) => s.HasValue && s.Value.Min > 0 && s.Value.Max > 0;

            if (uses.Count != data.Uses.Count) problems.Add("uses: id назначений повторяются");
            foreach (var u in data.Uses)
            {
                if (!SizeOk(u.Size)) problems.Add($"Назначение «{Js.Str(u.Id)}»: size — [ширина, глубина] больше нуля");
            }
            NeedKind("marker.stake", data.MarkerStake);
            NeedKind("marker.sign", data.MarkerSign);
            if (data.LotSurface == null || !surfaceSet.Contains(data.LotSurface)) problems.Add($"lotSurface: нет поверхности «{Js.Str(data.LotSurface)}»");

            var ids = new HashSet<string>();
            foreach (var s in data.Settlements)
            {
                string where = $"Поселение «{Js.Str(s.Id)}»";
                if (!ids.Add(s.Id ?? "undefined")) problems.Add($"{where}: id повторяется");
                if (!s.AtValid) problems.Add($"{where}: at — [x, z]");

                foreach (var w in s.Walls)
                {
                    string ww = $"{where}, стена «{Js.Str(w.Id)}»";
                    NeedKind(ww, w.Kind);
                    NeedKind($"{ww}, башня", w.Tower);
                    NeedKind($"{ww}, арка ворот", w.GateKind);
                    if (!(w.Spacing > 0)) problems.Add($"{ww}: spacing больше нуля");
                    foreach (var run in w.Runs) if (!(run.Length >= 2)) problems.Add($"{ww}: в отрезке стены нужно хотя бы две точки");
                    foreach (var g in w.Gates) if (!(g.Width > 0)) problems.Add($"{ww}, ворота «{Js.Str(g.Id)}»: width больше нуля");
                }

                var lotIds = new HashSet<string>();
                var lots = s.Lots;
                foreach (var lot in lots)
                {
                    string lw = $"{where}, участок «{Js.Str(lot.Id)}»";
                    if (!lotIds.Add(lot.Id ?? "undefined")) problems.Add($"{lw}: id повторяется");
                    if (lot.Use == null || !uses.ContainsKey(lot.Use)) problems.Add($"{lw}: нет назначения «{Js.Str(lot.Use)}» в uses");
                    if (!SizeOk(lot.Size)) problems.Add($"{lw}: size — [ширина, глубина] больше нуля");
                    if (lot.Status != "built" && lot.Status != "reserved") problems.Add($"{lw}: status — \"built\" или \"reserved\"");
                    if (lot.Status == "built") NeedKind(lw, lot.Building);
                    if (!string.IsNullOrEmpty(lot.District) && !s.Zones.Exists(z => z.Id == lot.District)) problems.Add($"{lw}: нет квартала «{lot.District}»");
                }
                // Участки не налезают друг на друга (прямоугольники через разделяющие оси).
                var corners = new Vec2[lots.Count][];
                for (int i = 0; i < lots.Count; i++) corners[i] = LotCorners(lots[i]);
                for (int i = 0; i < lots.Count; i++)
                {
                    for (int j = i + 1; j < lots.Count; j++)
                    {
                        if (RectsOverlap(corners[i], corners[j])) problems.Add($"{where}: участки «{Js.Str(lots[i].Id)}» и «{Js.Str(lots[j].Id)}» налезают друг на друга");
                    }
                }
            }
            return problems;
        }

        /// <summary>Пересекаются ли два выпуклых четырёхугольника (теорема о разделяющей оси), с допуском 0,05 м.</summary>
        private static bool RectsOverlap(Vec2[] a, Vec2[] b)
        {
            foreach (var poly in new[] { a, b })
            {
                for (int i = 0; i < poly.Length; i++)
                {
                    var p1 = poly[i];
                    var p2 = poly[(i + 1) % poly.Length];
                    double nx = p2.Z - p1.Z;
                    double nz = p1.X - p2.X;
                    double len = Geo.Hypot(nx, nz);
                    if (len == 0 || double.IsNaN(len)) len = 1;
                    Project(a, nx, nz, out double amin, out double amax);
                    Project(b, nx, nz, out double bmin, out double bmax);
                    if (amax - 0.05 * len <= bmin || bmax - 0.05 * len <= amin) return false;
                }
            }
            return true;
        }

        private static void Project(Vec2[] pts, double nx, double nz, out double min, out double max)
        {
            min = double.PositiveInfinity;
            max = double.NegativeInfinity;
            foreach (var p in pts)
            {
                double v = p.X * nx + p.Z * nz;
                // Math.max(...)/Math.min(...) в JS: NaN заражает результат.
                if (double.IsNaN(v) || double.IsNaN(min)) { min = max = double.NaN; continue; }
                if (v < min) min = v;
                if (v > max) max = v;
            }
        }

        /// <summary>Участки всех поселений в мировых координатах.</summary>
        public static List<WorldLot> Lots(SettlementsData data)
        {
            var uses = new Dictionary<string, LotUse>();
            foreach (var u in data.Uses) uses[u.Id ?? "undefined"] = u;
            var out_ = new List<WorldLot>();
            foreach (var s in data.Settlements)
            {
                var tf = Transform(s);
                foreach (var lot in s.Lots)
                {
                    uses.TryGetValue(lot.Use ?? "undefined", out var use);
                    out_.Add(new WorldLot
                    {
                        Settlement = s.Id,
                        Id = lot.Id,
                        Use = lot.Use,
                        UseName = use?.Name ?? lot.Use,
                        Group = use?.Group ?? "",
                        Name = lot.Name ?? use?.Name ?? lot.Id,
                        Status = lot.Status,
                        Building = string.IsNullOrEmpty(lot.Building) ? null : lot.Building,
                        District = string.IsNullOrEmpty(lot.District) ? null : lot.District,
                        Center = tf(lot.Center),
                        Size = LotSize(lot),
                        Rot = (lot.Rot ?? 0) + (s.Rot ?? 0),
                        Corners = Map(LotCorners(lot), tf),
                        Note = string.IsNullOrEmpty(lot.Note) ? null : lot.Note,
                    });
                }
            }
            return out_;
        }

        /// <summary>
        /// Область вместе с поселениями: зоны, тропы, placed и точки поселений переведены в мировые координаты
        /// и добавлены в конец списков (зоны поселения ложатся поверх природных). Исходная область не меняется.
        /// </summary>
        public static Area Expand(Area area, SettlementsData data)
        {
            if (data == null || data.Settlements.Count == 0) return area;
            var out_ = area.CopyLists();
            var placed = out_.Placed;
            foreach (var s in data.Settlements)
            {
                var tf = Transform(s);
                double turn = s.Rot ?? 0;

                foreach (var z in s.Zones)
                {
                    var c = z.Copy();
                    if (z.Polygon != null) c.Polygon = new Polygon(Map(z.Polygon.Points, tf));
                    if (z.Circle != null) c.Circle = new Circle { Center = tf(z.Circle.Center), Radius = z.Circle.Radius };
                    if (z.LabelAt.HasValue) c.LabelAt = tf(z.LabelAt.Value);
                    out_.Zones.Add(c);
                }
                // Участки — зоны «как есть по высоте» (keep) без россыпи: свободный — голая земля под стройку,
                // построенный — без поверхности поверх квартала (рисуется кварталом), только чистый от деревьев.
                foreach (var lot in s.Lots)
                {
                    if (lot.Status != "reserved") continue;
                    out_.Zones.Add(new Zone
                    {
                        Id = $"lot_{Js.Str(s.Id)}_{Js.Str(lot.Id)}",
                        Name = lot.Name ?? lot.Id,
                        Surface = data.LotSurface,
                        ReliefName = "keep",
                        Relief = Relief.Keep,
                        Polygon = new Polygon(Map(LotCorners(lot), tf)),
                        Clear = true,
                    });
                }
                foreach (var r in s.Roads)
                {
                    var c = r.Copy();
                    c.Points = Map(r.Points, tf);
                    out_.Roads.Add(c);
                }

                foreach (var pl in s.Placed)
                {
                    var c = pl.Copy();
                    if (pl.Pos.HasValue)
                    {
                        c.Pos = tf(pl.Pos.Value);
                        c.Rot = (pl.Rot ?? 0) + turn;
                    }
                    if (pl.Along != null) c.Along = Map(pl.Along, tf);
                    placed.Add(c);
                }
                foreach (var w in s.Walls) ExpandWall(w, tf, turn, placed);
                foreach (var lot in s.Lots)
                {
                    double rot = (lot.Rot ?? 0) + turn;
                    if (lot.Status == "built" && !string.IsNullOrEmpty(lot.Building))
                    {
                        placed.Add(new Placed { Kind = lot.Building, Pos = tf(lot.Center), Rot = rot });
                    }
                    else if (lot.Status == "reserved")
                    {
                        foreach (var c in LotCorners(lot)) placed.Add(new Placed { Kind = data.MarkerStake, Pos = tf(c), Rot = rot });
                        placed.Add(new Placed { Kind = data.MarkerSign, Pos = tf(LotFront(lot)), Rot = rot });
                    }
                }
                foreach (var p in s.Points)
                {
                    var c = p.Copy();
                    c.Pos = tf(p.Pos);
                    if (p.Rot.HasValue) c.Rot = p.Rot.Value + turn;
                    if (p.Passage != null) c.Passage = new Passage { From = tf(p.Passage.From), To = tf(p.Passage.To) };
                    out_.Points.Add(c);
                }
            }
            return out_;
        }

        private static bool NearAny(List<Vec2> pts, Vec2 p, double r)
        {
            foreach (var q in pts) if (Geo.Hypot(q.X - p.X, q.Z - p.Z) < r) return true;
            return false;
        }

        /// <summary>Стена: ряды отрезков, башни на углах, арки ворот с башнями по бокам.</summary>
        private static void ExpandWall(Wall w, Func<Vec2, Vec2> tf, double turn, List<Placed> placed)
        {
            foreach (var run in w.Runs) placed.Add(new Placed { Kind = w.Kind, Along = Map(run, tf), Spacing = w.Spacing });
            // Башни на каждом углу всех отрезков (общие углы — одна башня).
            var towers = new List<Vec2>();
            foreach (var run in w.Runs)
            {
                foreach (var p in run) if (!NearAny(towers, p, 1)) towers.Add(p);
            }
            foreach (var p in towers) placed.Add(new Placed { Kind = w.Tower, Pos = tf(p), Rot = turn });
            foreach (var g in w.Gates)
            {
                double a = (g.Rot ?? 0) * Deg;
                double off = g.Width / 2 + 2.5; // башня шириной ~5 м стоит сразу за краем проезда
                double alongX = Math.Cos(a), alongZ = -Math.Sin(a);
                placed.Add(new Placed { Kind = w.GateKind, Pos = tf(g.Pos), Rot = (g.Rot ?? 0) + turn });
                for (int sgn = -1; sgn <= 1; sgn += 2)
                {
                    var at = new Vec2(g.Pos.X + alongX * off * sgn, g.Pos.Z + alongZ * off * sgn);
                    // Конец отрезка стены у ворот уже дал башню — вторую на то же место не ставим.
                    if (NearAny(towers, at, 1.5)) continue;
                    towers.Add(at);
                    placed.Add(new Placed { Kind = w.Tower, Pos = tf(at), Rot = (g.Rot ?? 0) + turn });
                }
            }
        }
    }
}
