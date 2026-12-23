// Дорога врага — четвёртая часть Enemies (goTo, runSearches, nextPoint… из src/world/enemies.ts): идёт прямо, а упёрся —
// просит дорогу в обход (PathSearch) и идёт по ней. Так в погоне, домой и на охоте. Числа — combat.json → ai.path.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    /// <summary>Найденная дорога: точки, к какой идёт сейчас (I) и куда вела (X, Z).</summary>
    public sealed class Route
    {
        public List<Vec2> Points;
        public int I;
        public double X, Z;
    }

    /// <summary>Дорога, которая сейчас ищется, и куда.</summary>
    public sealed class RouteSearch
    {
        public PathSearch Task;
        public double X, Z;
    }

    public sealed partial class Enemies
    {
        private static readonly int[] Skips = { 8, 4, 2 };
        /// <summary>Поиски по очереди: за шаг мира все вместе смотрят не больше ai.path.cells клеток.</summary>
        private readonly Queue<PathSearch> _queue = new Queue<PathSearch>();
        private readonly Dictionary<EnemyKind, StepOk> _steps = new Dictionary<EnemyKind, StepOk>();

        private bool Wanted(PathSearch t)
        {
            foreach (var c in Camps) if (c.Search == t) return true;
            foreach (var e in List) if (e.Search?.Task == t) return true;
            return false;
        }

        private void RunSearches()
        {
            int left = _ai.Path.Cells;
            while (_queue.Count > 0 && left > 0)
            {
                var t = _queue.Peek();
                if (Wanted(t)) left -= t.Advance(left);
                else t.Cancel(); // передумал: погиб, вернулся, цель сменилась
                if (t.Done) _queue.Dequeue();
            }
        }

        /// <summary>Правило шага вида: ходьба + его среда обитания.</summary>
        private StepOk StepFor(EnemyKind k)
        {
            if (!_steps.TryGetValue(k, out var ok)) _steps[k] = ok = (fx, fz, tx, tz) => _walker.CanStep(fx, fz, tx, tz) && HabitatOk(k, tx, tz);
            return ok;
        }

        private PathSearch Ask(EnemyKind k, double fx, double fz, double tx, double tz)
        {
            var task = new PathSearch(StepFor(k), fx, fz, tx, tz, Dist(fx, fz, tx, tz) * _ai.Path.Detour + _ai.Path.Slack, _ai.Path.MaxCells);
            _queue.Enqueue(task);
            return task;
        }

        /// <summary>Бросил погоню: домой — своей дорогой и со свежим терпением.</summary>
        private static void GiveUp(Enemy e)
        {
            e.Mode = EnemyMode.Return;
            e.StuckFor = 0;
            e.SearchAt = 0;
            DropPath(e);
        }

        private static void NewLeg(Enemy e, bool blocked = false)
        {
            e.LegX = e.X;
            e.LegZ = e.Z;
            e.LegTime = e.LegWant = 0;
            e.Blocked = blocked;
        }

        private static void DropPath(Enemy e)
        {
            e.Path = null;
            e.Search = null;
            NewLeg(e);
        }

        /// <summary>Встать на дорогу: с ближайшей из первых точек (стая стоит вокруг логова, а дорога — от него).</summary>
        private static void TakeRoute(Enemy e, List<Vec2> points, double x, double z)
        {
            int i = 0;
            for (int k = 1; k < Math.Min(12, points.Count); k++)
                if (Dist(e.X, e.Z, points[k].X, points[k].Z) < Dist(e.X, e.Z, points[i].X, points[i].Z)) i = k;
            e.Path = new Route { Points = points, I = i, X = x, Z = z };
            NewLeg(e);
        }

        /// <summary>Точка дороги пройдена: следующая — подальше, если до неё чистая прямая. Дорога кончилась — null.</summary>
        private void NextPoint(Enemy e, double tx, double tz)
        {
            var r = e.Path;
            var ok = StepFor(e.Kind);
            int last = r.Points.Count - 1;
            NewLeg(e);
            // Цель уже видна напрямую — дорога не нужна.
            if (r.I >= last || (Dist(e.X, e.Z, tx, tz) < 12 && PathSearch.LineClear(ok, e.X, e.Z, tx, tz)))
            {
                e.Path = null;
                return;
            }
            foreach (int k in Skips)
            {
                int j = Math.Min(r.I + k, last);
                if (j <= r.I + 1 || !PathSearch.LineClear(ok, e.X, e.Z, r.Points[j].X, r.Points[j].Z)) continue;
                r.I = j;
                return;
            }
            r.I++;
        }

        /// <summary>Попросить дорогу к (tx, tz), если уже не ищет и не искал только что.</summary>
        private void AskPath(Enemy e, double tx, double tz, double now)
        {
            if (e.Search != null || now < e.SearchAt) return;
            e.SearchAt = now + _ai.Path.Every;
            e.Search = new RouteSearch { Task = Ask(e.Kind, e.X, e.Z, tx, tz), X = tx, Z = tz };
        }

        private static double SpeedOf(Enemy e) => e.Kind.Speed * (e.Mode == EnemyMode.Hunt && e.Kind.Hunt != null ? e.Kind.Hunt.Sprint : 1) * e.Status.Move;

        /// <summary>
        /// Шаг к точке. false — за последние ai.path.after с почти к ней не приблизился. Смотрим отрезок целиком, а не каждый
        /// шаг: в кармане враг пляшет вперёд-вбок, и по одному шагу кажется, что идёт.
        /// </summary>
        private bool AdvanceTo(Enemy e, double x, double z, double dt)
        {
            e.LegWant += Math.Min(Dist(e.X, e.Z, x, z), SpeedOf(e) * dt);
            e.LegTime += dt;
            StepToward(e, x, z, dt);
            if (e.LegTime >= _ai.Path.After) NewLeg(e, Dist(e.LegX, e.LegZ, x, z) - Dist(e.X, e.Z, x, z) < e.LegWant * 0.3);
            return !e.Blocked;
        }

        /// <summary>
        /// Идти к (tx, tz): прямо, а упёрся — по найденной дороге. StuckFor — сколько секунд он стоит без дороги
        /// (пока она ищется — не считаем): вызывающий решает, сколько терпеть (ai.giveUp).
        /// </summary>
        private void GoTo(Enemy e, double tx, double tz, double now, double dt)
        {
            if (e.Search != null && e.Search.Task.Done)
            {
                var s = e.Search;
                e.Search = null;
                if (s.Task.Path != null) TakeRoute(e, s.Task.Path, s.X, s.Z);
                else e.SearchAt = now + _ai.GiveUp; // дороги нет — терпит и бросает, а не ищет без конца
            }
            if (e.Path != null)
            {
                double moved = Dist(e.Path.X, e.Path.Z, tx, tz);
                if (moved > _ai.Path.Repath * 3) e.Path = null; // цель уже совсем другая
                else
                {
                    if (moved > _ai.Path.Repath) AskPath(e, tx, tz, now);
                    var p = e.Path.Points[e.Path.I];
                    if (Dist(e.X, e.Z, p.X, p.Z) < 1) NextPoint(e, tx, tz);
                }
            }
            var to = e.Path != null ? e.Path.Points[e.Path.I] : new Vec2(tx, tz);
            if (AdvanceTo(e, to.X, to.Z, dt))
            {
                e.StuckFor = 0;
                return;
            }
            e.Path = null; // и по дороге не идётся (место занято, лёд растаял) — ищем заново
            AskPath(e, tx, tz, now);
            if (e.Search == null) e.StuckFor += dt;
        }
    }
}
