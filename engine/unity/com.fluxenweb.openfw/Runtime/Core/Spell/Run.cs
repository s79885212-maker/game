// Выполнение рецепта по шагам (перенос src/spell/run.ts, vision §2–§4, §10).
//
// Шаги идут по очереди над «рабочим набором» — тем, что стоит перед явлением:
//   энергия — откуда сила (окружение: природная дешевле, чистая сильнее); объект — создать вещество
//   (с добавками аспекта), смешать, придать форму, взять из мира; явление — сдвинуть свойства, задать движение,
//   добавить состояние (нет объекта — действует сама энергия); направление — куда отправить.
// После каждого сдвига вещество отвечает по порогам из materials.json. В коде нет ни одного вещества.
// Ядро не бросает исключений на ввод игрока.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    public static class Run
    {
        private static readonly Dictionary<string, string> MotionText = new Dictionary<string, string>
        {
            ["thrown"] = "летит",
            ["pulled"] = "притягивается к магу",
            ["held"] = "удерживается на месте",
            ["spun"] = "закручивается",
            ["blinked"] = "переносится",
        };

        private static readonly Dictionary<string, string> AimText = new Dictionary<string, string>
        {
            ["self"] = "на себя",
            ["forward"] = "вперёд, в точку взгляда",
            ["chosen"] = "на выбранную цель",
            ["weapon"] = "на оружие",
        };

        /// <summary>Нет в словаре — «undefined», как у JS-объекта.</summary>
        internal static string Lookup(Dictionary<string, string> d, string key) =>
            key != null && d.TryGetValue(key, out var v) ? v : "undefined";

        internal static int Clamp(int v) => Math.Max(Book.PropMin, Math.Min(Book.PropMax, v));

        /// <summary>Число с запятой и до сотых: 1,15.</summary>
        internal static string Num(double x) => Js.ReplaceFirst(Js.NumberToString(Js.Round(x * 100) / 100), ".", ",");

        /// <summary>Свойство словами: «горячее», «очень тяжёлое»; 0 — пусто.</summary>
        public static string PropWord(BlockBook book, string prop, int value)
        {
            if (!book.World.Props.TryGetValue(prop, out var info) || value == 0) return "";
            return value < 0 ? info.Low[value <= -2 ? 0 : 1] : info.High[value >= 2 ? 1 : 0];
        }

        /// <summary>Имя формы строчными (по первому блоку-объекту с этой формой) или null.</summary>
        internal static string ShapeName(BlockBook book, string shape)
        {
            if (shape == null) return null;
            var b = book.Blocks.FirstOrDefault(x => x.Stage == Stages.Object && x.Shape == shape);
            return b?.Name.ToLowerInvariant();
        }

        internal static string MaterialName(BlockBook book, string id) =>
            book.World.Materials.TryGetValue(id, out var m) ? m.Name : id;

        /// <summary>Вещь словами: «Лёд, шар (холодное, твёрдое)».</summary>
        public static string DescribeThing(BlockBook book, Thing t)
        {
            var shapeName = ShapeName(book, t.Shape);
            var baseName = t.Material == null ? "то, что в мире" : MaterialName(book, t.Material);
            var words = book.World.PropOrder.Select(k => PropWord(book, k, t.Props[k])).Where(w => !string.IsNullOrEmpty(w)).ToList();
            var states = t.States.Count > 0
                ? "; " + string.Join(", ", t.States.Select(s => book.World.States.TryGetValue(s, out var w) ? w : s))
                : "";
            var shapePart = !string.IsNullOrEmpty(shapeName) ? ", " + shapeName : "";
            var tail = words.Count > 0 || states.Length > 0 ? $" ({string.Join(", ", words)}{states})" : "";
            return baseName + shapePart + tail;
        }

        public static SpellRun Spell(string text, BlockBook book, CastEnv env = null) => Spell(Parse.Spell(text, book), book, env);

        public static SpellRun Spell(ParsedSpell spell, BlockBook book, CastEnv env = null) =>
            new Runner(spell, book, env ?? new CastEnv()).Go();

        /// <summary>Одно выполнение: рабочий набор, аспект, вещи и события.</summary>
        private sealed class Runner
        {
            private readonly ParsedSpell _spell;
            private readonly BlockBook _book;
            private readonly MagicWorld _world;
            private readonly MagicRules _rules;
            private readonly CastEnv _env;
            private readonly SpellRun _run;
            private int _stepNo;
            private string _aspect;
            private List<Thing> _working = new List<Thing>();

            public Runner(ParsedSpell spell, BlockBook book, CastEnv env)
            {
                _spell = spell;
                _book = book;
                _world = book.World;
                _rules = book.Rules;
                _env = env;
                _run = new SpellRun { Spell = spell, Oddities = new List<Oddity>(spell.Oddities) };
            }

            private void Say(int at, IEnumerable<Thing> ts, string text, bool inFlight = false) =>
                _run.Events.Add(new SpellEvent { Step = _stepNo, At = at, Things = ts.Select(t => t.Id).ToList(), InFlight = inFlight, Text = text });

            private Thing Make(string origin, string material, Props props = null)
            {
                var t = new Thing { Id = $"t{_run.Things.Count + 1}", Origin = origin, Material = material };
                if (material != null)
                {
                    if (_world.Materials.TryGetValue(material, out var m)) foreach (var kv in m.Props.Entries) t.Props[kv.Key] = kv.Value;
                    if (props != null) foreach (var kv in props.Entries) t.Props[kv.Key] = Clamp(t.Props[kv.Key] + kv.Value);
                }
                _run.Things.Add(t);
                return t;
            }

            private static bool Flying(Thing t) => t.Motion == "thrown" || t.Motion == "pulled";

            /// <summary>Вещество отвечает на свои свойства, пока ответы есть (не больше 5 превращений подряд).</summary>
            private void Settle(Thing t, int at)
            {
                for (int guard = 0; guard < 5 && t.Material != null; guard++)
                {
                    _world.Materials.TryGetValue(t.Material, out var m);
                    var r = m?.Responses.FirstOrDefault(x => Fits(x, t));
                    if (r == null) return;
                    if (r.Becomes != null)
                    {
                        var keep = new Props();
                        foreach (var k in _world.Carry) if (t.Props.Has(k)) keep[k] = t.Props[k];
                        t.Material = r.Becomes;
                        var props = _world.Materials.TryGetValue(r.Becomes, out var nm) ? nm.Props.Clone() : new Props();
                        foreach (var kv in keep.Entries) props[kv.Key] = kv.Value;
                        t.Props = props;
                        if (r.Becomes == "nothing")
                        {
                            // Исчезло: ни формы, ни состояний.
                            t.Shape = null;
                            t.States = new List<string>();
                        }
                    }
                    if (!string.IsNullOrEmpty(r.Adds) && !t.States.Contains(r.Adds)) t.States.Add(r.Adds);
                    if (!string.IsNullOrEmpty(r.Removes)) t.States = t.States.Where(s => s != r.Removes).ToList();
                    Say(at, new[] { t }, r.Text + (Flying(t) ? " — в полёте" : ""), Flying(t));
                }
            }

            private static bool Fits(MaterialResponse r, Thing t)
            {
                foreach (var k in r.WhenOrder) if (!r.When[k].Holds(t.Props[k])) return false;
                if (r.Becomes != null) return true;
                if (!string.IsNullOrEmpty(r.Adds) && !t.States.Contains(r.Adds)) return true;
                if (!string.IsNullOrEmpty(r.Removes) && t.States.Contains(r.Removes)) return true;
                return false;
            }

            /// <summary>Нет объекта перед явлением — действует сама энергия, ставшая веществом аспекта.</summary>
            private List<Thing> EnergyThing(int at)
            {
                if (_working.Count > 0 || _aspect == null) return _working;
                var t = Make("energy", _world.Aspects[_aspect].Material);
                Say(at, new[] { t }, $"сама энергия становится веществом: {DescribeThing(_book, t)}");
                _working = new List<Thing> { t };
                return _working;
            }

            public SpellRun Go()
            {
                for (int i = 0; i < _spell.Steps.Count; i++)
                {
                    _stepNo = i;
                    var step = _spell.Steps[i];
                    switch (step.Kind)
                    {
                        case StepKind.Energy: DoEnergy(step); break;
                        case StepKind.Object: DoObject(step); break;
                        case StepKind.Phenomenon: ApplyPhenomenon(step, EnergyThing(step.Phenomenon.Index)); break;
                        case StepKind.Direction: DoDirection(step); break;
                    }
                }
                return _run;
            }

            private void DoEnergy(Step step)
            {
                var b = step.Energy.Block;
                bool near = _env.IsNear(b.Aspect);
                bool absent = _env.IsAbsent(b.Aspect);
                var env = _rules.Environment;
                var use = new EnergyUse { Block = b, Mana = step.Energy.Amount ?? _rules.Mana.Default };
                string note = "";
                string aspectName = _world.Aspects.TryGetValue(b.Aspect, out var a) ? a.Name : null;
                // Чистая всегда немного сильнее (vision §3), а рядом со своим аспектом — ещё сильнее.
                if (b.Source == "pure") use.PowerMul = env.PureBasePowerMul;
                if (b.Source == "pure" && near)
                {
                    use.PowerMul = env.PureBasePowerMul * env.PureNearPowerMul;
                    note = $" — рядом {aspectName}: сильнее ×{Num(use.PowerMul)}";
                }
                else if (b.Source == "pure") note = $" — чистая: сильнее ×{Num(use.PowerMul)}";
                else if (b.Source == "natural" && near)
                {
                    use.CostMul = env.NaturalNearCostMul;
                    note = $" — рядом {aspectName}: дешевле ×{Num(use.CostMul)}";
                }
                else if (b.Source == "natural" && absent)
                {
                    use.CostMul = env.NaturalAbsentCostMul;
                    note = $" — вокруг нет: {aspectName}: дороже ×{Num(use.CostMul)}";
                }
                _run.Energy.Add(use);
                _aspect = b.Aspect;
                _working = new List<Thing>();
                Say(step.Energy.Index, new Thing[0], $"{b.Name}: {Js.NumberToString(use.Mana)} маны, {(b.Source == "pure" ? "создаётся из ничего" : "берётся из мира")}{note}");
            }

            private sealed class Mixing
            {
                public string Material;
                public Props Extra;
                public List<Placed> From;
            }

            private void DoObject(Step step)
            {
                int at = step.Objects[0].Index;
                var adds = _aspect != null ? _world.Aspects[_aspect].Adds : new Props();
                var made = new List<Thing>();
                var materials = step.Objects.Where(p => p.Block.Stage == Stages.Object && p.Block.Kind == "material").ToList();
                var shapes = step.Objects.Where(p => p.Block.Stage == Stages.Object && p.Block.Kind == "shape").ToList();
                var worldOnes = step.Objects.Where(p => p.Block.Stage == Stages.Object && p.Block.Kind == "world").ToList();

                // Смешать вещества по порядку: первое со вторым, результат с третьим…
                Mixing cur = null;
                void Flush()
                {
                    if (cur != null) made.Add(Make("created", cur.Material, Props.Sum(adds, cur.Extra)));
                    cur = null;
                }
                foreach (var p in materials)
                {
                    var mat = p.Block.Material;
                    if (cur == null)
                    {
                        cur = new Mixing { Material = mat, Extra = new Props(), From = new List<Placed> { p } };
                        continue;
                    }
                    var c = cur;
                    var mix = _world.Mixes.FirstOrDefault(x => (x.A == c.Material && x.B == mat) || (x.B == c.Material && x.A == mat));
                    if (mix != null)
                    {
                        Say(p.Index, new Thing[0], $"{MaterialName(_book, c.Material)} + {MaterialName(_book, mat)} = {MaterialName(_book, mix.Makes)}");
                        cur = new Mixing { Material = mix.Makes, Extra = Props.Sum(c.Extra, mix.Adds ?? new Props()), From = c.From.Concat(new[] { p }).ToList() };
                    }
                    else
                    {
                        _run.Oddities.Add(new Oddity
                        {
                            Code = OddityCodes.Unmixable,
                            At = c.From.Select(q => q.Index).Concat(new[] { p.Index }).ToList(),
                            Text = $"{MaterialName(_book, c.Material)} и {MaterialName(_book, mat)} не смешиваются — получатся рядом, по отдельности",
                            Fix = "Разнесите их по разным объектам: вещество → явление → вещество",
                        });
                        Flush();
                        cur = new Mixing { Material = mat, Extra = new Props(), From = new List<Placed> { p } };
                    }
                }
                Flush();

                // Только форма — форма из самой энергии (пламя + шар = огненный шар).
                if (made.Count == 0 && worldOnes.Count == 0 && shapes.Count > 0 && _aspect != null) made.Add(Make("energy", _world.Aspects[_aspect].Material));
                foreach (var _ in worldOnes) made.Add(Make("world", null));

                string shape = shapes.Count > 0 ? shapes[shapes.Count - 1].Block.Shape : null;
                foreach (var t in made)
                {
                    if (t.Origin != "world") t.Shape = shape;
                    foreach (var m in step.Modifiers)
                    {
                        var s = m.Block.Adds;
                        if (!t.States.Contains(s)) t.States.Add(s);
                    }
                }
                if (shape != null && made.Count > 0 && made.All(t => t.Origin == "world"))
                {
                    _run.Oddities.Add(new Oddity
                    {
                        Code = OddityCodes.NoEffect,
                        At = shapes.Select(p => p.Index).ToList(),
                        Text = "Форму нельзя придать тому, что уже есть в мире",
                        Fix = "Уберите форму или создайте вещество",
                    });
                }
                foreach (var t in made)
                    Say(at, new[] { t }, t.Origin == "world" ? "берётся то, что в мире: на что смотрит маг" : $"создано: {DescribeThing(_book, t)}");
                foreach (var t in made) Settle(t, at);
                _working = made;
            }

            private void DoDirection(Step step)
            {
                var ts = EnergyThing(step.Direction.Index);
                var aim = step.Direction.Block.Aim;
                foreach (var t in ts) t.Aim = aim;
                if (ts.Count > 0) Say(step.Direction.Index, ts, $"направлено {Lookup(AimText, aim ?? "forward")}");
            }

            private void ApplyPhenomenon(Step step, List<Thing> ts)
            {
                var p = step.Phenomenon;
                if (p.Block.Stage != Stages.Phenomenon || ts.Count == 0) return;
                var e = p.Block.Effect;
                double level = step.Amplifiers.Sum(a => a.Block.Stage == Stages.Amplifier && a.Block.Affects == "power" ? a.Amount ?? 1 : 0);
                double scale = Math.Max(0, 1 + _rules.Power.PerLevel * level);

                if (e.Props != null)
                {
                    foreach (var t in ts)
                    {
                        var parts = new List<string>();
                        bool moved = false;
                        foreach (var kv in e.Props.Entries)
                        {
                            int d = (int)(Js.Sign(kv.Value) * Math.Max(1, Js.Round(Math.Abs(kv.Value) * scale)));
                            if (t.Origin == "world")
                            {
                                t.Pending[kv.Key] = t.Pending[kv.Key] + d;
                                moved = true;
                                continue;
                            }
                            int before = t.Props[kv.Key];
                            t.Props[kv.Key] = Clamp(before + d);
                            if (t.Props[kv.Key] != before) moved = true;
                            int after = t.Props[kv.Key];
                            parts.Add($"{_world.Props[kv.Key].Name.ToLowerInvariant()} {(before > 0 ? "+" : "")}{before} → {(after > 0 ? "+" : "")}{after}");
                        }
                        if (t.Origin == "world") Say(p.Index, new[] { t }, $"{p.Block.Name}: сработает на том, что в мире");
                        else if (moved) Say(p.Index, new[] { t }, $"{p.Block.Name}: {string.Join(", ", parts)}{(Flying(t) ? " — в полёте" : "")}", Flying(t));
                        if (!moved)
                        {
                            _run.Oddities.Add(new Oddity
                            {
                                Code = OddityCodes.NoEffect,
                                At = new List<int> { p.Index },
                                Text = $"«{p.Block.Name}» ничего не меняет: {DescribeThing(_book, t)} — дальше некуда",
                                Fix = "Уберите блок или поставьте явление, которое меняет другое свойство",
                            });
                        }
                        if (t.Origin != "world") Settle(t, p.Index);
                    }
                }
                if (!string.IsNullOrEmpty(e.Motion))
                {
                    foreach (var t in ts)
                    {
                        bool was = Flying(t);
                        t.Motion = e.Motion;
                        Say(p.Index, new[] { t }, $"{p.Block.Name}: {DescribeThing(_book, t)} {Lookup(MotionText, e.Motion)}", was);
                    }
                }
                if (!string.IsNullOrEmpty(e.Adds))
                {
                    foreach (var t in ts) if (!t.States.Contains(e.Adds)) t.States.Add(e.Adds);
                    Say(p.Index, ts, $"{p.Block.Name}: {(_world.States.TryGetValue(e.Adds, out var w) ? w : e.Adds)}", ts.Any(Flying));
                }
            }
        }
    }
}
