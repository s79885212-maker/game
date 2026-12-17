// Мастерство заклинаний, ржавчина и уровень мага (перенос src/spell/mastery.ts, vision §1, §11, §12).
//
// Заклинание узнаётся по отпечатку — блоки по порядку с уровнями усилителей, но без маны. Опыт растёт от
// «правильной тренировки» (новые места и цели, задача сложнее уровня, учитель), повтор даёт всё меньше,
// спам — ржавчину: опыт падает, но не ниже порога от лучшего, и возвращается быстрее, чем рос впервые.
// Пауза ничего не снижает: времени здесь нет, только применения. Числа — data/magic/mastery.json.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public static class Mastery
    {
        /// <summary>Проверить mastery.json и собрать правила; ошибки — списком в одном исключении.</summary>
        public static MasteryRules CreateRules(Json raw)
        {
            var c = new DataCheck();
            void Num(string path, Func<double, bool> ok, string what)
            {
                var v = path.Split('.').Aggregate(raw, (o, k) => o[k]);
                c.Need(v.IsNumber && ok(v.AsNumber), $"mastery.json → {path}: {what}");
            }
            void Rising(string path, Json xs) => c.Need(DataCheck.Rising(xs), $"mastery.json → {path}: возрастающие числа, первое 0, не меньше двух");
            bool Whole(double v) => Math.Floor(v) == v;

            var levels = raw["levels"];
            Rising("levels.xp", levels["xp"]);
            foreach (var k in new[] { "name", "look" })
                c.Need(levels[k].IsArray && levels["xp"].IsArray && levels[k].Count == levels["xp"].Count, $"mastery.json → levels.{k}: по строке на каждый уровень");
            Num("gain.base", v => v > 0, "> 0");
            Num("gain.window", v => Whole(v) && v >= 1, "целое ≥ 1");
            Num("gain.repeatMul", v => v >= 0 && v < 1, "от 0 до 1 (повтор учит меньше)");
            Num("gain.emptyMul", v => v >= 0 && v < 1, "от 0 до 1");
            Num("gain.harderMul", v => v >= 1, "≥ 1");
            Num("gain.easierMul", v => v > 0 && v <= 1, "от 0 до 1");
            Num("gain.comboNeeds", v => Whole(v) && v >= 1 && v <= 4, "целое 1…4");
            Num("gain.comboMul", v => v >= 1, "≥ 1");
            foreach (var kv in raw["gain"]["teacher"].Entries)
                c.Need(kv.Value.IsNumber && kv.Value.AsNumber >= 1, $"mastery.json → gain.teacher.{kv.Key}: ≥ 1");
            Num("rust.spamAfter", v => Whole(v) && v >= 1, "целое ≥ 1");
            Num("rust.perCast", v => v >= 0, "≥ 0");
            Num("rust.floor", v => v > 0 && v <= 1, "от 0 до 1 (не до нуля)");
            Num("rust.recoverMul", v => v > 1, "> 1 (восстанавливается быстрее, чем рос)");
            if (DataCheck.OrZero(raw["rust"]["spamAfter"]) > DataCheck.OrZero(raw["gain"]["window"]))
                c.Add("mastery.json → rust.spamAfter: не больше gain.window, иначе спам не заметить");
            Num("mage.share", v => v >= 0, "≥ 0");
            Rising("mage.levelXp", raw["mage"]["levelXp"]);
            Num("mage.pool.base", v => v > 0, "> 0");
            Num("mage.pool.perLevel", v => v >= 0, "≥ 0");
            Num("mage.pool.regen", v => v > 0, "> 0");
            Num("mage.pool.regenDelay", v => v >= 0, "≥ 0");
            Num("mage.control.base", v => v >= 0 && v <= 1, "от 0 до 1");
            Num("mage.control.perLevel", v => v >= 0, "≥ 0");
            Num("mage.control.max", v => v > 0 && v <= 1, "от 0 до 1");
            double min = DataCheck.OrZero(raw["talent"]["min"]), max = DataCheck.OrZero(raw["talent"]["max"]);
            Num("talent.min", v => v > 0, "> 0");
            Num("talent.max", v => v >= min, "≥ min");
            Num("talent.default", v => v >= min && v <= max, "между min и max");
            c.ThrowIfAny("data/magic/mastery.json");
            return Build(raw);
        }

        private static MasteryRules Build(Json raw)
        {
            Json gain = raw["gain"], rust = raw["rust"], mage = raw["mage"];
            return new MasteryRules
            {
                LevelXp = DataCheck.Numbers(raw["levels"]["xp"]),
                LevelNames = DataCheck.Strings(raw["levels"]["name"]),
                LevelLooks = DataCheck.Strings(raw["levels"]["look"]),
                Base = gain["base"].AsNumber,
                Window = (int)gain["window"].AsNumber,
                RepeatMul = gain["repeatMul"].AsNumber,
                EmptyMul = gain["emptyMul"].AsNumber,
                HarderMul = gain["harderMul"].AsNumber,
                EasierMul = gain["easierMul"].AsNumber,
                Teacher = DataCheck.NumberMap(gain["teacher"]).ToDictionary(kv => kv.Key, kv => kv.Value),
                ComboNeeds = gain["comboNeeds"].AsNumber,
                ComboMul = gain["comboMul"].AsNumber,
                SpamAfter = (int)rust["spamAfter"].AsNumber,
                RustPerCast = rust["perCast"].AsNumber,
                RustFloor = rust["floor"].AsNumber,
                RecoverMul = rust["recoverMul"].AsNumber,
                MageShare = mage["share"].AsNumber,
                MageLevelXp = DataCheck.Numbers(mage["levelXp"]),
                PoolBase = mage["pool"]["base"].AsNumber,
                PoolPerLevel = mage["pool"]["perLevel"].AsNumber,
                PoolRegen = mage["pool"]["regen"].AsNumber,
                PoolRegenDelay = mage["pool"]["regenDelay"].AsNumber,
                ControlBase = mage["control"]["base"].AsNumber,
                ControlPerLevel = mage["control"]["perLevel"].AsNumber,
                ControlMax = mage["control"]["max"].AsNumber,
                TalentMin = raw["talent"]["min"].AsNumber,
                TalentMax = raw["talent"]["max"].AsNumber,
                TalentDefault = raw["talent"]["default"].AsNumber,
            };
        }

        /// <summary>Отпечаток: блоки по порядку, уровни усилителей, без маны. «POWER» и «POWER:1» — одно и то же.</summary>
        public static string Fingerprint(string chain, BlockBook book) =>
            string.Join("-", Parse.Tokenize(chain).Select(t =>
                book.Get(t.Id)?.Stage == Stages.Energy || t.Amount == null || t.Amount == 1 ? t.Id : $"{t.Id}:{N(t.Amount.Value)}"));

        public static MageState NewMage(MasteryRules rules, double? talent = null) => new MageState
        {
            Talent = Math.Min(rules.TalentMax, Math.Max(rules.TalentMin, talent ?? rules.TalentDefault)),
        };

        /// <summary>Мастерство 0…1, уровень, его название и вид.</summary>
        public static SpellMasteryInfo OfSpell(MageState state, string chain, BlockBook book, MasteryRules rules)
        {
            state.Spells.TryGetValue(Fingerprint(chain, book), out var sp);
            double xp = sp?.Xp ?? 0;
            int level = Calc.Level(xp, rules.LevelXp);
            int last = rules.LevelXp.Count - 1;
            // Доля пути до следующего уровня.
            double frac = level >= last ? 0 : (xp - rules.LevelXp[level]) / (rules.LevelXp[level + 1] - rules.LevelXp[level]);
            return new SpellMasteryInfo
            {
                Xp = xp,
                Peak = sp?.Peak ?? 0,
                Level = level,
                Mastery = Math.Min(1, (level + frac) / last),
                Name = rules.LevelNames[level],
                Look = rules.LevelLooks[level],
            };
        }

        public static MageStats Stats(MageState state, MasteryRules rules)
        {
            int level = Calc.Level(state.Xp, rules.MageLevelXp);
            return new MageStats
            {
                Level = level,
                Xp = state.Xp,
                Talent = state.Talent,
                Next = Next(level, rules.MageLevelXp),
                Pool = rules.PoolBase + rules.PoolPerLevel * level,
                Control = Math.Min(rules.ControlMax, rules.ControlBase + rules.ControlPerLevel * level),
            };
        }

        /// <summary>Одно применение заклинания: сколько опыта, не спам ли, вырос ли уровень. Меняет state.</summary>
        public static PracticeReport Practice(MageState state, string chain, PracticeCase c, BlockBook book, MasteryRules rules)
        {
            var fp = Fingerprint(chain, book);
            if (!state.Spells.TryGetValue(fp, out var sp)) state.Spells[fp] = sp = new SpellPractice();
            var key = c.Empty ? "пустота" : $"{c.Place}|{c.Target}";
            int mageBefore = Stats(state, rules).Level;
            int repeats = sp.Recent.Count(k => k == key);
            var report = new PracticeReport
            {
                Fingerprint = fp,
                LevelBefore = Calc.Level(sp.Xp, rules.LevelXp),
                MageLevelBefore = mageBefore,
                Spam = repeats >= rules.SpamAfter,
            };
            double gained = 0, lost = 0, mageGain = 0;
            if (report.Spam)
            {
                // Ржавчина: бессмысленный повтор. Падает, но не ниже порога от лучшего.
                lost = Math.Max(0, Math.Min(rules.RustPerCast, sp.Xp - rules.RustFloor * sp.Peak));
                sp.Xp -= lost;
                report.Why.Add($"спам: то же самое уже {repeats} из последних {sp.Recent.Count} — ржавеет (не ниже {N(Js.Round(rules.RustFloor * 100))}% лучшего)");
            }
            else
            {
                double raw = RawGain(state, sp, c, repeats, mageBefore, rules, report.Why);
                // Восстановление после ржавчины быстрее: до лучшего опыта — ×RecoverMul, дальше — как обычно.
                double gap = Math.Max(0, sp.Peak - sp.Xp);
                double fast = Math.Min(raw * rules.RecoverMul, gap);
                gained = fast + (raw - fast / rules.RecoverMul);
                if (fast != 0) report.Why.Add($"возвращает потерянное ×{N(rules.RecoverMul)}");
                sp.Xp += gained;
                mageGain = raw * rules.MageShare;
                state.Xp += mageGain;
            }

            sp.Peak = Math.Max(sp.Peak, sp.Xp);
            sp.Recent.Add(key);
            if (sp.Recent.Count > rules.Window) sp.Recent.RemoveAt(0);
            sp.Casts++;
            var after = OfSpell(state, chain, book, rules);
            report.Gained = R1(gained);
            report.Lost = R1(lost);
            report.Xp = R1(sp.Xp);
            report.Level = after.Level;
            report.Mastery = R2(after.Mastery);
            report.MageGained = R1(mageGain);
            report.MageLevel = Stats(state, rules).Level;
            return report;
        }

        /// <summary>Опыт за «правильную тренировку»: base × множители × талант, каждый множитель — строкой в why.</summary>
        private static double RawGain(MageState state, SpellPractice sp, PracticeCase c, int repeats, int level, MasteryRules g, List<string> why)
        {
            double raw = g.Base;
            if (c.Empty)
            {
                raw *= g.EmptyMul;
                why.Add($"пустота, а не настоящая ситуация ×{N(g.EmptyMul)}");
            }
            if (repeats > 0)
            {
                double mul = Math.Pow(g.RepeatMul, repeats);
                raw *= mul;
                why.Add($"такой же случай уже был {repeats} раз ×{N(R1(mul * 100) / 100)}");
            }
            int good = 0;
            if (!c.Empty && !sp.Recent.Any(k => k.Split('|')[0] == c.Place)) good++;
            if (!c.Empty && !sp.Recent.Any(k => k.Split('|').ElementAtOrDefault(1) == c.Target)) good++;
            if (c.Difficulty > level)
            {
                raw *= g.HarderMul;
                good++;
                why.Add($"задача сложнее уровня ×{N(g.HarderMul)}");
            }
            else if (c.Difficulty < level)
            {
                raw *= g.EasierMul;
                why.Add($"задача проще уровня ×{N(g.EasierMul)}");
            }
            if (!string.IsNullOrEmpty(c.Teacher) && g.Teacher.TryGetValue(c.Teacher, out var teacher))
            {
                raw *= teacher;
                good++;
                why.Add($"учитель ({c.Teacher}) ×{N(teacher)}");
            }
            if (!c.Empty && good >= g.ComboNeeds)
            {
                raw *= g.ComboMul;
                why.Add($"всё сразу: {good} хороших условия ×{N(g.ComboMul)}");
            }
            if (c.Boost != null && c.Boost.Mul != 1)
            {
                raw *= c.Boost.Mul;
                why.Add(!string.IsNullOrEmpty(c.Boost.Text) ? c.Boost.Text : $"стиль ×{N(R1(c.Boost.Mul * 100) / 100)}");
            }
            raw *= state.Talent;
            if (state.Talent != 1) why.Add($"талант ×{N(state.Talent)}");
            return raw;
        }

        /// <summary>Каст с мастерством этого заклинания, контролем и уровнем мага — то, чем пользуется игра.</summary>
        public static SpellCast CastAsMage(string chain, MageState state, BlockBook book, MasteryRules rules, CastOptions options = null)
        {
            var stats = Stats(state, rules);
            var o = options?.Clone() ?? new CastOptions();
            o.Mastery = OfSpell(state, chain, book, rules).Mastery;
            o.Control = stats.Control;
            o.Level = stats.Level;
            return Cast.Spell(chain, book, o);
        }
    }
}
