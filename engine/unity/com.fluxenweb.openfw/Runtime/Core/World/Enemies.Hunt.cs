// Охота стаи — третья часть Enemies (maybeHunt, thinkHunt, releaseBite из src/world/enemies.ts). Мирных существ бой получает
// через IWild: сам он про Fauna не знает. Числа — combat.json → enemies[].hunt, замысел — docs/world/creature-behavior.md.

using System;
using System.Collections.Generic;
using System.Linq;

namespace OpenFW.World
{
    /// <summary>Мирные существа для охоты (CombatTools.wild в combat.ts). Координаты — схемы области, как у всего боя.</summary>
    public interface IWild
    {
        /// <summary>Живые существа и туши.</summary>
        IReadOnlyList<PreyView> Prey(double now);
        /// <summary>Доля ночи 0…1.</summary>
        double Night { get; }
        /// <summary>Волк укусил существо prey из точки (fromX, fromZ): урон считает Fauna.Hurt.</summary>
        void Bite(string prey, double damage, double fromX, double fromZ, double now);
    }

    public sealed partial class Enemies
    {
        private static readonly PreyView[] NoPrey = new PreyView[0];
        /// <summary>Добыча, которую видит этот шаг (HeroView.Prey).</summary>
        private IReadOnlyList<PreyView> _prey = NoPrey;

        private bool FindPrey(string id, out PreyView found)
        {
            for (int i = 0; i < _prey.Count; i++)
            {
                found = _prey[i];
                if (found.Id == id) return true;
            }
            found = default;
            return false;
        }

        /// <summary>Через сколько секунд снова охота: по номеру охоты лагеря, без случайных чисел движка.</summary>
        private double HuntPause(int camp, HuntDef h) => h.EveryMin + Noise.Hash(camp, Camps[camp].Hunts++, 7919) * (h.EveryMax - h.EveryMin);

        /// <summary>
        /// Голод лагеря: пока все дома, таймер идёт (ночью быстрее); пришло время — ищем добычу в Range от логова,
        /// до которой можно дойти прямо; такой нет — ищем дорогу к ближайшей (не нашлась — в следующий раз к следующей).
        /// Нашли — вся стая на охоту.
        /// </summary>
        private void MaybeHunt(int camp, double dt, double night, List<CombatEvent> events)
        {
            var c = Camps[camp];
            var h = c.Members.Find(m => m.Kind.Hunt != null)?.Kind.Hunt;
            if (h == null) return;
            if (!Asleep(c))
            {
                c.Search = null;
                return;
            }
            if (c.Search != null)
            {
                if (!c.Search.Done) return;
                var way = c.Search.Path;
                c.Search = null;
                if (way != null) StartHunt(camp, h, c.SearchPrey, way, events);
                else
                {
                    c.Tries++;
                    c.Hunger = h.Retry;
                }
                return;
            }
            if (double.IsNaN(c.Hunger)) c.Hunger = HuntPause(camp, h);
            c.Hunger -= dt * (1 + (h.Night - 1) * night);
            if (c.Hunger > 0) return;
            string best = null;
            double bd = h.Range;
            var near = new List<(PreyView p, double d)>();
            for (int i = 0; i < _prey.Count; i++)
            {
                var p = _prey[i];
                if (p.Dead || !h.Prey.Contains(p.Species)) continue;
                double d = Dist(p.X, p.Z, c.Pos.X, c.Pos.Z);
                if (d < h.Range) near.Add((p, d));
                if (d >= bd || !_walker.GreedyReach(c.Pos.X, c.Pos.Z, p.X, p.Z)) continue;
                best = p.Id;
                bd = d;
            }
            if (best != null)
            {
                StartHunt(camp, h, best, null, events);
                return;
            }
            if (near.Count == 0)
            {
                c.Hunger = h.Retry;
                return;
            }
            // OrderBy, а не Sort: равные остаются по порядку, как в TS.
            var next = near.OrderBy(q => q.d).ElementAt(c.Tries % near.Count).p;
            c.SearchPrey = next.Id;
            c.Search = Ask(c.Members.Find(m => m.Kind.Hunt != null).Kind, c.Pos.X, c.Pos.Z, next.X, next.Z);
        }

        /// <summary>Вся стая — за добычей; дорога от логова (если искали) одна на всех.</summary>
        private void StartHunt(int camp, HuntDef h, string prey, List<Vec2> way, List<CombatEvent> events)
        {
            var c = Camps[camp];
            c.Hunger = HuntPause(camp, h);
            c.Tries = 0;
            foreach (var m in c.Members)
            {
                if (m.Mode == EnemyMode.Dead || m.Kind.Hunt == null) continue;
                m.Mode = EnemyMode.Hunt;
                m.Prey = prey;
                m.StuckFor = 0;
                DropPath(m);
                if (way != null) TakeRoute(m, way, way[way.Count - 1].X, way[way.Count - 1].Z);
                m.Surfaced = true;
            }
            events.Add(new CombatEvent { Type = CombatEventType.Hunt, Camp = camp, Prey = prey });
        }

        private static void StopHunt(Enemy e)
        {
            GiveUp(e);
            e.Prey = null;
        }

        private static double BiteReach(Enemy e) => e.Kind.Attack?.Reach ?? 1.5;

        /// <summary>Шаг охотника: бежит к добыче, кусает, у туши ест; далеко от дома или добыча пропала — домой.</summary>
        private void ThinkHunt(Enemy e, double home, double now, double dt, List<CombatEvent> events)
        {
            var h = e.Kind.Hunt;
            if (!FindPrey(e.Prey, out var p) || home > h.Leash)
            {
                StopHunt(e);
                return;
            }
            double d = Dist(e.X, e.Z, p.X, p.Z);
            if (e.Mode == EnemyMode.Hunt && p.Dead)
            {
                e.Mode = EnemyMode.Feed;
                e.FeedUntil = now + h.Feed;
                events.Add(new CombatEvent { Type = CombatEventType.Feed, Enemy = e, Prey = p.Id });
            }
            double reach = BiteReach(e);
            if (e.Mode == EnemyMode.Feed)
            {
                if (now >= e.FeedUntil) StopHunt(e);
                else if (d > reach) GoTo(e, p.X, p.Z, now, dt);
                else Face(e, p.X, p.Z);
                return;
            }
            if (d <= reach)
            {
                Face(e, p.X, p.Z);
                if (e.Status.Act && now >= e.ReadyAt) StartWindup(e, now + (e.Kind.Attack?.Windup ?? 0.4), new EnemyAction { Bite = true }, events);
                return;
            }
            // Не продвигается дольше GiveUp (дороги нет) — охоту бросает.
            GoTo(e, p.X, p.Z, now, dt);
            if (e.StuckFor > _ai.GiveUp) StopHunt(e);
        }

        /// <summary>Конец замаха укуса: попал, если добыча ещё рядом.</summary>
        private void ReleaseBite(Enemy e, double now, List<CombatEvent> events)
        {
            e.Action = null;
            e.Mode = EnemyMode.Hunt;
            e.ReadyAt = now + (e.Kind.Attack?.Cooldown ?? 1.4);
            bool hit = FindPrey(e.Prey, out var p) && !p.Dead && Dist(e.X, e.Z, p.X, p.Z) <= BiteReach(e) * 1.25;
            events.Add(new CombatEvent { Type = CombatEventType.Bite, Enemy = e, Prey = e.Prey ?? "", Hit = hit, Amount = e.Kind.Hunt.Bite });
        }
    }
}
