// Гримуар и круг Tab без движка (Runtime/Core/Spell/Grimoire.cs, RadialMenu.cs) на настоящих data/magic/*.json.
// Эталона в golden нет — это интерфейс, а не правила; проверяем поведение так, как его описывает песочница (web/grimoire.js).

using System;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public class GrimoireTests
    {
        private static Grimoire Make(bool progress = true, int slots = 5) => new Grimoire(Golden.Kit.Book, Golden.LearningRules, slots, progress);

        [Test]
        public void Start_ChainIsTheSandboxOne_AndRoundTrips()
        {
            var g = Make();
            Assert.That(g.Chain, Is.EqualTo(Grimoire.StartChain));
            g.SetChain("flame:20-orb-throw-chosen");
            Assert.That(g.Chain, Is.EqualTo("FLAME:20-ORB-THROW-CHOSEN"));
        }

        [Test]
        public void Add_LockedBlock_IsRefused_UntilLearned()
        {
            var g = Make();
            g.Clear();
            Assert.That(g.Add("FLAME"), Is.EqualTo(AddResult.Locked), "огонь ещё не изучен");
            Assert.That(g.Add("NOPE"), Is.EqualTo(AddResult.NoSuchBlock));
            Assert.That(g.Tokens, Is.Empty);
            Assert.That(g.Add("PURE"), Is.EqualTo(AddResult.Added));
            Assert.That(g.Tokens[0].Amount, Is.EqualTo(Golden.Kit.Book.Rules.Mana.Default), "у энергии мана по умолчанию");
            Assert.That(g.Add("ORB"), Is.EqualTo(AddResult.Added));
            Assert.That(g.Tokens[1].Amount, Is.Null);
        }

        [Test]
        public void Playground_KnowsEverything()
        {
            var g = Make(progress: false);
            g.Clear();
            Assert.That(g.Add("FLAME"), Is.EqualTo(AddResult.Added));
            Assert.That(g.Unknown("FLAME-ORB-THROW-CHOSEN"), Is.Empty);
        }

        [Test]
        public void Edit_MoveRemoveLevel_StayInBounds()
        {
            var g = Make();
            g.SetChain("PURE:10-ORB-THROW-FORWARD");
            g.Move(0, -1);
            Assert.That(g.Chain, Is.EqualTo("PURE:10-ORB-THROW-FORWARD"), "левее первого некуда");
            g.Move(1, 1);
            Assert.That(g.Chain, Is.EqualTo("PURE:10-THROW-ORB-FORWARD"));
            g.Move(3, 1);
            Assert.That(g.Chain, Is.EqualTo("PURE:10-THROW-ORB-FORWARD"), "правее последнего некуда");
            g.Remove(1);
            Assert.That(g.Chain, Is.EqualTo("PURE:10-ORB-FORWARD"));
            g.Remove(99);
            g.Move(-4, 1);
            Assert.That(g.Chain, Is.EqualTo("PURE:10-ORB-FORWARD"), "чужой номер ничего не ломает");
        }

        [Test]
        public void Level_SkipsZero_AndClampsToRules()
        {
            var g = Make();
            var lv = Golden.Kit.Book.Rules.Levels;
            g.SetChain("PURE:10-ORB-THROW-POWER-FORWARD");
            int i = g.Tokens.FindIndex(t => t.Id == "POWER");
            g.Level(i, -1); // +1 → 0 → перескок на −1
            Assert.That(g.Tokens[i].Amount, Is.EqualTo(-1));
            g.Level(i, 1);
            Assert.That(g.Tokens[i].Amount, Is.EqualTo(1), "нуля на шкале нет");
            for (int k = 0; k < 10; k++) g.Level(i, 1);
            Assert.That(g.Tokens[i].Amount, Is.EqualTo(lv.Max));
            for (int k = 0; k < 20; k++) g.Level(i, -1);
            Assert.That(g.Tokens[i].Amount, Is.EqualTo(lv.Min));
        }

        [Test]
        public void SetMana_RoundsAndFallsBack()
        {
            var g = Make();
            g.SetChain("PURE:10-ORB");
            g.SetMana(0, 14.6);
            Assert.That(g.Chain, Is.EqualTo("PURE:15-ORB"));
            g.SetMana(0, double.NaN);
            Assert.That(g.Tokens[0].Amount, Is.EqualTo(Golden.Kit.Book.Rules.Mana.Default));
        }

        [Test]
        public void Palette_ShowsOnlyChosenEnergySource_AndAllStages()
        {
            var g = Make();
            g.EnergySource = "natural";
            var rows = g.Palette();
            Assert.That(rows.Select(r => r.Stage), Is.EqualTo(new[] { "energy", "object", "phenomenon", "direction", "amplifier", "modifier", "condition" }));
            Assert.That(rows[0].Blocks.All(b => b.Source == "natural"), Is.True);
            g.EnergySource = "pure";
            Assert.That(g.Palette()[0].Blocks.All(b => b.Source == "pure"), Is.True);
            Assert.That(g.Palette().Sum(r => r.Blocks.Count), Is.LessThan(Golden.Kit.Book.Blocks.Count));
        }

        [Test]
        public void Save_Whole_And_Part_And_Use()
        {
            var g = Make();
            g.SetChain("PURE:10-ORB-COOL-THROW-FORWARD");
            SavedSpell whole = g.Save("  Льдинка ", false);
            SavedSpell part = g.Save("", true);
            Assert.That(whole.Name, Is.EqualTo("Льдинка"));
            Assert.That(part.Chain, Is.EqualTo("ORB-COOL-THROW-FORWARD"), "часть — без энергии");
            Assert.That(part.Name, Is.EqualTo("ORB + COOL"), "имя части по умолчанию — первые блоки");
            g.Clear();
            Assert.That(g.Save("пусто", false), Is.Null, "нечего сохранять");
            g.Use(1);
            Assert.That(g.Chain, Is.EqualTo("ORB-COOL-THROW-FORWARD"));
            g.Use(1);
            Assert.That(g.Chain, Is.EqualTo("ORB-COOL-THROW-FORWARD-ORB-COOL-THROW-FORWARD"), "часть вставляется, а не заменяет");
            g.Use(0);
            Assert.That(g.Chain, Is.EqualTo("PURE:10-ORB-COOL-THROW-FORWARD"), "целое заменяет");
            g.DeleteSaved(0);
            Assert.That(g.Saved.Count, Is.EqualTo(1));
        }

        [Test]
        public void Slots_PickThenPlace_PartsDoNotGoIn()
        {
            var g = Make();
            g.SetChain("PURE:10-ORB-THROW-FORWARD");
            g.Save("Шар", false);
            g.Save("Часть", true);
            Assert.That(g.PickSaved(1), Is.False, "часть в слот не кладут");
            Assert.That(g.Place(0), Is.False, "ничего не выбрано");
            Assert.That(g.PickSaved(0), Is.True);
            Assert.That(g.Place(7), Is.False, "нет такого слота");
            Assert.That(g.Place(2), Is.True);
            Assert.That(g.Slots[2].Name, Is.EqualTo("Шар"));
            Assert.That(g.Slots[2].Ready, Is.False);
            Assert.That(g.Pick, Is.Null);
            g.ClearSlot(2);
            Assert.That(g.Slots[2], Is.Null);
        }

        [Test]
        public void FillStart_MarksScrollsOnlyWhenBlocksAreUnknown()
        {
            var g = Make();
            g.FillStart(new[] { "MOIST:10-WATER-ORB-COOL-THROW-FORWARD", "FLAME:10-ORB-THROW-FORWARD", "BOLT:10-THROW-FORWARD" });
            Assert.That(g.Slots[0].Ready, Is.False, "всё изучено — своё");
            Assert.That(g.Slots[1].Ready, Is.True, "огонь не изучен — свиток учителя, со штрафом");
            Assert.That(g.Slots[2].Ready, Is.True);
            Assert.That(g.Slots[3], Is.Null);
            Assert.That(g.Slots[1].Name, Is.Not.Empty);
            var all = Make(progress: false);
            all.FillStart(new[] { "FLAME:10-ORB-THROW-FORWARD" });
            Assert.That(all.Slots[0].Ready, Is.False, "на полигоне знаешь всё");
        }

        [Test]
        public void Ready_ListsStartScrolls_AndNameOfChainUsesThem()
        {
            var g = Make();
            var ready = g.Ready();
            Assert.That(ready.Select(r => r.Id), Is.EquivalentTo(Golden.LearningRules.StartReady));
            var spark = ready.First(r => r.Id == "spark");
            Assert.That(g.NameOf(spark.Chain), Is.EqualTo(spark.Name));
            g.Take(spark);
            Assert.That(g.Chain, Is.EqualTo(spark.Chain));
            g.PickReady(spark);
            Assert.That(g.Pick.Ready, Is.True);
            g.CancelPick();
            Assert.That(g.Pick, Is.Null);
        }

        [Test]
        public void Visit_TeachesOnce_AndDescribes()
        {
            var g = Make();
            int v = g.Version;
            Learned l = g.Visit("mentor");
            Assert.That(l.Blocks, Does.Contain("FLAME"));
            Assert.That(g.Knows("FLAME"), Is.True);
            Assert.That(g.Version, Is.GreaterThan(v), "новое — вид пересчитается");
            Assert.That(g.Dirty, Is.True);
            string said = g.Describe(l);
            Assert.That(said, Does.StartWith("Новое: ").And.Contain(g.BlockName("FLAME")));
            Assert.That(g.Visit("mentor").Blocks, Is.Empty, "второй раз — ничего");
            Assert.That(g.Describe(g.Visit("mentor")), Is.Null);
            Assert.That(g.Visit("нет такой точки").Blocks, Is.Empty);
        }

        [Test]
        public void Peek_NeedsSeveralLooks()
        {
            var g = Make();
            Assert.That(g.Peek("rune_mage", "FLAME-ORB-THROW-CHOSEN").Blocks, Is.Empty, "одного раза мало");
            Learned l = g.Peek("rune_mage", "FLAME-ORB-THROW-CHOSEN");
            Assert.That(l.Blocks, Does.Contain("FLAME"));
        }

        [Test]
        public void Experiment_OpensBlocks_ByRepeating()
        {
            var g = Make();
            Assert.That(g.Knows("LONG"), Is.False);
            for (int i = 0; i < 5; i++) g.Experiment(new CastFacts { Used = { "HOLD" } });
            Assert.That(g.Knows("LONG"), Is.True, "удерживал раз за разом — научился тянуть");
            var heat = Make();
            heat.Experiment(new CastFacts { Reactions = { "ignite" } });
            Assert.That(heat.Knows("HEAT"), Is.True);
        }

        [Test]
        public void Hint_SaysWhereToGet_OrNowhere()
        {
            var g = Make();
            string h = g.Hint("FLAME", id => "«" + id + "»", id => id);
            Assert.That(h, Does.Contain("научит: «mentor»"));
            Assert.That(g.Hint("NO_SUCH", id => id, id => id), Is.EqualTo("пока нигде"));
        }

        [Test]
        public void Save_RoundTrip_KeepsEverything_AndSurvivesGarbage()
        {
            var g = Make();
            g.Visit("mentor");
            g.SetChain("FLAME:20-ORB-THROW-CHOSEN");
            g.EnergySource = "natural";
            g.Save("Огонёк", false);
            g.FillStart(new[] { "BOLT:10-THROW-FORWARD" });
            g.MarkSaved();
            Assert.That(g.Dirty, Is.False);

            Json text = JsonReader.Parse(g.ToJson().ToString());
            var h = Make();
            h.Load(text);
            Assert.That(h.Chain, Is.EqualTo("FLAME:20-ORB-THROW-CHOSEN"));
            Assert.That(h.EnergySource, Is.EqualTo("natural"));
            Assert.That(h.Saved.Single().Name, Is.EqualTo("Огонёк"));
            Assert.That(h.Slots[0].Chain, Is.EqualTo("BOLT:10-THROW-FORWARD"));
            Assert.That(h.Slots[0].Ready, Is.True);
            Assert.That(h.Slots[1], Is.Null);
            Assert.That(h.Knows("FLAME"), Is.True);
            Assert.That(h.Know.Visited, Does.Contain("mentor"));
            Assert.That(h.Dirty, Is.False);

            var bad = Make();
            Assert.DoesNotThrow(() => bad.Load(JsonReader.Parse("{\"chain\":5,\"saved\":[1,{\"chain\":null}],\"slots\":\"x\",\"know\":{\"blocks\":7}}")));
            Assert.DoesNotThrow(() => bad.Load(null));
            Assert.DoesNotThrow(() => bad.Load(JsonReader.Parse("[]")));
            Assert.That(bad.Chain, Is.EqualTo(Grimoire.StartChain), "испорченное не затирает рабочее");
            Assert.That(bad.Saved, Is.Empty);
        }

        // ---------- круг на Tab ----------

        private static SlotSpell Spell(string name) => new SlotSpell { Name = name, Chain = "PURE-ORB" };

        [Test]
        public void Radial_OnlyUsedSlots_StartAtTop_GoClockwise()
        {
            var r = new RadialMenu { Radius = 100 };
            Assert.That(r.Show(400, 300, new SlotSpell[] { Spell("a"), null, Spell("b"), null, Spell("c") }), Is.True);
            Assert.That(r.Items.Select(i => i.Slot), Is.EqualTo(new[] { 0, 2, 4 }));
            Assert.That(r.Items[0].X, Is.EqualTo(400).Within(1e-9));
            Assert.That(r.Items[0].Y, Is.EqualTo(200).Within(1e-9), "первый — вверху (y вниз)");
            Assert.That(r.Items[1].X, Is.GreaterThan(400), "второй — справа-снизу, по часовой");
            Assert.That(r.Items[1].Y, Is.GreaterThan(300));
        }

        [Test]
        public void Radial_Empty_DoesNotOpen()
        {
            var r = new RadialMenu();
            Assert.That(r.Show(0, 0, new SlotSpell[] { null, null }), Is.False);
            Assert.That(r.Open, Is.False);
            r.Move(500, 0);
            Assert.That(r.Picked, Is.EqualTo(-1));
            Assert.That(r.Close(), Is.EqualTo(-1));
        }

        [Test]
        public void Radial_Pick_ByDirection_WithDeadZone()
        {
            var r = new RadialMenu { Radius = 100, Dead = 30 };
            r.Show(400, 300, new SlotSpell[] { Spell("a"), Spell("b"), Spell("c"), Spell("d") });
            r.Move(410, 295);
            Assert.That(r.Picked, Is.EqualTo(-1), "у центра — ничего");
            r.Move(400, 200);
            Assert.That(r.Picked, Is.EqualTo(0), "вверх — первый");
            r.Move(520, 300);
            Assert.That(r.Picked, Is.EqualTo(1), "вправо — второй");
            r.Move(400, 420);
            Assert.That(r.Picked, Is.EqualTo(2), "вниз — третий");
            r.Move(250, 310);
            Assert.That(r.Picked, Is.EqualTo(3), "влево — четвёртый");
            r.Move(300, 300);
            Assert.That(r.Picked, Is.EqualTo(3), "пик по направлению, а не по расстоянию");
            r.Move(401, 300);
            Assert.That(r.Picked, Is.EqualTo(-1), "вернулся к центру — отмена");
        }

        [Test]
        public void Radial_Close_ReturnsPick_AndResets()
        {
            var r = new RadialMenu();
            r.Show(0, 0, new SlotSpell[] { null, Spell("a"), Spell("b") });
            r.Move(300, 100);
            Assert.That(r.Picked, Is.EqualTo(2), "двое: первый вверху, второй внизу — вправо-вниз ближе ко второму");
            Assert.That(r.Close(), Is.EqualTo(2));
            Assert.That(r.Open, Is.False);
            Assert.That(r.Items, Is.Empty);
            Assert.That(r.Picked, Is.EqualTo(-1));
        }
    }
}
