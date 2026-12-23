// Подписи над целью (Runtime/Core/World/Popups.cs): правила из visual.json, слияние частых ударов, подъём и затухание.

using System.Collections.Generic;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class PopupsTests
    {
        private PopupRules _rules;

        [OneTimeSetUp]
        public void Load() => _rules = PopupRules.Create(DataFiles.FromFolder(Golden.DataDir).Read("magic/visual.json")["popups"]);

        private Popups New() => new Popups(_rules);

        private static List<PopupFrame> Frames(Popups p, double now)
        {
            var l = new List<PopupFrame>();
            p.Frames(now, l);
            return l;
        }

        [Test]
        public void Rules_AreRead()
        {
            Assert.That(_rules.Life, Is.GreaterThan(0));
            Assert.That(_rules.Kinds.Keys, Is.SupersetOf(new[] { "hit", "dot", "heal", "taken", "miss", "dead", "interrupt", "turned", "freed" }));
            Assert.That(_rules.Words.Keys, Is.SupersetOf(new[] { "miss", "dead", "interrupt", "turned", "freed" }));
            Assert.That(_rules.Kinds["hit"].Sign, Is.EqualTo("−"));
            Assert.That(_rules.Kinds["heal"].Sign, Is.EqualTo("+"));
        }

        [Test]
        public void Word_TakesDefaultFromData()
        {
            Popups p = New();
            p.Word("dodged", null, 0, 0, 0);
            p.Word("react", null, 0, 0, 0);
            Assert.That(p.List.Count, Is.EqualTo(1), "у react слова по умолчанию нет");
            Assert.That(p.List[0].Text, Is.EqualTo("увернулся"));
        }

        [Test]
        public void Amount_ShowsSignAndOneDecimal()
        {
            Popups p = New();
            p.Amount("hit", "wolf", 12.34, 1, 2, 0);
            p.Amount("heal", "wolf", 8, 1, 2, 5);
            Assert.That(p.List[0].Text, Is.EqualTo("−12.3"));
            Assert.That(p.List[1].Text, Is.EqualTo("+8"), "целое — без «.0»");
        }

        [Test]
        public void FastHitsOnOneTarget_AreMerged()
        {
            Popups p = New();
            p.Amount("hit", "wolf", 3, 1, 2, 0);
            p.Amount("hit", "wolf", 4, 1.5, 2, _rules.Merge * 0.5);
            Assert.That(p.List.Count, Is.EqualTo(1));
            Assert.That(p.List[0].Text, Is.EqualTo("−7"));
            Assert.That(p.List[0].X, Is.EqualTo(1.5), "подпись идёт за целью");
        }

        [Test]
        public void Merge_NeedsSameTargetAndKindAndTime()
        {
            Popups p = New();
            p.Amount("hit", "wolf", 3, 0, 0, 0);
            p.Amount("hit", "bear", 3, 0, 0, 0.01);
            p.Amount("heal", "wolf", 3, 0, 0, 0.01);
            p.Amount("hit", "wolf", 3, 0, 0, _rules.Merge + 0.5);
            Assert.That(p.List.Count, Is.EqualTo(4));
        }

        [Test]
        public void ZeroUnknownAndEmpty_AreIgnored()
        {
            Popups p = New();
            p.Amount("hit", "wolf", 0, 0, 0, 0);
            p.Amount("hit", "wolf", -2, 0, 0, 0);
            p.Amount("нет-такого", "wolf", 5, 0, 0, 0);
            p.Word("miss", "", 0, 0, 0);
            p.Word("нет-такого", "мимо", 0, 0, 0);
            Assert.That(p.List, Is.Empty);
        }

        [Test]
        public void Frame_RisesFadesAndExpires()
        {
            Popups p = New();
            p.Word("miss", "мимо", 3, 4, 10);
            PopupFrame start = Frames(p, 10)[0];
            Assert.That(start.Rise, Is.EqualTo(0));
            Assert.That(start.Alpha, Is.EqualTo(1));
            PopupFrame mid = Frames(p, 10 + _rules.Life * (_rules.FadeFrom + 1) / 2)[0];
            Assert.That(mid.Rise, Is.GreaterThan(0).And.LessThan(_rules.Rise));
            Assert.That(mid.Alpha, Is.EqualTo(0.5).Within(1e-9));
            Assert.That(Frames(p, 10 + _rules.Life), Is.Empty, "прожила — убрана");
            Assert.That(p.List, Is.Empty);
        }

        [Test]
        public void TooMany_OldestGoFirst()
        {
            Popups p = New();
            for (int i = 0; i < _rules.Max + 5; i++) p.Word("miss", "мимо" + i, 0, 0, 0);
            Assert.That(p.List.Count, Is.EqualTo(_rules.Max));
            Assert.That(p.List[0].Text, Is.EqualTo("мимо5"));
        }

        [Test]
        public void BrokenData_ThrowsWithAllProblems()
        {
            Json bad = JsonReader.Parse("{\"life\":0,\"rise\":-1,\"fadeFrom\":1,\"merge\":0,\"max\":0,\"kinds\":{\"x\":{\"color\":\"red\",\"size\":0,\"height\":-1,\"sign\":1}}}");
            var e = Assert.Throws<OpenFW.Spell.MagicDataException>(() => PopupRules.Create(bad));
            Assert.That(e.Message, Does.Contain("popups.life").And.Contain("popups.rise").And.Contain("popups.fadeFrom").And.Contain("popups.max").And.Contain("kinds.x.color").And.Contain("kinds.x.sign"));
            Assert.Throws<OpenFW.Spell.MagicDataException>(() => PopupRules.Create(Json.Undefined));
        }
    }
}
