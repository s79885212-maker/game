// Классы и рост (перенос src/spell/growth.ts, этапы К1–К2, vision §1, §17, §20): стиль из практики, тело, уровень героя.
//
// Классов нет. Действие, которое чему-то научило, даёт очки своему стилю, а старые очки понемногу забываются.
// В своём стиле учишься быстрее, а если стилей много сразу — всему медленнее. Талант ускоряет любую учёбу.
// Тело — опыт воина (оружие и защита): уровень даёт выносливость. Числа — data/growth.json.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public sealed class StyleDef
    {
        public string Id;
        public string Name;
        // Откуда очки: заклинания, удары видами оружия, защита.
        public bool FromSpell;
        public bool FromDefense;
        public List<string> FromKinds = new List<string>();
    }

    /// <summary>data/growth.json.</summary>
    public sealed class GrowthRules
    {
        public List<StyleDef> Styles = new List<StyleDef>();
        public double PointsSpell, PointsStrike, PointsDefense;
        public double Decay, MinPoints;
        public double OwnShare, OwnMul;
        public double SpreadShare, SpreadFree, SpreadMul;
        public double BodyShare;
        /// <summary>Исход защиты (dodged, blocked…) → опыт тела.</summary>
        public Dictionary<string, double> BodyDefense = new Dictionary<string, double>();
        public List<double> BodyLevelXp;
        public double StaminaPerLevel;
        public List<double> HeroLevelXp;
    }

    /// <summary>Что сохраняется: очки стилей и опыт тела.</summary>
    public sealed class GrowthState
    {
        public Dictionary<string, double> Styles = new Dictionary<string, double>();
        public double Body;

        public Json ToJson()
        {
            var styles = Json.NewObject();
            foreach (var kv in Styles) styles.Set(kv.Key, kv.Value);
            return Json.NewObject().Set("styles", styles).Set("body", Body);
        }

        public static GrowthState FromJson(Json j) => new GrowthState
        {
            Styles = DataCheck.NumberMap(j["styles"]).ToDictionary(kv => kv.Key, kv => kv.Value),
            Body = DataCheck.OrZero(j["body"]),
        };
    }

    /// <summary>Действие, которое учит: заклинание, защита или удар видом оружия.</summary>
    public sealed class StyleAction
    {
        public static readonly StyleAction Spell = new StyleAction();
        public static readonly StyleAction Defense = new StyleAction();
        public static StyleAction Strike(string kind) => new StyleAction { Kind = kind };

        /// <summary>Вид оружия; null — не удар.</summary>
        public string Kind { get; private set; }
    }

    public sealed class StyleShare
    {
        public string Id;
        public string Name;
        public double Share;
        /// <summary>Свой стиль: учёба в нём быстрее.</summary>
        public bool Own;
    }

    public sealed class StyleProfile
    {
        /// <summary>Стиль сложился (очков достаточно).</summary>
        public bool Ready;
        /// <summary>Доли стилей по убыванию.</summary>
        public List<StyleShare> List;
        public string Title;
    }

    /// <summary>Уровень тела или героя. Stamina — только у тела.</summary>
    public sealed class LevelStats
    {
        public int Level;
        public double Xp;
        /// <summary>Порог следующего уровня; null — последний.</summary>
        public double? Next;
        public double Stamina;
    }

    /// <summary>Прибавка опыта: сколько и вырос ли уровень.</summary>
    public sealed class XpGain
    {
        public double Gained;
        public int Level;
        public bool LevelUp;
        /// <summary>Почему опыта мало или нет (мастерство оружия); иначе пусто.</summary>
        public string Why = "";
    }

    public static class Growth
    {
        /// <summary>Проверить growth.json; kinds — id видов оружия: каждый входит ровно в один стиль.</summary>
        public static GrowthRules CreateRules(Json raw, IEnumerable<string> kinds)
        {
            var c = new DataCheck();
            var s = raw["styles"];
            var list = s["list"].Items;
            c.Need(list.Count > 0, "styles.list: нет стилей");
            var ids = new HashSet<string>();
            foreach (var st in list)
            {
                var id = Js.Str(st["id"]);
                c.Need(ids.Add(id), $"стиль {id}: повтор id");
                c.Need(st["name"].IsString && st["name"].Count > 0, $"стиль {id}: нет name");
            }
            void Once(string what, int count) => c.Need(count == 1, $"{what}: должен входить ровно в один стиль (сейчас {count})");
            Once("заклинания (from.spell)", list.Count(x => Js.Truthy(x["from"]["spell"])));
            Once("защита (from.defense)", list.Count(x => Js.Truthy(x["from"]["defense"])));
            var known = kinds.Distinct().ToList();
            foreach (var k in known) Once($"вид оружия {k}", list.Count(x => x["from"]["kinds"].Items.Any(y => DataCheck.Is(y, k))));
            foreach (var st in list)
                foreach (var k in st["from"]["kinds"].Items)
                    c.Need(known.Contains(Js.Str(k)), $"стиль {Js.Str(st["id"])}: вида оружия «{Js.Str(k)}» нет в weapons.json → kinds");
            foreach (var k in new[] { "spell", "strike", "defense" }) c.Need(DataCheck.Gt(s["points"][k], 0), $"styles.points.{k} > 0");
            c.Need(DataCheck.Gt(s["decay"], 0) && DataCheck.Le(s["decay"], 1), "styles.decay: от 0 до 1 (1 — ничего не забывается)");
            c.Need(DataCheck.Ge(s["minPoints"], 0), "styles.minPoints ≥ 0");
            Json own = s["own"], spread = s["spread"];
            c.Need(DataCheck.Gt(own["share"], 0) && DataCheck.Le(own["share"], 1) && DataCheck.Ge(own["mul"], 1), "styles.own: share от 0 до 1, mul ≥ 1 (в своём стиле быстрее)");
            c.Need(DataCheck.Gt(spread["share"], 0) && DataCheck.Le(spread["share"], 1) && spread["free"].IsInteger && spread["free"].AsNumber >= 1 && DataCheck.Gt(spread["mul"], 0) && DataCheck.Le(spread["mul"], 1),
                "styles.spread: share от 0 до 1, free — целое ≥ 1, mul от 0 до 1 (всему сразу медленнее)");
            var b = raw["body"];
            c.Need(DataCheck.Ge(b["share"], 0), "body.share ≥ 0");
            foreach (var kv in b["defense"].Entries) c.Need(DataCheck.Ge(kv.Value, 0), $"body.defense.{kv.Key} ≥ 0");
            c.Need(DataCheck.Rising(b["levelXp"]), "body.levelXp: возрастающие числа, первое 0");
            c.Need(DataCheck.Ge(b["stamina"]["perLevel"], 0), "body.stamina.perLevel ≥ 0");
            c.Need(DataCheck.Rising(raw["hero"]["levelXp"]), "hero.levelXp: возрастающие числа, первое 0");
            c.ThrowIfAny("data/growth.json");

            return new GrowthRules
            {
                Styles = list.Select(st => new StyleDef
                {
                    Id = st["id"].AsString,
                    Name = st["name"].AsString,
                    FromSpell = Js.Truthy(st["from"]["spell"]),
                    FromDefense = Js.Truthy(st["from"]["defense"]),
                    FromKinds = DataCheck.Strings(st["from"]["kinds"]),
                }).ToList(),
                PointsSpell = s["points"]["spell"].AsNumber,
                PointsStrike = s["points"]["strike"].AsNumber,
                PointsDefense = s["points"]["defense"].AsNumber,
                Decay = s["decay"].AsNumber,
                MinPoints = s["minPoints"].AsNumber,
                OwnShare = own["share"].AsNumber,
                OwnMul = own["mul"].AsNumber,
                SpreadShare = spread["share"].AsNumber,
                SpreadFree = spread["free"].AsNumber,
                SpreadMul = spread["mul"].AsNumber,
                BodyShare = b["share"].AsNumber,
                BodyDefense = DataCheck.NumberMap(b["defense"]).ToDictionary(kv => kv.Key, kv => kv.Value),
                BodyLevelXp = DataCheck.Numbers(b["levelXp"]),
                StaminaPerLevel = b["stamina"]["perLevel"].AsNumber,
                HeroLevelXp = DataCheck.Numbers(raw["hero"]["levelXp"]),
            };
        }

        /// <summary>Чей это стиль: заклинание — мага, удар — по виду оружия, защита — стиля с from.defense; null — ничей.</summary>
        public static StyleDef StyleFor(GrowthRules rules, StyleAction action) =>
            rules.Styles.Find(st => action == StyleAction.Spell ? st.FromSpell : action == StyleAction.Defense ? st.FromDefense : st.FromKinds.Contains(action.Kind));

        private static double PointsOf(GrowthState state, string style) => state.Styles.TryGetValue(style, out var v) ? v : 0;

        /// <summary>Доли стилей по убыванию и как называется стиль героя.</summary>
        public static StyleProfile Profile(GrowthState state, GrowthRules rules)
        {
            double sum = state.Styles.Values.Sum();
            bool ready = sum >= rules.MinPoints && sum > 0;
            var list = rules.Styles.Select(st =>
            {
                double share = sum > 0 ? PointsOf(state, st.Id) / sum : 0;
                return new StyleShare { Id = st.Id, Name = st.Name, Share = R2(share), Own = ready && share >= rules.OwnShare };
            }).OrderByDescending(x => x.Share).ToList();
            var own = list.Where(x => x.Own).Select(x => x.Name).ToList();
            return new StyleProfile { Ready = ready, List = list, Title = !ready ? "стиль не сложился" : own.Count > 0 ? string.Join(" · ", own) : "всего понемногу" };
        }

        /// <summary>
        /// Множитель учёбы в стиле style: свой стиль — быстрее; заметных стилей больше SpreadFree — медленнее за каждый
        /// лишний; talent — талант (для заклинаний не передавать: Mastery.Practice учитывает его сам).
        /// </summary>
        public static Boost LearnBoost(GrowthState state, GrowthRules rules, string style, double talent = 1)
        {
            var parts = new List<string>();
            double mul = 1;
            double sum = state.Styles.Values.Sum();
            if (sum >= rules.MinPoints && sum > 0)
            {
                double share = !string.IsNullOrEmpty(style) ? PointsOf(state, style) / sum : 0;
                if (share >= rules.OwnShare)
                {
                    mul *= rules.OwnMul;
                    parts.Add($"свой стиль «{rules.Styles.Find(x => x.Id == style)?.Name ?? style}» ×{Comma(R2(rules.OwnMul))}");
                }
                int active = rules.Styles.Count(st => PointsOf(state, st.Id) / sum >= rules.SpreadShare);
                double extra = Math.Max(0, active - rules.SpreadFree);
                if (extra > 0)
                {
                    double m = Math.Pow(rules.SpreadMul, extra);
                    mul *= m;
                    parts.Add($"много стилей сразу ({active}) ×{Comma(R2(m))}");
                }
            }
            if (talent != 1)
            {
                mul *= talent;
                parts.Add($"талант ×{Comma(R2(talent))}");
            }
            return new Boost { Mul = mul, Text = string.Join(" · ", parts) };
        }

        /// <summary>Записать действие, которое научило: все очки × Decay, стилю — points. Звать, только если опыт был.</summary>
        public static void RecordStyle(GrowthState state, GrowthRules rules, string style, double points)
        {
            foreach (var k in state.Styles.Keys.ToList()) state.Styles[k] *= rules.Decay;
            state.Styles[style] = PointsOf(state, style) + points;
        }

        /// <summary>Тело: уровень, опыт и запас выносливости (baseStamina — warrior.json → stamina.max).</summary>
        public static LevelStats Body(GrowthState state, GrowthRules rules, double baseStamina)
        {
            int level = Calc.Level(state.Body, rules.BodyLevelXp);
            return new LevelStats { Level = level, Xp = state.Body, Next = Next(level, rules.BodyLevelXp), Stamina = baseStamina + rules.StaminaPerLevel * level };
        }

        /// <summary>Опыт телу (уже с талантом и стилем).</summary>
        public static XpGain AddBodyXp(GrowthState state, GrowthRules rules, double xp)
        {
            int before = Calc.Level(state.Body, rules.BodyLevelXp);
            double gained = Math.Max(0, R2(xp));
            state.Body += gained;
            int level = Calc.Level(state.Body, rules.BodyLevelXp);
            return new XpGain { Gained = gained, Level = level, LevelUp = level > before };
        }

        /// <summary>Опыт тела за удар врага, который встретила защита (dodged, blocked, parried, broken), до таланта и стиля.</summary>
        public static double DefenseXp(GrowthRules rules, string outcome) => rules.BodyDefense.TryGetValue(outcome, out var v) ? v : 0;

        /// <summary>Общий уровень героя: опыт мага (MageState.Xp) и тела вместе.</summary>
        public static LevelStats Hero(double mageXp, GrowthState state, GrowthRules rules)
        {
            double xp = mageXp + state.Body;
            int level = Calc.Level(xp, rules.HeroLevelXp);
            return new LevelStats { Level = level, Xp = xp, Next = Next(level, rules.HeroLevelXp) };
        }
    }
}
