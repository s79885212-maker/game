// Разбор цепочки блоков в шаги-рецепт (перенос src/spell/parse.ts, vision §2).
//
// Запись: блоки через дефис, число через двоеточие — FLAME:20-ORB-HEAT-POWER:2-THROW-FORWARD.
//   у энергии число — мана (без числа — rules.mana.default); у усилителя — уровень −3…+3 без нуля (без числа — +1).
// Энергия первая; объекты подряд — один шаг; каждое явление — свой шаг; усилитель цепляется к явлению слева
// (нет слева — к первому справа), модификатор — так же к объекту; условия — ко всему заклинанию.
// Разбор не бросает исключений на ввод игрока: всё странное — в Oddities.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using OpenFW.Core;

namespace OpenFW.Spell
{
    public static class Parse
    {
        // Пробелы — ровно как \s в JavaScript (в .NET \s чуть другой), цифры — только ASCII.
        private const string JsSpace = "\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff";
        private static readonly Regex TokenPattern = new Regex("([^" + JsSpace + "\\-,>+:]+)(?::([+-]?[0-9]+))?");

        /// <summary>Разбивает запись на блоки. Минус внутри «:-2» — знак числа, а не разделитель.</summary>
        public static List<Token> Tokenize(string text)
        {
            var out_ = new List<Token>();
            foreach (Match m in TokenPattern.Matches((text ?? "").ToUpperInvariant()))
            {
                out_.Add(new Token
                {
                    Id = m.Groups[1].Value,
                    Amount = m.Groups[2].Success ? double.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture) : (double?)null,
                    Raw = m.Value,
                });
            }
            return out_;
        }

        /// <summary>Запись блока одним видом: у энергии мана пишется всегда, у усилителя — если уровень не +1.</summary>
        public static string FormatPlaced(Placed p)
        {
            if (p.Block.Stage == Stages.Energy) return $"{p.Block.Id}:{AmountText(p.Amount)}";
            if (p.Block.Stage == Stages.Amplifier && p.Amount != null && p.Amount != 1) return $"{p.Block.Id}:{AmountText(p.Amount)}";
            return p.Block.Id;
        }

        private static string AmountText(double? a) => a == null ? "undefined" : Js.NumberToString(a.Value);
        private static string N(double x) => Js.NumberToString(x);

        public static ParsedSpell Spell(string text, BlockBook book)
        {
            var rules = book.Rules;
            var spell = new ParsedSpell { Text = text };
            var oddities = spell.Oddities;
            void Odd(string code, IEnumerable<int> at, string t, string fix = null) =>
                oddities.Add(new Oddity { Code = code, At = at.ToList(), Text = t, Fix = fix });

            // 1. Узнать блоки и проверить числа.
            var placed = spell.Placed;
            var tokens = Tokenize(text);
            for (int index = 0; index < tokens.Count; index++)
            {
                var t = tokens[index];
                var block = book.Get(t.Id);
                if (block == null)
                {
                    Odd(OddityCodes.UnknownBlock, new[] { index }, $"Блока «{t.Raw}» нет", "Проверьте написание или уберите его");
                    continue;
                }
                var p = new Placed { Block = block, Index = index };
                if (block.Stage == Stages.Energy)
                {
                    double want = t.Amount ?? rules.Mana.Default;
                    double mana = Math.Min(rules.Mana.Max, Math.Max(rules.Mana.Min, Js.Round(want)));
                    if (mana != want) Odd(OddityCodes.BadAmount, new[] { index }, $"Маны можно вложить от {N(rules.Mana.Min)} до {N(rules.Mana.Max)}, взято {N(mana)}");
                    p.Amount = mana;
                }
                else if (block.Stage == Stages.Amplifier)
                {
                    double want = t.Amount ?? 1;
                    double level = Math.Min(rules.Levels.Max, Math.Max(rules.Levels.Min, Js.Round(want)));
                    if (level == 0) level = 1;
                    if (level != want)
                        Odd(OddityCodes.BadAmount, new[] { index },
                            $"Уровень усилителя — от {N(rules.Levels.Min)} до +{N(rules.Levels.Max)} без нуля, взято {(level > 0 ? "+" : "")}{N(level)}");
                    p.Amount = level;
                }
                else if (t.Amount != null)
                {
                    Odd(OddityCodes.AmountNotAllowed, new[] { index }, $"У блока «{block.Name}» не бывает числа — оно не учтено", $"Запишите просто {block.Id}");
                }
                placed.Add(p);
            }

            // 2. Энергия — первая (vision §2.1).
            int firstEnergy = placed.FindIndex(p => p.Block.Stage == Stages.Energy);
            if (firstEnergy < 0)
                Odd(OddityCodes.NoEnergy, new int[0], "Нет энергии — заклинанию не из чего взяться", "Начните цепочку с энергии: FLAME, MOIST, GUST…");
            else if (firstEnergy > 0)
                Odd(OddityCodes.EnergyNotFirst, placed.Take(firstEnergy).Select(p => p.Index), "Энергия не первая: блоки до неё не на чем держать", "Поставьте энергию в начало");

            // 3. Собрать шаги.
            var steps = spell.Steps;
            var pendingAmps = new List<Placed>(); // усилители, у которых слева нет явления, — ждут явление справа
            var pendingMods = new List<Placed>(); // то же для модификаторов и объектов
            Step lastPhenomenon = null;
            string prevStage = null;
            foreach (var p in placed)
            {
                var last = steps.Count > 0 ? steps[steps.Count - 1] : null;
                switch (p.Block.Stage)
                {
                    case Stages.Energy:
                        steps.Add(new Step { Kind = StepKind.Energy, Energy = p });
                        break;
                    case Stages.Object:
                        if (last != null && last.Kind == StepKind.Object && (prevStage == Stages.Object || prevStage == Stages.Modifier)) last.Objects.Add(p);
                        else
                        {
                            steps.Add(new Step { Kind = StepKind.Object, Objects = new List<Placed> { p }, Modifiers = pendingMods });
                            pendingMods = new List<Placed>();
                        }
                        break;
                    case Stages.Modifier:
                        var obj = steps.LastOrDefault(s => s.Kind == StepKind.Object);
                        if (obj != null) obj.Modifiers.Add(p);
                        else pendingMods.Add(p);
                        break;
                    case Stages.Phenomenon:
                        var step = new Step { Kind = StepKind.Phenomenon, Phenomenon = p, Amplifiers = pendingAmps };
                        pendingAmps = new List<Placed>();
                        steps.Add(step);
                        lastPhenomenon = step;
                        break;
                    case Stages.Amplifier:
                        if (lastPhenomenon != null) lastPhenomenon.Amplifiers.Add(p);
                        else pendingAmps.Add(p);
                        break;
                    case Stages.Direction:
                        steps.Add(new Step { Kind = StepKind.Direction, Direction = p });
                        break;
                    case Stages.Condition:
                        spell.Conditions.Add(p);
                        break;
                }
                prevStage = p.Block.Stage;
            }

            if (pendingAmps.Count > 0)
                Odd(OddityCodes.AmplifierWithoutPhenomenon, pendingAmps.Select(p => p.Index), "Усилителю нечего усиливать: в заклинании нет явления",
                    "Добавьте явление (бросить, нагреть…) или уберите усилитель");
            if (pendingMods.Count > 0)
                Odd(OddityCodes.ModifierWithoutObject, pendingMods.Select(p => p.Index), "Модификатору нечего менять: в заклинании нет объекта",
                    "Добавьте объект (вода, камень, шар…) или уберите модификатор");

            // 4. Явление до энергии действует на пустоту.
            int firstEnergyStep = steps.FindIndex(s => s.Kind == StepKind.Energy);
            for (int i = 0; i < steps.Count; i++)
            {
                var s = steps[i];
                if (s.Kind == StepKind.Phenomenon && (firstEnergyStep < 0 || i < firstEnergyStep))
                    Odd(OddityCodes.NothingToActOn, new[] { s.Phenomenon.Index }, $"«{s.Phenomenon.Block.Name}» стоит до энергии — ему не на что действовать",
                        "Переставьте явление после энергии и объекта");
            }

            // 5. Пусто или без направления.
            bool doesSomething = steps.Any(s => s.Kind != StepKind.Energy);
            if (firstEnergy >= 0 && !doesSomething)
                Odd(OddityCodes.Empty, new int[0], "Только энергия: заклинание ничего не создаёт и ничего не делает", "Добавьте объект или явление");
            if (doesSomething && !steps.Any(s => s.Kind == StepKind.Direction))
                Odd(OddityCodes.NoDirection, new int[0], "Нет направления: заклинание сработает туда, куда смотрите", "Добавьте направление: SELF, FORWARD или CHOSEN");

            spell.Mana = placed.Sum(p => p.Block.Stage == Stages.Energy ? p.Amount ?? 0 : 0);
            spell.Canonical = string.Join("-", placed.Select(FormatPlaced));
            return spell;
        }

        /// <summary>Шаги словами: «Пламя (10 маны) → Шар → Бросить [Сила +2] → Вперёд».</summary>
        public static string DescribeSteps(ParsedSpell spell)
        {
            string Word(Placed p)
            {
                var b = p.Block;
                if (b.Stage == Stages.Amplifier)
                {
                    double lvl = p.Amount ?? 1;
                    return $"{(lvl < 0 ? b.WeakName : b.Name)} {(lvl > 0 ? "+" : "")}{N(lvl)}";
                }
                return b.Name;
            }
            var parts = spell.Steps.Select(s =>
            {
                switch (s.Kind)
                {
                    case StepKind.Energy:
                        return $"{s.Energy.Block.Name} ({AmountText(s.Energy.Amount)} маны)";
                    case StepKind.Object:
                        return string.Join(" + ", s.Objects.Concat(s.Modifiers).Select(Word));
                    case StepKind.Phenomenon:
                        return s.Amplifiers.Count > 0 ? $"{Word(s.Phenomenon)} [{string.Join(", ", s.Amplifiers.Select(Word))}]" : Word(s.Phenomenon);
                    default:
                        return Word(s.Direction);
                }
            });
            var cond = spell.Conditions.Count > 0 ? $"  | условие: {string.Join(", ", spell.Conditions.Select(Word))}" : "";
            return string.Join(" → ", parts) + cond;
        }
    }
}
