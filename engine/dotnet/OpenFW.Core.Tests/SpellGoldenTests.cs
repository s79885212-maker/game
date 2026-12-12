// Совпадение C#-ядра магии с эталоном TypeScript (build/golden/spell.json и book.json).
// Каждый тест проходит все случаи и показывает первые расхождения с цепочкой и её источником.

using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public class SpellGoldenTests
    {
        private const int MaxReport = 15;

        /// <summary>Собирает расхождения по всем случаям; в конце — один провал со списком.</summary>
        private sealed class Report
        {
            private readonly List<string> _lines = new List<string>();
            public int Failed;
            public int Checked;

            public void Check(Json expected, Json actual, string what)
            {
                Checked++;
                var diff = JsonCompare.Diff(expected, actual);
                if (diff.Count == 0) return;
                Failed++;
                if (_lines.Count < MaxReport) _lines.Add($"{what}\n    " + string.Join("\n    ", diff));
            }

            public void Done(string name)
            {
                TestContext.Out.WriteLine($"{name}: проверено {Checked}, не совпало {Failed}");
                if (Failed > 0) Assert.Fail($"{name}: не совпало {Failed} из {Checked}\n" + string.Join("\n", _lines));
            }
        }

        private static string Where(Json c) => $"«{c["chain"].AsString}» ({c["source"].AsString}, env {c["env"]})";

        [Test]
        public void Book_RealData_Loads()
        {
            var book = Golden.Book;
            Assert.That(book.Blocks.Count, Is.GreaterThan(0));
            for (int i = 0; i < book.Blocks.Count; i++) Assert.That(book.Blocks[i].Code, Is.EqualTo(i));
        }

        [Test]
        public void Book_Errors_MatchGolden()
        {
            var report = new Report();
            foreach (var c in Golden.BookCases["cases"].Items)
            {
                string error = null;
                try
                {
                    Book.Create(RawMagic.FromJson(c["raw"]));
                }
                catch (MagicDataException e)
                {
                    error = e.Message;
                }
                report.Check(c["error"], error == null ? Json.Null : Json.Str(error), c["name"].AsString);
            }
            report.Done("книга блоков");
        }

        [Test]
        public void Rng_MatchesGolden()
        {
            var report = new Report();
            foreach (var c in Golden.Spell["rng"].Items)
            {
                var rand = new Rng(c["seed"].AsNumber);
                var values = Json.Array(c["values"].Items.Select(_ => Json.Num(rand.Next())));
                // Генератор — точно, без допуска: от него зависит, будет ли сбой.
                var exact = c["values"].Items.Zip(values.Items, (e, a) => e.AsNumber == a.AsNumber).All(x => x);
                report.Check(c["values"], values, $"seed {c["seed"]}");
                if (!exact) Assert.Fail($"seed {c["seed"]}: генератор не бит в бит: {c["values"]} / {values}");
            }
            report.Done("генератор");
        }

        [Test]
        public void Parse_MatchesGolden()
        {
            var report = new Report();
            foreach (var c in Golden.Spell["cases"].Items)
                report.Check(c["parse"], GoldenView.Parsed(Parse.Spell(c["chain"].AsString, Golden.Book)), Where(c));
            report.Done("разбор");
        }

        [Test]
        public void Run_MatchesGolden()
        {
            var report = new Report();
            foreach (var c in Golden.Spell["cases"].Items)
            {
                var run = Run.Spell(c["chain"].AsString, Golden.Book, GoldenView.Env(c["env"]));
                report.Check(c["run"], GoldenView.RunView(run), Where(c));
            }
            report.Done("выполнение");
        }

        [Test]
        public void Cast_MatchesGolden()
        {
            var report = new Report();
            foreach (var c in Golden.Spell["cases"].Items)
            {
                var run = Run.Spell(c["chain"].AsString, Golden.Book, GoldenView.Env(c["env"]));
                foreach (var k in c["casts"].Items)
                {
                    var cast = Cast.Spell(run, Golden.Book, GoldenView.Options(k["options"]));
                    report.Check(k["expect"], GoldenView.CastView(cast), $"{Where(c)} опции {k["options"]}");
                    foreach (var t in k["conditions"].Items)
                        report.Check(t["mul"], Json.Num(Cast.ConditionMul(cast, GoldenView.Target(t["target"]))), $"{Where(c)} условие, цель {t["target"]}");
                }
            }
            report.Done("каст");
        }
    }
}
