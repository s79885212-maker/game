// Цена, сила, стабильность и сбой заклинания (перенос src/spell/cast.ts, vision §3, §7, §8, §9).
//
//   цена  = (цена блоков + вложенная мана) × окружение × (1 − скидки);
//   сила  = base × (мана / default) ^ manaExp × окружение × мастерство (× склонность предмета к аспекту);
//   стабильность = 1 − сумма штрафов; шанс сбоя = 1 − стабильность;
//   сбой  — вид по весу среди подходящих, описан вещами самого заклинания; условие — ставка.
// Каждое слагаемое — в разбивку (Parts). Числа — rules.json и stability.json. Случайность — только по seed.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    public static class Cast
    {
        internal static double R1(double x) => Js.Round(x * 10) / 10;
        internal static double R2(double x) => Js.Round(x * 100) / 100;
        private static string N(double x) => Js.NumberToString(x);

        /// <summary>Уровни усилителей нужного вида на явлении.</summary>
        private static double Levels(List<Placed> amps, string affects) =>
            amps.Sum(a => a.Block.Stage == Stages.Amplifier && a.Block.Affects == affects ? a.Amount ?? 1 : 0);

        public static SpellCast Spell(string text, BlockBook book, CastOptions options = null)
        {
            options ??= new CastOptions();
            return Spell(Run.Spell(text, book, options.Env), book, options);
        }

        public static SpellCast Spell(ParsedSpell spell, BlockBook book, CastOptions options = null)
        {
            options ??= new CastOptions();
            return Spell(Run.Spell(spell, book, options.Env), book, options);
        }

        public static SpellCast Spell(SpellRun run, BlockBook book, CastOptions options = null)
        {
            options ??= new CastOptions();
            var spell = run.Spell;
            var rules = book.Rules;
            var pen = book.Penalties;
            double mastery = Math.Min(1, Math.Max(0, options.Mastery ?? 0));
            var gear = options.Gear;
            // Предметы мага прибавляют контроль (точность) к контролю самого мага.
            double gearControl = gear != null ? gear.Items.Sum(it => it.Control) : 0;
            double control = Math.Min(1, Math.Max(0, (options.Control ?? 0.5) + gearControl));
            var codes = new HashSet<string>(run.Oddities.Select(o => o.Code));
            var result = new SpellCast { Run = run };

            // --- Цена (vision §8) ---
            var costParts = result.CostParts;
            double structure = 0;
            string source = null;
            double weakenSteps = 0;
            void AddCost(string text, double value)
            {
                if (value != 0 && !double.IsNaN(value)) costParts.Add(new Part { Text = text, Value = R1(value) });
                structure += value;
            }
            foreach (var step in spell.Steps)
            {
                switch (step.Kind)
                {
                    case StepKind.Energy:
                        source = step.Energy.Block.Stage == Stages.Energy ? step.Energy.Block.Source : null;
                        AddCost(step.Energy.Block.Name, step.Energy.Block.Cost);
                        break;
                    case StepKind.Object:
                        foreach (var p in step.Objects.Concat(step.Modifiers))
                        {
                            bool created = p.Block.Stage == Stages.Object && p.Block.Kind == "material" && source == "pure";
                            AddCost(created ? $"{p.Block.Name} — из ничего ×{N(rules.Cost.PureCreateMul)}" : p.Block.Name,
                                p.Block.Cost * (created ? rules.Cost.PureCreateMul : 1));
                        }
                        break;
                    case StepKind.Phenomenon:
                        AddCost(step.Phenomenon.Block.Name, step.Phenomenon.Block.Cost);
                        foreach (var a in step.Amplifiers)
                        {
                            double lvl = a.Amount ?? 1;
                            if (lvl > 0) AddCost($"{a.Block.Name} +{N(lvl)}", a.Block.Cost * lvl);
                            else weakenSteps += -lvl;
                        }
                        break;
                    default:
                        AddCost(step.Direction.Block.Name, step.Direction.Block.Cost);
                        break;
                }
            }
            foreach (var c in spell.Conditions) AddCost(c.Block.Name, c.Block.Cost);
            if (spell.Mana != 0) costParts.Add(new Part { Text = "вложенная мана", Value = spell.Mana });

            double manaW = run.Energy.Sum(e => e.Mana);
            double Avg(Func<EnergyUse, double> key) => manaW != 0 ? run.Energy.Sum(e => key(e) * e.Mana) / manaW : 1;
            double envCost = Avg(e => e.CostMul);
            double weaken = Math.Min(rules.Cost.MaxDiscount, weakenSteps * rules.Cost.WeakenDiscountPerLevel);
            double masteryCost = rules.Mastery.CostDiscount * mastery;
            double cost = (structure + spell.Mana) * envCost * (1 - weaken) * (1 - masteryCost);
            var penalty = options.Penalty;
            if (penalty != null && penalty.CostMul != 1)
            {
                cost *= penalty.CostMul;
                costParts.Add(new Part { Text = $"{penalty.Text} ×{N(R2(penalty.CostMul))}", Value = 0 });
            }
            if (envCost != 1) costParts.Add(new Part { Text = $"окружение ×{N(R2(envCost))}", Value = 0 });
            if (weaken != 0) costParts.Add(new Part { Text = $"ослабление: −{N(Js.Round(weaken * 100))}%", Value = 0 });
            if (masteryCost != 0) costParts.Add(new Part { Text = $"мастерство: −{N(Js.Round(masteryCost * 100))}%", Value = 0 });

            // --- Сила (vision §3) ---
            bool dead = codes.Contains(OddityCodes.NoEnergy) || codes.Contains(OddityCodes.Empty);
            var powerParts = result.PowerParts;
            double power = 0;
            if (!dead && spell.Mana > 0)
            {
                double fromMana = rules.Power.Base * Math.Pow(spell.Mana / rules.Mana.Default, rules.Power.ManaExp);
                powerParts.Add(new Part { Text = $"{N(spell.Mana)} маны", Value = R1(fromMana) });
                power = fromMana;
                double envPower = Avg(e => e.PowerMul);
                if (envPower != 1)
                {
                    power *= envPower;
                    // Чистая энергия всегда немного сильнее; рядом со своим аспектом — ещё (vision §3).
                    bool pure = run.Energy.Any(e => e.Block.Source == "pure");
                    powerParts.Add(new Part { Text = $"{(pure ? "чистая энергия" : "окружение")} ×{N(R2(envPower))}", Value = R1(power) });
                }
                if (penalty != null && penalty.PowerMul != 1)
                {
                    power *= penalty.PowerMul;
                    powerParts.Add(new Part { Text = $"{penalty.Text} ×{N(R2(penalty.PowerMul))}", Value = R1(power) });
                }
                if (mastery != 0)
                {
                    power *= 1 + rules.Mastery.PowerBonus * mastery;
                    powerParts.Add(new Part { Text = $"мастерство ×{N(R2(1 + rules.Mastery.PowerBonus * mastery))}", Value = R1(power) });
                }
                // Склонность предмета мага к аспекту: энергия заклинания этого аспекта — сильнее (vision §22).
                foreach (var it in gear?.Items ?? new List<MageItem>())
                {
                    if (string.IsNullOrEmpty(it.Aspect) || it.AspectPower == 1 || !run.Energy.Any(e => e.Block.Aspect == it.Aspect)) continue;
                    power *= it.AspectPower;
                    var aspectName = book.World.Aspects.TryGetValue(it.Aspect, out var asp) && asp.Name != null ? asp.Name : it.Aspect;
                    powerParts.Add(new Part { Text = $"{it.Name}: склонность к аспекту «{aspectName}» ×{N(R2(it.AspectPower))}", Value = R1(power) });
                }
            }
            double Mul(double lvl, double per, double floor) => Math.Max(floor, 1 + per * lvl);
            // Склонность аспекта (materials.json → aspects → affinity): аспект — у последней энергии перед явлением.
            string aspect = null;
            foreach (var s in spell.Steps)
            {
                if (s.Kind == StepKind.Energy && s.Energy.Block.Stage == Stages.Energy) aspect = s.Energy.Block.Aspect;
                if (s.Kind != StepKind.Phenomenon) continue;
                bool hasAffinity = aspect != null && book.World.Aspects.TryGetValue(aspect, out var asp) && asp.Affinity != null && asp.Affinity.Contains(s.Phenomenon.Block.Id);
                double affinity = hasAffinity ? rules.Power.AffinityMul : 1;
                result.Phenomena.Add(new PhenomenonPower
                {
                    At = s.Phenomenon.Index,
                    Id = s.Phenomenon.Block.Id,
                    Name = s.Phenomenon.Block.Name,
                    Power = R1(power * affinity * Mul(Levels(s.Amplifiers, "power"), rules.Power.PerLevel, rules.Power.WeakFloor)),
                    Size = R2(Mul(Levels(s.Amplifiers, "size"), rules.Scale.PerLevel, rules.Scale.Floor)),
                    Duration = R2(Mul(Levels(s.Amplifiers, "duration"), rules.Scale.PerLevel, rules.Scale.Floor)),
                });
            }

            // --- Условие-ставка (vision §7) ---
            var conds = spell.Conditions.Select(p => p.Block).Where(b => b.Stage == Stages.Condition).ToList();
            if (conds.Count > 0)
            {
                result.Condition = new SpellCondition
                {
                    Blocks = conds,
                    MetMul = R2(conds.Aggregate(1.0, (m, c) => m * c.MetMul)),
                    MissMul = R2(conds.Aggregate(1.0, (m, c) => m * c.MissMul)),
                };
            }

            // --- Стабильность (vision §9) ---
            var stabilityParts = result.StabilityParts;
            void AddPen(string text, double value)
            {
                if (value != 0 && !double.IsNaN(value)) stabilityParts.Add(new Part { Text = text, Value = R2(value) });
            }
            double extraBlocks = Math.Max(0, spell.Placed.Count - pen.FreeBlocks);
            AddPen($"много блоков: {spell.Placed.Count} (свободно {N(pen.FreeBlocks)})", extraBlocks * pen.PerBlock);
            double plus = 0, minus = 0;
            foreach (var s in spell.Steps)
            {
                if (s.Kind != StepKind.Phenomenon) continue;
                foreach (var a in s.Amplifiers)
                {
                    double l = a.Amount ?? 1;
                    if (l > 0) plus += l;
                    else minus += -l;
                }
            }
            AddPen($"усилители: +{N(plus)} ступ.", plus * pen.PerPositiveLevel);
            AddPen($"ослабление: −{N(minus)} ступ. стабилизирует", minus * pen.PerNegativeLevel);
            AddPen("новое заклинание (мало мастерства)", pen.Unmastered * (1 - mastery));
            AddPen(gearControl != 0 ? $"контроль мага (предметы +{N(Js.Round(gearControl * 100))}%)" : "контроль мага", pen.WeakMage * (1 - control));
            // Руки (vision §22): обе руки заняты оружием без предмета мага — труднее.
            if (!string.IsNullOrEmpty(gear?.BusyHands)) AddPen($"руки заняты: {gear.BusyHands}", pen.HandsBusy);
            foreach (var it in gear?.Items ?? new List<MageItem>()) AddPen(it.Name, -it.Stability);
            if (penalty != null) AddPen(penalty.Text, penalty.Stability);
            // Высшие блоки (Остановить, Воскресить) слабому магу даются тяжело.
            var high = spell.Placed.Where(p => p.Block.High).ToList();
            double below = Math.Max(0, pen.HighMinLevel - (options.Level ?? 0));
            if (high.Count > 0 && below != 0)
                AddPen($"высший блок {string.Join(", ", high.Select(p => p.Block.Name))}: уровень мага ниже {N(pen.HighMinLevel)}", below * pen.HighPerLevelBelow);
            foreach (var e in run.Energy)
            {
                if (e.Block.Source == "pure" && options.Env != null && options.Env.IsAbsent(e.Block.Aspect)) AddPen($"{e.Block.Name}: аспекта вокруг нет", pen.PureAbsent);
            }
            if (spell.Mana > rules.Mana.Default)
                AddPen($"много маны: {N(spell.Mana)}", (spell.Mana - rules.Mana.Default) / rules.Mana.Default * pen.PerExtraManaStep);
            double worldShift = run.Things.Where(t => t.Origin == "world").Sum(t => t.Pending.Entries.Sum(kv => (double)Math.Abs(kv.Value)));
            AddPen("сильное влияние на мир", worldShift * pen.PerWorldPhenomenon);
            foreach (var o in run.Oddities) AddPen(o.Text, pen.Oddities.TryGetValue(o.Code, out var v) ? v : 0);
            result.Stability = R2(Math.Min(1, Math.Max(0, 1 - stabilityParts.Sum(p => p.Value))));
            result.FailChance = R2(1 - result.Stability);
            result.CastTime = R2((rules.CastTime.Base + rules.CastTime.PerBlock * spell.Placed.Count) * (1 - rules.Mastery.SpeedBonus * mastery));

            // --- Хватает ли маны и бросок на сбой ---
            result.Fizzled = options.Available != null && cost > options.Available.Value;
            if (!result.Fizzled && !dead && options.Seed != null)
            {
                var rand = new Rng(options.Seed.Value);
                if (rand.Next() < result.FailChance) result.Failure = PickFailure(book, run, rand);
            }
            if (result.Failure != null)
            {
                power *= result.Failure.Kind.PowerMul;
                foreach (var p in result.Phenomena) p.Power = R1(p.Power * result.Failure.Kind.PowerMul);
                if (result.Failure.Kind.CostMul != null && result.Failure.Kind.CostMul.Value != 0) cost *= result.Failure.Kind.CostMul.Value;
            }

            result.Cost = R1(cost);
            result.Power = R1(power);
            return result;
        }

        /// <summary>Сбой собирается из того, что в заклинании есть (vision §9).</summary>
        private static Failure PickFailure(BlockBook book, SpellRun run, Rng rand)
        {
            var has = new Dictionary<string, bool>
            {
                ["thing"] = run.Things.Count > 0,
                ["direction"] = run.Spell.Steps.Any(s => s.Kind == StepKind.Direction),
                ["created"] = run.Things.Any(t => t.Origin != "world" && t.Material != "nothing"),
            };
            var fit = book.Failures.Where(f => f.Needs.All(n => has.TryGetValue(n, out var ok) && ok)).ToList();
            double total = fit.Sum(f => f.Weight);
            double roll = rand.Next() * total;
            FailureKind kind = null;
            foreach (var f in fit)
            {
                roll -= f.Weight;
                if (roll < 0)
                {
                    kind = f;
                    break;
                }
            }
            kind ??= fit[fit.Count - 1];
            var thing = run.Things.Count > 0 ? run.Things[run.Things.Count - 1] : null;
            var text = Js.ReplaceFirst(kind.Text, "{thing}", thing != null ? ShortThing(book, thing) : "Заклинание");
            text = Js.ReplaceFirst(text, "{spell}", run.Spell.Canonical);
            return new Failure { Kind = kind, Text = text };
        }

        private static string ShortThing(BlockBook book, Thing t)
        {
            if (t.Material == null) return "То, что в мире";
            var name = Run.MaterialName(book, t.Material);
            var shape = Run.ShapeName(book, t.Shape);
            return !string.IsNullOrEmpty(shape) ? $"{name}-{shape}" : name;
        }

        /// <summary>Множитель условий по настоящей цели: каждое — metMul или missMul (никогда не 0).</summary>
        public static double ConditionMul(SpellCast cast, ConditionTarget target)
        {
            if (cast.Condition == null) return 1;
            double m = 1;
            foreach (var c in cast.Condition.Blocks)
            {
                bool met = false;
                if (c.Requires != null)
                {
                    met = c.Requires.All(kv => kv.Value.Holds(target.Props != null ? target.Props[kv.Key] : 0));
                }
                else if (c.Delay != null) met = target.StillThere ?? false;
                m *= met ? c.MetMul : c.MissMul;
            }
            return R2(m);
        }
    }
}
