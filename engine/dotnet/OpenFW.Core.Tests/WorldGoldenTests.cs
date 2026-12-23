// Совпадение C#-ядра мира (Runtime/Core/World/) с эталоном TypeScript (build/golden/world.json, npm run golden:world):
// шум, геометрия зон, поселения (город в мире, участки, проверка данных), рельеф и объекты.
// Рельеф сверяется по всей сетке: высоты с допуском 1e-3 м; поверхность может разойтись в редких узлах на границе
// порога (atan/tan в JS и .NET расходятся в последнем бите) — терпим до 0,1 % узлов и печатаем, сколько вышло.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class WorldGoldenTests
    {
        private const double HeightTolerance = 1e-3;
        private const double SurfaceMismatchShare = 0.001;
#if DEBUG
        private const string BuildKind = "сборка Debug";
#else
        private const string BuildKind = "сборка Release";
#endif

        private static Json _golden;
        private static Area _area;
        private static Terrain _terrain;
        private static double _terrainMs;

        private static Json G
        {
            get
            {
                if (_golden != null) return _golden;
                var path = Path.Combine(Golden.RepoRoot, "build", "golden", "world.json");
                if (!File.Exists(path)) Assert.Fail($"Нет {path}. Сначала выгрузите эталон: npm run golden:world");
                return _golden = JsonReader.Parse(File.ReadAllText(path));
            }
        }

        private static DataFiles Files => DataFiles.FromFolder(Golden.DataDir);

        private static Area AreaWithCity => _area ??= WorldData.LoadArea(Files);

        private static Terrain Terrain
        {
            get
            {
                if (_terrain != null) return _terrain;
                var p = WorldData.LoadTerrainParams(Files);
                var sw = Stopwatch.StartNew();
                _terrain = TerrainGenerator.Generate(AreaWithCity, p);
                _terrainMs = sw.Elapsed.TotalMilliseconds;
                return _terrain;
            }
        }

        private static void Fail(string what, List<string> lines, int count, int total)
        {
            if (count == 0) return;
            Assert.Fail($"{what}: не совпало {count} из {total}\n" + string.Join("\n", lines));
        }

        // ---------- шум и геометрия ----------

        [Test]
        public void Noise_MatchesGolden()
        {
            var bad = new List<string>();
            int count = 0, total = 0;
            void Check(string what, double expected, double actual)
            {
                total++;
                if (expected == actual) return;
                count++;
                if (bad.Count < 10) bad.Add($"{what}: ждали {Js.NumberToString(expected)}, вышло {Js.NumberToString(actual)}");
            }
            foreach (var c in G["noise"]["hashes"].Items)
            {
                Check($"hash({c["ix"]}, {c["iz"]}, {c["seed"]})", c["v"].AsNumber, Noise.Hash((int)c["ix"].AsNumber, (int)c["iz"].AsNumber, (int)c["seed"].AsNumber));
            }
            foreach (var c in G["noise"]["noise"].Items)
            {
                double x = c["x"].AsNumber, z = c["z"].AsNumber;
                int seed = (int)c["seed"].AsNumber, oct = (int)c["octaves"].AsNumber;
                Check($"valueNoise({x}, {z}, {seed})", c["value"].AsNumber, Noise.ValueNoise(x, z, seed));
                Check($"fbm({x}, {z}, {seed}, {oct})", c["fbm"].AsNumber, Noise.Fbm(x, z, seed, oct));
                Check($"ridged({x}, {z}, {seed}, {oct})", c["ridged"].AsNumber, Noise.Ridged(x, z, seed, oct));
            }
            foreach (var c in G["noise"]["hypot"].Items)
            {
                Check($"hypot({c["a"]}, {c["b"]})", c["v"].AsNumber, Geo.Hypot(c["a"].AsNumber, c["b"].AsNumber));
            }
            TestContext.Out.WriteLine($"Шум и hypot: проверено {total}, не совпало бит в бит {count}");
            Fail("Шум", bad, count, total);
        }

        [Test]
        public void Geometry_InZone_InsideDistance_MatchGolden()
        {
            var zones = new Dictionary<string, Zone>();
            foreach (var z in AreaWithCity.Zones) zones[z.Id] = z;
            var bad = new List<string>();
            int count = 0, total = 0;
            foreach (var g in G["geometry"].Items)
            {
                var zone = zones[g["zone"].AsString];
                foreach (var pt in g["pts"].Items)
                {
                    double x = pt[0].AsNumber, z = pt[1].AsNumber;
                    bool inside = Geo.InZone(x, z, zone);
                    double d = Geo.InsideDistance(zone, x, z);
                    total++;
                    if (inside == pt[2].AsBool && Math.Abs(d - pt[3].AsNumber) <= 1e-9) continue;
                    count++;
                    if (bad.Count < 10) bad.Add($"{zone.Id} [{x}, {z}]: ждали {pt[2]} / {pt[3]}, вышло {inside} / {d}");
                }
            }
            TestContext.Out.WriteLine($"Геометрия зон: точек {total}, не совпало {count}");
            Fail("Геометрия", bad, count, total);
        }

        // ---------- проверка области ----------

        [Test]
        public void AreaCheck_MatchesGolden()
        {
            var g = G["areaCheck"];
            var tags = JsonStrings(g["tags"]);
            var bad = new List<string>();
            int count = 0;
            foreach (var c in g["cases"].Items)
            {
                var area = c["data"].IsNullish ? AreaWithCity : Area.FromJson(c["data"]);
                var diff = JsonCompare.Diff(c["problems"], ToJsonArray(AreaCheck.Validate(area, tags)));
                if (diff.Count == 0) continue;
                count++;
                bad.Add($"«{c["name"].AsString}»:\n    " + string.Join("\n    ", diff));
            }
            TestContext.Out.WriteLine($"Проверка области: случаев {g["cases"].Count}, не совпало {count}");
            Fail("Проверка области", bad, count, g["cases"].Count);
        }

        // ---------- поселения ----------

        private static void CompareList<T>(string what, Json expected, List<T> actual, int from, Func<T, Json> toJson, List<string> bad)
        {
            if (expected.Count != actual.Count - from)
            {
                bad.Add($"{what}: ждали {expected.Count}, вышло {actual.Count - from}");
                return;
            }
            for (int i = 0; i < expected.Count; i++)
            {
                var diff = JsonCompare.Diff(expected[i], toJson(actual[from + i]), $"{what}[{i}]");
                if (diff.Count > 0 && bad.Count < 15) bad.AddRange(diff);
            }
        }

        [Test]
        public void Settlements_Expand_MatchesGolden()
        {
            var s = G["settlements"];
            var raw = WorldData.LoadAreaRaw(Files);
            var area = AreaWithCity;
            Assert.That(raw.Zones.Count, Is.EqualTo((int)s["raw"]["zones"].AsNumber));
            Assert.That(area.Zones.Count, Is.EqualTo((int)s["expanded"]["zones"].AsNumber), "зон с городом");
            Assert.That(area.Roads.Count, Is.EqualTo((int)s["expanded"]["roads"].AsNumber), "троп с городом");
            Assert.That(area.Placed.Count, Is.EqualTo((int)s["expanded"]["placed"].AsNumber), "placed с городом");
            Assert.That(area.Points.Count, Is.EqualTo((int)s["expanded"]["points"].AsNumber), "точек с городом");
            Assert.That(raw.Zones.Count, Is.LessThan(area.Zones.Count), "исходная область не меняется");

            var bad = new List<string>();
            var added = s["added"];
            CompareList("zones", added["zones"], area.Zones, raw.Zones.Count, z => z.ToJson(), bad);
            CompareList("roads", added["roads"], area.Roads, raw.Roads.Count, r => r.ToJson(), bad);
            CompareList("placed", added["placed"], area.Placed, raw.Placed.Count, p => p.ToJson(), bad);
            CompareList("points", added["points"], area.Points, raw.Points.Count, p => p.ToJson(), bad);
            CompareList("lots", s["lots"], Settlements.Lots(WorldData.LoadSettlements(Files)), 0, l => l.ToJson(), bad);
            TestContext.Out.WriteLine($"Город: зон +{added["zones"].Count}, троп +{added["roads"].Count}, placed +{added["placed"].Count}, точек +{added["points"].Count}, участков {s["lots"].Count}");
            if (bad.Count > 0) Assert.Fail(string.Join("\n", bad));
        }

        [Test]
        public void Settlements_Validate_MatchesGolden()
        {
            var s = G["settlements"];
            var kinds = JsonStrings(s["kinds"]);
            var surfaces = JsonStrings(s["surfaces"]);
            var bad = new List<string>();
            int count = 0;
            foreach (var c in s["validation"].Items)
            {
                var problems = Settlements.Validate(SettlementsData.FromJson(c["data"]), kinds, surfaces);
                var diff = JsonCompare.Diff(c["problems"], ToJsonArray(problems));
                if (diff.Count == 0) continue;
                count++;
                bad.Add($"«{c["name"].AsString}»:\n    " + string.Join("\n    ", diff));
            }
            TestContext.Out.WriteLine($"Проверка поселений: случаев {s["validation"].Count}, не совпало {count}");
            Fail("Проверка поселений", bad, count, s["validation"].Count);
        }

        private static List<string> JsonStrings(Json j)
        {
            var out_ = new List<string>();
            foreach (var x in j.Items) out_.Add(x.AsString);
            return out_;
        }

        private static Json ToJsonArray(List<string> list)
        {
            var a = Json.NewArray();
            foreach (var x in list) a.Add(x);
            return a;
        }

        // ---------- рельеф ----------

        private static float[] Floats(Json b64)
        {
            var bytes = Convert.FromBase64String(b64.AsString);
            var out_ = new float[bytes.Length / 4];
            Buffer.BlockCopy(bytes, 0, out_, 0, bytes.Length);
            return out_;
        }

        [Test]
        public void Terrain_WholeGrid_MatchesGolden()
        {
            var g = G["terrain"];
            var t = Terrain;
            Assert.That(t.Res, Is.EqualTo((int)g["res"].AsNumber));
            Assert.That(t.Cell, Is.EqualTo(g["cell"].AsNumber));
            Assert.That(t.Size, Is.EqualTo(g["size"].AsNumber));
            int n = t.Res * t.Res;

            var heights = Floats(g["grid"]["heights"]);
            var water = Floats(g["grid"]["water"]);
            var surface = Convert.FromBase64String(g["grid"]["surface"].AsString);
            Assert.That(heights.Length, Is.EqualTo(n));

            double maxH = 0, maxW = 0;
            int hExact = 0, hBad = 0, wBad = 0, sBad = 0;
            int firstBad = -1;
            for (int i = 0; i < n; i++)
            {
                double dh = Math.Abs(heights[i] - t.Heights[i]);
                if (dh == 0) hExact++;
                if (dh > maxH) maxH = dh;
                if (dh > HeightTolerance)
                {
                    hBad++;
                    if (firstBad < 0) firstBad = i;
                }
                bool we = float.IsNaN(water[i]), wa = float.IsNaN(t.Water[i]);
                if (we != wa) wBad++;
                else if (!we)
                {
                    double dw = Math.Abs(water[i] - t.Water[i]);
                    if (dw > maxW) maxW = dw;
                    if (dw > HeightTolerance) wBad++;
                }
                if (surface[i] != t.Surface[i]) sBad++;
            }
            TestContext.Out.WriteLine(
                $"Рельеф {t.Res}×{t.Res}: C# {_terrainMs:F0} мс ({BuildKind}; TS {G["timing"]["terrainMs"]} мс); высоты: бит в бит {hExact} из {n}, " +
                $"макс. расхождение {maxH:G3} м, больше {HeightTolerance} м — {hBad}; вода: не совпало {wBad}, макс. {maxW:G3} м; " +
                $"поверхность: не совпало {sBad} ({100.0 * sBad / n:F4} %)");
            Assert.That(hBad, Is.Zero, firstBad < 0 ? "" : $"первый узел {firstBad}: ждали {heights[firstBad]}, вышло {t.Heights[firstBad]}");
            Assert.That(wBad, Is.Zero, "вода");
            Assert.That(sBad, Is.LessThanOrEqualTo(n * SurfaceMismatchShare), "поверхность");
        }

        [Test]
        public void Terrain_SamplesAndStats_MatchGolden()
        {
            var g = G["terrain"];
            var t = Terrain;
            var smp = g["samples"];
            int bad = 0, sBad = 0;
            var lines = new List<string>();
            for (int k = 0; k < smp["indices"].Count; k++)
            {
                int i = (int)smp["indices"][k].AsNumber;
                var w = smp["water"][k];
                bool waterOk = w.IsNullish ? float.IsNaN(t.Water[i]) : Math.Abs(w.AsNumber - t.Water[i]) <= HeightTolerance;
                if (Math.Abs(smp["heights"][k].AsNumber - t.Heights[i]) > HeightTolerance || !waterOk)
                {
                    bad++;
                    if (lines.Count < 10) lines.Add($"узел {i}: высота {smp["heights"][k]} / {t.Heights[i]}, вода {w} / {t.Water[i]}");
                }
                if ((int)smp["surface"][k].AsNumber != t.Surface[i]) sBad++;
            }
            int total = smp["indices"].Count;
            TestContext.Out.WriteLine($"Выборка рельефа: узлов {total}, высота/вода не совпали {bad}, поверхность {sBad}");
            Fail("Выборка рельефа", lines, bad, total);
            Assert.That(sBad, Is.LessThanOrEqualTo(Math.Max(1, total * SurfaceMismatchShare * 2)), "поверхность в выборке");

            // Сводка.
            var st = g["stats"];
            double min = double.PositiveInfinity, max = double.NegativeInfinity, sum = 0;
            int waterCells = 0;
            var hist = new int[st["surfaceHistogram"].Count];
            for (int i = 0; i < t.Heights.Length; i++)
            {
                double h = t.Heights[i];
                if (h < min) min = h;
                if (h > max) max = h;
                sum += h;
                if (!float.IsNaN(t.Water[i])) waterCells++;
                hist[t.Surface[i]]++;
            }
            Assert.That(min, Is.EqualTo(st["minHeight"].AsNumber).Within(HeightTolerance), "мин. высота");
            Assert.That(max, Is.EqualTo(st["maxHeight"].AsNumber).Within(HeightTolerance), "макс. высота");
            Assert.That(sum / t.Heights.Length, Is.EqualTo(st["meanHeight"].AsNumber).Within(1e-6), "средняя высота");
            Assert.That(waterCells, Is.EqualTo((int)st["waterCells"].AsNumber), "узлов с водой");
            for (int s = 0; s < hist.Length; s++)
            {
                Assert.That(hist[s], Is.EqualTo((int)st["surfaceHistogram"][s].AsNumber).Within(t.Heights.Length * SurfaceMismatchShare), $"поверхность {s}");
            }
        }

        [Test]
        public void Terrain_Queries_MatchGolden()
        {
            var t = Terrain;
            int bad = 0, total = 0;
            var lines = new List<string>();
            foreach (var q in G["terrain"]["queries"].Items)
            {
                double x = q["x"].AsNumber, z = q["z"].AsNumber;
                total++;
                double h = t.HeightAt(x, z), s = t.SlopeAt(x, z);
                var w = t.WaterAt(x, z);
                bool ok = Math.Abs(h - q["height"].AsNumber) <= HeightTolerance && Math.Abs(s - q["slope"].AsNumber) <= 1e-3
                    && (q["water"].IsNullish ? !w.HasValue : w.HasValue && Math.Abs(w.Value - q["water"].AsNumber) <= HeightTolerance);
                if (ok) continue;
                bad++;
                if (lines.Count < 10) lines.Add($"[{x}, {z}]: высота {q["height"]} / {h}, уклон {q["slope"]} / {s}, вода {q["water"]} / {w}");
            }
            TestContext.Out.WriteLine($"heightAt/slopeAt/waterAt: точек {total}, не совпало {bad}");
            Fail("Запросы к рельефу", lines, bad, total);
        }

        // ---------- объекты ----------

        [Test]
        public void Props_MatchGolden()
        {
            var g = G["props"];
            var t = Terrain;
            var sw = Stopwatch.StartNew();
            var props = PropPlacer.Place(AreaWithCity, t, WorldData.LoadProps(Files));
            double ms = sw.Elapsed.TotalMilliseconds;

            var byKind = new Dictionary<string, int>();
            int scatter = 0;
            foreach (var pr in props)
            {
                byKind.TryGetValue(pr.Kind, out int c);
                byKind[pr.Kind] = c + 1;
                if (pr.From == "scatter") scatter++;
            }
            int total = (int)g["total"].AsNumber;
            int kindDiff = 0;
            var lines = new List<string>();
            foreach (var kv in g["byKind"].Entries)
            {
                byKind.TryGetValue(kv.Key, out int c);
                int d = Math.Abs(c - (int)kv.Value.AsNumber);
                kindDiff += d;
                if (d > 0) lines.Add($"{kv.Key}: ждали {kv.Value}, вышло {c}");
            }
            TestContext.Out.WriteLine($"Объекты: C# {props.Count} за {ms:F0} мс (TS {total} за {G["timing"]["propsMs"]} мс), расхождение по видам {kindDiff}" +
                                      (lines.Count > 0 ? "\n  " + string.Join("\n  ", lines) : ""));

            // Поставленные на точках и руками — точно (они не зависят от поверхности).
            var fixedJson = g["fixed"];
            var bad = new List<string>();
            for (int i = 0; i < fixedJson.Count && bad.Count < 10; i++) bad.AddRange(JsonCompare.Diff(fixedJson[i], props[i].ToJson(), $"fixed[{i}]"));
            Assert.That(bad, Is.Empty, string.Join("\n", bad));
            Assert.That(props.Count - scatter, Is.EqualTo(fixedJson.Count), "поставленных объектов");

            // Россыпь зависит от поверхности рельефа: допускаем столько же расхождений, сколько разрешено узлам поверхности.
            double allowed = Math.Max(2, total * SurfaceMismatchShare);
            Assert.That(Math.Abs(props.Count - total), Is.LessThanOrEqualTo(allowed), "всего объектов");
            Assert.That(kindDiff, Is.LessThanOrEqualTo(allowed), "по видам");
            int firstBad = 0;
            var first = g["firstScatter"];
            for (int i = 0; i < first.Count; i++)
            {
                var diff = JsonCompare.Diff(first[i], props[fixedJson.Count + i].ToJson(), $"scatter[{i}]");
                if (diff.Count > 0)
                {
                    firstBad++;
                    if (bad.Count < 10) bad.AddRange(diff);
                }
            }
            if (props.Count == total)
            {
                foreach (var e in g["everyHundredth"].Items)
                {
                    int i = (int)e["index"].AsNumber;
                    var exp = e.Clone();
                    exp.Remove("index");
                    var diff = JsonCompare.Diff(exp, props[i].ToJson(), $"props[{i}]");
                    if (diff.Count > 0)
                    {
                        firstBad++;
                        if (bad.Count < 10) bad.AddRange(diff);
                    }
                }
            }
            TestContext.Out.WriteLine($"Россыпь: первые {first.Count} и каждый сотый — не совпало {firstBad}");
            Assert.That(firstBad, Is.LessThanOrEqualTo(allowed), string.Join("\n", bad));
        }

        // ---------- существа ----------

        [Test]
        public void Creatures_MatchGolden()
        {
            var g = G["creatures"];
            var t = Terrain;
            var props = PropPlacer.Place(AreaWithCity, t, WorldData.LoadProps(Files));
            var sw = Stopwatch.StartNew();
            var places = CreaturePlacer.Place(AreaWithCity, t, props, WorldData.LoadProps(Files), WorldData.LoadCreatures(Files));
            double ms = sw.Elapsed.TotalMilliseconds;
            var exp = g["creatures"];
            TestContext.Out.WriteLine($"Существа: C# {places.Creatures.Count} за {ms:F0} мс (TS {exp.Count} за {G["timing"]["creaturesMs"]} мс), роёв {places.Swarms.Count} (TS {g["swarms"].Count})");

            // Стада зависят от поверхности и россыпи, а они могут разойтись в редких узлах (см. Props_MatchGolden): терпим одно-два расхождения.
            var bad = new List<string>();
            int mismatch = Math.Abs(places.Creatures.Count - exp.Count);
            for (int i = 0; i < Math.Min(exp.Count, places.Creatures.Count); i++)
            {
                var diff = JsonCompare.Diff(exp[i], places.Creatures[i].ToJson(), $"creatures[{i}]");
                if (diff.Count == 0) continue;
                mismatch++;
                if (bad.Count < 10) bad.AddRange(diff);
            }
            Assert.That(mismatch, Is.LessThanOrEqualTo(2), string.Join("\n", bad));

            var sw2 = g["swarms"];
            Assert.That(places.Swarms.Count, Is.EqualTo(sw2.Count), "роёв");
            for (int i = 0; i < sw2.Count; i++)
            {
                var e = sw2[i];
                var a = places.Swarms[i];
                Assert.That(a.At, Is.EqualTo(e["at"].AsString), $"swarms[{i}].at");
                Assert.That(a.Count, Is.EqualTo((int)e["count"].AsNumber), $"swarms[{i}].count");
                Assert.That(a.X, Is.EqualTo(e["x"].AsNumber).Within(1e-6), $"swarms[{i}].x");
                Assert.That(a.Z, Is.EqualTo(e["z"].AsNumber).Within(1e-6), $"swarms[{i}].z");
                Assert.That(a.Y, Is.EqualTo(e["y"].AsNumber).Within(1e-3), $"swarms[{i}].y");
            }
        }
    }
}
