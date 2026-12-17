// Заклинание в мире, оружие и рост → JSON того же вида, что пишут tools/golden/scene.ts, arms.ts, stories.ts
// (поля менять вместе).

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public static class SceneView
    {
        public static Json Strings(IEnumerable<string> list) => list == null ? Json.Null : Json.Array(list.Select(Json.Str));
        public static Json Num(double? v) => v == null || double.IsInfinity(v.Value) ? Json.Null : Json.Num(v.Value);
        private static Json Obj() => Json.NewObject();
        private static Json Ids(IEnumerable<TagReaction> list) => Strings(list.Select(r => r.Id));

        // --- Сцена ---

        public static Json Impact(WorldImpact i) => i == null
            ? Json.Null
            : Obj().Set("tags", Strings(i.Tags)).Set("reactions", Ids(i.Reactions)).Set("geometry", i.Geometry).Set("power", i.Power).Set("lasts", i.Lasts);

        internal static Json Summon(Summon s)
        {
            if (s == null) return Json.Null;
            var o = Obj().Set("name", s.Name).Set("material", s.Material).Set("tags", Strings(s.Tags)).Set("applies", Strings(s.Applies))
                .Set("hp", s.Hp).Set("damage", s.Damage).Set("speed", s.Speed).Set("reach", s.Reach).Set("windup", s.Windup).Set("cooldown", s.Cooldown)
                .Set("sight", s.Sight).Set("follow", s.Follow).Set("leash", s.Leash).Set("lasts", s.Lasts).Set("why", Strings(s.Why));
            return s.Illusion ? o.Set("illusion", true) : o;
        }

        public static Json EnchantView(Enchant e) => e == null
            ? Json.Null
            : Obj().Set("name", e.Name).Set("tags", Strings(e.Tags)).Set("applies", Strings(e.Applies)).Set("bonus", e.Bonus).Set("seconds", e.Seconds);

        private static Json Visual(SceneVisual v) => v == null
            ? Json.Null
            : Obj().Set("color", v.Color).Set("geometry", v.Geometry).Set("scale", v.Scale).Set("motion", Strings(v.Motion))
                .Set("amplifiers", Json.Array(v.Amplifiers.Select(Json.Num))).Set("unstable", v.Unstable);

        private static Json Bet(SceneBet b) => Obj().Set("met", b.Met).Set("mul", b.Mul).Set("delay", b.Delay).Set("reason", b.Reason);

        public static Json Scene(SceneCast s, MagicKit kit, List<List<string>> targets)
        {
            var hit = SpellEffects.HitTarget(s.Spell, kit.Book, kit.WorldRules);
            return Obj()
                .Set("chain", s.Chain).Set("cost", s.Cost).Set("castTime", s.CastTime).Set("totalPower", s.TotalPower).Set("powerPerTarget", s.PowerPerTarget)
                .Set("targets", 1).Set("empty", s.Empty).Set("clean", s.Clean)
                .Set("tags", s.Impact == null ? Json.NewArray() : Strings(s.Impact.Tags))
                .Set("reactions", s.Impact == null ? Json.NewArray() : Ids(s.Impact.Reactions))
                .Set("applies", Strings(s.Applies))
                .Set("condition", s.Condition == null ? Json.Null : Obj().Set("id", s.Condition.Id).Set("name", s.Condition.Name).Set("kind", s.Condition.Kind))
                .Set("backfires", s.Backfire == null ? Json.NewArray() : Json.NewArray().Add(Obj().Set("id", s.Backfire.Id).Set("name", s.Backfire.Name)))
                .Set("visual", Visual(s.Visual)).Set("teleport", s.Teleport).Set("summon", Summon(s.Summon))
                .Set("charm", s.Charm == null ? Json.Null : Obj().Set("state", s.Charm.State).Set("maxHp", s.Charm.MaxHp))
                .Set("timeStop", s.TimeStop == null ? Json.Null : Obj().Set("state", s.TimeStop.State).Set("seconds", s.TimeStop.Seconds).Set("radius", s.TimeStop.Radius))
                .Set("dispel", s.Dispel == null
                    ? Json.Null
                    : Obj().Set("states", Strings(s.Dispel.States)).Set("self", s.Dispel.Self).Set("ward", s.Dispel.Ward).Set("wardSeconds", s.Dispel.WardSeconds))
                .Set("raise", s.Raise == null
                    ? Json.Null
                    : Obj().Set("seconds", s.Raise.Seconds).Set("radius", s.Raise.Radius).Set("memory", s.Raise.Memory).Set("hpShare", s.Raise.HpShare).Set("touchDamage", s.Raise.TouchDamage))
                .Set("enchant", EnchantView(s.Enchant)).Set("impact", Impact(s.Impact)).Set("aim", Aim(s)).Set("kinds", Strings(OpenFW.Spell.Scene.Kinds(s)))
                .Set("hit", Obj().Set("damage", hit.Damage).Set("applies", Strings(hit.Applies)).Set("why", Strings(hit.Why)))
                .Set("lifetime", SpellEffects.Lifetime(s.Spell, kit.Book, kit.WorldRules))
                .Set("conditions", s.Condition == null ? Json.Null : Json.Array(targets.Select(t => Bet(OpenFW.Spell.Scene.Bet(s, kit.WorldRules, t)))));
        }

        private static Json Aim(SceneCast s) => Obj().Set("targetSide", s.TargetSide).Set("aim", s.Aim);

        public static Json Enemy(EnemySpell e) => e.Error != null
            ? Json.Str(e.Error)
            : Obj().Set("chain", e.Result.Chain).Set("target", Obj().Set("side", e.Result.TargetSide).Set("aim", e.Result.Aim)).Set("kinds", Strings(e.Kinds));

        // --- Оружие ---

        public static Json Hit(StrikeResult r) => Obj()
            .Set("damage", r.Damage).Set("tags", Strings(r.Tags)).Set("reactions", Ids(r.Reactions)).Set("adds", Strings(r.Adds)).Set("parts", Strings(r.Parts));

        public static Json Move(MoveUse u, List<List<string>> targets) => u == null
            ? Json.Null
            : Obj().Set("move", u.Move.Id).Set("name", u.Name).Set("damage", u.Damage).Set("stamina", u.Stamina).Set("time", u.Time).Set("reach", u.Reach)
                .Set("arc", u.Arc).Set("ranged", u.Ranged).Set("push", u.Push).Set("state", u.State).Set("hits", Json.Array(targets.Select(t => Hit(u.Hit(t)))));

        // --- Рост ---

        public static Json Practice(PracticeReport r) => Obj()
            .Set("fingerprint", r.Fingerprint).Set("gained", r.Gained).Set("lost", r.Lost).Set("xp", r.Xp).Set("levelBefore", r.LevelBefore).Set("level", r.Level)
            .Set("mastery", r.Mastery).Set("spam", r.Spam).Set("why", Strings(r.Why))
            .Set("mage", Obj().Set("gained", r.MageGained).Set("levelBefore", r.MageLevelBefore).Set("level", r.MageLevel));

        public static Json Stats(MageStats s) => Obj()
            .Set("level", s.Level).Set("xp", s.Xp).Set("talent", s.Talent).Set("next", Num(s.Next)).Set("pool", s.Pool).Set("control", s.Control);

        public static Json SpellInfo(SpellMasteryInfo s) => Obj()
            .Set("xp", s.Xp).Set("peak", s.Peak).Set("level", s.Level).Set("mastery", s.Mastery).Set("name", s.Name).Set("look", s.Look);

        public static Json Gain(XpGain g) => Obj().Set("gained", g.Gained).Set("level", g.Level).Set("levelUp", g.LevelUp);

        public static Json Level(LevelStats s) => Obj().Set("level", s.Level).Set("xp", s.Xp).Set("next", Num(s.Next));

        public static Json Profile(StyleProfile p) => Obj()
            .Set("ready", p.Ready).Set("title", p.Title)
            .Set("list", Json.Array(p.List.Select(x => Obj().Set("id", x.Id).Set("name", x.Name).Set("share", x.Share).Set("own", x.Own))));

        public static Json LearnedView(Learned l) => Obj().Set("blocks", Strings(l.Blocks)).Set("ready", Strings(l.Ready)).Set("text", Strings(l.Text));
    }
}
