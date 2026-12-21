// Оружие и тело героя в игре (Runtime/Core/World/HeroArms.cs): в песочнице это куски web/app.js, отдельного эталона нет,
// поэтому проверяем сами правила на настоящих данных: приёмы с мастерством, зачарованием и маной воина, опыт тела,
// расход ярости, смена брони.

using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class HeroArmsTests
    {
        private MagicKit _kit;
        private WarriorParams _warrior;
        private CombatData _combat;
        private Area _area;

        [OneTimeSetUp]
        public void Load()
        {
            var files = DataFiles.FromFolder(Golden.DataDir);
            _kit = Golden.Kit;
            _warrior = WorldData.LoadWarrior(files);
            _combat = WorldData.LoadCombat(files);
            _area = WorldData.LoadArea(files);
        }

        private Defense NewDefense() => new Defense(_warrior, _kit.PropTags);

        private HeroArms NewArms(Defense d, string weapon = "SWORD", double talent = 1) => new HeroArms(_kit, d, _warrior, weapon, () => talent);

        private Hero NewHero() => new Hero(_area, _combat.Hero, _combat.States);

        private Caster Pool() => new Caster(_kit.Pool());

        /// <summary>Герой, у которого уже посчитаны состояния (иначе Status.Damage = 0 и удар не проходит).</summary>
        private Hero Awake()
        {
            Hero h = NewHero();
            h.Update(0, 0.1, 0, 0, null, new List<CombatEvent>());
            return h;
        }

        private static HitRecord Hit(string what, string move = "slash") => new HitRecord { Target = "enemy", What = what, Move = move };

        [Test]
        public void Prepare_GivesMovesOfTheKind_AndNullBeyond()
        {
            var arms = NewArms(NewDefense());
            MoveUse plain = arms.Prepare(0, 0, 100);
            Assert.That(plain, Is.Not.Null);
            Assert.That(plain.Damage, Is.EqualTo(arms.Weapon.Weapon.Damage * arms.Weapon.Kind.Moves[0].DamageMul).Within(0.06));
            Assert.That(plain.Mana, Is.EqualTo(0));
            Assert.That(arms.Prepare(arms.Weapon.Kind.Moves.Count, 0, 100), Is.Null, "приёма за последним нет");
        }

        [Test]
        public void SetWeapon_ChangesKindAndMoves_UnknownKeepsOld()
        {
            var arms = NewArms(NewDefense());
            Assert.That(arms.SetWeapon("GREATSWORD"), Is.True);
            Assert.That(arms.Weapon.Kind.Id, Is.EqualTo("greatsword"));
            Assert.That(arms.Prepare(1, 0, 0).Name, Is.EqualTo(arms.Weapon.Kind.Moves[1].Name));
            Assert.That(arms.SetWeapon("NOPE"), Is.False);
            Assert.That(arms.Weapon.Weapon.Id, Is.EqualTo("GREATSWORD"));
        }

        [Test]
        public void Enchant_AddsDamage_WhileItHolds_ThenFades()
        {
            var arms = NewArms(NewDefense());
            double plain = arms.Prepare(0, 0, 0).Damage;
            arms.SetEnchant(new Enchant { Name = "Огонь", Tags = new List<string> { "hot" }, Applies = new List<string>(), Bonus = 4, Seconds = 10 }, 100);
            Assert.That(arms.EnchantLeft(105), Is.EqualTo(5).Within(1e-9));
            Assert.That(arms.EnchantNow(105), Is.Not.Null);
            Assert.That(arms.Prepare(0, 105, 0).Damage, Is.GreaterThanOrEqualTo(plain + 4 - 0.06));
            Assert.That(arms.EnchantNow(111), Is.Null, "через seconds зачарование сходит");
            Assert.That(arms.Prepare(0, 111, 0).Damage, Is.EqualTo(plain).Within(1e-9));
        }

        [Test]
        public void Inner_StrengthensStrike_OnlyWithMana()
        {
            var arms = NewArms(NewDefense());
            double plain = arms.Prepare(0, 0, 50).Damage;
            arms.SetInner(true, 0);
            MoveUse strong = arms.Prepare(0, 0, 50);
            Assert.That(strong.Mana, Is.EqualTo(_warrior.Inner.Strike.Mana));
            Assert.That(strong.Damage, Is.GreaterThan(plain));
            MoveUse broke = arms.Prepare(0, 0, 0);
            Assert.That(broke.Mana, Is.EqualTo(0), "без маны удар обычный");
            Assert.That(broke.Damage, Is.EqualTo(plain).Within(1e-9));
        }

        [Test]
        public void InnerTick_SpendsMana_Heals_AndGoesOutWhenDry()
        {
            var d = NewDefense();
            var arms = NewArms(d);
            var hero = Awake();
            hero.Hurt(40, 0);
            double hp = hero.Hp;
            var pool = Pool();
            arms.SetInner(true, 0);
            Assert.That(d.Boost.Move, Is.GreaterThan(1), "ярость ускоряет");
            Assert.That(arms.Tick(1, 0.25, pool, hero), Is.Null);
            Assert.That(pool.Energy(1), Is.EqualTo(pool.Max - _warrior.Inner.Drain * 0.25).Within(1e-9));
            Assert.That(hero.Hp, Is.GreaterThan(hp), "ярость лечит");

            var dry = Pool();
            dry.Spend(dry.Max - 0.5, 2);
            string why = arms.Tick(2, 0.5, dry, hero);
            Assert.That(why, Is.Not.Null.And.Not.Empty);
            Assert.That(arms.InnerOn, Is.False);
            Assert.That(d.Boost.Move, Is.EqualTo(1), "погасла — усиления нет");
        }

        [Test]
        public void InnerTick_DeadHeroPutsItOut()
        {
            var arms = NewArms(NewDefense());
            var hero = Awake();
            hero.Hurt(hero.MaxHp * 10, 0);
            hero.Update(0.2, 0.1, 0, 0, null, new List<CombatEvent>());
            Assert.That(hero.Alive, Is.False);
            arms.SetInner(true, 0);
            arms.Tick(1, 0.1, Pool(), hero);
            Assert.That(arms.InnerOn, Is.False);
        }

        [Test]
        public void Record_AirTeachesNothing_EnemiesTeach_BodyGrows()
        {
            var d = NewDefense();
            var arms = NewArms(d);
            double max = d.Max;
            ArmsReport air = arms.Record(arms.Prepare(0, 0, 0), new List<HitRecord>(), 0);
            Assert.That(air.Gain.Gained, Is.EqualTo(0));
            Assert.That(air.Gain.Why, Does.Contain("воздух"));

            bool grew = false;
            string[] foes = { "wolf", "boar", "bandit", "mage", "golem", "spider" };
            for (int i = 0; i < 400 && !grew; i++)
            {
                ArmsReport r = arms.Record(arms.Prepare(i % 3, 0, 0), new List<HitRecord> { Hit(foes[i % foes.Length], "m" + (i % 3)) }, i);
                grew = r.BodyLevelUp;
            }
            Assert.That(grew, Is.True, "тело должно вырасти от боя");
            Assert.That(arms.BodyLevel, Is.GreaterThan(0));
            Assert.That(d.Max, Is.GreaterThan(max), "выросло тело — выносливости больше");
            Assert.That(arms.Arms.Xp("sword"), Is.GreaterThan(0));
        }

        [Test]
        public void Defended_TeachesBody_ButPlainHitDoesNot()
        {
            var arms = NewArms(NewDefense());
            Assert.That(arms.Defended(DefenseOutcome.Hit, 0), Is.False);
            Assert.That(arms.Progress.Body, Is.EqualTo(0));
            arms.Defended(DefenseOutcome.Parried, 0);
            Assert.That(arms.Progress.Body, Is.EqualTo(_kit.GrowthRules.BodyDefense["parried"]).Within(1e-9));
            Assert.That(arms.Progress.Styles.Values.Sum(), Is.GreaterThan(0), "очки стилю защиты");
        }

        [Test]
        public void Talent_SpeedsUpBodyLearning()
        {
            var slow = NewArms(NewDefense(), "SWORD", 1);
            var fast = NewArms(NewDefense(), "SWORD", 1.5);
            slow.Defended(DefenseOutcome.Dodged, 0);
            fast.Defended(DefenseOutcome.Dodged, 0);
            Assert.That(fast.Progress.Body, Is.EqualTo(slow.Progress.Body * 1.5).Within(1e-9));
        }

        [Test]
        public void NextArmor_GoesRoundTheList()
        {
            var d = NewDefense();
            var arms = NewArms(d);
            var seen = new List<string> { d.Armor.Id };
            for (int i = 0; i < _warrior.Armor.Count; i++) seen.Add(arms.NextArmor(i).Id);
            Assert.That(seen.Last(), Is.EqualTo(seen.First()), "по кругу — вернулись к первой");
            Assert.That(seen.Distinct().Count(), Is.EqualTo(_warrior.Armor.Count));
        }

        [Test]
        public void SpellLearned_GivesStylePoints_OnlyWhenSomethingWasLearned()
        {
            var arms = NewArms(NewDefense());
            arms.SpellLearned(0);
            Assert.That(arms.Progress.Styles.Count, Is.EqualTo(0));
            arms.SpellLearned(3);
            Assert.That(arms.Progress.Styles.Values.Sum(), Is.EqualTo(_kit.GrowthRules.PointsSpell).Within(1e-9));
        }
    }
}
