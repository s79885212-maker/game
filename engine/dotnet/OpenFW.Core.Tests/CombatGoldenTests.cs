// Совпадение мира и боя на C# (Runtime/Core/World/) с эталоном TypeScript: build/golden/combat.json, npm run golden:combat.
// Здесь — ходьба с поиском путей, магия на земле, головоломки и проверка данных; герой и защита — CombatGoldenTests.Hero.cs,
// враги, существа и бой по шагам — CombatGoldenTests.Fights.cs.

using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public partial class CombatGoldenTests
    {
        private static readonly DataFiles Files = DataFiles.FromFolder(Golden.DataDir);
        private static readonly Json G = Golden.Read("combat.json");
        private static readonly Area Area = WorldData.LoadArea(Files);
        private static readonly TerrainParams P = WorldData.LoadTerrainParams(Files);
        private static readonly PropsParams Pp = WorldData.LoadProps(Files);
        private static readonly EffectsParams Ep = WorldData.LoadEffects(Files);
        private static readonly Terrain T = TerrainGenerator.Generate(Area, P);
        private static readonly List<Prop> Props = PropPlacer.Place(Area, T, Pp);

        [Test]
        public void Walking_MatchesGolden()
        {
            var g = G["walking"];
            var m = new GroundMagic(Area, T, Props, Pp, Ep, Golden.Kit.React, new[] { P.ClimbTag });
            foreach (var c in g["casts"].Items)
            {
                var p = Area.Points.Find(x => x.Id == c["point"].AsString);
                m.Cast(Golden.Kit.Impact(c["chain"].AsString).Impact, p.Pos, new Vec2(p.Pos.X - p.Passage.From.X, p.Pos.Z - p.Passage.From.Z), 0);
            }
            m.Tick(g["time"].AsNumber);
            var bad = new List<string>();
            int total = 0;
            foreach (var world in g["worlds"].Items)
            {
                string name = world["name"].AsString;
                var w = new Walker(Area, T, P, Props, Pp, name == "live" ? m : name == "frozen" ? m.Snapshot() : (IWalkOverlay)null);
                var steps = g["steps"].Items.ToList();
                var bits = world["bits"].Items.ToList();
                for (int i = 0; i < steps.Count; i++, total++)
                {
                    double fx = steps[i][0].AsNumber, fz = steps[i][1].AsNumber, tx = steps[i][2].AsNumber, tz = steps[i][3].AsNumber;
                    int b = (w.CanStep(fx, fz, tx, tz) ? 1 : 0) | (w.CanStep(fx, fz, tx, tz, true) ? 2 : 0) | (w.CanStep(fx, fz, tx, tz, true, true) ? 4 : 0)
                        | (w.Climbable(fx, fz) ? 8 : 0) | (w.CanStand(fx, fz) ? 16 : 0);
                    if (b != (int)bits[i].AsNumber) bad.Add($"{name}: шаг {i} ({fx}, {fz}): ждали {bits[i].AsNumber}, вышло {b}");
                }
                var grid = new WalkGrid(Area, w, P.WalkStep);
                foreach (var e in world["paths"].Items)
                {
                    total++;
                    var pass = Area.Points.Find(x => x.Id == e["point"].AsString).Passage;
                    var r = grid.Search(grid.CellsNear(pass.From, 1.5), new HashSet<int>(grid.CellsNear(pass.To, 1.5)), 60, e["reverse"].AsBool);
                    var seen = Enumerable.Range(0, r.Dist.Length).Where(i => !double.IsPositiveInfinity(r.Dist[i])).ToList();
                    var path = r.Reached < 0 ? new List<int>() : grid.PathTo(r, r.Reached).Select(grid.CellOf).ToList();
                    bool ok = r.Reached == (int)e["reached"].AsNumber && seen.Count == (int)e["cells"].AsNumber && CombatView.Digest(seen) == (uint)e["digest"].AsNumber
                        && path.SequenceEqual(e["path"].Items.Select(x => (int)x.AsNumber));
                    if (!ok) bad.Add($"{name}: путь {e["point"].AsString}, обратно {e["reverse"].AsBool}: достиг {r.Reached} вместо {e["reached"].AsNumber}, клеток {seen.Count} вместо {e["cells"].AsNumber}");
                }
            }
            TestContext.Out.WriteLine($"Ходьба: проверено {total}, не совпало {bad.Count}");
            Assert.That(bad, Is.Empty, string.Join("\n", bad.Take(15)));
        }

        [Test]
        public void Puzzles_MatchGolden()
        {
            static bool Same(Json e, double a) => e.IsNumber ? Math.Abs(e.AsNumber - a) < 1e-6 : double.IsPositiveInfinity(a);
            var all = new Puzzles(Area, T, P, Props, Pp, Ep, Golden.Kit).CheckAll();
            var expected = G["puzzles"].Items.ToList();
            Assert.That(all.Select(p => p.Puzzle.Id), Is.EqualTo(expected.Select(p => p["puzzle"].AsString)));
            var bad = new List<string>();
            for (int i = 0; i < all.Count; i++)
            {
                if (!Same(expected[i]["closedLength"], all[i].ClosedLength)) bad.Add($"{all[i].Puzzle.Id}: путь без решения {all[i].ClosedLength}");
                var sols = expected[i]["solutions"].Items.ToList();
                Assert.That(all[i].Solutions.Count, Is.EqualTo(sols.Count));
                for (int k = 0; k < sols.Count; k++)
                {
                    var e = sols[k];
                    var s = all[i].Solutions[k];
                    bool ok = s.How.ToString().ToLowerInvariant() == e["how"].AsString && s.Opened == e["opened"].AsBool && s.Why == e["why"].AsString && s.Hits == (int)e["hits"].AsNumber
                        && Same(e["openAt"], s.OpenAt) && Same(e["openFor"], s.OpenFor) && Same(e["length"], s.Length) && (s.Overlay != null) == e["overlay"].AsBool;
                    if (!ok) bad.Add($"{all[i].Puzzle.Id}, «{s.Solution.Text}»: {s.How} {s.Opened} {s.OpenAt} {s.OpenFor} {s.Length} {s.Hits} {s.Why}");
                }
            }
            Assert.That(bad, Is.Empty, string.Join("\n", bad));
        }

        private static string Report(ImpactReport r) =>
            $"{r.Surface}|{string.Join(",", r.Tags)}|{r.Object}|{string.Join(",", r.Reactions.Select(x => x.Id))}|{string.Join(",", r.Changes.Select(c => $"{c.What}/{c.State}/{c.Count}"))}";

        private static string Report(Json r) =>
            $"{r["surface"].AsString}|{Join(r["tags"])}|{r["object"].AsBool}|{Join(r["reactions"])}|{string.Join(",", r["changes"].Items.Select(c => $"{c["what"].AsString}/{c["state"].AsString}/{(int)c["count"].AsNumber}"))}";

        private static string Join(Json list) => string.Join(",", list.Items.Select(x => x.AsString));
        private static Vec2 V(Json p) => new Vec2(p[0].AsNumber, p[1].AsNumber);

        private static string World(GroundMagic m)
        {
            var cells = new List<(int cell, int state)>();
            m.CopyCells(cells);
            var props = m.ActiveProps.Select(i => $"{i}/{m.PropState(m.Props[i])?.Id}/{m.KindOf(m.Props[i], null)?.Id}/{string.Join(" ", m.PropTags(m.Props[i]))}");
            return $"{cells.Count}|{CombatView.Digest(cells.SelectMany(c => new[] { c.cell, c.state }))}|{m.Version}|{m.PropVersion}|{m.PassVersion}|{string.Join(";", props)}";
        }

        private static string World(Json w) =>
            $"{(int)w["cells"].AsNumber}|{(uint)w["digest"].AsNumber}|{(int)w["version"].AsNumber}|{(int)w["propVersion"].AsNumber}|{(int)w["passVersion"].AsNumber}|"
            + string.Join(";", w["props"].Items.Select(p => $"{(int)p[0].AsNumber}/{p[1].AsString}/{p[2].AsString}/{p[3].AsString}"));

        [Test]
        public void Ground_MatchesGolden()
        {
            var bad = new List<string>();
            int n = 0;
            foreach (var story in G["ground"].Items)
            {
                var m = new GroundMagic(Area, T, Props, Pp, Ep, Golden.Kit.React, story["passTags"].Items.Select(x => x.AsString).ToList());
                int i = 0;
                foreach (var step in story["steps"].Items)
                {
                    var op = step["op"];
                    double t = op["t"].AsNumber;
                    string want, got;
                    if (op["cast"].IsString)
                    {
                        want = Report(step["out"]);
                        got = Report(m.Cast(Golden.Kit.Impact(op["cast"].AsString).Impact, V(op["at"]), V(op["dir"]), t));
                    }
                    else if (op["strike"].IsString)
                    {
                        var arm = Golden.Kit.Arm(op["strike"].AsString);
                        want = Report(step["out"]);
                        got = Report(m.Strike(V(op["at"]), V(op["dir"]), arm.Weapon.Reach, arm.Weapon.Arc, tags => arm.Hit(tags), t));
                    }
                    else if (op["reset"].AsBool)
                    {
                        m.Reset();
                        want = got = "";
                    }
                    else
                    {
                        want = step["out"].AsBool.ToString();
                        got = m.Tick(t).ToString();
                    }
                    want += "\n" + World(step["world"]);
                    got += "\n" + World(m);
                    foreach (var p in step["probes"].Items)
                    {
                        double x = p["x"].AsNumber, z = p["z"].AsNumber;
                        want += $"\n{Join(p["tags"])}/{p["state"].AsString}/{p["holds"].AsBool}/{p["climb"].AsBool}";
                        got += $"\n{string.Join(",", m.TagsAt(x, z))}/{m.StateAt(x, z)?.Id}/{m.HoldsAt(x, z)}/{m.HasTag(x, z, P.ClimbTag)}";
                    }
                    if (want != got) bad.Add($"история {n}, шаг {i}: ждали {want}\nвышло {got}");
                    i++;
                }
                n++;
            }
            Assert.That(n, Is.GreaterThan(0));
            Assert.That(bad, Is.Empty, $"не совпало {bad.Count}\n" + string.Join("\n", bad.Take(3)));
        }

        [Test]
        public void DataErrors_MatchGolden()
        {
            var tags = Files.Read("tags.json")["names"].Entries.Select(e => e.Key).ToList();
            var states = WorldData.LoadCombat(Files).States.Keys.ToList();
            var props = Files.Read("magic/materials.json")["props"].Entries.Select(e => e.Key).ToList();
            var reactions = Golden.Kit.Reactions.Select(r => r.Id).ToList();
            var bad = new List<string>();
            foreach (var c in G["errors"].Items)
            {
                var raw = c["raw"];
                var got = c["check"].AsString switch
                {
                    "effects" => EffectsCheck.Validate(raw, reactions, tags, Pp),
                    "combat" => CombatData.Validate(raw, Area, tags),
                    _ => WarriorParams.Validate(raw, states, tags, props),
                };
                var want = c["problems"].Items.Select(x => x.AsString).ToList();
                if (!want.SequenceEqual(got)) bad.Add($"{c["check"].AsString}, {c["name"].AsString}:\n  ждали {string.Join(" | ", want)}\n  вышло {string.Join(" | ", got)}");
            }
            Assert.That(bad, Is.Empty, string.Join("\n", bad));
        }
    }
}
