// Мысли врага — вторая часть Enemies (think, release, targetFor… из src/world/enemies.ts): кого бить, куда идти, когда колдовать.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    public sealed partial class Enemies
    {
        /// <summary>Держится рядом с героем подчинённый без цели, м.</summary>
        private const double TurnedFollow = 3;
        /// <summary>Прямо нельзя — пробуем в обход под углом ±45° и ±90°.</summary>
        internal static readonly double[] Turns = { 0, 0.785, -0.785, 1.571, -1.571 };

        /// <summary>Кого враг сейчас бьёт: героя, существо-приманку (Decoy) или другого врага (Victim).</summary>
        private struct Target
        {
            public double X, Z;
            public bool Alive;
            public double Hidden;
            public string Decoy;
            public Enemy Victim;
        }

        /// <summary>Шаг к (tx, tz) или от неё (away). Возвращает, удалось ли сдвинуться.</summary>
        private bool StepToward(Enemy e, double tx, double tz, double dt, bool away = false)
        {
            double dx = tx - e.X, dz = tz - e.Z;
            double len = Geo.Hypot(dx, dz);
            if (len < 1e-6) return true;
            dx /= len;
            dz /= len;
            if (away)
            {
                dx = -dx;
                dz = -dz;
            }
            double sprint = e.Mode == EnemyMode.Hunt && e.Kind.Hunt != null ? e.Kind.Hunt.Sprint : 1;
            double stepLen = Math.Min(len, e.Kind.Speed * sprint * e.Status.Move * dt);
            if (stepLen <= 0) return true; // стоит в путах — это не «упёрся»
            foreach (double turn in Turns)
            {
                double c = Math.Cos(turn), s = Math.Sin(turn);
                double sx = dx * c - dz * s, sz = dx * s + dz * c;
                if (!TryMove(e, e.X + sx * stepLen, e.Z + sz * stepLen)) continue;
                e.Yaw = Math.Atan2(-sx, -sz);
                return true;
            }
            return false;
        }

        private static void Face(Enemy e, double x, double z) => e.Yaw = Math.Atan2(-(x - e.X), -(z - e.Z));

        /// <summary>Следующее заклинание мага: лечение, если ранен; иначе по кругу из тех, на что хватает маны.</summary>
        private EnemyCast PickSpell(Enemy e, double now)
        {
            if (e.Hp < e.MaxHp / 2)
            {
                var heal = e.Kind.Spells.Find(s => s.WhenHurt);
                if (heal != null && e.Pool.Check(SpellOf(heal.Chain).Cost, now).Ok) return SpellOf(heal.Chain);
            }
            var attacks = e.Kind.Spells.FindAll(s => !s.WhenHurt);
            for (int k = 0; k < attacks.Count; k++)
            {
                var s = SpellOf(attacks[(e.SpellTurn + k) % attacks.Count].Chain);
                if (!e.Pool.Check(s.Cost, now).Ok) continue;
                e.SpellTurn = (e.SpellTurn + k + 1) % attacks.Count;
                return s;
            }
            return null;
        }

        /// <summary>Ближайший из героя и его существ; существо — только если враг его видит.</summary>
        private Target TargetFor(Enemy e, HeroView hero)
        {
            var best = new Target { X = hero.X, Z = hero.Z, Alive = hero.Alive, Hidden = hero.Hidden };
            int decoys = hero.Decoys?.Count ?? 0;
            if (decoys == 0 && _turnedCount == 0) return best;
            double bd = hero.Alive ? Dist(e.X, e.Z, hero.X, hero.Z) / Math.Max(0.05, hero.Hidden) : double.PositiveInfinity;
            double sight = e.Kind.Sight * e.Status.Sight;
            for (int i = 0; i < decoys; i++)
            {
                var d = hero.Decoys[i];
                double dd = Dist(e.X, e.Z, d.X, d.Z);
                if (!(dd < bd && dd < sight)) continue;
                best = new Target { X = d.X, Z = d.Z, Alive = true, Hidden = 1, Decoy = d.Id };
                bd = dd;
            }
            // Перешедший на сторону героя — тоже враг (свои его бьют).
            foreach (var o in List)
            {
                if (o == e || o.Mode == EnemyMode.Dead || !o.Status.Turned) continue;
                double dd = Dist(e.X, e.Z, o.X, o.Z);
                if (!(dd < bd && dd < sight)) continue;
                best = new Target { X = o.X, Z = o.Z, Alive = true, Hidden = 1, Victim = o };
                bd = dd;
            }
            return best;
        }

        /// <summary>Цель подчинённого: ближайший видимый неподчинённый живой враг (любого лагеря) или null.</summary>
        private Enemy VictimFor(Enemy e)
        {
            Enemy best = null;
            double bd = e.Kind.Sight * e.Status.Sight;
            foreach (var o in List)
            {
                if (o == e || o.Mode == EnemyMode.Dead || o.Status.Turned || !o.Surfaced) continue;
                double d = Dist(e.X, e.Z, o.X, o.Z);
                if (d >= bd) continue;
                best = o;
                bd = d;
            }
            return best;
        }

        /// <summary>Подчинённый бьёт врагов героя тем же ИИ погони, без цели — идёт за героем.</summary>
        private void ThinkTurned(Enemy e, HeroView hero, double now, double dt, List<CombatEvent> events)
        {
            e.Surfaced = true;
            var v = VictimFor(e);
            if (v != null)
            {
                if (e.Mode != EnemyMode.Windup) e.Mode = EnemyMode.Chase;
                Think(e, new Target { X = v.X, Z = v.Z, Alive = true, Hidden = 1, Victim = v }, now, dt, events);
                return;
            }
            if (e.Mode == EnemyMode.Windup) e.Action = null; // бить некого — замах впустую
            e.Mode = EnemyMode.Chase;
            if (Dist(e.X, e.Z, hero.X, hero.Z) > TurnedFollow) StepToward(e, hero.X, hero.Z, dt);
        }

        private void StartWindup(Enemy e, double at, EnemyAction action, List<CombatEvent> events)
        {
            e.Mode = EnemyMode.Windup;
            e.ActAt = at;
            e.Action = action;
            events.Add(new CombatEvent { Type = CombatEventType.Windup, Enemy = e });
        }

        private static bool Biting(Enemy e) => e.Action != null && e.Action.Bite;

        private void Think(Enemy e, Target hero, double now, double dt, List<CombatEvent> events)
        {
            var k = e.Kind;
            double d = Dist(e.X, e.Z, hero.X, hero.Z);
            double home = Dist(e.X, e.Z, e.Spawn.X, e.Spawn.Z);

            if (e.Mode == EnemyMode.Windup)
            {
                if (!e.Status.Act)
                {
                    // Оглушили или сбили с ног во время замаха — удар сорвался.
                    e.Mode = Biting(e) ? EnemyMode.Hunt : EnemyMode.Chase;
                    e.Action = null;
                    e.ReadyAt = now + 0.5;
                    events.Add(new CombatEvent { Type = CombatEventType.Interrupt, Enemy = e });
                }
                else if (now >= e.ActAt)
                {
                    if (Biting(e)) ReleaseBite(e, now, events);
                    else Release(e, hero, now, events);
                }
                return;
            }

            if (e.Mode == EnemyMode.Hunt || e.Mode == EnemyMode.Feed)
            {
                if (!hero.Alive || d >= k.Sight * e.Status.Sight * hero.Hidden)
                {
                    ThinkHunt(e, home, now, dt, events);
                    return;
                }
                // Герой рядом важнее добычи.
                e.Mode = EnemyMode.Chase;
                e.Prey = null;
                events.Add(new CombatEvent { Type = CombatEventType.Notice, Enemy = e });
                AlertCamp(e, events);
            }

            if (e.Mode == EnemyMode.Idle)
            {
                if (k.Lurk) e.Surfaced = hero.Alive && d < k.Sight * hero.Hidden;
                if (hero.Alive && d < k.Sight * e.Status.Sight * hero.Hidden) Provoke(e, events);
                return;
            }

            if (e.Mode == EnemyMode.Chase && !e.Status.Turned)
            {
                if (!hero.Alive || home > k.Leash || d > k.Leash * 1.5) e.Mode = EnemyMode.Return;
                else if (k.Flee != 0 && e.Hp < e.MaxHp * k.Flee) e.Mode = EnemyMode.Flee;
            }

            if (e.Mode == EnemyMode.Return || e.Mode == EnemyMode.Flee) GoHome(e, home, dt);
            else if (k.Spells.Count > 0) FightWithSpells(e, hero, d, now, dt, events);
            else FightHandToHand(e, hero, d, now, dt, events);
        }

        private void GoHome(Enemy e, double home, double dt)
        {
            if (home < 0.6)
            {
                e.Mode = EnemyMode.Idle;
                e.Hp = e.MaxHp; // дома зализывает раны
                e.StuckFor = 0;
                e.Surfaced = !e.Kind.Lurk;
                return;
            }
            if (StepToward(e, e.Spawn.X, e.Spawn.Z, dt))
            {
                e.StuckFor = 0;
                return;
            }
            e.StuckFor += dt;
            if (e.StuckFor <= _ai.GiveUp * 3) return;
            // Застрял по дороге домой (например, лёд растаял и путь закрыт) — просто возвращается.
            e.X = e.Spawn.X;
            e.Z = e.Spawn.Z;
        }

        private void FightWithSpells(Enemy e, Target hero, double d, double now, double dt, List<CombatEvent> events)
        {
            var k = e.Kind;
            if (e.Status.Act && now >= e.ReadyAt && d <= k.Range)
            {
                var s = PickSpell(e, now);
                if (s != null)
                {
                    Face(e, hero.X, hero.Z);
                    double len = d == 0 ? 1 : d;
                    StartWindup(e, now + s.CastTime, new EnemyAction { Spell = s, DirX = (hero.X - e.X) / len, DirZ = (hero.Z - e.Z) / len, FromX = e.X, FromZ = e.Z }, events);
                    return;
                }
            }
            if (d < k.Keep * 0.8) StepToward(e, hero.X, hero.Z, dt, true);
            else if (d > k.Range * 0.85) StepToward(e, hero.X, hero.Z, dt);
            else Face(e, hero.X, hero.Z);
        }

        private void FightHandToHand(Enemy e, Target hero, double d, double now, double dt, List<CombatEvent> events)
        {
            var atk = e.Kind.Attack;
            if (atk != null && d <= atk.Reach)
            {
                Face(e, hero.X, hero.Z);
                if (e.Status.Act && now >= e.ReadyAt) StartWindup(e, now + atk.Windup, new EnemyAction(), events);
                return;
            }
            if (StepToward(e, hero.X, hero.Z, dt))
            {
                e.StuckFor = 0;
                return;
            }
            e.StuckFor += dt;
            if (e.StuckFor > _ai.GiveUp && !e.Status.Turned) e.Mode = EnemyMode.Return;
        }

        /// <summary>Конец замаха: удар или заклинание срабатывает. Попало ли — решает, где цель сейчас.</summary>
        private void Release(Enemy e, Target hero, double now, List<CombatEvent> events)
        {
            var a = e.Action;
            e.Action = null;
            e.Mode = EnemyMode.Chase;
            if (a.Spell == null)
            {
                var atk = e.Kind.Attack;
                bool reached = hero.Alive && Dist(e.X, e.Z, hero.X, hero.Z) <= atk.Reach * 1.25;
                events.Add(new CombatEvent { Type = CombatEventType.Attack, Enemy = e, Hit = reached, Amount = atk.Damage, Decoy = hero.Decoy, Victim = hero.Victim });
                e.ReadyAt = now + atk.Cooldown;
                return;
            }
            var s = a.Spell;
            e.Pool.Spend(s.Cost, now);
            e.ReadyAt = now + 0.8;
            var ev = new CombatEvent { Type = CombatEventType.Cast, Enemy = e, Spell = s };
            events.Add(ev);
            if (s.Aim == SpellAim.Self)
            {
                if (s.Support) e.Hp = Math.Min(e.MaxHp, e.Hp + s.Power);
                ev.Hit = true;
                ev.ToX = e.X;
                ev.ToZ = e.Z;
                return;
            }
            double range = e.Kind.Range;
            ev.Decoy = hero.Decoy;
            ev.Victim = hero.Victim;
            ev.ToX = hero.X;
            ev.ToZ = hero.Z;
            if (s.Aim == SpellAim.Enemy)
            {
                ev.Hit = hero.Alive && Dist(e.X, e.Z, hero.X, hero.Z) <= range * 1.2;
                return;
            }
            // По линии, заданной в начале каста: ушёл с неё — промах.
            double vx = hero.X - a.FromX, vz = hero.Z - a.FromZ;
            double along = vx * a.DirX + vz * a.DirZ;
            double side = Math.Abs(vx * a.DirZ - vz * a.DirX);
            ev.Hit = hero.Alive && along > 0 && along <= range && side <= _ai.SpellSpread;
            if (ev.Hit) return;
            ev.ToX = a.FromX + a.DirX * range;
            ev.ToZ = a.FromZ + a.DirZ * range;
        }
    }
}
