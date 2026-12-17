// Мана воина в ударе (перенос src/spell/inner.ts, этап О4, vision §19): удар берёт немного маны и становится сильнее —
//   урон оружия × (1 + Damage × сила), прибавки эффектов (реакции клинка, зачарование) × (1 + Effects × сила).
// Сила растёт с уровнем тела. Расход за секунду и усиление тела — в защите (src/world/defense.ts, ещё не перенесено).
// Числа — data/warrior.json → inner.strike.

using System;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public sealed class InnerStrike
    {
        public double Mana, Damage, Effects;

        /// <summary>Из data/warrior.json → inner.strike.</summary>
        public static InnerStrike FromJson(Json j) => new InnerStrike { Mana = j["mana"].AsNumber, Damage = j["damage"].AsNumber, Effects = j["effects"].AsNumber };
    }

    public static class Inner
    {
        /// <summary>
        /// Приём, усиленный маной воина силы power. plain — урон того же приёма без зачарования (null — use.Damage):
        /// всё, что сверх него, — эффекты оружия, они растут на strike.Effects.
        /// </summary>
        public static MoveUse Empower(MoveUse use, InnerStrike strike, double power, double? plain = null)
        {
            double own = plain ?? use.Damage;
            double baseMul = 1 + strike.Damage * power;
            double fxMul = 1 + strike.Effects * power;
            var out_ = use.Clone();
            out_.Mana = strike.Mana;
            out_.Damage = R1(own * baseMul + Math.Max(0, use.Damage - own) * fxMul);
            out_.Hit = tags =>
            {
                var r = use.Hit(tags);
                double effects = Math.Max(0, r.Damage - own);
                r.Damage = R1(own * baseMul + effects * fxMul);
                r.Parts = r.Parts.Append($"мана воина: удар ×{Comma(R2(baseMul))}{(effects != 0 ? $", эффекты ×{Comma(R2(fxMul))}" : "")}").ToList();
                return r;
            };
            return out_;
        }
    }
}
