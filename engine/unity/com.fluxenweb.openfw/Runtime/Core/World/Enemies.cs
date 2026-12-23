// Враги (перенос createEnemies из src/world/enemies.ts): лагеря на точках области и шаг их мира.
//
// Каждый враг — небольшой автомат (Enemies.Think.cs): idle → chase → windup → … → return / flee → idle; dead — лагерь
// оживает через Respawn с, если героя нет рядом. Подчинённый дерётся за героя; остановленный замирает целиком — его замах,
// перерыв и другие состояния ждут. Охота на мирных существ (hunt, feed) — Enemies.Hunt.cs. Движение — по правилу шага героя (Walker): склоны, брод, стволы;
// упёрся — ищет дорогу в обход (Enemies.Path.cs).
// Числа — data/combat.json. Маг колдует той же магией, что герой: заклинание считает MagicKit.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    public sealed partial class Enemies
    {
        private readonly AiParams _ai;
        private readonly Dictionary<string, StateDef> _defs;
        private readonly Walker _walker;
        private readonly CombatTools _tools;
        private readonly Dictionary<string, EnemyCast> _spells = new Dictionary<string, EnemyCast>();
        /// <summary>Сколько сейчас подчинённых (без них враги не ищут, кого ещё бить).</summary>
        private int _turnedCount;

        public List<Enemy> List { get; } = new List<Enemy>();
        public List<Camp> Camps { get; } = new List<Camp>();

        public Enemies(Area area, CombatData data, Walker walker, CombatTools tools)
        {
            _ai = data.Ai;
            _defs = data.States;
            _walker = walker;
            _tools = tools;
            foreach (var def in data.Camps)
            {
                var camp = new Camp { Def = def, Pos = area.Points.Find(p => p.Id == def.Point).Pos };
                Camps.Add(camp);
                Settle(camp, data);
            }
        }

        /// <summary>Расставить лагерь по кругу радиуса Spread.</summary>
        private void Settle(Camp camp, CombatData data)
        {
            int total = 0;
            foreach (var u in camp.Def.Units) total += u.Count;
            int i = 0;
            foreach (var u in camp.Def.Units)
            {
                var k = data.Enemies.Find(x => x.Id == u.Kind);
                for (int j = 0; j < u.Count; j++, i++)
                {
                    double a = ((double)i / Math.Max(1, total)) * Math.PI * 2;
                    var spot = FindSpot(k, camp.Pos.X + Math.Cos(a) * camp.Def.Spread, camp.Pos.Z + Math.Sin(a) * camp.Def.Spread);
                    var e = new Enemy
                    {
                        Id = $"{camp.Def.Point}:{i}",
                        Kind = k,
                        Camp = Camps.Count - 1,
                        Spawn = spot,
                        X = spot.X,
                        Z = spot.Z,
                        Yaw = a,
                        LegX = spot.X,
                        LegZ = spot.Z,
                        Hp = k.Hp,
                        Surfaced = !k.Lurk,
                        Pool = k.Spells.Count > 0 ? new Caster(_tools.Pool) : null,
                    };
                    List.Add(e);
                    camp.Members.Add(e);
                }
            }
        }

        private static double Dist(double ax, double az, double bx, double bz) => Geo.Hypot(ax - bx, az - bz);

        private bool HabitatOk(EnemyKind k, double x, double z) => k.Habitat == null || _tools.Ground.HasAnyTag(x, z, k.Habitat);
        private bool StandOk(EnemyKind k, double x, double z) => _walker.CanStand(x, z) && HabitatOk(k, x, z);

        /// <summary>Ближайшее к (x, z) место, где враг может стоять: по спирали шагом 0,5 м, до 12 м.</summary>
        private Vec2 FindSpot(EnemyKind k, double x, double z)
        {
            if (StandOk(k, x, z)) return new Vec2(x, z);
            for (double r = 0.5; r <= 12; r += 0.5)
            {
                double n = Math.Ceiling((2 * Math.PI * r) / 0.5);
                for (int i = 0; i < n; i++)
                {
                    double a = (i / n) * Math.PI * 2;
                    double px = x + Math.Cos(a) * r, pz = z + Math.Sin(a) * r;
                    if (StandOk(k, px, pz)) return new Vec2(px, pz);
                }
            }
            return new Vec2(x, z);
        }

        /// <summary>Заклинания магов считаются один раз: запись из данных не меняется.</summary>
        private EnemyCast SpellOf(string chain)
        {
            if (_spells.TryGetValue(chain, out var s)) return s;
            var e = _tools.Spell(chain);
            if (e.Error != null) throw new InvalidOperationException($"combat.json: заклинание врага {chain}: {e.Error}");
            return _spells[chain] = EnemyCast.From(e);
        }

        private static void Revive(Enemy e)
        {
            e.X = e.Spawn.X;
            e.Z = e.Spawn.Z;
            e.Hp = e.MaxHp;
            e.States.Clear();
            e.Mode = EnemyMode.Idle;
            e.Action = null;
            e.StuckFor = e.ReadyAt = e.DotShown = 0;
            e.WasTurned = false;
            e.Prey = null;
            e.FeedUntil = 0;
            DropPath(e);
            e.SearchAt = 0;
            e.Surfaced = !e.Kind.Lurk;
            e.Pool?.Reset();
        }

        // ---------- шаг ----------

        /// <summary>Шаг мира врагов. dt — секунды с прошлого шага, не больше 0,1 (дробит Combat.Update).</summary>
        public void Update(double now, double dt, HeroView hero, List<CombatEvent> events)
        {
            RunSearches();
            _prey = hero.Prey ?? NoPrey;
            _turnedCount = 0;
            foreach (var e in List) if (e.Mode != EnemyMode.Dead && e.Status.Turned) _turnedCount++;
            for (int ci = 0; ci < Camps.Count; ci++)
            {
                var c = Camps[ci];
                double far = Dist(c.Pos.X, c.Pos.Z, hero.X, hero.Z);
                if (c.RespawnAt <= now)
                {
                    if (far > c.Def.RespawnFar)
                    {
                        foreach (var m in c.Members) Revive(m);
                        c.RespawnAt = double.PositiveInfinity;
                        events.Add(new CombatEvent { Type = CombatEventType.Respawn, Camp = ci });
                    }
                    else c.RespawnAt = now + 5; // герой рядом — подождём
                }
                // Далеко от героя и все дома — лагерь спит.
                if (far > _ai.Wake && Asleep(c)) continue;
                if (_prey.Count > 0) MaybeHunt(ci, dt, hero.Night, events);
                foreach (var e in c.Members) if (e.Mode != EnemyMode.Dead) UpdateOne(e, c, now, dt, hero, events);
                Separate(c.Members);
            }
        }

        private static bool Asleep(Camp c)
        {
            foreach (var m in c.Members) if (m.Mode != EnemyMode.Idle && m.Mode != EnemyMode.Dead) return false;
            return true;
        }

        private static bool AllDead(Camp c)
        {
            foreach (var m in c.Members) if (m.Mode != EnemyMode.Dead) return false;
            return true;
        }

        private void UpdateOne(Enemy e, Camp c, double now, double dt, HeroView hero, List<CombatEvent> events)
        {
            e.States.Prune(now);
            e.Status.Update(e.States, now, _defs);
            if (e.WasTurned != e.Status.Turned)
            {
                // Перешёл на сторону героя или очнулся: замах сбрасывается, очнувшийся бросается на героя.
                e.WasTurned = e.Status.Turned;
                e.Action = null;
                e.Mode = EnemyMode.Chase;
                events.Add(new CombatEvent { Type = CombatEventType.Turned, Enemy = e, On = e.Status.Turned });
            }
            if (e.Status.Paused)
            {
                for (int i = 0; i < e.States.Count; i++)
                {
                    bool pauses = _defs.TryGetValue(e.States.TagAt(i), out var d) && d.Paused;
                    if (!pauses) e.States.SetUntil(i, e.States.UntilAt(i) + dt);
                }
                e.ActAt += dt;
                e.ReadyAt += dt;
                return;
            }
            Burn(e, now, dt, events);
            if (e.Hp <= 0)
            {
                e.Hp = 0;
                e.Mode = EnemyMode.Dead;
                e.Action = null;
                e.DeadAt = now;
                events.Add(new CombatEvent { Type = CombatEventType.Die, Enemy = e });
                if (AllDead(c)) c.RespawnAt = now + c.Def.Respawn;
                return;
            }
            if (e.Status.Turned) ThinkTurned(e, hero, now, dt, events);
            else Think(e, TargetFor(e, hero), now, dt, events);
        }

        /// <summary>Урон от состояний (горит) и от места (стоит в огне).</summary>
        private void Burn(Enemy e, double now, double dt, List<CombatEvent> events)
        {
            var harm = _tools.Ground.HarmAt(e.X, e.Z);
            if (harm?.Adds != null) e.States.Add(harm.Adds, now, _defs);
            double dps = e.Status.Dps + (harm?.Dps ?? 0);
            if (dps <= 0) return;
            e.Hp -= dps * dt;
            e.DotShown += dps * dt;
            if (e.DotShown >= 1)
            {
                double amount = Math.Floor(e.DotShown);
                e.DotShown -= amount;
                events.Add(new CombatEvent { Type = CombatEventType.Dot, Enemy = e, Amount = amount });
            }
            if (e.Mode == EnemyMode.Idle) e.Mode = EnemyMode.Chase; // огонь будит
        }

        /// <summary>Враги не стоят друг в друге: близкие расталкиваются (только свои, в лагере их немного).</summary>
        private void Separate(List<Enemy> members)
        {
            for (int i = 0; i < members.Count; i++)
            {
                for (int j = i + 1; j < members.Count; j++)
                {
                    Enemy a = members[i], b = members[j];
                    if (a.Mode == EnemyMode.Dead || b.Mode == EnemyMode.Dead) continue;
                    double d = Dist(a.X, a.Z, b.X, b.Z);
                    if (d >= 1.1 || d < 1e-6) continue;
                    double push = (1.1 - d) / 2;
                    double ux = (b.X - a.X) / d, uz = (b.Z - a.Z) / d;
                    TryMove(a, a.X - ux * push, a.Z - uz * push);
                    TryMove(b, b.X + ux * push, b.Z + uz * push);
                }
            }
        }

        private bool TryMove(Enemy e, double x, double z)
        {
            if (!_walker.CanStep(e.X, e.Z, x, z) || !HabitatOk(e.Kind, x, z)) return false;
            e.X = x;
            e.Z = z;
            return true;
        }

        // ---------- что делает с врагом герой ----------

        /// <summary>Врага ранили — он и соседи в погоне, даже если героя не видели.</summary>
        public void Provoke(Enemy e, List<CombatEvent> events = null)
        {
            if (e.Mode != EnemyMode.Idle) return;
            e.Mode = EnemyMode.Chase;
            e.Surfaced = true;
            events?.Add(new CombatEvent { Type = CombatEventType.Notice, Enemy = e });
            AlertCamp(e, events);
        }

        private void AlertCamp(Enemy e, List<CombatEvent> events)
        {
            foreach (var m in Camps[e.Camp].Members)
            {
                bool calm = m.Mode == EnemyMode.Idle || m.Mode == EnemyMode.Hunt || m.Mode == EnemyMode.Feed;
                if (!calm || Dist(m.X, m.Z, e.X, e.Z) > _ai.Alert) continue;
                m.Mode = EnemyMode.Chase;
                m.Prey = null;
                m.Surfaced = true;
                events?.Add(new CombatEvent { Type = CombatEventType.Notice, Enemy = m });
            }
        }

        /// <summary>Состояние на врага (из реакции или действия заклинания).</summary>
        public void AddState(Enemy e, string tag, double now, double? seconds = null)
        {
            e.States.Add(tag, now, _defs, seconds);
            e.Status.Update(e.States, now, _defs);
        }

        /// <summary>Антимагия: снять состояния и сорвать заклинание, которое враг готовит. Возвращает, что снято.</summary>
        public List<string> Dispel(Enemy e, List<string> states, double now, out bool interrupted)
        {
            var removed = states.FindAll(e.States.Remove);
            interrupted = e.Action?.Spell != null;
            if (interrupted)
            {
                e.Action = null;
                e.Mode = EnemyMode.Chase;
                e.ReadyAt = now + 0.8;
            }
            e.Status.Update(e.States, now, _defs);
            return removed;
        }

        /// <summary>Толчок на meters от точки (fx, fz) (минус — к ней), полуметровыми шагами, пока можно.</summary>
        public void Push(Enemy e, double fx, double fz, double meters)
        {
            double dx = e.X - fx, dz = e.Z - fz;
            double len = Geo.Hypot(dx, dz);
            if (len == 0) len = 1;
            dx = (dx / len) * Js.Sign(meters);
            dz = (dz / len) * Js.Sign(meters);
            double steps = Js.Round(Math.Abs(meters) / 0.5);
            if (meters < 0) steps = Math.Min(steps, Math.Floor((len - 1) / 0.5));
            for (int i = 0; i < steps; i++) if (!TryMove(e, e.X + dx * 0.5, e.Z + dz * 0.5)) break;
        }

        /// <summary>Поставить врага в точку (обмен местами), если там можно стоять.</summary>
        public void Place(Enemy e, double x, double z)
        {
            if (!StandOk(e.Kind, x, z)) return;
            e.X = x;
            e.Z = z;
        }

        /// <summary>Герой погиб: все живые враги возвращаются домой здоровыми.</summary>
        public void CalmDown()
        {
            foreach (var e in List) if (e.Mode != EnemyMode.Dead) Revive(e);
        }

        /// <summary>Сброс сцены: все живы и дома.</summary>
        public void Reset()
        {
            foreach (var e in List) Revive(e);
            foreach (var c in Camps) c.RespawnAt = double.PositiveInfinity;
        }
    }
}
