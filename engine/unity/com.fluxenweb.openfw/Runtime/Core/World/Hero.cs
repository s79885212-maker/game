// Герой в бою (перенос src/world/hero.ts): здоровье, временные состояния, смерть и возрождение.
//
// Где стоит герой, решает движок — сюда передаётся только позиция. Здоровье возвращается само, если RegenDelay секунд
// никто не ранил. Погиб — экран смерти, потом возрождение у последней посещённой «значимой» точки области
// (kind из respawn.kinds). Числа — data/combat.json → hero. Мана — Spell.Caster, выносливость — Defense.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class HeroParams
    {
        public double Hp, Regen, RegenDelay;
        public List<string> Tags;
        public List<string> RespawnKinds;
        public double RespawnRadius, RespawnDelay;

        public static HeroParams FromJson(Json j) => new HeroParams
        {
            Hp = JsonGet.Num(j["hp"]),
            Regen = JsonGet.Num(j["regen"]),
            RegenDelay = JsonGet.Num(j["regenDelay"]),
            Tags = JsonGet.Strings(j["tags"]),
            RespawnKinds = JsonGet.Strings(j["respawn"]["kinds"]),
            RespawnRadius = JsonGet.Num(j["respawn"]["radius"]),
            RespawnDelay = JsonGet.Num(j["respawn"]["delay"]),
        };
    }

    public sealed class Hero
    {
        private readonly HeroParams _p;
        private readonly Dictionary<string, StateDef> _defs;
        private readonly List<AreaPoint> _safePoints;
        private readonly AreaPoint _start;
        private double _diedAt = double.NegativeInfinity;
        private double _hurtAt = double.NegativeInfinity;

        public Hero(Area area, HeroParams p, Dictionary<string, StateDef> defs, string startId = "start")
        {
            _p = p;
            _defs = defs;
            _safePoints = area.Points.FindAll(q => p.RespawnKinds.Contains(q.Kind));
            _start = area.Points.Find(q => q.Id == startId) ?? (_safePoints.Count > 0 ? _safePoints[0] : area.Points[0]);
            Hp = MaxHp = p.Hp;
            Safe = _start;
        }

        public double Hp { get; private set; }
        public double MaxHp { get; }
        public List<string> Tags => _p.Tags;
        public States States { get; } = new States();
        public Status Status { get; } = new Status();
        public bool Alive { get; private set; } = true;
        /// <summary>Последняя посещённая значимая точка — здесь герой возродится.</summary>
        public AreaPoint Safe { get; private set; }
        /// <summary>Накопленный урон от огня и т. п. — показывается целыми числами.</summary>
        public double DotShown { get; private set; }

        /// <summary>Удар по герою. Щит уменьшает урон. Возвращает, сколько здоровья снято.</summary>
        public double Hurt(double amount, double now)
        {
            if (!Alive || amount <= 0) return 0;
            double taken = Math.Min(Hp, amount * Status.Damage);
            Hp -= taken;
            _hurtAt = now;
            return taken;
        }

        public void Heal(double amount)
        {
            if (Alive) Hp = Math.Min(MaxHp, Hp + amount);
        }

        public void AddState(string tag, double now, double? seconds = null)
        {
            if (!Alive) return;
            States.Add(tag, now, _defs, seconds);
            Status.Update(States, now, _defs);
        }

        /// <summary>Шаг: состояния, урон от места harm (null — место безвредно), рост здоровья, значимые точки рядом.</summary>
        public void Update(double now, double dt, double x, double z, Harm harm, List<CombatEvent> events)
        {
            if (!Alive) return;
            States.Prune(now);
            if (harm?.Adds != null) States.Add(harm.Adds, now, _defs);
            Status.Update(States, now, _defs);
            double dps = (Status.Dps + (harm?.Dps ?? 0)) * Status.Damage;
            if (dps > 0)
            {
                Hp -= dps * dt;
                _hurtAt = now;
                DotShown += dps * dt;
                if (DotShown >= 1)
                {
                    double amount = Math.Floor(DotShown);
                    DotShown -= amount;
                    events.Add(new CombatEvent { Type = CombatEventType.Dot, Amount = amount });
                }
            }
            else if (now - _hurtAt > _p.RegenDelay) Hp = Math.Min(MaxHp, Hp + _p.Regen * dt);
            if (Hp <= 0)
            {
                Hp = 0;
                Alive = false;
                _diedAt = now;
                States.Clear();
                events.Add(new CombatEvent { Type = CombatEventType.Die });
                return;
            }
            foreach (var p in _safePoints)
            {
                if (p == Safe || !(Geo.Hypot(p.Pos.X - x, p.Pos.Z - z) < _p.RespawnRadius)) continue;
                Safe = p;
                events.Add(new CombatEvent { Type = CombatEventType.Discover, Point = p });
            }
        }

        /// <summary>Сколько ещё показывать экран смерти (0 — можно возрождаться).</summary>
        public double DeathLeft(double now) => Alive ? 0 : Math.Max(0, _diedAt + _p.RespawnDelay - now);

        /// <summary>Возродить у последней значимой точки. Возвращает точку — движок ставит туда героя.</summary>
        public AreaPoint Respawn()
        {
            Alive = true;
            Hp = MaxHp;
            States.Clear();
            DotShown = 0;
            _hurtAt = double.NegativeInfinity;
            return Safe;
        }

        /// <summary>Сброс сцены: живой, здоровый, точка возрождения — старт.</summary>
        public void Reset()
        {
            Respawn();
            Safe = _start;
        }
    }
}
