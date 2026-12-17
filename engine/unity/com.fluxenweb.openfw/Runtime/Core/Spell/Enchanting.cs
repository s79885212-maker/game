// Зачарование оружия (перенос src/spell/enchant.ts, направление «На оружие», vision §21): заклинание ложится на клинок.
// Метки вещества реагируют с целью при каждом ударе, его состояния ложатся на цель, удар сильнее — но слабее,
// чем само заклинание. Числа — data/magic/world.json → enchant.

using System.Collections.Generic;
using System.Linq;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public sealed class Enchant
    {
        /// <summary>Что легло на клинок — для подписи («Огонь»).</summary>
        public string Name;
        /// <summary>Метки клинка от вещества: реагируют с целью.</summary>
        public List<string> Tags = new List<string>();
        /// <summary>Состояния, которые удар ставит цели (combat.json → states).</summary>
        public List<string> Applies;
        /// <summary>Прибавка к урону удара.</summary>
        public double Bonus;
        /// <summary>Сколько секунд держится.</summary>
        public double Seconds;
    }

    public static class Enchanting
    {
        /// <summary>Зачарование из заклинания с направлением «На оружие» или null.</summary>
        public static Enchant FromSpell(SpellCast c, BlockBook book, MagicWorldRules w)
        {
            var things = SpellEffects.Landed(c).Where(t => t.Aim == "weapon").ToList();
            if (c.Fizzled || c.Power <= 0 || things.Count == 0) return null;
            var main = things[things.Count - 1];
            return new Enchant
            {
                Name = main.Material == null ? "" : book.World.Materials.TryGetValue(main.Material, out var m) ? m.Name : main.Material,
                Tags = Union(things.Select(t => SpellEffects.ThingTags(t, w)).ToArray()),
                Applies = SpellEffects.HitTarget(c, book, w).Applies,
                Bonus = R1(c.Power * w.EnchantDamagePerPower),
                Seconds = R1(SpellEffects.Lifetime(c, book, w) * w.EnchantDurationMul),
            };
        }

        /// <summary>Приём с зачарованием: метки зачарования реагируют с целью, урон и состояния добавляются.</summary>
        public static MoveUse Apply(MoveUse use, Enchant e, List<TagReaction> reactions)
        {
            var out_ = use.Clone();
            out_.Damage = R1(use.Damage + e.Bonus);
            out_.Hit = tags =>
            {
                var r = use.Hit(tags);
                // Реакция, которую клинок уже дал сам, второй раз не считается.
                var extra = Weapons.FindReactions(e.Tags, tags, reactions).Where(x => !r.Reactions.Any(y => y.Id == x.Id)).ToList();
                return new StrikeResult
                {
                    Damage = R1(r.Damage + e.Bonus + extra.Sum(x => x.PowerBonus)),
                    Tags = Union(r.Tags, e.Tags),
                    Reactions = r.Reactions.Concat(extra).ToList(),
                    Adds = Union(r.Adds, extra.SelectMany(x => x.Adds), e.Applies),
                    Parts = r.Parts.Append($"зачарование «{e.Name}» +{N(e.Bonus)}").Concat(extra.Select(Weapons.Describe)).ToList(),
                };
            };
            return out_;
        }
    }
}
