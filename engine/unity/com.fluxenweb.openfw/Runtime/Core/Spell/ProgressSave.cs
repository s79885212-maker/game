// Сохранение роста героя: мастерство заклинаний (MageState), мастерство оружия (ArmsMastery), стиль и тело (GrowthState).
// Один json: {"mage": …, "arms": …, "growth": …} — каждая часть в том же виде, что у веб-песочницы.
// Чтение не бросает: испорченная или чужая часть заменяется новой, остальное берётся; числа приводятся к разумным.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.Spell
{
    public sealed class ProgressSave
    {
        public MageState Mage;
        public ArmsMastery Arms;
        public GrowthState Growth;

        /// <summary>Новый герой: мастерства нет.</summary>
        public static ProgressSave Fresh(MagicKit kit) => new ProgressSave
        {
            Mage = Mastery.NewMage(kit.MasteryRules),
            Arms = new ArmsMastery(kit.ArmsRules),
            Growth = new GrowthState(),
        };

        /// <summary>Из текста сохранения; пусто, мусор, не тот вид — как у нового героя.</summary>
        public static ProgressSave Read(string text, MagicKit kit)
        {
            ProgressSave p = Fresh(kit);
            if (string.IsNullOrWhiteSpace(text)) return p;
            Json j;
            try { j = JsonReader.Parse(text); }
            catch (Exception) { return p; }
            if (j == null || !j.IsObject) return p;
            try { if (j["mage"].IsObject) p.Mage = CleanMage(MageState.FromJson(j["mage"]), kit.MasteryRules); }
            catch (Exception) { /* испорченное мастерство заклинаний — начинаем заново */ }
            try { if (j["arms"].IsObject) p.Arms = new ArmsMastery(kit.ArmsRules, j["arms"]); }
            catch (Exception) { /* испорченное мастерство оружия */ }
            try { if (j["growth"].IsObject) p.Growth = CleanGrowth(GrowthState.FromJson(j["growth"])); }
            catch (Exception) { /* испорченный рост */ }
            return p;
        }

        public Json ToJson() => Json.NewObject().Set("mage", Mage.ToJson()).Set("arms", Arms.ToJson()).Set("growth", Growth.ToJson());

        /// <summary>Текст для файла; одинаковый, пока ничего не изменилось (по нему игра решает, писать ли на диск).</summary>
        public string ToText() => ToJson().ToString();

        static bool Bad(double x) => double.IsNaN(x) || double.IsInfinity(x) || x < 0;

        /// <summary>Отрицательный и «не число» опыт — в ноль, талант вне допустимого — в обычный.</summary>
        static MageState CleanMage(MageState m, MasteryRules rules)
        {
            if (Bad(m.Xp)) m.Xp = 0;
            if (double.IsNaN(m.Talent) || m.Talent < rules.TalentMin || m.Talent > rules.TalentMax) m.Talent = rules.TalentDefault;
            foreach (SpellPractice s in m.Spells.Values)
            {
                if (Bad(s.Xp)) s.Xp = 0;
                if (Bad(s.Peak)) s.Peak = 0;
                if (s.Casts < 0) s.Casts = 0;
            }
            return m;
        }

        static GrowthState CleanGrowth(GrowthState g)
        {
            if (Bad(g.Body)) g.Body = 0;
            foreach (string k in new List<string>(g.Styles.Keys)) if (Bad(g.Styles[k])) g.Styles[k] = 0;
            return g;
        }
    }
}
