// Сохранение роста героя (Runtime/Core/Spell/ProgressSave.cs): круг «записали — прочитали», мусор и испорченные числа.

using System.Collections.Generic;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public class ProgressSaveTests
    {
        private MagicKit _kit;

        [OneTimeSetUp]
        public void Load() => _kit = Golden.Kit;

        private ProgressSave Grown()
        {
            ProgressSave p = ProgressSave.Fresh(_kit);
            p.Mage.Xp = 42;
            p.Mage.Spells["MOIST:10-WATER-ORB-COOL-THROW-FORWARD"] = new SpellPractice { Xp = 7.5, Peak = 9, Casts = 3, Recent = new List<string> { "мост|волк" } };
            p.Arms.Record("sword", new[] { new HitRecord { Target = "enemy", What = "wolf", Move = "slash" } });
            p.Growth.Body = 12;
            p.Growth.Styles["warrior"] = 5;
            return p;
        }

        [Test]
        public void Fresh_IsEmpty()
        {
            ProgressSave p = ProgressSave.Fresh(_kit);
            Assert.That(p.Mage.Xp, Is.EqualTo(0));
            Assert.That(p.Mage.Spells.Count, Is.EqualTo(0));
            Assert.That(p.Arms.Xp("sword"), Is.EqualTo(0));
            Assert.That(p.Growth.Body, Is.EqualTo(0));
        }

        [Test]
        public void RoundTrip_KeepsEverything()
        {
            ProgressSave a = Grown();
            ProgressSave b = ProgressSave.Read(a.ToText(), _kit);
            Assert.That(b.Mage.Xp, Is.EqualTo(a.Mage.Xp));
            Assert.That(b.Mage.Talent, Is.EqualTo(a.Mage.Talent));
            SpellPractice s = b.Mage.Spells["MOIST:10-WATER-ORB-COOL-THROW-FORWARD"];
            Assert.That(s.Xp, Is.EqualTo(7.5));
            Assert.That(s.Peak, Is.EqualTo(9));
            Assert.That(s.Casts, Is.EqualTo(3));
            Assert.That(s.Recent, Is.EqualTo(new[] { "мост|волк" }));
            Assert.That(b.Arms.Xp("sword"), Is.EqualTo(a.Arms.Xp("sword")));
            Assert.That(b.Arms.Xp("sword"), Is.GreaterThan(0));
            Assert.That(b.Growth.Body, Is.EqualTo(12));
            Assert.That(b.Growth.Styles["warrior"], Is.EqualTo(5));
        }

        [Test]
        public void Text_IsStableUntilSomethingChanges()
        {
            ProgressSave p = Grown();
            string before = p.ToText();
            Assert.That(ProgressSave.Read(before, _kit).ToText(), Is.EqualTo(before));
            p.Mage.Xp += 1;
            Assert.That(p.ToText(), Is.Not.EqualTo(before));
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("   ")]
        [TestCase("не json {{")]
        [TestCase("[1,2,3]")]
        [TestCase("42")]
        [TestCase("{}")]
        public void Garbage_GivesFreshHero(string text)
        {
            ProgressSave p = ProgressSave.Read(text, _kit);
            Assert.That(p.Mage.Xp, Is.EqualTo(0));
            Assert.That(p.Growth.Body, Is.EqualTo(0));
            Assert.That(p.Arms.Xp("sword"), Is.EqualTo(0));
        }

        [Test]
        public void Items_KeepKnownOnly()
        {
            var p = ProgressSave.Read("{\"items\":[\"TIDE_RING\",\"нет такого\",5,\"OAK_STAFF\",\"TIDE_RING\",\"EMBER_WAND\"]}", _kit);
            Assert.That(p.Items, Is.EqualTo(new[] { "TIDE_RING", "EMBER_WAND" }), "посох — оружие, его не надевают; чужое и повторы отброшены");
            Assert.That(ProgressSave.Read(p.ToText(), _kit).Items, Is.EqualTo(p.Items));
            Assert.That(ProgressSave.Read("{\"items\":\"мусор\"}", _kit).Items, Is.Empty);
        }

        [Test]
        public void BadPart_DoesNotSpoilOthers()
        {
            Json good = Grown().ToJson();
            good.Set("mage", Json.Str("сломано"));
            ProgressSave p = ProgressSave.Read(good.ToString(), _kit);
            Assert.That(p.Mage.Xp, Is.EqualTo(0));
            Assert.That(p.Growth.Body, Is.EqualTo(12));
            Assert.That(p.Arms.Xp("sword"), Is.GreaterThan(0));
        }

        [Test]
        public void NegativeAndWildNumbers_AreCleaned()
        {
            const string text = "{\"mage\":{\"talent\":999,\"xp\":-5,\"spells\":{\"X\":{\"xp\":-1,\"peak\":-2,\"recent\":[],\"casts\":-4}}},\"growth\":{\"styles\":{\"a\":-3},\"body\":-8}}";
            ProgressSave p = ProgressSave.Read(text, _kit);
            Assert.That(p.Mage.Xp, Is.EqualTo(0));
            Assert.That(p.Mage.Talent, Is.EqualTo(_kit.MasteryRules.TalentDefault));
            Assert.That(p.Mage.Spells["X"].Xp, Is.EqualTo(0));
            Assert.That(p.Mage.Spells["X"].Peak, Is.EqualTo(0));
            Assert.That(p.Mage.Spells["X"].Casts, Is.EqualTo(0));
            Assert.That(p.Growth.Body, Is.EqualTo(0));
            Assert.That(p.Growth.Styles["a"], Is.EqualTo(0));
        }
    }
}
