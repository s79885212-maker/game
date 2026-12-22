// Призванные существа — союзники мага (перенос src/world/allies.ts; само существо собирает Spell.Summoning).
//
// Автомат: Follow — держится рядом с магом; Chase — бежит к цели; Windup — замах; Gone — кончилась энергия или убили.
// Цели даёт вызывающий: существу всё равно, кого бить. Урон и реакции по событию Strike считает вызывающий (как удар мечом).
// Враги видят существ как приманку (HeroView.Decoys) и бьют их — тогда вызывающий зовёт Hurt.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Цель для существа: Id — чтобы вызывающий нашёл, кого ранить.</summary>
    public sealed class AllyTarget
    {
        public string Id;
        public double X, Z;
        public bool Alive = true;
    }

    public enum AllyMode { Follow, Chase, Windup, Gone }

    public sealed class Ally
    {
        public string Id;
        /// <summary>Каким призвано: здоровье, удар, скорость, метки, сколько живёт.</summary>
        public Summon Spec;
        public double X, Z, Yaw;
        public double Hp;
        public double MaxHp => Spec.Hp;
        public AllyMode Mode = AllyMode.Follow;
        /// <summary>Когда призвано и когда исчезнет.</summary>
        public double Born, Until;
        public AllyTarget Target;
        public double ActAt, ReadyAt;
    }

    public enum AllyEventType { Windup, Strike, Gone }
    public enum GoneWhy { Time, Killed, Replaced }

    public sealed class AllyEvent
    {
        public AllyEventType Type;
        public Ally Ally;
        public AllyTarget Target;
        /// <summary>Strike: урон и достал ли.</summary>
        public double Damage;
        public bool Hit;
        /// <summary>Gone: почему исчезло.</summary>
        public GoneWhy Why;
    }

    /// <summary>Можно ли шагнуть из (ax, az) в (bx, bz).</summary>
    public delegate bool StepFn(double ax, double az, double bx, double bz);

    public sealed class Allies
    {
        private readonly double _limit;
        private readonly StepFn _canStep;
        private int _next = 1;
        private readonly List<Ally> _work = new List<Ally>();

        /// <summary>Живые существа; они же — приманки для врагов (HeroView.Decoys).</summary>
        public List<Ally> List { get; } = new List<Ally>();

        /// <summary>limit — сколько существ сразу (новое вытесняет самое старое); canStep = null — ходят свободно.</summary>
        public Allies(double limit, StepFn canStep = null)
        {
            _limit = limit;
            _canStep = canStep;
        }

        /// <summary>
        /// Дух павшего (временное воскрешение): здоровье — доля от полного, удар — свой (у мага без удара — TouchDamage),
        /// остальное — как у призванных существ (world.json → summon).
        /// </summary>
        public static Summon Spirit(EnemyKind kind, RaiseEffect raise, SummonRules rules)
        {
            var a = kind.Attack;
            return new Summon
            {
                Name = $"Дух: {kind.Name}",
                SpiritOf = kind.Id,
                Tags = kind.Tags,
                Hp = Math.Max(1, Js.Round(kind.Hp * raise.HpShare)),
                Damage = a?.Damage ?? raise.TouchDamage,
                Speed = kind.Speed,
                Reach = a?.Reach ?? rules.Reach,
                Windup = a?.Windup ?? rules.Windup,
                Cooldown = a?.Cooldown ?? rules.Cooldown,
                Sight = kind.Sight,
                Follow = rules.Follow,
                Leash = rules.Leash,
                Lasts = raise.Seconds,
            };
        }

        /// <summary>Дух своего павшего существа: тот же, но здоровья — доля, а живёт — сколько держит воскрешение (web/scene.js → raise).</summary>
        public static Summon Spirit(Summon fallen, RaiseEffect raise) => new Summon
        {
            Name = $"Дух: {fallen.Name}",
            Material = fallen.Material,
            Tags = fallen.Tags,
            Applies = fallen.Applies,
            Hp = Math.Max(1, Js.Round(fallen.Hp * raise.HpShare)),
            Damage = fallen.Damage,
            Speed = fallen.Speed,
            Reach = fallen.Reach,
            Windup = fallen.Windup,
            Cooldown = fallen.Cooldown,
            Sight = fallen.Sight,
            Follow = fallen.Follow,
            Leash = fallen.Leash,
            Lasts = raise.Seconds,
            Illusion = fallen.Illusion,
            SpiritOf = "ally",
            Why = fallen.Why,
        };

        /// <summary>Призвать существо в (x, z). Больше предела — самое старое исчезает (событие Gone).</summary>
        public Ally Call(Summon spec, double x, double z, double now, List<AllyEvent> events = null)
        {
            while (List.Count > 0 && List.Count >= _limit) Remove(List[0], GoneWhy.Replaced, events);
            var ally = new Ally { Id = $"ally:{_next++}", Spec = spec, X = x, Z = z, Hp = spec.Hp, Born = now, Until = now + spec.Lasts, ReadyAt = now + 0.3 };
            List.Add(ally);
            return ally;
        }

        /// <summary>
        /// Шаг союзников. (heroX, heroZ) — где маг; targets — по кому можно бить. Цели — одни и те же объекты из кадра в кадр
        /// (меняйте им X, Z, Alive): во время замаха существо смотрит на запомненную цель.
        /// </summary>
        public void Update(double now, double dt, double heroX, double heroZ, List<AllyTarget> targets, List<AllyEvent> events)
        {
            _work.Clear();
            _work.AddRange(List);
            foreach (var a in _work)
            {
                if (now >= a.Until) Remove(a, GoneWhy.Time, events);
                else if (a.Hp <= 0) Remove(a, GoneWhy.Killed, events);
                else Think(a, heroX, heroZ, targets, now, dt, events);
            }
        }

        /// <summary>Существо ранили. Возвращает, сколько урона прошло.</summary>
        public double Hurt(string id, double amount)
        {
            var a = List.Find(x => x.Id == id);
            if (a == null || amount <= 0) return 0;
            double taken = Math.Min(a.Hp, amount);
            a.Hp -= taken;
            return taken;
        }

        /// <summary>Все исчезают (смерть мага, сброс сцены).</summary>
        public void Clear(List<AllyEvent> events = null)
        {
            while (List.Count > 0) Remove(List[0], GoneWhy.Replaced, events);
        }

        private void Remove(Ally a, GoneWhy why, List<AllyEvent> events)
        {
            a.Mode = AllyMode.Gone;
            List.Remove(a);
            events?.Add(new AllyEvent { Type = AllyEventType.Gone, Ally = a, Why = why });
        }

        private static double Dist(double ax, double az, double bx, double bz) => Geo.Hypot(ax - bx, az - bz);

        /// <summary>Шаг к (tx, tz), не ближе stopAt; прямо нельзя — в обход, как враги.</summary>
        private void StepToward(Ally a, double tx, double tz, double dt, double stopAt)
        {
            double dx = tx - a.X, dz = tz - a.Z;
            double len = Geo.Hypot(dx, dz);
            if (len <= stopAt) return;
            dx /= len;
            dz /= len;
            double stepLen = Math.Min(len - stopAt, a.Spec.Speed * dt);
            foreach (double turn in Enemies.Turns)
            {
                double c = Math.Cos(turn), s = Math.Sin(turn);
                double sx = dx * c - dz * s, sz = dx * s + dz * c;
                double nx = a.X + sx * stepLen, nz = a.Z + sz * stepLen;
                if (_canStep != null && !_canStep(a.X, a.Z, nx, nz)) continue;
                a.X = nx;
                a.Z = nz;
                a.Yaw = Math.Atan2(-sx, -sz);
                return;
            }
        }

        /// <summary>Ближайшая живая цель, которую видно и до которой маг отпускает.</summary>
        private static AllyTarget Pick(Ally a, double heroX, double heroZ, List<AllyTarget> targets)
        {
            AllyTarget best = null;
            double bd = double.PositiveInfinity;
            foreach (var t in targets)
            {
                if (!t.Alive) continue;
                double d = Dist(a.X, a.Z, t.X, t.Z);
                if (!(d < a.Spec.Sight && d < bd && Dist(heroX, heroZ, t.X, t.Z) < a.Spec.Leash)) continue;
                best = t;
                bd = d;
            }
            return best;
        }

        private void Think(Ally a, double heroX, double heroZ, List<AllyTarget> targets, double now, double dt, List<AllyEvent> events)
        {
            if (a.Mode == AllyMode.Windup)
            {
                if (now < a.ActAt) return;
                var aim = a.Target;
                bool hit = aim.Alive && Dist(a.X, a.Z, aim.X, aim.Z) <= a.Spec.Reach * 1.3;
                events.Add(new AllyEvent { Type = AllyEventType.Strike, Ally = a, Target = aim, Damage = a.Spec.Damage, Hit = hit });
                a.ReadyAt = now + a.Spec.Cooldown;
                a.Mode = AllyMode.Chase;
                return;
            }
            // Цель обновляется каждый шаг: её позицию двигает вызывающий (враг бегает).
            var live = a.Target != null ? targets.Find(q => q.Id == a.Target.Id) : null;
            bool keep = live != null && live.Alive && Dist(heroX, heroZ, live.X, live.Z) < a.Spec.Leash;
            var t = a.Target = keep ? live : Pick(a, heroX, heroZ, targets);
            if (t == null)
            {
                a.Mode = AllyMode.Follow;
                StepToward(a, heroX, heroZ, dt, a.Spec.Follow);
                return;
            }
            a.Mode = AllyMode.Chase;
            if (Dist(a.X, a.Z, t.X, t.Z) > a.Spec.Reach)
            {
                StepToward(a, t.X, t.Z, dt, a.Spec.Reach * 0.8);
                return;
            }
            a.Yaw = Math.Atan2(-(t.X - a.X), -(t.Z - a.Z));
            if (now < a.ReadyAt || a.Spec.Damage <= 0 || a.Spec.Illusion) return;
            a.Mode = AllyMode.Windup;
            a.ActAt = now + a.Spec.Windup;
            events.Add(new AllyEvent { Type = AllyEventType.Windup, Ally = a, Target = t });
        }
    }
}
