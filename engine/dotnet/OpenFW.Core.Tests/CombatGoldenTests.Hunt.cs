// Сверка с эталоном: охота волков на оленей (tools/golden/hunts.ts) — бой (Enemies.Hunt.cs) вместе с жизнью существ (Fauna.cs).

using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public partial class CombatGoldenTests
    {
        private sealed class WalkerGround : IFaunaGround
        {
            public Walker Walker;
            public bool CanStep(double fx, double fz, double tx, double tz) => Walker.CanStep(fx, fz, tx, tz);
        }

        private sealed class Herd : IWild
        {
            public Fauna Fauna;
            public readonly List<FaunaEvent> Events = new List<FaunaEvent>();
            public IReadOnlyList<PreyView> Prey(double now) => Fauna.Prey(now);
            public double Night => Fauna.Night;
            public void Bite(string prey, double damage, double fromX, double fromZ, double now) => Events.AddRange(Fauna.Hurt(Fauna.ById(prey), damage, fromX, fromZ, now, "predator"));
        }

        [Test]
        public void Hunts_MatchGolden()
        {
            var report = new Report();
            foreach (var story in G["hunts"].Items) PlayHunt(story, report);
            report.Done("Охота волков");
        }

        private static void PlayHunt(Json story, Report report)
        {
            string name = story["name"].AsString;
            var data = CombatData.FromJson(Files.Read("combat.json"));
            var hunt = data.Enemies.Find(k => k.Id == "wolf").Hunt;
            foreach (var kv in story["hunt"].Entries)
            {
                if (kv.Key == "every")
                {
                    hunt.EveryMin = kv.Value[0].AsNumber;
                    hunt.EveryMax = kv.Value[1].AsNumber;
                }
                else if (kv.Key == "leash") hunt.Leash = kv.Value.AsNumber;
                else if (kv.Key == "range") hunt.Range = kv.Value.AsNumber;
                else if (kv.Key == "retry") hunt.Retry = kv.Value.AsNumber;
                else Assert.Fail($"{name}: неизвестное поле охоты {kv.Key}");
            }
            var ground = new GroundMagic(Area, T, Props, Pp, Ep, Golden.Kit.React);
            var walker = new Walker(Area, T, P, Props, Pp, ground);
            var spawns = story["herd"].Items.Select(j => new AnimalSpawn { Species = j["species"].AsString, X = j["x"].AsNumber, Z = j["z"].AsNumber, Rot = j["rot"].AsNumber, Scale = j["scale"].AsNumber, Herd = (int)j["herd"].AsNumber }).ToList();
            var fauna = new Fauna(spawns, new List<SwarmSpawn>(), FaunaParams.FromJson(Files.Read("creatures.json")["behavior"]), data.States, new WalkerGround { Walker = walker }, (int)story["seed"].AsNumber);
            var herd = new Herd { Fauna = fauna };
            var combat = new Combat(Area, data, walker, CombatTools.From(Golden.Kit, ground)) { Wild = herd };
            var wolves = combat.Enemies.List.FindAll(e => e.Id.StartsWith(story["camp"].AsString + ":"));

            double dt = story["dt"].AsNumber, hx = story["hero"][0].AsNumber, hz = story["hero"][1].AsNumber;
            int steps = (int)story["steps"].AsNumber, every = (int)story["every"].AsNumber;
            var log = Json.NewArray();
            var frames = Json.NewArray();
            for (int i = 1; i <= steps; i++)
            {
                double now = i * dt;
                foreach (var op in story["ops"].Items.Where(o => (int)o["i"].AsNumber == i))
                {
                    var e = wolves.Find(w => w.Id == op["enemy"].AsString);
                    switch (op["do"].AsString)
                    {
                        case "near": hx = op["x"].AsNumber; hz = op["z"].AsNumber; break;
                        case "kill": e.Hp = 0; break;
                        case "state": combat.Enemies.AddState(e, op["tag"].AsString, now, op["seconds"].IsNumber ? op["seconds"].AsNumber : (double?)null); break;
                    }
                }
                herd.Events.Clear();
                var events = new List<CombatEvent>();
                combat.Update(now, dt, hx, hz, 0, -1, null, events);
                var seen = Json.Array(events.Select(CombatView.Event));
                var view = new FaunaView { HeroX = hx, HeroZ = hz, HeroAlive = combat.Hero.Alive, Hour = story["hour"].AsNumber };
                foreach (var w in wolves) if (w.Mode != EnemyMode.Dead) view.Predators.Add((w.X, w.Z));
                herd.Events.AddRange(fauna.Update(now, dt, view));
                if (events.Count > 0 || herd.Events.Count > 0)
                    log.Add(Json.NewObject().Set("i", i).Set("events", seen).Set("fauna", Json.Array(herd.Events.Select(e => CombatView.Row(e.Type, e.Animal.Id, e.By)))));
                if (i % every != 0) continue;
                frames.Add(Json.NewObject().Set("i", i)
                    .Set("wolves", Json.Array(wolves.Select(e => CombatView.Row(e.Id, e.X, e.Z, e.Yaw, e.Hp, CombatView.Low(e.Mode), e.Prey, e.StuckFor, CombatView.States(e.States),
                        e.Path == null ? Json.Null : CombatView.Row(e.Path.Points.Count, e.Path.I), e.Search != null, e.Blocked))))
                    .Set("deer", Json.Array(fauna.List.Select(a => CombatView.Row(a.Id, a.X, a.Z, a.Hp, a.Mode))))
                    .Set("hunger", Json.Array(combat.Enemies.Camps.Select(c => double.IsNaN(c.Hunger) ? Json.Null : Json.Num(c.Hunger)))));
            }
            report.Check(story["log"], log, $"{name}: события");
            report.Check(story["frames"], frames, $"{name}: снимки");
        }
    }
}
