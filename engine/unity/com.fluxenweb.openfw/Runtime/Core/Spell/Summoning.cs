// Призыв (перенос src/spell/summon.ts, vision §5): вещь, которую оживило заклинание, становится существом.
// Существо собирается из свойств вещества — ни одного существа «под заклинание»: здоровье — от силы явления,
// твёрдости и веса; удар — как бьёт брошенное; скорость — от веса; живёт — сколько держится созданное.
// Числа — data/magic/world.json → summon, illusion.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    /// <summary>Существо, которое призвало заклинание.</summary>
    public sealed class Summon
    {
        public string Name;
        /// <summary>Вещество; у взятого из мира — null.</summary>
        public string Material;
        /// <summary>Метки существа: реагируют с метками цели при ударе (огненный дух + сухое = возгорание).</summary>
        public List<string> Tags = new List<string>();
        /// <summary>Состояния, которые удар накладывает на цель (combat.json → states).</summary>
        public List<string> Applies = new List<string>();
        public double Hp, Damage, Speed, Reach, Windup, Cooldown, Sight, Follow, Leash;
        /// <summary>Сколько секунд живёт.</summary>
        public double Lasts;
        /// <summary>Иллюзия (явление «Двойник»): приманка, сама не бьёт, первый удар её развеивает.</summary>
        public bool Illusion;
        /// <summary>Дух павшего: чей (id вида врага из combat.json) — только для картинки; у духа своего существа — «ally», у остальных — null.</summary>
        public string SpiritOf;
        /// <summary>Почему такое — для журнала.</summary>
        public List<string> Why = new List<string>();
    }

    public static class Summoning
    {
        /// <summary>Существо из заклинания или null — призывать нечего или не хватило маны.</summary>
        public static Summon FromSpell(SpellCast c, BlockBook book, MagicWorldRules w)
        {
            var t = c.Run.Things.LastOrDefault(x => x.Material != "nothing" && x.States.Contains("animated"));
            if (t == null) return Illusion(c, book, w);
            if (c.Fizzled || c.Power <= 0) return null;
            var s = w.Summon;
            double power = SpellEffects.PowerOf(c, "SUMMON");
            var props = SpellEffects.Acting(t);
            double hpMul = 1;
            foreach (var kv in s.HpPer) hpMul += props[kv.Key] * kv.Value;
            hpMul = Math.Max(s.HpMinMul, hpMul);
            double damageMul = 1;
            foreach (var kv in w.HarmPer) damageMul += Math.Max(0, props[kv.Key]) * kv.Value;
            double speed = Math.Min(s.SpeedMax, Math.Max(s.SpeedMin, s.SpeedBase + props["weight"] * s.SpeedPerWeight));
            // Вещь из мира без вещества: в тексте — «null», как у эталона.
            var material = t.Material ?? "null";
            var matName = book.World.Materials.TryGetValue(material, out var m) ? m.Name : material;

            var out_ = Body(s);
            out_.Name = s.Names.TryGetValue(material, out var name) ? name : Js.ReplaceFirst(s.Unnamed, "{material}", matName);
            out_.Material = t.Material;
            out_.Tags = SpellEffects.ThingTags(t, w);
            out_.Applies = SpellEffects.HitTarget(c, book, w).Applies;
            out_.Hp = Math.Max(1, Js.Round(power * s.HpPerPower * hpMul));
            out_.Damage = R1(power * s.DamagePerPower * damageMul);
            out_.Speed = R1(speed);
            out_.Lasts = SpellEffects.Lifetime(c, book, w);
            out_.Why = new List<string> { $"сила призыва {N(R1(power))}", $"{matName}: здоровье ×{N(R1(hpMul))}, удар ×{N(R1(damageMul))}" };
            return out_;
        }

        /// <summary>Общее у всех существ: дальность и время удара, зрение, поводок.</summary>
        private static Summon Body(SummonRules s) => new Summon
        {
            Reach = s.Reach,
            Windup = s.Windup,
            Cooldown = s.Cooldown,
            Sight = s.Sight,
            Follow = s.Follow,
            Leash = s.Leash,
        };

        /// <summary>Двойник-иллюзия (world.json → illusion): приманка с одним ударом здоровья, не бьёт.</summary>
        private static Summon Illusion(SpellCast c, BlockBook book, MagicWorldRules w)
        {
            var t = c.Run.Things.LastOrDefault(x => x.States.Contains("illusory"));
            if (t == null || c.Fizzled || c.Power <= 0) return null;
            var out_ = Body(w.Summon);
            out_.Name = w.IllusionName;
            out_.Material = t.Material ?? "mana";
            out_.Hp = w.IllusionHp;
            out_.Speed = w.IllusionSpeed;
            out_.Lasts = R1(SpellEffects.Lifetime(c, book, w) * w.IllusionLifeMul);
            out_.Illusion = true;
            out_.Why = new List<string> { "иллюзия: враги бросаются на неё, первый удар развеивает" };
            return out_;
        }
    }
}
