// Заклинание → то, что показывает сцена (перенос src/spell/scene.ts). Только перевод: числа считает Cast,
// след в мире — SpellEffects, вид — data/magic/visual.json.

using System;
using System.Collections.Generic;
using System.Linq;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public static class Scene
    {
        private static readonly string[] SelfStates = { "quickened", "warded", "veiled" };

        private static string Look(Dictionary<string, string> map, string key) =>
            key != null && map.TryGetValue(key, out var v) && v != "" ? v : null;

        public static SceneCast From(SpellCast c, BlockBook book, MagicWorldRules w, MagicVisualRules v, Func<string, TagReaction> reactionById)
        {
            var impact = SpellEffects.Impact(c, book, w, reactionById);
            var hit = SpellEffects.HitTarget(c, book, w);
            var things = SpellEffects.Landed(c);
            var out_ = new SceneCast
            {
                Chain = c.Run.Spell.Canonical,
                Cost = c.Cost,
                CastTime = c.CastTime,
                TotalPower = c.Power,
                PowerPerTarget = things.Any(t => t.States.Contains("mending")) ? c.Power : hit.Damage,
                Empty = impact == null,
                Clean = c.Run.Oddities.Count == 0,
                Impact = impact,
                Applies = hit.Applies,
                Condition = c.Condition?.Blocks.FirstOrDefault(),
                Backfire = c.Failure == null ? null : new SceneFailure { Id = Look(v.Failure, c.Failure.Kind.Id) ?? "rune_scatter", Name = c.Failure.Kind.Name },
                Visual = impact == null ? null : VisualOf(c, things.LastOrDefault(), impact, v),
                Teleport = things.Any(t => t.Motion == "blinked"),
                Summon = Summoning.FromSpell(c, book, w),
                Charm = SpellEffects.Charm(c, w),
                TimeStop = SpellEffects.TimeStop(c, w),
                Dispel = SpellEffects.Dispel(c, w),
                Raise = SpellEffects.Raise(c, w),
                Enchant = Enchanting.FromSpell(c, book, w),
                Spell = c,
            };
            (out_.TargetSide, out_.Aim) = TargetOf(c.Run.Spell);
            return out_;
        }

        private static SceneVisual VisualOf(SpellCast c, Thing main, WorldImpact impact, MagicVisualRules v)
        {
            var energy = c.Run.Energy.FirstOrDefault();
            return new SceneVisual
            {
                Color = Look(v.MaterialColor, main?.Material) ?? Look(v.AspectColor, energy?.Block.Aspect) ?? "#ffffff",
                Geometry = Look(v.Geometry, impact.Geometry) ?? Look(v.Geometry, "default") ?? "sphere",
                Scale = c.Phenomena.Count > 0 ? c.Phenomena.Max(p => p.Size) : 1,
                Motion = c.Phenomena.Select(p => Look(v.Motion, p.Id)).Where(m => m != null).ToList(),
                Amplifiers = c.Run.Spell.Steps.Where(s => s.Kind == StepKind.Phenomenon).SelectMany(s => s.Amplifiers).Select(a => a.Amount ?? 1).ToList(),
                Unstable = Math.Max(0, (v.UnstableFrom - c.Stability) / v.UnstableFrom),
            };
        }

        /// <summary>Куда летит — по первому направлению заклинания.</summary>
        private static (string side, string aim) TargetOf(ParsedSpell spell)
        {
            switch (spell.Steps.Find(s => s.Kind == StepKind.Direction)?.Direction.Block.Aim)
            {
                case "weapon": return ("self", "weapon");
                case "self": return ("self", null);
                case "chosen": return ("enemy", "enemy");
                default: return ("any", "forward");
            }
        }

        /// <summary>Виды действий: summon, enchant, raise, support (себе и своим), harm, control.</summary>
        public static List<string> Kinds(SceneCast s)
        {
            List<string> One(string kind) => new List<string> { kind };
            var things = s.Spell.Run.Things;
            // Призыв — своё действие: существо само выбирает, кого бить. Зачарование, воскрешение, антимагия — тоже.
            if (s.Summon != null) return One("summon");
            if (s.Enchant != null) return One("enchant");
            if (s.Raise != null) return One("raise");
            if (s.Dispel != null) return One(s.Dispel.Self ? "support" : "control");
            if (things.Any(t => t.States.Contains("mending"))) return One("support");
            // Ускорить, защитить, обмануть на себя — тоже поддержка (враг-маг кастует это на себя).
            if (s.TargetSide == "self" && things.Any(t => SelfStates.Any(t.States.Contains))) return One("support");
            var out_ = new List<string>();
            if (s.PowerPerTarget > 0) out_.Add("harm");
            if (s.Applies.Count > 0) out_.Add("control");
            return out_;
        }

        /// <summary>
        /// Условие-ставка по меткам цели: требование «мокрое ≥ 1» выполнено, если у цели есть метка, которую
        /// world.json даёт за мокрое ≥ 1. Отсрочка срабатывает всегда, но через Delay секунд.
        /// </summary>
        public static SceneBet Bet(SceneCast s, MagicWorldRules w, IReadOnlyCollection<string> targetTags)
        {
            var bet = new SceneBet { Met = true, Mul = 1 };
            var why = new List<string>();
            foreach (var b in s.Spell.Condition?.Blocks ?? new List<Block>())
            {
                bool ok = true;
                bet.Delay = Math.Max(bet.Delay, b.Delay ?? 0);
                foreach (var kv in b.Requires ?? new Dictionary<string, Range>())
                {
                    var need = kv.Value;
                    var tags = w.PropTags
                        .Where(r => r.Prop == kv.Key && (need.Min == null || r.Min >= need.Min) && (need.Max == null || r.Max <= need.Max))
                        .Select(r => r.Tag).ToList();
                    if (tags.Any(targetTags.Contains)) continue;
                    ok = false;
                    why.Add($"нет «{(tags.Count > 0 ? string.Join("/", tags) : kv.Key)}»");
                }
                bet.Met &= ok;
                bet.Mul *= ok ? b.MetMul : b.MissMul;
            }
            bet.Mul = R2(bet.Mul);
            bet.Reason = why.Count > 0 ? string.Join(", ", why) : "сработало";
            return bet;
        }
    }
}
