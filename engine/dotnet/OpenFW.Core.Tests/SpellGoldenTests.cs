// Совпадение C#-ядра магии с эталоном TypeScript (build/golden/spell.json и book.json).
// Каждый тест проходит все случаи и показывает первые расхождения с цепочкой и её источником.

using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public class SpellGoldenTests
    {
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
