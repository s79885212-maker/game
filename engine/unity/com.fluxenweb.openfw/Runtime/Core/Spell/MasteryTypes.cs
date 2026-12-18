// Мастерство заклинаний: правила (data/magic/mastery.json) и состояние мага (перенос типов src/spell/mastery.ts).
// MageState — то, что кладётся в сохранение: ToJson/FromJson пишут тот же вид, что веб-песочница.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>data/magic/mastery.json (что значит каждое число — описано в самом файле).</summary>
    public sealed class MasteryRules
    {
        // levels
        public List<double> LevelXp;
        public List<string> LevelNames;
        public List<string> LevelLooks;
        // gain
        public double Base, RepeatMul, EmptyMul, HarderMul, EasierMul, ComboNeeds, ComboMul;
        public int Window;
        /// <summary>Учитель или книга → множитель опыта.</summary>
        public Dictionary<string, double> Teacher = new Dictionary<string, double>();
        // rust
        public int SpamAfter;
        public double RustPerCast, RustFloor, RecoverMul;
        // mage
        public double MageShare;
        public List<double> MageLevelXp;
        public double PoolBase, PoolPerLevel, PoolRegen, PoolRegenDelay;
        public double ControlBase, ControlPerLevel, ControlMax;
        // talent
        public double TalentMin, TalentMax, TalentDefault;
    }

    /// <summary>Как продвинулось одно заклинание. Peak нужен ржавчине: ниже доли от лучшего опыт не падает.</summary>
    public sealed class SpellPractice
    {
        public double Xp;
        public double Peak;
        /// <summary>Последние случаи применения (место|цель) — для повторов и спама.</summary>
        public List<string> Recent = new List<string>();
        public int Casts;
    }

    /// <summary>Всё, что маг знает о своей магии.</summary>
    public sealed class MageState
    {
        public double Talent = 1;
        public double Xp;
        /// <summary>Отпечаток заклинания → его практика.</summary>
        public Dictionary<string, SpellPractice> Spells = new Dictionary<string, SpellPractice>();

        public Json ToJson()
        {
            var spells = Json.NewObject();
            foreach (var kv in Spells)
            {
                var recent = Json.NewArray();
                foreach (var r in kv.Value.Recent) recent.Add(r);
                spells.Set(kv.Key, Json.NewObject().Set("xp", kv.Value.Xp).Set("peak", kv.Value.Peak).Set("recent", recent).Set("casts", kv.Value.Casts));
            }
            return Json.NewObject().Set("talent", Talent).Set("xp", Xp).Set("spells", spells);
        }

        public static MageState FromJson(Json j)
        {
            var s = new MageState { Talent = j["talent"].IsNumber ? j["talent"].AsNumber : 1, Xp = DataCheck.OrZero(j["xp"]) };
            foreach (var kv in j["spells"].Entries)
            {
                s.Spells[kv.Key] = new SpellPractice
                {
                    Xp = DataCheck.OrZero(kv.Value["xp"]),
                    Peak = DataCheck.OrZero(kv.Value["peak"]),
                    Recent = DataCheck.Strings(kv.Value["recent"]),
                    Casts = (int)DataCheck.OrZero(kv.Value["casts"]),
                };
            }
            return s;
        }
    }

    /// <summary>Множитель учёбы и почему он такой (стиль героя, талант); пустой текст — множителей нет.</summary>
    public sealed class Boost
    {
        public double Mul = 1;
        public string Text = "";
    }

    /// <summary>Где и как применено заклинание.</summary>
    public sealed class PracticeCase
    {
        /// <summary>Место или ситуация: «мост», «болото», «манекен».</summary>
        public string Place;
        /// <summary>На что: «волк», «река», «себя».</summary>
        public string Target;
        /// <summary>Сложность задачи в уровнях мага; null — как уровень.</summary>
        public double? Difficulty;
        /// <summary>Учёба у мастера или по книге (ключ из mastery.json → gain.teacher).</summary>
        public string Teacher;
        /// <summary>Колдует в воздух, без задачи — опыта нет.</summary>
        public bool Empty;
        /// <summary>Множитель стиля героя (Growth.LearnBoost без таланта: талант здесь свой).</summary>
        public Boost Boost;
    }

    public sealed class PracticeReport
    {
        public string Fingerprint;
        public double Gained, Lost, Xp;
        public int LevelBefore, Level;
        public double Mastery;
        public bool Spam;
        /// <summary>Почему столько: по строке на каждый множитель.</summary>
        public List<string> Why = new List<string>();
        public double MageGained;
        public int MageLevelBefore, MageLevel;
    }

    /// <summary>Мастерство одного заклинания — для гримуара.</summary>
    public sealed class SpellMasteryInfo
    {
        public double Xp, Peak;
        public int Level;
        /// <summary>0…1.</summary>
        public double Mastery;
        public string Name;
        /// <summary>Как заклинание выглядит на этом уровне.</summary>
        public string Look;
    }

    /// <summary>Общий уровень мага: запас маны и контроль растут с уровнем.</summary>
    public sealed class MageStats
    {
        public int Level;
        public double Xp, Talent;
        /// <summary>Опыт для следующего уровня; null — последний.</summary>
        public double? Next;
        public double Pool, Control;
    }
}
