// События и состояния боя → JSON того же вида, что пишут tools/golden/fight-world.ts и hero.ts (поля менять вместе).

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    internal static class CombatView
    {
        public static Json Strings(IEnumerable<string> list) => Json.Array(list.Select(Json.Str));
        public static Json Row(params Json[] cells) => Json.Array(cells);

        /// <summary>Имя из enum как в TS: HeroHit → heroHit.</summary>
        public static string Low<T>(T value) where T : struct
        {
            string s = value.ToString();
            return char.ToLowerInvariant(s[0]) + s.Substring(1);
        }

        public static Json Attempt(Attempt a) => Json.NewObject().Set("ok", a.Ok).Set("why", a.Why);

        public static Json States(States s) => Json.Array(Enumerable.Range(0, s.Count).Select(i => Row(s.TagAt(i), s.UntilAt(i))));

        public static Json Status(Status s) => Json.NewObject()
            .Set("move", s.Move).Set("act", s.Act).Set("dps", s.Dps).Set("sight", s.Sight).Set("hidden", s.Hidden).Set("damage", s.Damage)
            .Set("turned", s.Turned).Set("paused", s.Paused).Set("spells", s.Spells);

        public static Json Event(CombatEvent e)
        {
            var o = Json.NewObject().Set("type", Low(e.Type));
            if (e.Enemy != null) o.Set("enemy", e.Enemy.Id);
            switch (e.Type)
            {
                case CombatEventType.Windup:
                    if (e.Enemy.Action != null) o.Set("action", Action(e.Enemy.Action));
                    break;
                case CombatEventType.Attack:
                    o.Set("hit", e.Hit).Set("damage", e.Amount).Set("decoy", e.Decoy).Set("victim", e.Victim?.Id);
                    break;
                case CombatEventType.Cast:
                    o.Set("hit", e.Hit).Set("spell", e.Spell.Chain).Set("toX", e.ToX).Set("toZ", e.ToZ).Set("decoy", e.Decoy).Set("victim", e.Victim?.Id);
                    break;
                case CombatEventType.Turned: o.Set("on", e.On); break;
                case CombatEventType.Dot: o.Set("amount", e.Amount); break;
                case CombatEventType.Respawn: o.Set("camp", e.Camp); break;
                case CombatEventType.Hunt: o.Set("camp", e.Camp).Set("prey", e.Prey); break;
                case CombatEventType.Bite: o.Set("prey", e.Prey).Set("hit", e.Hit).Set("damage", e.Amount); break;
                case CombatEventType.Feed: o.Set("prey", e.Prey); break;
                case CombatEventType.Discover: o.Set("point", e.Point.Id); break;
                case CombatEventType.HeroHit:
                    var h = e.HeroHit;
                    o.Set("amount", h.Amount).Set("from", h.From).Set("reactions", Strings(h.Reactions)).Set("states", Strings(h.States)).Set("push", h.Push)
                        .Set("fromX", h.FromX).Set("fromZ", h.FromZ).Set("defense", Low(h.Defense)).Set("stamina", h.Stamina).Set("parts", Strings(h.Parts));
                    break;
            }
            return o;
        }

        private static Json Action(EnemyAction a) => a.Spell == null
            ? Json.NewObject().Set("kind", a.Bite ? "bite" : "attack")
            : Json.NewObject().Set("kind", "spell").Set("spell", a.Spell.Chain).Set("dirX", a.DirX).Set("dirZ", a.DirZ).Set("fromX", a.FromX).Set("fromZ", a.FromZ);

        public static Json Event(AllyEvent e)
        {
            var o = Json.NewObject().Set("type", Low(e.Type)).Set("ally", e.Ally.Id);
            if (e.Type == AllyEventType.Gone) return o.Set("why", Low(e.Why));
            o.Set("target", e.Target.Id);
            return e.Type == AllyEventType.Strike ? o.Set("damage", e.Damage).Set("hit", e.Hit) : o;
        }

        public static Json Report(ImpactReport r) => Json.NewObject()
            .Set("surface", r.Surface).Set("tags", Strings(r.Tags)).Set("object", r.Object).Set("reactions", Strings(r.Reactions.Select(x => x.Id)))
            .Set("changes", Json.Array(r.Changes.Select(c => Json.NewObject().Set("what", c.What).Set("state", c.State).Set("count", c.Count))));

        /// <summary>Отпечаток последовательности целых (FNV-1a), как digest в tools/golden/valley.ts.</summary>
        public static uint Digest(IEnumerable<int> xs)
        {
            uint h = 0x811c9dc5;
            foreach (int x in xs) h = unchecked((h ^ (uint)x) * 0x01000193);
            return h;
        }

        /// <summary>Изменённый мир коротко: клетки — отпечатком, объекты — списком.</summary>
        public static Json Ground(GroundMagic m)
        {
            var cells = new List<(int cell, int state)>();
            m.CopyCells(cells);
            var props = m.ActiveProps.Select(i => Row(i, m.PropState(m.Props[i])?.Id, m.KindOf(m.Props[i], null)?.Id, string.Join(" ", m.PropTags(m.Props[i]))));
            return Json.NewObject().Set("cells", cells.Count).Set("digest", Digest(cells.SelectMany(c => new[] { c.cell, c.state })))
                .Set("version", m.Version).Set("propVersion", m.PropVersion).Set("passVersion", m.PassVersion).Set("props", Json.Array(props));
        }
    }
}
