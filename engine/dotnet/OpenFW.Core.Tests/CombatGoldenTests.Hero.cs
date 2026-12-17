// Сверка с эталоном: временные состояния, мана воина, выносливость и защита, здоровье героя (tools/golden/hero.ts).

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
        private static readonly CombatData Data = WorldData.LoadCombat(Files);
        private static readonly WarriorParams Warrior = WorldData.LoadWarrior(Files);

        private static double? Opt(Json v) => v.IsNumber ? v.AsNumber : (double?)null;

        [Test]
        public void Status_MatchesGolden()
        {
            var report = new Report();
            var states = new States();
            var status = new Status();
            int i = 0;
            foreach (var e in G["status"].Items)
            {
                var op = e["op"];
                double now = op["now"].AsNumber;
                if (op["add"].IsString) states.Add(op["add"].AsString, now, Data.States, Opt(op["seconds"]));
                if (op["prune"].AsBool) states.Prune(now);
                status.Update(states, now, Data.States);
                var got = Json.NewObject().Set("op", op).Set("states", CombatView.States(states)).Set("active", CombatView.Strings(states.Active(now))).Set("status", CombatView.Status(status));
                report.Check(e, got, $"шаг {i++}");
            }
            report.Done("Состояния");
        }

        [Test]
        public void Inner_MatchesGolden()
        {
            var report = new Report();
            var g = G["inner"];
            foreach (var e in g["power"].Items)
            {
                double power = Warrior.Inner.Power(e["level"].AsNumber);
                var b = Warrior.Inner.Body(power);
                var body = Json.NewObject().Set("staminaRegen", b.StaminaRegen).Set("physical", b.Physical).Set("move", b.Move).Set("hp", b.Hp);
                report.Check(e, Json.NewObject().Set("level", e["level"]).Set("power", power).Set("body", body), $"уровень {e["level"]}");
            }
            foreach (var e in g["drain"].Items)
            {
                var d = Warrior.Inner.Step(e["on"].AsBool, e["mana"].AsNumber, e["dt"].AsNumber);
                report.Check(e["out"], Json.NewObject().Set("on", d.On).Set("spend", d.Spend).Set("why", d.Why), $"расход {e}");
            }
            foreach (var e in g["physical"].Items) report.Check(e["out"], Warrior.IsPhysical(e["tags"].Items.Select(x => x.AsString)), $"физическое {e["tags"]}");
            report.Done("Мана воина");
        }

        [Test]
        public void Defense_MatchesGolden()
        {
            var report = new Report();
            int n = 0;
            foreach (var story in G["defense"].Items)
            {
                var d = story["tags"].AsBool ? new Defense(Warrior, Golden.Kit.PropTags) : new Defense(Warrior);
                int i = 0;
                foreach (var e in story["steps"].Items)
                {
                    double now = e["op"]["now"].AsNumber;
                    var got = Json.NewObject().Set("op", e["op"]).Set("out", DefenseOp(d, e["op"], now))
                        .Set("stamina", d.Stamina(now)).Set("later", d.Stamina(now + 1.5)).Set("max", d.Max).Set("armor", d.Armor.Id)
                        .Set("armorTags", CombatView.Strings(d.ArmorTags())).Set("move", d.MoveMul()).Set("blocking", d.Blocking).Set("invulnerable", d.Invulnerable(now));
                    report.Check(e, got, $"история {n}, шаг {i++}");
                }
                n++;
            }
            report.Done("Защита");
        }

        private static Json DefenseOp(Defense d, Json op, double now)
        {
            switch (op["do"].AsString)
            {
                case "hit":
                    var h = op["hit"];
                    var hit = new IncomingHit { Amount = h["amount"].AsNumber, Physical = h["physical"].AsBool, Melee = h["melee"].AsBool, FromX = h["fromX"].AsNumber, FromZ = h["fromZ"].AsNumber };
                    var guard = op["guard"].IsObject ? new Weapon { Name = op["guard"]["name"].AsString, Guard = op["guard"]["guard"].AsNumber } : null;
                    var r = d.ResolveHit(hit, op["at"][0].AsNumber, op["at"][1].AsNumber, op["face"][0].AsNumber, op["face"][1].AsNumber, guard, now);
                    return Json.NewObject().Set("amount", r.Amount).Set("outcome", CombatView.Low(r.Outcome)).Set("stamina", r.Stamina)
                        .Set("heroState", r.HeroState).Set("attackerState", r.AttackerState).Set("parts", CombatView.Strings(r.Parts));
                case "dodge": return CombatView.Attempt(d.Dodge(now));
                case "up": d.BlockUp(now); break;
                case "down": d.BlockDown(now); break;
                case "spend": return CombatView.Attempt(d.Spend(op["cost"].AsNumber, now, op["what"].AsString));
                case "armor": return d.SetArmor(op["id"].AsString, now).Id;
                case "boost": d.SetBoost(op["power"].IsNumber ? Warrior.Inner.Body(op["power"].AsNumber) : null, now); break;
                case "max": d.SetMax(op["max"].AsNumber, now); break;
                case "reset": d.Reset(); break;
                default: Assert.Fail($"неизвестное действие {op}"); break;
            }
            return Json.Undefined;
        }

        [Test]
        public void Hero_MatchesGolden()
        {
            var report = new Report();
            int n = 0;
            foreach (var story in G["hero"].Items)
            {
                var hero = new Hero(Area, Data.Hero, Data.States, story["start"].AsString);
                int i = 0;
                foreach (var e in story["steps"].Items)
                {
                    double now = e["op"]["now"].AsNumber;
                    var got = Json.NewObject().Set("op", e["op"]).Set("out", HeroOp(hero, e["op"], now))
                        .Set("hp", hero.Hp).Set("alive", hero.Alive).Set("safe", hero.Safe.Id).Set("states", CombatView.States(hero.States))
                        .Set("status", CombatView.Status(hero.Status)).Set("left", hero.DeathLeft(now)).Set("dot", hero.DotShown);
                    report.Check(e, got, $"история {n}, шаг {i++}");
                }
                n++;
            }
            report.Done("Герой");
        }

        private static Json HeroOp(Hero hero, Json op, double now)
        {
            switch (op["do"].AsString)
            {
                case "update":
                    var h = op["harm"];
                    var harm = h.IsObject ? new Harm { Dps = h["dps"].AsNumber, Adds = h["adds"].AsString } : null;
                    var events = new List<CombatEvent>();
                    hero.Update(now, op["dt"].AsNumber, op["x"].AsNumber, op["z"].AsNumber, harm, events);
                    return Json.Array(events.Select(CombatView.Event));
                case "hurt": return hero.Hurt(op["amount"].AsNumber, now);
                case "heal": hero.Heal(op["amount"].AsNumber); break;
                case "state": hero.AddState(op["tag"].AsString, now, Opt(op["seconds"])); break;
                case "respawn": return hero.Respawn().Id;
                case "reset": hero.Reset(); break;
                default: Assert.Fail($"неизвестное действие {op}"); break;
            }
            return Json.Undefined;
        }
    }
}
