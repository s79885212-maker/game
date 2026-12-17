// Совпадение C#-ядра жизни существ и добычи (Runtime/Core/World/Fauna.cs, Loot.cs, Status.cs) с эталоном
// TypeScript (build/golden/life.json, npm run golden:life): тот же сценарий — те же кадры, события, сумка,
// броски добычи и сообщения проверки данных.

using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class LifeGoldenTests
    {
        private static Json _golden;

        private static Json G
        {
            get
            {
                if (_golden != null) return _golden;
                var path = System.IO.Path.Combine(Golden.RepoRoot, "build", "golden", "life.json");
                if (!System.IO.File.Exists(path)) Assert.Fail($"Нет {path}. Сначала выгрузите эталон: npm run golden:life");
                return _golden = JsonReader.Parse(System.IO.File.ReadAllText(path));
            }
        }

        private static DataFiles Files => DataFiles.FromFolder(Golden.DataDir);

        private static FaunaParams Behavior => FaunaParams.FromJson(Files.Read("creatures.json")["behavior"]);

        private static Dictionary<string, StateDef> Defs => StateDef.AllFromJson(Files.Read("combat.json")["states"]);

        private static LootData LootFile => LootData.FromJson(Files.Read("loot.json"));

        private sealed class RockGround : IFaunaGround
        {
            public double X, Z, R, Bound;

            public bool CanStep(double fx, double fz, double tx, double tz) =>
                Geo.Hypot(tx - X, tz - Z) > R && System.Math.Abs(tx) < Bound && System.Math.Abs(tz) < Bound;
        }

        private static (double, double) HeroAt(Json hero, double t)
        {
            for (int i = 1; i < hero.Count; i++)
            {
                if (t <= hero[i][0].AsNumber)
                {
                    double t0 = hero[i - 1][0].AsNumber, x0 = hero[i - 1][1].AsNumber, z0 = hero[i - 1][2].AsNumber;
                    double t1 = hero[i][0].AsNumber, x1 = hero[i][1].AsNumber, z1 = hero[i][2].AsNumber;
                    double k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
                    return (x0 + (x1 - x0) * k, z0 + (z1 - z0) * k);
                }
            }
            var last = hero[hero.Count - 1];
            return (last[1].AsNumber, last[2].AsNumber);
        }

        private static double HourAt(Json hours, double t)
        {
            double hour = 12;
            foreach (var h in hours.Items) if (t >= h[0].AsNumber) hour = h[1].AsNumber;
            return hour;
        }

        private static List<string> Strings(Json j) => j.Items.Select(x => x.AsString).ToList();

        private static Json Obj(params (string Key, Json Value)[] fields)
        {
            var o = Json.NewObject();
            foreach (var (k, v) in fields) o.Set(k, v);
            return o;
        }

        [Test]
        public void Scenario_FramesEventsAndBag_MatchGolden()
        {
            var s = G["script"];
            var p = Behavior;
            var spawns = s["spawns"].Items.Select(j => new AnimalSpawn
            {
                Species = j["species"].AsString,
                X = j["x"].AsNumber,
                Z = j["z"].AsNumber,
                Rot = j["rot"].AsNumber,
                Scale = j["scale"].AsNumber,
                Herd = (int)j["herd"].AsNumber,
            }).ToList();
            var swarms = s["swarms"].Items.Select(j => new SwarmSpawn
            {
                X = j["x"].AsNumber,
                Z = j["z"].AsNumber,
                Y = j["y"].AsNumber,
                Count = (int)j["count"].AsNumber,
                Radius = j["radius"].AsNumber,
                HeightMin = j["height"][0].AsNumber,
                HeightMax = j["height"][1].AsNumber,
            }).ToList();
            var rock = s["rock"];
            var ground = new RockGround { X = rock["x"].AsNumber, Z = rock["z"].AsNumber, R = rock["r"].AsNumber, Bound = s["bound"].AsNumber };
            var fauna = new Fauna(spawns, swarms, p, Defs, ground, (int)s["seed"].AsNumber);
            var loot = new Loot(LootFile);

            double dt = s["dt"].AsNumber;
            int steps = (int)System.Math.Round(s["end"].AsNumber / dt);
            int every = (int)System.Math.Round(5 / dt);
            var actions = s["actions"].Items;
            var done = new HashSet<int>();
            var events = Json.NewArray();
            var frames = Json.NewArray();

            for (int k = 1; k <= steps; k++)
            {
                double now = k * dt;
                var (hx, hz) = HeroAt(s["hero"], now);
                var view = new FaunaView { HeroX = hx, HeroZ = hz, Hour = HourAt(s["hour"], now) };
                foreach (var q in s["predators"].Items)
                    if (now >= q["from"].AsNumber && now < q["to"].AsNumber) view.Predators.Add((q["x"].AsNumber, q["z"].AsNumber));
                var fe = fauna.Update(now, dt, view);
                for (int i = 0; i < actions.Count; i++)
                {
                    var a = actions[i];
                    if (done.Contains(i) || now < a["t"].AsNumber) continue;
                    done.Add(i);
                    var an = fauna.ById(a["id"].AsString);
                    if (a["kind"].AsString == "hurt") fe.AddRange(fauna.Hurt(an, a["amount"].AsNumber, a["fx"].AsNumber, a["fz"].AsNumber, now, a["by"].AsString));
                    else fauna.AddState(an, a["tag"].AsString, now);
                }
                foreach (var e in fe)
                {
                    var ev = Obj(("t", now), ("type", e.Type), ("id", e.Animal.Id), ("from", Json.Str(e.From)), ("by", Json.Str(e.By)),
                        ("amount", e.Type == "hurt" || e.Type == "dot" ? Json.Num(e.Amount) : Json.Null), ("loot", Json.Str(e.Loot)));
                    events.Add(ev);
                    if (e.Type == "die")
                    {
                        foreach (var le in loot.DropFrom(e.Loot, e.Animal.Id, e.Animal.Deaths, e.Animal.X, e.Animal.Z, now))
                            events.Add(Obj(("t", now), ("type", "loot:drop"), ("item", le.Drop.Item), ("count", le.Drop.Count), ("x", le.Drop.X), ("z", le.Drop.Z), ("id", le.Drop.Id)));
                    }
                }
                foreach (var le in loot.Update(now, hx, hz, true))
                    events.Add(Obj(("t", now), ("type", "loot:" + le.Type), ("item", le.Drop.Item), ("count", le.Drop.Count), ("id", le.Drop.Id), ("taken", le.Type == "pickup" ? Json.Num(le.Taken) : Json.Null)));

                if (k % every == 0)
                {
                    var m = Fauna.MothAt(swarms[0], fauna.Orbits[0][2], now, fauna.Scatter[0], fauna.Wide, p.Moths);
                    var animals = Json.NewArray();
                    foreach (var a in fauna.List)
                    {
                        animals.Add(Obj(("id", a.Id), ("x", a.X), ("z", a.Z), ("yaw", a.Yaw), ("hp", a.Hp), ("mode", a.Mode), ("until", a.Until),
                            ("clip", Fauna.ClipOf(a, now)), ("rolls", a.Rolls), ("deaths", a.Deaths), ("states", Json.Array(a.States.Tags.Select(t => Json.Str(t))))));
                    }
                    frames.Add(Obj(("t", now), ("night", fauna.Night), ("glow", fauna.Glow), ("wide", fauna.Wide),
                        ("scatter", Json.Array(fauna.Scatter.Select(x => Json.Num(x)))),
                        ("moth", Obj(("x", m.X), ("y", m.Y), ("z", m.Z), ("yaw", m.Yaw), ("flap", m.Flap))),
                        ("prey", fauna.Prey(now).Count), ("animals", animals)));
                }
            }

            TestContext.Out.WriteLine($"Жизнь: кадров {frames.Count} (TS {G["frames"].Count}), событий {events.Count} (TS {G["events"].Count})");
            var diff = JsonCompare.Diff(G["frames"], frames, "frames", 10);
            diff.AddRange(JsonCompare.Diff(G["events"], events, "events", 10));
            var bag = Json.NewObject();
            foreach (var kv in loot.Bag) bag.Set(kv.Key, kv.Value);
            diff.AddRange(JsonCompare.Diff(G["bag"], bag, "bag"));
            Assert.That(loot.Drops.Count, Is.EqualTo((int)G["drops"].AsNumber), "предметов на земле в конце");
            Assert.That(diff, Is.Empty, string.Join("\n", diff));
        }

        [Test]
        public void LootRolls_MatchGolden()
        {
            var d = LootFile;
            var bad = new List<string>();
            foreach (var r in G["rolls"].Items)
            {
                var got = Json.NewArray();
                foreach (var x in Loot.Roll(d, r["table"].AsString, r["key"].AsString, (int)r["n"].AsNumber))
                    got.Add(Obj(("item", x.Item), ("count", x.Count)));
                bad.AddRange(JsonCompare.Diff(r["out"], got, $"rolls[{r["table"].AsString} {r["key"].AsString} {r["n"].AsNumber}]"));
            }
            Assert.That(bad, Is.Empty, string.Join("\n", bad));
        }

        [Test]
        public void Checks_MatchGolden()
        {
            var c = G["checks"];
            var known = new HashSet<string>(Strings(c["knownTags"]));
            var owners = Strings(c["owners"]);
            var loot = LootFile;
            var tables = new HashSet<string>(loot.Tables.Keys);
            var enemyOf = WorldData.LoadCreatures(Files).Species.ToDictionary(kv => kv.Key, kv => kv.Value.Enemy);

            Assert.That(Fauna.Validate(Behavior, enemyOf, known, tables), Is.EqualTo(Strings(c["fauna"])), "behavior как есть");
            Assert.That(Fauna.Validate(FaunaParams.FromJson(c["faunaBad"]["data"]), enemyOf, known, tables), Is.EqualTo(Strings(c["faunaBad"]["problems"])), "испорченный behavior");
            Assert.That(Loot.Validate(loot, owners), Is.EqualTo(Strings(c["loot"])), "loot.json как есть");
            Assert.That(Loot.Validate(LootData.FromJson(c["lootBad"]["data"]), owners.Concat(new[] { "dragon" })), Is.EqualTo(Strings(c["lootBad"]["problems"])), "испорченный loot.json");
        }

        [Test]
        public void Nightness_FollowsDawnAndDusk()
        {
            var p = Behavior;
            Assert.That(Fauna.Nightness(12, p.Dawn, p.Dusk), Is.EqualTo(0));
            Assert.That(Fauna.Nightness(23, p.Dawn, p.Dusk), Is.EqualTo(1));
            Assert.That(Fauna.Nightness(20, p.Dawn, p.Dusk), Is.EqualTo(0.5).Within(1e-12));
            Assert.That(Fauna.Nightness(6, p.Dawn, p.Dusk), Is.EqualTo(0.5).Within(1e-12));
            Assert.That(Fauna.Nightness(-1, p.Dawn, p.Dusk), Is.EqualTo(1));
        }
    }
}
