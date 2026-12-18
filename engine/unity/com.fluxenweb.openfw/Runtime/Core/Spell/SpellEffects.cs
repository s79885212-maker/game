// Магия в мире (перенос src/spell/world.ts, vision §4, §10): заклинание после выполнения — вещи со свойствами;
// здесь они становятся тем, что понимает мир:
//   • метки вещи (горячее, мокрое…) — реагируют с метками места по data/reactions.json;
//   • что вещество само ставит на место (лёд, груда камней), форма следа, сколько живёт созданное;
//   • урон цели от свойств вещества и состояния цели (ожог, путы), подчинение, остановка времени, антимагия, воскрешение.
// Все числа — data/magic/world.json (MagicWorldRules).

using System;
using System.Collections.Generic;
using System.Linq;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    /// <summary>След заклинания в мире.</summary>
    public sealed class WorldImpact
    {
        public List<string> Tags = new List<string>();
        public List<TagReaction> Reactions = new List<TagReaction>();
        public string Geometry;
        /// <summary>Урон объектам с прочностью; 0 — ничего не бьёт.</summary>
        public double Power;
        /// <summary>Сколько секунд живёт то, что вещество само поставило на место.</summary>
        public double Lasts;
    }

    /// <summary>Что заклинание делает с целью, в которую попало.</summary>
    public sealed class TargetHit
    {
        public double Damage;
        /// <summary>Состояния из combat.json → states.</summary>
        public List<string> Applies = new List<string>();
        /// <summary>Почему столько урона — для журнала.</summary>
        public List<string> Why = new List<string>();
    }

    /// <summary>Подчинение: состояние ставится, только если здоровье цели ≤ MaxHp.</summary>
    public sealed class CharmEffect
    {
        public string State;
        public double MaxHp;
    }

    /// <summary>Остановка времени; Radius &gt; 0 — замирают все вокруг мага, 0 — только цель.</summary>
    public sealed class TimeStopEffect
    {
        public string State;
        public double Seconds, Radius;
    }

    /// <summary>Антимагия: какие состояния снять; Self — с мага, и поставить Ward.</summary>
    public sealed class DispelEffect
    {
        public List<string> States;
        public bool Self;
        public string Ward;
        public double WardSeconds;
    }

    /// <summary>Временное воскрешение: на сколько секунд, как далеко искать павшего и как давно он мог пасть.</summary>
    public sealed class RaiseEffect
    {
        public double Seconds, Radius, Memory, HpShare, TouchDamage;
    }

    public static class SpellEffects
    {
        private const string Nothing = "nothing";

        /// <summary>Сила явления id (самое сильное из таких) или сила всего заклинания.</summary>
        internal static double PowerOf(SpellCast c, string id)
        {
            var ps = c.Phenomena.Where(p => p.Id == id).ToList();
            return ps.Count > 0 ? ps.Max(p => p.Power) : c.Power;
        }

        /// <summary>Свойства, которыми вещь действует: у взятой из мира — только сдвиги.</summary>
        internal static Props Acting(Thing t) => t.Origin == "world" ? t.Pending : t.Props;

        public static CharmEffect Charm(SpellCast c, MagicWorldRules w)
        {
            if (c.Fizzled || !c.Run.Things.Any(t => t.States.Contains("charming"))) return null;
            return new CharmEffect { State = w.CharmState, MaxHp = Core.Js.Round(PowerOf(c, "CHARM") * w.CharmHpPerPower) };
        }

        public static TimeStopEffect TimeStop(SpellCast c, MagicWorldRules w)
        {
            var things = c.Run.Things.Where(t => t.States.Contains("stopping")).ToList();
            if (c.Fizzled || things.Count == 0) return null;
            return new TimeStopEffect
            {
                State = w.TimeStopState,
                Seconds = R1(Math.Min(w.TimeStopMaxSeconds, PowerOf(c, "STOP") * w.TimeStopSecondsPerPower)),
                Radius = things.Any(t => t.Aim == "self") ? w.TimeStopRadius : 0,
            };
        }

        public static DispelEffect Dispel(SpellCast c, MagicWorldRules w)
        {
            var things = c.Run.Things.Where(t => t.States.Contains("dispelling")).ToList();
            if (c.Fizzled || things.Count == 0) return null;
            return new DispelEffect { States = w.DispelStates, Self = things.Any(t => t.Aim == "self"), Ward = w.DispelWard, WardSeconds = w.DispelWardSeconds };
        }

        public static RaiseEffect Raise(SpellCast c, MagicWorldRules w)
        {
            if (c.Fizzled || !c.Run.Things.Any(t => t.States.Contains("raising"))) return null;
            return new RaiseEffect
            {
                Seconds = R1(Math.Min(w.RaiseMaxSeconds, PowerOf(c, "RAISE") * w.RaiseSecondsPerPower)),
                Radius = w.RaiseRadius,
                Memory = w.RaiseMemory,
                HpShare = w.RaiseHpShare,
                TouchDamage = w.RaiseTouchDamage,
            };
        }

        /// <summary>Метки по одним свойствам — для того, что не создано магией (броня: металл проводит ток и греется).</summary>
        public static List<string> PropTags(Props props, MagicWorldRules w) => w.PropTags.Where(r => r.Fits(props)).Select(r => r.Tag).ToList();

        /// <summary>Метки одной вещи: свойства, состояния, движение, вещество.</summary>
        public static List<string> ThingTags(Thing t, MagicWorldRules w)
        {
            var out_ = Union(PropTags(Acting(t), w));
            void From(Dictionary<string, List<string>> map, string key)
            {
                if (!string.IsNullOrEmpty(key) && map.TryGetValue(key, out var tags)) AddUnique(out_, tags);
            }
            foreach (var s in t.States) From(w.StateTags, s);
            From(w.MotionTags, t.Motion);
            From(w.MaterialTags, t.Material);
            return out_;
        }

        /// <summary>Вещи, которые дошли до места: созданное (кроме «ничего») и то, что взято из мира.</summary>
        internal static List<Thing> Landed(SpellCast c) => c.Run.Things.Where(t => t.Material != Nothing).ToList();

        /// <summary>Сила явления движения (бросить, притянуть) — ею бьёт вещь; нет движения — 0.</summary>
        private static double MotionPower(SpellCast c, BlockBook book, MagicWorldRules w)
        {
            var ps = c.Phenomena.Where(p =>
            {
                var b = book.Get(p.Id);
                return b?.Stage == Stages.Phenomenon && !string.IsNullOrEmpty(b.Effect.Motion) && w.HarmMotions.Contains(b.Effect.Motion);
            }).ToList();
            return ps.Count > 0 ? ps.Max(p => p.Power) : 0;
        }

        /// <summary>Сколько секунд живёт созданное: от маны и самого длинного из явлений (усилитель «Долго»).</summary>
        public static double Lifetime(SpellCast c, BlockBook book, MagicWorldRules w)
        {
            double normal = book.Rules.Mana.Default;
            double mana = c.Run.Spell.Mana != 0 ? c.Run.Spell.Mana : normal;
            double duration = c.Phenomena.Count > 0 ? c.Phenomena.Max(p => p.Duration) : 1;
            return R1(w.LifetimeBase * Math.Pow(mana / normal, w.LifetimeManaExp) * duration);
        }

        /// <summary>Урон и состояния цели от вещи, которая в неё попала.</summary>
        public static TargetHit HitTarget(SpellCast c, BlockBook book, MagicWorldRules w)
        {
            var hit = new TargetHit();
            var things = Landed(c);
            double power = MotionPower(c, book, w);
            if (power > 0)
            {
                // Бьёт самая тяжёлая из летящих вещей.
                double best = 0;
                foreach (var t in things.Where(x => !string.IsNullOrEmpty(x.Motion) && w.HarmMotions.Contains(x.Motion)))
                {
                    double mul = 1;
                    foreach (var kv in w.HarmPer) mul += Math.Max(0, t.Props[kv.Key]) * kv.Value;
                    double bonus = 0;
                    foreach (var s in t.States) bonus += w.HarmStates.TryGetValue(s, out var b) ? b : 0;
                    double d = power * mul * (1 + bonus);
                    if (d <= best) continue;
                    best = d;
                    hit.Why = new List<string> { $"сила броска {N(power)}", $"свойства ×{N(R2(mul))}" };
                    if (bonus != 0) hit.Why.Add($"{string.Join(", ", t.States)} ×{N(1 + bonus)}");
                }
                hit.Damage = R1(best);
            }
            foreach (var t in things)
            {
                foreach (var a in w.Applies)
                {
                    if (!a.Fits(Acting(t))) continue;
                    if (a.Material != null && a.Material != t.Material) continue;
                    if (a.Motion != null && a.Motion != t.Motion) continue;
                    if (a.ThingState != null && !t.States.Contains(a.ThingState)) continue;
                    if (!hit.Applies.Contains(a.State)) hit.Applies.Add(a.State);
                }
            }
            return hit;
        }

        /// <summary>
        /// След заклинания в мире; null — заклинание ничего не принесло (не хватило маны, пусто).
        /// reactionById — реакции мира по id (data/reactions.json): их даёт вызывающий.
        /// </summary>
        public static WorldImpact Impact(SpellCast c, BlockBook book, MagicWorldRules w, Func<string, TagReaction> reactionById)
        {
            var things = Landed(c);
            if (c.Fizzled || things.Count == 0 || c.Power <= 0) return null;
            var impact = new WorldImpact { Power = HitTarget(c, book, w).Damage, Lasts = Lifetime(c, book, w) };
            foreach (var t in things) AddUnique(impact.Tags, ThingTags(t, w));
            foreach (var t in things)
            {
                foreach (var p in w.Places)
                {
                    if (p.Material != t.Material || (!string.IsNullOrEmpty(p.Shape) && p.Shape != t.Shape)) continue;
                    var r = reactionById(p.Reaction);
                    if (r != null && !impact.Reactions.Any(x => x.Id == r.Id)) impact.Reactions.Add(r);
                }
            }
            var main = things[things.Count - 1];
            if (main.Aim == "self") impact.Geometry = w.GeometrySelf;
            else if (main.Shape != null && w.Shapes.TryGetValue(main.Shape, out var shape)) impact.Geometry = shape;
            else impact.Geometry = main.Motion == "thrown" ? w.GeometryThrown : w.GeometryNone;
            return impact;
        }
    }
}
