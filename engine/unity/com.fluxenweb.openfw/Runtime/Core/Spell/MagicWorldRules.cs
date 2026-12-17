// Как магия действует в мире: правила data/magic/world.json и их проверка
// (перенос MagicWorldRules и createMagicWorldRules из src/spell/world.ts, SummonRules — из summon.ts).

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>Порог свойства вещи; Prop = null — свойство не важно.</summary>
    public class PropRule
    {
        public string Prop;
        public double? Min, Max;

        public bool Fits(Props props) =>
            Prop == null || ((Min == null || props[Prop] >= Min.Value) && (Max == null || props[Prop] <= Max.Value));
    }

    /// <summary>Свойство на ступени → метка мира.</summary>
    public sealed class TagRule : PropRule
    {
        public string Tag;
    }

    /// <summary>Вещь → состояние цели (combat.json → states). Условия, которых нет (null), не проверяются.</summary>
    public sealed class ApplyRule : PropRule
    {
        public string Material, Motion, ThingState;
        public string State;
    }

    /// <summary>Что вещество само ставит на место попадания: реакция из reactions.json.</summary>
    public sealed class PlaceRule
    {
        public string Material, Shape, Reaction;
    }

    /// <summary>Призванное существо (world.json → summon).</summary>
    public sealed class SummonRules
    {
        public double HpPerPower, HpMinMul;
        public List<KeyValuePair<string, double>> HpPer;
        public double DamagePerPower;
        public double SpeedBase, SpeedPerWeight, SpeedMin, SpeedMax;
        public double Reach, Windup, Cooldown, Sight, Follow, Leash, Limit;
        public Dictionary<string, string> Names;
        /// <summary>Имя для вещества без своего имени: «Оживлённое: {material}».</summary>
        public string Unnamed;
    }

    public sealed class MagicWorldRules
    {
        // tags
        public List<TagRule> PropTags;
        public Dictionary<string, List<string>> StateTags, MotionTags, MaterialTags;
        public List<PlaceRule> Places;
        // geometry
        public Dictionary<string, string> Shapes;
        public string GeometrySelf, GeometryThrown, GeometryNone;
        // harm
        public List<string> HarmMotions;
        public List<KeyValuePair<string, double>> HarmPer;
        public Dictionary<string, double> HarmStates;
        public List<ApplyRule> Applies;
        // lifetime
        public double LifetimeBase, LifetimeManaExp;
        // charm: состояние и до какого здоровья цели
        public string CharmState;
        public double CharmHpPerPower;
        // timeStop
        public string TimeStopState;
        public double TimeStopSecondsPerPower, TimeStopMaxSeconds, TimeStopRadius;
        // illusion
        public string IllusionName;
        public double IllusionHp, IllusionSpeed, IllusionLifeMul;
        // dispel: какие состояния магические, защита на себя
        public List<string> DispelStates;
        public string DispelWard;
        public double DispelWardSeconds;
        // raise
        public double RaiseRadius, RaiseMemory, RaiseHpShare, RaiseTouchDamage, RaiseSecondsPerPower, RaiseMaxSeconds;
        // enchant
        public double EnchantDamagePerPower, EnchantDurationMul;
        public SummonRules Summon;

        /// <summary>Проверить world.json против книги блоков, известных меток, реакций и состояний боя и собрать правила.</summary>
        public static MagicWorldRules Create(Json raw, BlockBook book, IEnumerable<string> tags, IEnumerable<string> reactions, IEnumerable<string> combatStates)
        {
            var c = new DataCheck();
            var tagSet = new HashSet<string>(tags);
            var reactionSet = new HashSet<string>(reactions);
            var stateSet = new HashSet<string>(combatStates);
            void Tag(Json t, string where) => c.Need(tagSet.Contains(Js.Str(t)), $"{where}: метки «{Js.Str(t)}» нет в tags.json");
            void Prop(Json p, string where) => c.Need(p.IsUndefined || book.World.Props.ContainsKey(Js.Str(p)), $"{where}: нет свойства «{Js.Str(p)}»");
            void Mat(Json m, string where) => c.Need(m.IsUndefined || book.World.Materials.ContainsKey(Js.Str(m)), $"{where}: нет вещества «{Js.Str(m)}»");
            bool State(Json s) => stateSet.Contains(Js.Str(s));

            Json tg = raw["tags"];
            foreach (var r in tg["props"].Items)
            {
                Prop(r["prop"], "tags.props");
                Tag(r["tag"], "tags.props");
            }
            foreach (var kv in tg["states"].Entries)
            {
                c.Need(book.World.States.ContainsKey(kv.Key), $"tags.states: нет состояния вещи «{kv.Key}»");
                foreach (var t in kv.Value.Items) Tag(t, $"tags.states.{kv.Key}");
            }
            foreach (var kv in tg["motion"].Entries) foreach (var t in kv.Value.Items) Tag(t, $"tags.motion.{kv.Key}");
            foreach (var kv in tg["materials"].Entries)
            {
                Mat(kv.Key, "tags.materials");
                foreach (var t in kv.Value.Items) Tag(t, $"tags.materials.{kv.Key}");
            }
            foreach (var p in raw["places"]["list"].Items)
            {
                Mat(p["material"], "places");
                c.Need(reactionSet.Contains(Js.Str(p["reaction"])), $"places: реакции «{Js.Str(p["reaction"])}» нет в reactions.json");
            }
            foreach (var a in raw["applies"]["list"].Items)
            {
                Prop(a["prop"], "applies");
                Mat(a["material"], "applies");
                c.Need(State(a["state"]), $"applies: состояния «{Js.Str(a["state"])}» нет в combat.json → states");
            }
            c.Need(raw["harm"]["motions"].IsArray, "harm.motions: список движений, которые бьют");
            foreach (var k in new[] { "self", "thrown", "none" }) c.Need(raw["geometry"][k].IsString, $"geometry.{k}: нужна форма следа");
            Json life = raw["lifetime"];
            c.Need(DataCheck.Gt(life["base"], 0), "lifetime.base: > 0");
            c.Need(DataCheck.Gt(life["manaExp"], 0) && DataCheck.Le(life["manaExp"], 1), "lifetime.manaExp: от 0 до 1");
            CheckSummon(raw["summon"], book, c);
            c.Need(State(raw["charm"]["state"]), "charm.state: состояние из combat.json → states");
            c.Need(DataCheck.Gt(raw["charm"]["hpPerPower"], 0), "charm.hpPerPower: > 0");
            c.Need(State(raw["timeStop"]["state"]), "timeStop.state: состояние из combat.json → states");
            void Positive(string section, params string[] keys)
            {
                foreach (var k in keys) c.Need(DataCheck.Gt(raw[section][k], 0), $"{section}.{k}: > 0");
            }
            Positive("timeStop", "secondsPerPower", "maxSeconds", "radius");
            Positive("illusion", "hp", "speed", "lifeMul");
            Json dispel = raw["dispel"];
            foreach (var s in dispel["states"].Items.Append(dispel["ward"])) c.Need(State(s), $"dispel: состояния «{Js.Str(s)}» нет в combat.json → states");
            Positive("dispel", "wardSeconds");
            Positive("raise", "radius", "memory", "hpShare", "touchDamage", "secondsPerPower", "maxSeconds");
            Positive("enchant", "damagePerPower", "durationMul");
            c.ThrowIfAny("data/magic/world.json");
            return Build(raw);
        }

        private static void CheckSummon(Json s, BlockBook book, DataCheck c)
        {
            if (!Js.Truthy(s))
            {
                c.Add("summon: нужны правила призванного существа");
                return;
            }
            bool Pos(Json v) => v.IsNumber && v.AsNumber > 0;
            c.Need(Pos(s["hp"]["perPower"]), "summon.hp.perPower: > 0");
            c.Need(DataCheck.Gt(s["hp"]["minMul"], 0) && DataCheck.Le(s["hp"]["minMul"], 1), "summon.hp.minMul: от 0 до 1");
            foreach (var p in s["hp"]["per"].Keys) c.Need(book.World.Props.ContainsKey(p), $"summon.hp.per: нет свойства «{p}»");
            c.Need(Pos(s["damage"]["perPower"]), "summon.damage.perPower: > 0");
            Json sp = s["speed"];
            c.Need(Pos(sp["base"]) && Pos(sp["min"]) && Js.ToNumber(sp["max"]) >= Js.ToNumber(sp["min"]), "summon.speed: base, min > 0, max ≥ min");
            foreach (var k in new[] { "reach", "windup", "cooldown", "sight", "follow", "leash", "limit" }) c.Need(Pos(s[k]), $"summon.{k}: > 0");
            foreach (var m in s["names"].Keys) c.Need(book.World.Materials.ContainsKey(m), $"summon.names: нет вещества «{m}»");
            c.Need(s["unnamed"].IsString, "summon.unnamed: имя для вещества без своего имени");
        }

        private static MagicWorldRules Build(Json raw)
        {
            Json tags = raw["tags"], geo = raw["geometry"], harm = raw["harm"], stop = raw["timeStop"], il = raw["illusion"];
            Json dispel = raw["dispel"], raise = raw["raise"], s = raw["summon"];
            return new MagicWorldRules
            {
                PropTags = tags["props"].Items.Select(r => new TagRule { Prop = r["prop"].AsString, Min = DataCheck.OptNum(r["min"]), Max = DataCheck.OptNum(r["max"]), Tag = r["tag"].AsString }).ToList(),
                StateTags = DataCheck.ListMap(tags["states"]),
                MotionTags = DataCheck.ListMap(tags["motion"]),
                MaterialTags = DataCheck.ListMap(tags["materials"]),
                Places = raw["places"]["list"].Items.Select(p => new PlaceRule { Material = p["material"].AsString, Shape = p["shape"].AsString, Reaction = p["reaction"].AsString }).ToList(),
                Shapes = DataCheck.StringMap(geo["shapes"]),
                GeometrySelf = geo["self"].AsString,
                GeometryThrown = geo["thrown"].AsString,
                GeometryNone = geo["none"].AsString,
                HarmMotions = DataCheck.Strings(harm["motions"]),
                HarmPer = DataCheck.NumberMap(harm["per"]),
                HarmStates = DataCheck.NumberMap(harm["states"]).ToDictionary(kv => kv.Key, kv => kv.Value),
                Applies = raw["applies"]["list"].Items.Select(a => new ApplyRule
                {
                    Prop = a["prop"].AsString,
                    Min = DataCheck.OptNum(a["min"]),
                    Max = DataCheck.OptNum(a["max"]),
                    Material = a["material"].AsString,
                    Motion = a["motion"].AsString,
                    ThingState = a["thingState"].AsString,
                    State = a["state"].AsString,
                }).ToList(),
                LifetimeBase = raw["lifetime"]["base"].AsNumber,
                LifetimeManaExp = raw["lifetime"]["manaExp"].AsNumber,
                CharmState = raw["charm"]["state"].AsString,
                CharmHpPerPower = raw["charm"]["hpPerPower"].AsNumber,
                TimeStopState = stop["state"].AsString,
                TimeStopSecondsPerPower = stop["secondsPerPower"].AsNumber,
                TimeStopMaxSeconds = stop["maxSeconds"].AsNumber,
                TimeStopRadius = stop["radius"].AsNumber,
                IllusionName = il["name"].AsString,
                IllusionHp = il["hp"].AsNumber,
                IllusionSpeed = il["speed"].AsNumber,
                IllusionLifeMul = il["lifeMul"].AsNumber,
                DispelStates = DataCheck.Strings(dispel["states"]),
                DispelWard = dispel["ward"].AsString,
                DispelWardSeconds = dispel["wardSeconds"].AsNumber,
                RaiseRadius = raise["radius"].AsNumber,
                RaiseMemory = raise["memory"].AsNumber,
                RaiseHpShare = raise["hpShare"].AsNumber,
                RaiseTouchDamage = raise["touchDamage"].AsNumber,
                RaiseSecondsPerPower = raise["secondsPerPower"].AsNumber,
                RaiseMaxSeconds = raise["maxSeconds"].AsNumber,
                EnchantDamagePerPower = raw["enchant"]["damagePerPower"].AsNumber,
                EnchantDurationMul = raw["enchant"]["durationMul"].AsNumber,
                Summon = new SummonRules
                {
                    HpPerPower = s["hp"]["perPower"].AsNumber,
                    HpMinMul = s["hp"]["minMul"].AsNumber,
                    HpPer = DataCheck.NumberMap(s["hp"]["per"]),
                    DamagePerPower = s["damage"]["perPower"].AsNumber,
                    SpeedBase = s["speed"]["base"].AsNumber,
                    SpeedPerWeight = DataCheck.OrZero(s["speed"]["perWeight"]),
                    SpeedMin = s["speed"]["min"].AsNumber,
                    SpeedMax = s["speed"]["max"].AsNumber,
                    Reach = s["reach"].AsNumber,
                    Windup = s["windup"].AsNumber,
                    Cooldown = s["cooldown"].AsNumber,
                    Sight = s["sight"].AsNumber,
                    Follow = s["follow"].AsNumber,
                    Leash = s["leash"].AsNumber,
                    Limit = s["limit"].AsNumber,
                    Names = DataCheck.StringMap(s["names"]),
                    Unnamed = s["unnamed"].AsString,
                },
            };
        }
    }
}
