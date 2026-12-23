// Где живут существа — перенос src/world/creatures.ts (placeCreatures) бит в бит:
// стада росоленей у рощиц, мохоспины на нагорье, рои рунных мотыльков у мест руны.
// Логика — docs/world/creatures.md, числа — data/creatures.json. Волки и болотники — враги, их ставят лагеря combat.json.
// Сверка с эталоном TypeScript: build/golden/world.json → creatures (npm run golden:world), тест WorldGoldenTests.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class CreatureLod
    {
        public double H, Tris, Distance, Budget;
        public string Detail;
    }

    public sealed class SpeciesData
    {
        public string Id, Name, File;
        /// <summary>Вид врага в combat.json, которого модель заменяет; null — мирное существо.</summary>
        public string Enemy;
        public double Height;
        public List<CreatureLod> Lods = new List<CreatureLod>();
    }

    /// <summary>Чего стаду сторониться: точки (Point) или поверхности (Surface) ближе Radius.</summary>
    public sealed class AvoidRule
    {
        public string Point, Surface;
        public double Radius;
    }

    public sealed class HerdRule
    {
        public string Species;
        public List<string> Surfaces = new List<string>();
        public double Cell, Chance, Spread, MinGap, MaxSlope;
        public int SizeMin, SizeMax, Max;
        public List<string> NearKinds;
        public double NearRadius;
        public int NearMin;
        public double? Water;
        /// <summary>Только в кольце [от, до] м вокруг точки области; null — где угодно.</summary>
        public string AroundPoint;
        public double AroundFrom, AroundTo;
        public List<AvoidRule> Avoid = new List<AvoidRule>();
    }

    public sealed class SwarmRule
    {
        public List<string> Kinds = new List<string>();
        public int CountMin, CountMax, Max;
        public double Radius, HeightMin, HeightMax, MinGap;
    }

    public sealed class CreaturesData
    {
        public int Seed;
        public Dictionary<string, SpeciesData> Species = new Dictionary<string, SpeciesData>();
        public List<HerdRule> Herds = new List<HerdRule>();
        public SwarmRule Swarms = new SwarmRule();

        public static CreaturesData FromJson(Json j)
        {
            var d = new CreaturesData { Seed = (int)j["seed"].AsNumber };
            foreach (var kv in j["species"].Entries)
            {
                if (kv.Key.StartsWith("_")) continue;
                var s = kv.Value;
                var sp = new SpeciesData
                {
                    Id = kv.Key,
                    Name = s["name"].AsString,
                    File = s["file"].AsString,
                    Enemy = s["enemy"].AsString,
                    Height = JsonGet.Num(s["height"]),
                };
                foreach (var l in s["lods"].Items)
                {
                    sp.Lods.Add(new CreatureLod { H = JsonGet.Num(l["h"]), Tris = JsonGet.Num(l["tris"]), Distance = JsonGet.Num(l["distance"]), Budget = JsonGet.Num(l["budget"]), Detail = l["detail"].AsString });
                }
                d.Species[kv.Key] = sp;
            }
            foreach (var h in j["herds"].Items)
            {
                var r = new HerdRule
                {
                    Species = h["species"].AsString,
                    Surfaces = JsonGet.Strings(h["surfaces"]),
                    Cell = JsonGet.Num(h["cell"]),
                    Chance = JsonGet.Num(h["chance"]),
                    SizeMin = (int)h["size"][0].AsNumber,
                    SizeMax = (int)h["size"][1].AsNumber,
                    Spread = JsonGet.Num(h["spread"]),
                    MinGap = JsonGet.Num(h["minGap"]),
                    MaxSlope = JsonGet.Num(h["maxSlope"]),
                    Max = (int)h["max"].AsNumber,
                    Water = JsonGet.OptNum(h["water"]),
                };
                var near = h["near"];
                if (near.IsObject)
                {
                    r.NearKinds = JsonGet.Strings(near["kinds"]);
                    r.NearRadius = JsonGet.Num(near["radius"]);
                    r.NearMin = (int)near["min"].AsNumber;
                }
                var around = h["around"];
                if (around.IsObject)
                {
                    r.AroundPoint = around["point"].AsString;
                    r.AroundFrom = JsonGet.Num(around["radius"][0]);
                    r.AroundTo = JsonGet.Num(around["radius"][1]);
                }
                foreach (var a in h["avoid"].Items)
                {
                    r.Avoid.Add(new AvoidRule { Point = a["point"].AsString, Surface = a["surface"].AsString, Radius = JsonGet.Num(a["radius"]) });
                }
                d.Herds.Add(r);
            }
            var w = j["swarms"];
            d.Swarms = new SwarmRule
            {
                Kinds = JsonGet.Strings(w["kinds"]),
                CountMin = (int)w["count"][0].AsNumber,
                CountMax = (int)w["count"][1].AsNumber,
                Radius = JsonGet.Num(w["radius"]),
                HeightMin = JsonGet.Num(w["height"][0]),
                HeightMax = JsonGet.Num(w["height"][1]),
                MinGap = JsonGet.Num(w["minGap"]),
                Max = (int)w["max"].AsNumber,
            };
            return d;
        }

        public static CreaturesData Parse(string text) => FromJson(JsonReader.Parse(text));
    }

    /// <summary>Существо на карте: вид, место, поворот (рад, 0 — лицом на юг, +z) и номер группы.</summary>
    public sealed class Creature
    {
        public string Species;
        public double X, Z, Y, Rot, Scale;
        public int Herd;

        public Json ToJson() => Json.NewObject().Set("species", Species).Set("x", X).Set("z", Z).Set("y", Y).Set("rot", Rot).Set("scale", Scale).Set("herd", Herd);
    }

    /// <summary>Рой мотыльков: центр (у объекта руны), сколько мотыльков и в каком радиусе кружат.</summary>
    public sealed class Swarm
    {
        public double X, Z, Y, Radius, HeightMin, HeightMax;
        public int Count;
        /// <summary>Вид объекта, у которого рой.</summary>
        public string At;
    }

    public sealed class CreaturePlaces
    {
        public List<Creature> Creatures = new List<Creature>();
        public List<Swarm> Swarms = new List<Swarm>();
    }

    public static class CreaturePlacer
    {
        /// <summary>Случайное 0..1 по номеру клетки, вида и счётчику (rnd в creatures.ts): дробные a, b режутся как в Math.imul.</summary>
        private static double Rnd(int seed, double a, double b, int k) =>
            Noise.Hash(Noise.ToInt32(a * 7 + k * 131), Noise.ToInt32(b * 13 - k * 17), seed);

        public static CreaturePlaces Place(Area area, Terrain t, List<Prop> props, PropsParams pp, CreaturesData d)
        {
            var index = new PropIndex(props, 16);
            var solid = new Dictionary<string, double>();
            foreach (var k in pp.Kinds) solid[k.Id] = k.Radius;
            var pointPos = new Dictionary<string, Vec2>();
            foreach (var p in area.Points) pointPos[p.Id] = p.Pos;
            // Тихие места: деревни, лагеря, площади — как у россыпи объектов (props.json → clear).
            var clearZones = area.Zones.Where(z => z.Clear == true || pp.ClearZones.Contains(z.Id)).ToList();
            var clearBoxes = clearZones.Select(z => Geo.ZoneBox(z, 10)).ToArray();
            bool InClear(double x, double z)
            {
                for (int k = 0; k < clearZones.Count; k++) if (clearBoxes[k].Contains(x, z) && Geo.InZone(x, z, clearZones[k])) return true;
                return false;
            }
            bool NearPoint(double x, double z, double r)
            {
                foreach (var p in area.Points) if (p.Kind != "landmark" && Geo.Hypot(p.Pos.X - x, p.Pos.Z - z) < r) return true;
                return false;
            }
            // Вода или поверхность ближе r: обход по кольцам (8 направлений).
            bool RingFinds(double x, double z, double r, Func<double, double, bool> test)
            {
                if (test(x, z)) return true;
                for (double dd = Math.Min(8, r); dd <= r; dd += Math.Max(6, r / 6))
                {
                    for (int k = 0; k < 8; k++)
                    {
                        double a = k * Math.PI / 4;
                        if (test(x + Math.Cos(a) * dd, z + Math.Sin(a) * dd)) return true;
                    }
                }
                return false;
            }
            bool InMap(double x, double z) => x > 4 && z > 4 && x < t.Size - 4 && z < t.Size - 4;
            var near = new List<Prop>();
            bool FreeFromProps(double x, double z, double r)
            {
                index.Near(x, z, r + 3, near);
                foreach (var pr in near)
                {
                    solid.TryGetValue(pr.Kind, out double rad);
                    double sr = rad * pr.Scale;
                    if (sr > 0 && Geo.Hypot(pr.X - x, pr.Z - z) < sr + r) return false;
                }
                return true;
            }
            // Место, где существо может стоять: суша, не круто, не в тихой зоне, не в стволе или камне.
            bool Standable(double x, double z, double maxSlope, double r) =>
                InMap(x, z) && !t.WaterAt(x, z).HasValue && t.SlopeAt(x, z) <= maxSlope && !InClear(x, z) && FreeFromProps(x, z, r);

            var result = new CreaturePlaces();
            int herdNo = 0;
            for (int ruleNo = 0; ruleNo < d.Herds.Count; ruleNo++)
            {
                var h = d.Herds[ruleNo];
                var surf = new HashSet<int>(h.Surfaces.Select(area.SurfaceIndex));
                var nearKinds = new HashSet<string>(h.NearKinds ?? new List<string>());
                int seed = d.Seed + ruleNo * 1009;
                int n = (int)Math.Floor(t.Size / h.Cell);
                var cand = new List<(double x, double z, double w)>();
                for (int cz = 0; cz < n; cz++)
                {
                    for (int cx = 0; cx < n; cx++)
                    {
                        if (Rnd(seed, cx, cz, 0) > h.Chance) continue;
                        cand.Add(((cx + 0.15 + 0.7 * Rnd(seed, cx, cz, 1)) * h.Cell, (cz + 0.15 + 0.7 * Rnd(seed, cx, cz, 2)) * h.Cell, Rnd(seed, cx, cz, 3)));
                    }
                }
                // OrderBy устойчив, как sort в JS.
                var centres = new List<Vec2>();
                foreach (var c in cand.OrderBy(c => c.w))
                {
                    if (centres.Count >= h.Max) break;
                    double x = c.x, z = c.z;
                    if (h.AroundPoint != null)
                    {
                        double d0 = pointPos.TryGetValue(h.AroundPoint, out var ring) ? Geo.Hypot(ring.X - x, ring.Z - z) : double.PositiveInfinity;
                        if (d0 < h.AroundFrom || d0 > h.AroundTo) continue;
                    }
                    if (!Standable(x, z, h.MaxSlope, 1)) continue;
                    if (!surf.Contains(t.SurfaceAt(x, z))) continue;
                    if (NearPoint(x, z, 40)) continue;
                    if (centres.Any(o => Geo.Hypot(o.X - x, o.Z - z) < h.MinGap)) continue;
                    if (h.NearKinds != null)
                    {
                        double r = h.NearRadius;
                        int count = index.Near(x, z, r).Count(pr => nearKinds.Contains(pr.Kind) && Geo.Hypot(pr.X - x, pr.Z - z) < r);
                        if (count < h.NearMin) continue;
                    }
                    if (h.Water.HasValue && !RingFinds(x, z, h.Water.Value, (qx, qz) => InMap(qx, qz) && t.WaterAt(qx, qz).HasValue)) continue;
                    bool bad = h.Avoid.Any(a =>
                    {
                        if (a.Point != null) return pointPos.TryGetValue(a.Point, out var p) && Geo.Hypot(p.X - x, p.Z - z) < a.Radius;
                        int s = area.SurfaceIndex(a.Surface);
                        return RingFinds(x, z, a.Radius, (qx, qz) => InMap(qx, qz) && t.SurfaceAt(qx, qz) == s);
                    });
                    if (bad) continue;
                    // Группа: первая особь в центре, остальные по кругу; место, где стоять нельзя, пропускается.
                    int size = h.SizeMin + (int)Math.Floor(Rnd(seed, x, z, 4) * (h.SizeMax - h.SizeMin + 1));
                    double heading = Rnd(seed, x, z, 5) * Math.PI * 2;
                    var members = new List<Creature>();
                    for (int k = 0; k < size * 3 && members.Count < size; k++)
                    {
                        double a = Rnd(seed, x, z, 10 + k) * Math.PI * 2;
                        double r = k == 0 ? 0 : h.Spread * (0.35 + 0.65 * Rnd(seed, x, z, 40 + k));
                        double mx = x + Math.Cos(a) * r, mz = z + Math.Sin(a) * r;
                        if (!Standable(mx, mz, h.MaxSlope, 0.8)) continue;
                        if (members.Any(m => Geo.Hypot(m.X - mx, m.Z - mz) < 2.2)) continue;
                        // Детёныши мельче: второй и дальше — от 0.7 до 0.95 взрослого.
                        double scale = members.Count == 0 ? 1 : 0.7 + 0.25 * Rnd(seed, x, z, 70 + k);
                        members.Add(new Creature { Species = h.Species, X = mx, Z = mz, Y = t.HeightAt(mx, mz), Rot = heading + (Rnd(seed, x, z, 90 + k) - 0.5) * 1.4, Scale = scale, Herd = herdNo });
                    }
                    if (members.Count == 0) continue;
                    result.Creatures.AddRange(members);
                    centres.Add(new Vec2(x, z));
                    herdNo++;
                }
            }

            // Рои мотыльков: у объектов руны, сначала у «главных» (порядок вида в kinds), потом остальные.
            var w = d.Swarms;
            var order = new Dictionary<string, int>();
            for (int i = 0; i < w.Kinds.Count; i++) order[w.Kinds[i]] = i;
            var at = props.Where(p => order.ContainsKey(p.Kind)).OrderBy(p => order[p.Kind]).ThenBy(p => p.X).ThenBy(p => p.Z);
            foreach (var p in at)
            {
                if (result.Swarms.Count >= w.Max) break;
                if (result.Swarms.Any(s => Geo.Hypot(s.X - p.X, s.Z - p.Z) < w.MinGap)) continue;
                int count = w.CountMin + (int)Math.Floor(Rnd(d.Seed + 77, p.X, p.Z, 0) * (w.CountMax - w.CountMin + 1));
                double y = Math.Max(t.HeightAt(p.X, p.Z), t.WaterAt(p.X, p.Z) ?? double.NegativeInfinity);
                result.Swarms.Add(new Swarm { X = p.X, Z = p.Z, Y = y, Count = count, Radius = w.Radius, HeightMin = w.HeightMin, HeightMax = w.HeightMax, At = p.Kind });
            }
            return result;
        }
    }
}
