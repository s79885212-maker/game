// Сверка с эталоном: заклинания врагов, призванные существа и бой по шагам времени (tools/golden/fights.ts).
// Бой проигрывает FightPlayer.cs.

using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Tests
{
    public partial class CombatGoldenTests
    {
        [Test]
        public void EnemySpells_MatchGolden()
        {
            var report = new Report();
            foreach (var e in G["spells"].Items)
            {
                string chain = e["chain"].AsString;
                var s = Golden.Kit.ForEnemy(chain);
                report.Check(e["out"], s.Error ?? SpellView(EnemyCast.From(s)), chain);
            }
            report.Done("Заклинания врагов");
        }

        private static Json SpellView(EnemyCast s) => Json.NewObject()
            .Set("chain", s.Chain).Set("castTime", s.CastTime).Set("power", s.Power).Set("tags", CombatView.Strings(s.Tags)).Set("states", CombatView.Strings(s.States))
            .Set("push", s.Push).Set("aim", CombatView.Low(s.Aim)).Set("support", s.Support).Set("cost", s.Cost);

        [Test]
        public void Allies_MatchGolden()
        {
            var report = new Report();
            var g = G["allies"];
            var specs = g["summons"].Items.Select(c => Golden.Kit.Cast(c.AsString).Summon).ToList();
            foreach (var e in g["spirits"].Items)
            {
                var spec = Allies.Spirit(Data.Enemies.Find(k => k.Id == e["kind"].AsString), FightPlayer.Raise(g["raise"]), Golden.Kit.WorldRules.Summon);
                specs.Add(spec);
                var view = SceneView.Summon(spec);
                if (spec.Why.Count == 0) view.Remove("why"); // духу объяснение не пишут
                report.Check(e["spec"], view, $"дух {spec.Name}");
            }
            foreach (var story in g["stories"].Items) PlayAllies(story, specs, report);
            report.Done("Существа");
        }

        private static void PlayAllies(Json story, List<Summon> specs, Report report)
        {
            var allies = new Allies(story["limit"].AsNumber);
            // Цели — одни и те же объекты всю историю, как в эталоне: существо помнит цель, а она бегает.
            var targets = Enumerable.Range(0, 4).Select(k => new AllyTarget { Id = $"t{k}" }).ToList();
            int i = 0;
            foreach (var e in story["steps"].Items)
            {
                double now = (i + 1) * 0.1;
                var op = e["op"];
                var first = new List<AllyEvent>();
                Json out_ = Json.Undefined;
                if (op["summon"].IsNumber)
                {
                    allies.Call(specs[(int)op["summon"].AsNumber], op["at"][0].AsNumber, op["at"][1].AsNumber, now, first);
                    out_ = Json.Array(first.Select(CombatView.Event));
                }
                else if (op["hurt"].IsString) out_ = allies.Hurt(op["hurt"].AsString, op["amount"].AsNumber);
                else if (op["clear"].AsBool)
                {
                    allies.Clear(first);
                    out_ = Json.Array(first.Select(CombatView.Event));
                }
                for (int k = 0; k < targets.Count; k++)
                {
                    var t = e["targets"][k];
                    targets[k].X = t[0].AsNumber;
                    targets[k].Z = t[1].AsNumber;
                    targets[k].Alive = t[2].AsBool;
                }
                var events = new List<AllyEvent>();
                allies.Update(now, 0.1, e["hero"][0].AsNumber, e["hero"][1].AsNumber, targets, events);
                var list = allies.List.Select(a => CombatView.Row(a.Id, a.X, a.Z, a.Yaw, a.Hp, CombatView.Low(a.Mode), a.Target?.Id));
                var got = Json.NewObject().Set("op", op).Set("out", out_).Set("hero", e["hero"]).Set("targets", e["targets"])
                    .Set("events", Json.Array(events.Select(CombatView.Event))).Set("list", Json.Array(list));
                report.Check(e, got, $"предел {story["limit"]}, шаг {i++}");
            }
        }

        [Test]
        public void Fights_MatchGolden()
        {
            var report = new Report();
            foreach (var f in G["fights"].Items)
            {
                var player = new FightPlayer(Area, T, P, Props, Pp, Ep, Data, Warrior, Golden.Kit);
                double dt = f["dt"].AsNumber;
                int i = 1, failed = report.Failed;
                foreach (var e in f["steps"].Items)
                {
                    report.Check(e, player.Step(e, i * dt, dt), $"{f["name"].AsString}, шаг {i++}");
                    if (report.Failed > failed) break; // дальше бой идёт по-другому: важно первое расхождение
                }
            }
            report.Done("Бои по шагам");
        }

        [Test]
        public void EnemySpellsInData_CastCleanly() =>
            Assert.That(Data.ValidateSpells(chain => Golden.Kit.ForEnemy(chain).Error), Is.Empty);
    }
}
