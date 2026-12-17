// Остальная магия C# против эталона TypeScript: заклинание в мире и на сцене (build/golden/spell.json),
// оружие, предметы, мастерство, рост, запас маны, знания и проверка данных (build/golden/magic.json).
// Истории повторяют те же шаги, что TS: вход шага — из golden, сверяется ответ каждого шага и сохранение в конце.

using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;
using static OpenFW.Tests.SceneView;

namespace OpenFW.Tests
{
    public class MagicGoldenTests
    {
        private static MagicKit Kit => Golden.Kit;
        private static Json G => Golden.Magic;

        private static List<string> Texts(Json j) => j.Items.Select(Js.Str).ToList();
        private static List<List<string>> Lists(Json j) => j.Items.Select(Texts).ToList();
        private static double? OptNum(Json j) => j.IsNumber ? j.AsNumber : (double?)null;
        private static Boost BoostOf(Json j) => j.IsObject ? new Boost { Mul = j["mul"].AsNumber, Text = j["text"].AsString } : null;

        // --- Мир и сцена ---

        [Test]
        public void Scene_MatchesGolden()
        {
            var report = new Report();
            var targets = Lists(Golden.Spell["sceneTargets"]);
            foreach (var c in Golden.Spell["cases"].Items)
            {
                var run = Run.Spell(c["chain"].AsString, Kit.Book, GoldenView.Env(c["env"]));
                foreach (var k in c["casts"].Items)
                {
                    var scene = Kit.ToScene(Cast.Spell(run, Kit.Book, GoldenView.Options(k["options"])));
                    report.Check(k["scene"], SceneView.Scene(scene, Kit, targets), $"«{c["chain"].AsString}» env {c["env"]} опции {k["options"]}");
                }
            }
            report.Done("сцена");
        }

        [Test]
        public void World_MatchesGolden()
        {
            var report = new Report();
            foreach (var c in Golden.Spell["cases"].Items)
            {
                var chain = c["chain"].AsString;
                var env = GoldenView.Env(c["env"]);
                var e = c["inWorld"];
                var tags = Json.Array(Run.Spell(chain, Kit.Book, env).Things.Select(t => Strings(SpellEffects.ThingTags(t, Kit.WorldRules))));
                report.Check(e["thingTags"], tags, $"«{chain}» метки вещей");
                var impact = Kit.Impact(chain, new CastOptions { Env = env });
                report.Check(e["impact"], impact.Why != null ? Json.Str(impact.Why) : SceneView.Impact(impact.Impact), $"«{chain}» след, env {c["env"]}");
                if (!e["enemy"].IsUndefined) report.Check(e["enemy"], Enemy(Kit.ForEnemy(chain)), $"«{chain}» у врага");
            }
            report.Done("мир");
        }

        // --- Оружие и предметы ---

        [Test]
        public void Arms_MatchGolden()
        {
            var report = new Report();
            var g = G["arms"];
            List<List<string>> targets = Lists(g["targets"]), few = Lists(g["few"]);
            var strike = InnerStrike.FromJson(g["strike"]);
            var enchants = new Dictionary<string, Enchant>();
            foreach (var e in g["enchants"].Items)
            {
                var chain = e["chain"].AsString;
                enchants[chain] = Enchanting.FromSpell(Cast.Spell(chain, Kit.Book), Kit.Book, Kit.WorldRules);
                report.Check(e["enchant"], EnchantView(enchants[chain]), $"зачарование «{chain}»");
            }
            Assert.That(g["weapons"].Items.Select(w => w["id"].AsString), Is.EqualTo(Kit.WeaponList.Select(w => w.Id)));
            foreach (var w in g["weapons"].Items)
            {
                var id = w["id"].AsString;
                var arm = Kit.Arm(id);
                report.Check(w["kind"], arm.Kind.Id, $"{id}: вид");
                report.Check(w["model"], arm.Kind.Model, $"{id}: модель");
                report.Check(w["describe"], Weapons.Describe(arm.Weapon, Kit.TagName), $"{id}: описание");
                report.Check(w["strikes"], Json.Array(targets.Select(t => Hit(arm.Hit(t)))), $"{id}: удар");
                foreach (var u in w["uses"].Items)
                {
                    var which = u["which"];
                    var where = $"{id}: приём {which}, бонус {u["bonus"]}";
                    var b = u["bonus"];
                    var bonus = b.IsObject ? new ArmsBonus { Damage = b["damage"].AsNumber, Stamina = b["stamina"].AsNumber, Time = b["time"].AsNumber } : null;
                    var use = which.IsNumber ? arm.Use((int)which.AsNumber, bonus) : arm.Use(which.AsString, bonus);
                    report.Check(u["use"], Move(use, targets), where);
                    foreach (var e in u["empowered"].Items)
                    {
                        var on = Inner.Empower(use, strike, e["power"].AsNumber);
                        report.Check(e["use"], Move(on, few), $"{where}, мана воина {e["power"]}");
                        report.Check(e["mana"], on.Mana, $"{where}, цена в мане");
                    }
                    foreach (var e in u["enchanted"].Items)
                    {
                        var on = Enchanting.Apply(use, enchants[e["chain"].AsString], Kit.Reactions);
                        report.Check(e["use"], Move(on, few), $"{where}, зачарование {e["chain"]}");
                        report.Check(e["empowered"], Move(Inner.Empower(on, strike, g["enchantPower"].AsNumber, use.Damage), few), $"{where}, зачарование {e["chain"]} и мана воина");
                    }
                }
                Assert.That(arm.Use(99), Is.Null);
                Assert.That(arm.Use("нет такого"), Is.Null);
            }
            report.Done("оружие");
        }

        [Test]
        public void Gear_MatchesGolden()
        {
            var report = new Report();
            var g = G["gear"];
            foreach (var c in g["cases"].Items)
            {
                var gear = Kit.GearFor(c["weapon"].AsString, Texts(c["items"]));
                var where = $"{c["weapon"]} + {c["items"]}";
                report.Check(c["busyHands"], gear.BusyHands, $"{where}: руки");
                report.Check(c["on"], Strings(gear.Items.Select(x => x.Id)), $"{where}: действует");
                report.Check(c["off"], Json.Array(gear.Off.Select(x => Json.NewObject().Set("id", x.Item.Id).Set("why", x.Why))), $"{where}: не действует");
                report.Check(c["mana"], gear.Mana, $"{where}: мана");
            }
            foreach (var d in g["describe"].Items)
                report.Check(d["text"], Gear.Describe(Kit.ItemRules.Items.Find(x => x.Id == d["id"].AsString), a => Kit.Book.World.Aspects[a].Name), $"описание {d["id"]}");
            foreach (var p in g["pools"].Items) report.Check(p["pool"], Pool(Kit.Pool(p["level"].AsNumber, p["extra"].AsNumber)), $"запас, уровень {p["level"]}");
            foreach (var p in g["props"].Items) report.Check(p["tags"], Strings(Kit.PropTags(Book.ToProps(p["props"]))), $"метки свойств {p["props"]}");
            report.Done("предметы");
        }

        private static Json Pool(PoolRules p) => Json.NewObject().Set("max", p.Max).Set("regen", p.Regen).Set("regenDelay", p.RegenDelay);

        // --- Мастерство и рост ---

        [Test]
        public void Fingerprints_MatchGolden()
        {
            var report = new Report();
            foreach (var f in G["fingerprints"].Items) report.Check(f["fingerprint"], Mastery.Fingerprint(f["chain"].AsString, Kit.Book), $"«{f["chain"].AsString}»");
            report.Done("отпечатки");
        }

        [Test]
        public void Mastery_MatchesGolden()
        {
            var report = new Report();
            var rules = Kit.MasteryRules;
            foreach (var story in G["mastery"].Items)
            {
                var state = Mastery.NewMage(rules, OptNum(story["talent"]));
                int n = 0;
                foreach (var s in story["steps"].Items)
                {
                    var where = $"талант {story["talent"]}, шаг {n}";
                    // Посреди истории — сохранение и загрузка: игра не должна ничего потерять.
                    if (n++ == 80) state = MageState.FromJson(JsonReader.Parse(state.ToJson().ToString()));
                    var chain = s["chain"].AsString;
                    var c = s["case"];
                    var practice = new PracticeCase
                    {
                        Place = c["place"].AsString,
                        Target = c["target"].AsString,
                        Difficulty = OptNum(c["difficulty"]),
                        Teacher = c["teacher"].AsString,
                        Empty = c["empty"].AsBool,
                        Boost = BoostOf(c["boost"]),
                    };
                    report.Check(s["report"], Practice(Mastery.Practice(state, chain, practice, Kit.Book, rules)), where);
                    report.Check(s["stats"], Stats(Mastery.Stats(state, rules)), $"{where}: маг");
                    report.Check(s["spell"], SpellInfo(Mastery.OfSpell(state, chain, Kit.Book, rules)), $"{where}: заклинание");
                    var k = s["cast"];
                    if (!k.IsObject) continue;
                    var cast = Mastery.CastAsMage(chain, state, Kit.Book, rules, new CastOptions { Seed = k["seed"].AsNumber });
                    report.Check(k, Json.NewObject().Set("seed", k["seed"]).Set("cost", cast.Cost).Set("power", cast.Power).Set("stability", cast.Stability).Set("failure", cast.Failure?.Kind.Id), $"{where}: каст");
                }
                report.Check(story["state"], state.ToJson(), $"талант {story["talent"]}: сохранение");
            }
            report.Done("мастерство");
        }

        [Test]
        public void ArmsMastery_MatchesGolden()
        {
            var report = new Report();
            foreach (var story in G["armsMastery"].Items)
            {
                var arms = new ArmsMastery(Kit.ArmsRules, story["saved"].IsObject ? story["saved"] : null);
                int n = 0;
                foreach (var s in story["steps"].Items)
                {
                    var kind = s["kind"].AsString;
                    var hits = s["hits"].Items.Select(h => new HitRecord { Target = h["target"].AsString, What = h["what"].AsString, Move = h["move"].AsString }).ToList();
                    var gain = arms.Record(kind, hits, BoostOf(s["boost"]));
                    var bonus = arms.Bonus(kind);
                    var actual = Json.NewObject().Set("report", Gain(gain).Set("why", gain.Why)).Set("xp", arms.Xp(kind)).Set("next", Num(arms.Next(kind)))
                        .Set("bonus", Json.NewObject().Set("damage", bonus.Damage).Set("stamina", bonus.Stamina).Set("time", bonus.Time));
                    foreach (var k in actual.Keys) report.Check(s[k], actual[k], $"шаг {n}, {kind}: {k}");
                    n++;
                }
                report.Check(story["state"], arms.ToJson(), "сохранение");
            }
            report.Done("мастерство оружия");
        }

        [Test]
        public void Growth_MatchesGolden()
        {
            var report = new Report();
            var rules = Kit.GrowthRules;
            foreach (var s in G["growth"]["styles"].Items)
            {
                var a = s["action"];
                var action = a["spell"].AsBool ? StyleAction.Spell : a["defense"].AsBool ? StyleAction.Defense : StyleAction.Strike(a["kind"].AsString);
                report.Check(s["style"], Growth.StyleFor(rules, action)?.Id, $"стиль действия {a}");
            }
            foreach (var story in G["growth"]["stories"].Items)
            {
                var state = new GrowthState();
                int n = 0;
                foreach (var s in story["steps"].Items)
                {
                    if (n == 70) state = GrowthState.FromJson(JsonReader.Parse(state.ToJson().ToString()));
                    var where = $"шаг {n++}";
                    Growth.RecordStyle(state, rules, s["style"].AsString, s["points"].AsNumber);
                    var boost = Growth.LearnBoost(state, rules, s["boostStyle"].AsString, s["talent"].AsNumber);
                    report.Check(s["boost"], Json.NewObject().Set("mul", boost.Mul).Set("text", boost.Text), $"{where}: множитель");
                    double xp = Growth.DefenseXp(rules, s["outcome"].AsString);
                    report.Check(s["base"], xp, $"{where}: опыт защиты");
                    report.Check(s["body"], Gain(Growth.AddBodyXp(state, rules, xp * boost.Mul * 3)), $"{where}: тело");
                    report.Check(s["profile"], Profile(Growth.Profile(state, rules)), $"{where}: стили");
                    var body = Growth.Body(state, rules, 100);
                    report.Check(s["stats"], Level(body).Set("stamina", body.Stamina), $"{where}: уровень тела");
                    report.Check(s["hero"], Level(Growth.Hero(s["mageXp"].AsNumber, state, rules)), $"{where}: герой");
                }
                report.Check(story["state"], state.ToJson(), "сохранение");
            }
            report.Done("рост");
        }

        [Test]
        public void Caster_MatchesGolden()
        {
            var report = new Report();
            var p = G["caster"]["pool"];
            var caster = new Caster(new PoolRules { Max = p["max"].AsNumber, Regen = p["regen"].AsNumber, RegenDelay = p["regenDelay"].AsNumber });
            int n = 0;
            foreach (var s in G["caster"]["steps"].Items)
            {
                double now = s["now"].AsNumber, cost = s["cost"]["cost"].AsNumber;
                var form = s["cost"]["form"].AsString;
                var check = caster.Check(cost, now, form);
                if (check.Ok) caster.Spend(cost, now, form, s["cost"]["cooldown"].AsNumber);
                if (s["setMax"].IsNumber) caster.SetMax(s["setMax"].AsNumber, now);
                if (s["reset"].AsBool) caster.Reset();
                var actual = Json.NewObject()
                    .Set("check", Json.NewObject().Set("ok", check.Ok).Set("why", check.Why).Set("wait", Num(check.Wait)))
                    .Set("max", caster.Max).Set("energy", caster.Energy(now)).Set("later", caster.Energy(now + 3))
                    .Set("cooldowns", Json.Array(caster.Cooldowns(now).Select(x => Json.NewObject().Set("form", x.Form).Set("left", x.Left).Set("total", x.Total))));
                foreach (var k in actual.Keys) report.Check(s[k], actual[k], $"шаг {n}: {k}");
                n++;
            }
            report.Done("запас маны");
        }

        // --- Знания ---

        [Test]
        public void Knowledge_MatchesGolden()
        {
            var report = new Report();
            var rules = Golden.LearningRules;
            var g = G["knowledge"];
            report.Check(g["start"], Learning.New(rules).ToJson(), "с чего начинает маг");
            report.Check(g["all"], Learning.All(rules, Kit.Book).ToJson(), "все знания");
            foreach (var h in g["how"].Items)
                report.Check(h["how"], Strings(Learning.HowToGet(h["block"].AsString, rules, x => $"точка {x}", x => $"враг {x}")), $"как получить {h["block"]}");
            foreach (var story in g["stories"].Items)
            {
                var k = Learning.New(rules);
                int n = 0;
                foreach (var s in story["steps"].Items)
                {
                    if (n == 50) k = KnowledgeState.FromJson(JsonReader.Parse(k.ToJson().ToString()));
                    var where = $"шаг {n++} ({s["what"].AsString})";
                    report.Check(s["unknown"], Strings(Learning.Unknown(k, s["chain"].AsString, Kit.Book)), $"{where}: незнакомые блоки");
                    report.Check(s["learned"], LearnedView(Act(k, s, rules)), where);
                }
                foreach (var r in story["ready"].Items) report.Check(r["chain"], Learning.Ready(k, r["id"].AsString, rules)?.Chain, $"готовое {r["id"]}");
                report.Check(story["state"], k.ToJson(), "сохранение");
            }
            report.Done("знания");
        }

        private static Learned Act(KnowledgeState k, Json s, LearningRules rules)
        {
            switch (s["what"].AsString)
            {
                case "visit": return Learning.Visit(k, s["point"].AsString, rules);
                case "peek": return Learning.Peek(k, s["enemy"].AsString, s["seen"].AsString, rules);
                default:
                    var f = s["facts"];
                    return Learning.Experiment(k, new CastFacts { Made = Texts(f["made"]), Used = Texts(f["used"]), Reactions = Texts(f["reactions"]) }, rules);
            }
        }

        // --- Проверка данных ---

        [Test]
        public void DataErrors_MatchGolden()
        {
            var report = new Report();
            var files = DataFiles.FromFolder(Golden.DataDir);
            var tags = files.Read("tags.json")["names"].Keys;
            var combat = files.Read("combat.json");
            var points = files.Read("area.json")["points"].Items.Select(p => p["id"].AsString).ToList();
            var enemies = combat["enemies"].Items.Select(e => e["id"].AsString).ToList();
            var checks = new Dictionary<string, Action<Json>>
            {
                ["mastery"] = r => Mastery.CreateRules(r),
                ["world"] = r => MagicWorldRules.Create(r, Kit.Book, tags, Kit.Reactions.Select(x => x.Id), combat["states"].Keys),
                ["visual"] = r => MagicVisualRules.Create(r, Kit.Book),
                ["items"] = r => ItemRules.Create(r, Kit.Book.World.AspectOrder, Kit.WeaponList),
                ["learning"] = r => LearningRules.Create(r, Kit.Book, points, enemies),
                ["reactions"] = r => Weapons.CreateReactions(r, tags),
                ["weapons"] = r => Weapons.Create(r, tags),
                ["kinds"] = r => Weapons.CreateKinds(r, combat["states"].Keys),
                ["armsMastery"] = r => ArmsMasteryRules.Create(r["mastery"]),
                ["growth"] = r => Growth.CreateRules(r, Kit.WeaponKinds.Select(k => k.Id)),
            };
            foreach (var c in G["errors"].Items)
            {
                var check = c["check"].AsString;
                string error = null;
                try
                {
                    checks[check](c["raw"]);
                }
                catch (MagicDataException e)
                {
                    // У мастерства оружия эталон — только список проблем, без заголовка.
                    error = check == "armsMastery" ? string.Join("\n", e.Problems) : e.Message;
                }
                report.Check(c["error"], error, $"{check}: {c["name"].AsString}");
            }
            report.Done("ошибки данных");
        }
    }
}
