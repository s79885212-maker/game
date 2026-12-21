// Оружие и тело героя — правила, которые игра в Unity берёт из ядра, не заводя своих чисел (в песочнице это куски web/app.js):
//   приём оружия по клавише (мастерство вида → зачарование клинка → мана воина), опыт за удар и за защиту,
//   стиль и тело (growth.json), ярость воина (warrior.json → inner): расход маны, усиление тела, лечение, смена брони.
// Всё чистый C#, без UnityEngine: проверяется dotnet test (HeroArmsTests), игра только вызывает и показывает.
// Время — секунды игры, как в Defense и Caster.

using System;
using System.Collections.Generic;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Что дал удар: опыт мастерства, вырос ли вид оружия и тело.</summary>
    public sealed class ArmsReport
    {
        public XpGain Gain = new XpGain();
        /// <summary>Тело выросло — выносливость больше, мана воина сильнее.</summary>
        public bool BodyLevelUp;
        public int BodyLevel;
        /// <summary>Название вида оружия — для строки журнала.</summary>
        public string KindName = "";
    }

    public sealed class HeroArms
    {
        private readonly MagicKit _kit;
        private readonly Defense _defense;
        private readonly WarriorParams _warrior;
        private readonly Func<double> _talent;
        private Enchant _enchant;
        private double _enchantUntil;

        /// <summary>talent — талант мага (MageState.Talent): ускоряет мастерство оружия и учёбу тела.</summary>
        public HeroArms(MagicKit kit, Defense defense, WarriorParams warrior, string weaponId, Func<double> talent = null, ArmsMastery arms = null, GrowthState progress = null)
        {
            _kit = kit;
            _defense = defense;
            _warrior = warrior;
            _talent = talent ?? (() => 1);
            Arms = arms ?? new ArmsMastery(kit.ArmsRules);
            Progress = progress ?? new GrowthState();
            Weapon = kit.Arm(weaponId) ?? throw new ArgumentException($"HeroArms: оружия «{weaponId}» нет в weapons.json");
            RefreshBody(0);
        }

        /// <summary>Оружие в руке.</summary>
        public KitWeapon Weapon { get; private set; }
        /// <summary>Мастерство по видам оружия.</summary>
        public ArmsMastery Arms { get; }
        /// <summary>Стиль и опыт тела (growth.json).</summary>
        public GrowthState Progress { get; }
        /// <summary>Ярость воина включена.</summary>
        public bool InnerOn { get; private set; }
        /// <summary>Уровень тела.</summary>
        public int BodyLevel { get; private set; }
        /// <summary>Сила маны воина (растёт с телом).</summary>
        public double Power { get; private set; }
        /// <summary>Чем ярость помогает телу при этой силе.</summary>
        public BodyBoost Boost { get; private set; }

        /// <summary>Таланту мага ядро верит на слово: игра передаёт его же из MageState.</summary>
        public double Talent => _talent();

        // ---------- оружие и приёмы ----------

        /// <summary>Взять оружие по id (weapons.json). Нет такого — false, в руке прежнее.</summary>
        public bool SetWeapon(string id)
        {
            KitWeapon w = _kit.Arm(id);
            if (w == null) return false;
            Weapon = w;
            return true;
        }

        /// <summary>
        /// Приём номер slot (0 — обычный удар) в руке сейчас: бонус мастерства вида → зачарование клинка, если держится →
        /// мана воина, если ярость включена и маны хватает (иначе удар обычный). Нет такого приёма — null.
        /// mana — сколько маны у мага сейчас; use.Mana — сколько удар заберёт (0 — ничего).
        /// </summary>
        public MoveUse Prepare(int slot, double now, double mana)
        {
            MoveUse use = Weapon.Use(slot, Arms.Bonus(Weapon.Kind.Id));
            if (use == null) return null;
            double plain = use.Damage;
            if (_enchant != null && now < _enchantUntil) use = Enchanting.Apply(use, _enchant, _kit.Reactions);
            if (InnerOn)
            {
                MoveUse strong = Inner.Empower(use, _warrior.Inner.Strike, Power, plain);
                if (mana >= strong.Mana) use = strong;
            }
            return use;
        }

        /// <summary>
        /// Удар состоялся: опыт мастерству вида (по воздуху — ноль; разные цели и приёмы — больше; талант и стиль ускоряют),
        /// очки стилю удара и часть опыта — телу.
        /// </summary>
        public ArmsReport Record(MoveUse use, IReadOnlyList<HitRecord> hits, double now)
        {
            string kind = Weapon.Kind.Id;
            StyleDef style = Growth.StyleFor(_kit.GrowthRules, StyleAction.Strike(kind));
            Boost boost = Growth.LearnBoost(Progress, _kit.GrowthRules, style?.Id, Talent);
            XpGain gain = Arms.Record(kind, hits, boost);
            var report = new ArmsReport { Gain = gain, KindName = Weapon.Kind.Name, BodyLevel = BodyLevel };
            if (gain.Gained > 0 && style != null)
            {
                report.BodyLevelUp = Learn(style.Id, _kit.GrowthRules.PointsStrike, gain.Gained * _kit.GrowthRules.BodyShare, now);
                report.BodyLevel = BodyLevel;
            }
            return report;
        }

        // ---------- рост ----------

        /// <summary>Защита встретила удар врага (рывок, блок, парирование): тело учится. true — тело выросло.</summary>
        public bool Defended(DefenseOutcome outcome, double now)
        {
            if (outcome == DefenseOutcome.Hit) return false;
            double baseXp = Growth.DefenseXp(_kit.GrowthRules, outcome.ToString().ToLowerInvariant());
            if (baseXp <= 0) return false;
            StyleDef style = Growth.StyleFor(_kit.GrowthRules, StyleAction.Defense);
            if (style == null) return false;
            double xp = baseXp * Growth.LearnBoost(Progress, _kit.GrowthRules, style.Id, Talent).Mul;
            return Learn(style.Id, _kit.GrowthRules.PointsDefense, xp, now);
        }

        /// <summary>Множитель стиля для мастерства заклинаний (Mastery.Practice; талант там свой).</summary>
        public Boost SpellBoost()
        {
            StyleDef style = Growth.StyleFor(_kit.GrowthRules, StyleAction.Spell);
            return Growth.LearnBoost(Progress, _kit.GrowthRules, style?.Id);
        }

        /// <summary>Заклинание чему-то научило мага (Mastery.Practice дал опыт) — очки стилю заклинаний.</summary>
        public void SpellLearned(double gained)
        {
            if (gained <= 0) return;
            StyleDef style = Growth.StyleFor(_kit.GrowthRules, StyleAction.Spell);
            if (style != null) Growth.RecordStyle(Progress, _kit.GrowthRules, style.Id, _kit.GrowthRules.PointsSpell);
        }

        /// <summary>Очки стилю и опыт телу. true — тело выросло.</summary>
        private bool Learn(string style, double points, double bodyXp, double now)
        {
            Growth.RecordStyle(Progress, _kit.GrowthRules, style, points);
            if (bodyXp <= 0) return false;
            XpGain r = Growth.AddBodyXp(Progress, _kit.GrowthRules, bodyXp);
            if (r.LevelUp) RefreshBody(now);
            return r.LevelUp;
        }

        /// <summary>Тело → запас выносливости и сила маны воина.</summary>
        public void RefreshBody(double now)
        {
            LevelStats s = Growth.Body(Progress, _kit.GrowthRules, _warrior.StaminaMax);
            BodyLevel = s.Level;
            Power = _warrior.Inner.Power(s.Level);
            Boost = _warrior.Inner.Body(Power);
            _defense.SetMax(s.Stamina, now);
            if (InnerOn) _defense.SetBoost(Boost, now);
        }

        // ---------- ярость воина ----------

        /// <summary>Включить или выключить ярость (клавиша M).</summary>
        public void SetInner(bool on, double now)
        {
            InnerOn = on;
            _defense.SetBoost(on ? Boost : null, now);
        }

        /// <summary>
        /// Шаг ярости за dt секунд (в игре — каждый кадр): тратит ману из запаса, лечит, держит усиление тела.
        /// Кончилась мана или герой пал — гаснет. Возвращает, почему погасла, или null.
        /// </summary>
        public string Tick(double now, double dt, Caster pool, Hero hero)
        {
            string off = null;
            if (InnerOn && !hero.Alive)
            {
                SetInner(false, now);
                return null;
            }
            double step = Math.Min(0.5, Math.Max(0, dt));
            InnerDrain drain = _warrior.Inner.Step(InnerOn, pool.Energy(now), step);
            if (drain.Spend > 0) pool.Spend(drain.Spend, now);
            if (InnerOn && !drain.On)
            {
                SetInner(false, now);
                off = drain.Why;
            }
            if (InnerOn) hero.Heal(Boost.Hp * step);
            return off;
        }

        // ---------- броня ----------

        /// <summary>Следующая броня по кругу (warrior.json → armor.list).</summary>
        public ArmorDef NextArmor(double now)
        {
            List<ArmorDef> list = _warrior.Armor;
            int at = list.FindIndex(a => a.Id == _defense.Armor.Id);
            return _defense.SetArmor(list[(at + 1) % list.Count].Id, now);
        }

        // ---------- зачарование клинка ----------

        /// <summary>Заклинание «На оружие» легло на клинок: seconds — сколько держится (Enchant.Seconds).</summary>
        public void SetEnchant(Enchant e, double now)
        {
            _enchant = e;
            _enchantUntil = e == null ? 0 : now + e.Seconds;
        }

        /// <summary>Что на клинке сейчас (null — ничего или выдохлось).</summary>
        public Enchant EnchantNow(double now) => _enchant != null && now < _enchantUntil ? _enchant : null;

        /// <summary>Сколько секунд осталось у зачарования.</summary>
        public double EnchantLeft(double now) => _enchant == null ? 0 : Math.Max(0, _enchantUntil - now);
    }
}
