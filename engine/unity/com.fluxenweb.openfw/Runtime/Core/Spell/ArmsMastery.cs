// Мастерство по виду оружия (перенос src/spell/weapon-mastery.ts, этап О2, vision §21): все мечи вместе, все луки вместе.
//
// Опыт даёт только попадание: враг — много, манекен — меньше, объект — мало, воздух — ноль. Та же цель тем же приёмом,
// что уже была среди последних, учит меньше. Ржавчины нет. Уровень даёт урон, экономию выносливости и скорость.
// Талант и стиль героя (Growth.LearnBoost) умножают опыт. Числа — data/weapons.json → mastery.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public sealed class ArmsMasteryRules
    {
        private static readonly string[] Targets = { "enemy", "dummy", "object", "air" };

        /// <summary>Цель (enemy, dummy, object, air) → опыт за попадание.</summary>
        public Dictionary<string, double> Xp;
        public double Window, RepeatMul, Floor;
        /// <summary>Опыт для уровня 1, 2, …</summary>
        public List<double> Levels;
        public double DamagePerLevel, StaminaPerLevel, TimePerLevel;

        /// <summary>Проблемы в weapons.json → mastery (пусто — всё хорошо).</summary>
        public static List<string> Validate(Json r)
        {
            var c = new DataCheck();
            Json xp = r["xp"], variety = r["variety"], lv = r["levels"], p = r["perLevel"];
            foreach (var t in Targets) c.Need(DataCheck.Ge(xp[t], 0), $"mastery.xp.{t} ≥ 0");
            c.Need(!Js.Truthy(xp) || DataCheck.Is(xp["air"], 0), "mastery.xp.air должен быть 0: удары по воздуху не учат (vision §21)");
            c.Need(Js.ToNumber(xp["enemy"]) > Js.ToNumber(xp["dummy"]), "mastery.xp: враг должен давать больше опыта, чем манекен");
            c.Need(DataCheck.Ge(variety["window"], 1) && DataCheck.Gt(variety["repeatMul"], 0) && DataCheck.Le(variety["repeatMul"], 1)
                && DataCheck.Ge(variety["floor"], 0) && DataCheck.Le(variety["floor"], 1), "mastery.variety: window ≥ 1, repeatMul и floor от 0 до 1");
            bool rising = lv.Count > 0;
            for (int i = 0; i < lv.Count; i++) if (!DataCheck.Gt(lv[i], i > 0 ? DataCheck.OrZero(lv[i - 1]) : 0)) rising = false;
            c.Need(rising, "mastery.levels: по возрастанию, больше 0");
            // На последнем уровне экономия не должна съесть всё.
            bool Share(Json v) => DataCheck.Ge(v, 0) && Js.ToNumber(v) * lv.Count < 1;
            c.Need(DataCheck.Ge(p["damage"], 0) && Share(p["stamina"]) && Share(p["time"]),
                "mastery.perLevel: damage ≥ 0; stamina и time ≥ 0 и на последнем уровне меньше 1");
            return c.Problems;
        }

        /// <summary>Проверить и собрать; raw — weapons.json → mastery.</summary>
        public static ArmsMasteryRules Create(Json raw)
        {
            var problems = Validate(raw);
            if (problems.Count > 0) throw new MagicDataException("data/weapons.json → mastery", problems);
            return new ArmsMasteryRules
            {
                Xp = DataCheck.NumberMap(raw["xp"]).ToDictionary(kv => kv.Key, kv => kv.Value),
                Window = raw["variety"]["window"].AsNumber,
                RepeatMul = raw["variety"]["repeatMul"].AsNumber,
                Floor = raw["variety"]["floor"].AsNumber,
                Levels = DataCheck.Numbers(raw["levels"]),
                DamagePerLevel = raw["perLevel"]["damage"].AsNumber,
                StaminaPerLevel = raw["perLevel"]["stamina"].AsNumber,
                TimePerLevel = raw["perLevel"]["time"].AsNumber,
            };
        }
    }

    /// <summary>Одно попадание: Target — enemy, dummy, object или air; What — какая цель; Move — каким приёмом.</summary>
    public struct HitRecord
    {
        public string Target, What, Move;
    }

    public sealed class ArmsMastery
    {
        private readonly Dictionary<string, double> _xp = new Dictionary<string, double>();
        private readonly Dictionary<string, List<string>> _recent = new Dictionary<string, List<string>>();

        public ArmsMasteryRules Rules { get; }

        /// <param name="saved">Сохранение (ToJson) или null.</param>
        public ArmsMastery(ArmsMasteryRules rules, Json saved = null)
        {
            Rules = rules;
            if (saved == null) return;
            foreach (var kv in DataCheck.NumberMap(saved["xp"])) _xp[kv.Key] = kv.Value;
            foreach (var kv in saved["recent"].Entries) _recent[kv.Key] = DataCheck.Strings(kv.Value);
        }

        public double Xp(string kind) => _xp.TryGetValue(kind, out var v) ? v : 0;
        public int Level(string kind) => Rules.Levels.Count(x => Xp(kind) >= x);

        /// <summary>Сколько опыта до следующего уровня (null — последний).</summary>
        public double? Next(string kind)
        {
            int level = Level(kind);
            return level < Rules.Levels.Count ? Math.Max(0, Rules.Levels[level] - Xp(kind)) : (double?)null;
        }

        /// <summary>Бонусы уровня: урон ×, выносливость ×, время удара ×.</summary>
        public ArmsBonus Bonus(string kind)
        {
            int l = Level(kind);
            return new ArmsBonus { Damage = 1 + Rules.DamagePerLevel * l, Stamina = 1 - Rules.StaminaPerLevel * l, Time = 1 - Rules.TimePerLevel * l };
        }

        /// <summary>Удар видом kind: попадания hits (пусто — по воздуху); boost — талант и стиль.</summary>
        public XpGain Record(string kind, IReadOnlyList<HitRecord> hits, Boost boost = null)
        {
            int before = Level(kind);
            if (!_recent.TryGetValue(kind, out var list)) _recent[kind] = list = new List<string>();
            double gained = 0;
            bool repeats = false;
            foreach (var h in hits)
            {
                var key = $"{h.Target}:{h.What}:{h.Move}";
                int seen = list.Count(x => x == key);
                if (seen > 0) repeats = true;
                gained += Rules.Xp[h.Target] * Math.Max(Rules.Floor, Math.Pow(Rules.RepeatMul, seen));
                list.Add(key);
            }
            while (list.Count > Rules.Window) list.RemoveAt(0);
            if (boost != null) gained *= boost.Mul;
            gained = R2(gained);
            _xp[kind] = Xp(kind) + gained;
            int level = Level(kind);
            string why = "";
            if (hits.Count == 0) why = "удар по воздуху не учит";
            else if (hits.All(h => h.Target == "dummy" || h.Target == "object")) why = "полигон учит меньше, чем бой";
            else if (repeats) why = "одно и то же учит меньше — меняйте цели и приёмы";
            return new XpGain { Gained = gained, Level = level, LevelUp = level > before, Why = why };
        }

        /// <summary>Для сохранения — тот же вид, что у веб-песочницы.</summary>
        public Json ToJson()
        {
            var xp = Json.NewObject();
            foreach (var kv in _xp) xp.Set(kv.Key, kv.Value);
            var recent = Json.NewObject();
            foreach (var kv in _recent) recent.Set(kv.Key, Json.Array(kv.Value.Select(Json.Str)));
            return Json.NewObject().Set("xp", xp).Set("recent", recent);
        }
    }
}
