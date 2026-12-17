// Жизнь мирных существ — перенос src/world/fauna.ts бит в бит: росолени пасутся стадом, настораживаются и
// убегают от героя и волков, ночью отдыхают; мохоспин прячется в панцирь; рои мотыльков разлетаются от героя
// и ночью светятся ярче. Замысел — docs/world/creature-behavior.md, числа — data/creatures.json → behavior.
// Сверка с эталоном TypeScript — build/golden/life.json (npm run golden:life), тест LifeGoldenTests.
// Порядок действий и бросков тот же, что в TS: тот же ход событий даёт тот же мир.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class AnimalBehavior
    {
        public double Hp, Roam, Graze, Hurt, Corpse, Respawn, RespawnFar;
        public List<string> Tags = new List<string>();
        public double SpeedWalk, SpeedRun;
        public double[] Pause;
        public double? Follow, Alarm, Notice, Flee, FleeRunning, FleePredator, Safe;
        public double[] FleeFor, Calm;
        /// <summary>Ночной отдых: с какой доли ночи ложится и во сколько хуже замечает.</summary>
        public double? RestNight, RestSense;
        /// <summary>Панцирь: герой ближе Near — прячется на HideSeconds с, урон × HideDamage.</summary>
        public double? HideNear, HideDamage;
        public double[] HideSeconds;
        public string Loot;

        public bool HasRest => RestNight.HasValue;
        public bool HasHide => HideNear.HasValue;
    }

    public sealed class MothBehavior
    {
        public double Scatter, Spread, Lift, Flee, Gather, GlowDay, GlowNight, Wider;
    }

    public sealed class FaunaParams
    {
        public double Wake, HeroRun;
        public double[] Dawn, Dusk;
        public Dictionary<string, AnimalBehavior> Species = new Dictionary<string, AnimalBehavior>();
        /// <summary>Виды в порядке файла (для проверки — те же сообщения в том же порядке).</summary>
        public List<string> SpeciesOrder = new List<string>();
        public MothBehavior Moths = new MothBehavior();

        private static double[] Pair(Json j) => j.IsArray ? new[] { j[0].AsNumber, j[1].AsNumber } : null;

        /// <summary>Из data/creatures.json → behavior.</summary>
        public static FaunaParams FromJson(Json b)
        {
            var p = new FaunaParams
            {
                Wake = JsonGet.Num(b["wake"]),
                HeroRun = JsonGet.Num(b["heroRun"]),
                Dawn = Pair(b["day"]["dawn"]),
                Dusk = Pair(b["day"]["dusk"]),
            };
            foreach (var kv in b["species"].Entries)
            {
                if (kv.Key.StartsWith("_")) continue;
                var s = kv.Value;
                var a = new AnimalBehavior
                {
                    Hp = JsonGet.Num(s["hp"]),
                    Tags = JsonGet.Strings(s["tags"]),
                    SpeedWalk = JsonGet.Num(s["speed"]["walk"]),
                    SpeedRun = JsonGet.Num(s["speed"]["run"]),
                    Roam = JsonGet.Num(s["roam"]),
                    Pause = Pair(s["pause"]),
                    Graze = JsonGet.Num(s["graze"]),
                    Follow = JsonGet.OptNum(s["follow"]),
                    Alarm = JsonGet.OptNum(s["alarm"]),
                    Notice = JsonGet.OptNum(s["notice"]),
                    Flee = JsonGet.OptNum(s["flee"]),
                    FleeRunning = JsonGet.OptNum(s["fleeRunning"]),
                    FleePredator = JsonGet.OptNum(s["fleePredator"]),
                    FleeFor = Pair(s["fleeFor"]),
                    Safe = JsonGet.OptNum(s["safe"]),
                    Calm = Pair(s["calm"]),
                    RestNight = JsonGet.OptNum(s["rest"]["night"]),
                    RestSense = JsonGet.OptNum(s["rest"]["sense"]),
                    HideNear = JsonGet.OptNum(s["hide"]["near"]),
                    HideSeconds = Pair(s["hide"]["seconds"]),
                    HideDamage = JsonGet.OptNum(s["hide"]["damage"]),
                    Hurt = JsonGet.Num(s["hurt"]),
                    Loot = s["loot"].AsString,
                    Corpse = JsonGet.Num(s["corpse"]),
                    Respawn = JsonGet.Num(s["respawn"]),
                    RespawnFar = JsonGet.Num(s["respawnFar"]),
                };
                p.Species[kv.Key] = a;
                p.SpeciesOrder.Add(kv.Key);
            }
            var m = b["moths"];
            p.Moths = new MothBehavior
            {
                Scatter = JsonGet.Num(m["scatter"]),
                Spread = JsonGet.Num(m["spread"]),
                Lift = JsonGet.Num(m["lift"]),
                Flee = JsonGet.Num(m["flee"]),
                Gather = JsonGet.Num(m["gather"]),
                GlowDay = JsonGet.Num(m["glow"]["day"]),
                GlowNight = JsonGet.Num(m["glow"]["night"]),
                Wider = JsonGet.Num(m["wider"]),
            };
            return p;
        }
    }

    /// <summary>Где существо стоит изначально (Creature из расстановки).</summary>
    public sealed class AnimalSpawn
    {
        public string Species;
        public double X, Z, Rot, Scale;
        public int Herd;
    }

    /// <summary>Рой мотыльков (Swarm из расстановки).</summary>
    public sealed class SwarmSpawn
    {
        public double X, Z, Y, Radius, HeightMin, HeightMax;
        public int Count;
    }

    /// <summary>Правило шага: можно ли пройти из (fx, fz) в (tx, tz). В Unity — своя земля (склон, вода, объекты).</summary>
    public interface IFaunaGround
    {
        bool CanStep(double fx, double fz, double tx, double tz);
    }

    public sealed class Animal
    {
        public string Id, Species;
        /// <summary>Номер в списке: от него — случайность этого существа.</summary>
        public int Index, Herd;
        public AnimalBehavior B;
        /// <summary>Вожак стада — первый в стаде; у вожака null.</summary>
        public Animal Leader;
        /// <summary>Дом: у стада один на всех (вожака).</summary>
        public double[] Home;
        public double SpawnX, SpawnZ, SpawnRot;
        public double X, Z;
        /// <summary>Куда смотрит: 0 — на +z; atan2(dx, dz).</summary>
        public double Yaw, Scale, Hp, MaxHp;
        public List<string> Tags;
        public States States = new States();
        public Status Status = new Status();
        /// <summary>idle, graze, walk, return, alert, flee, rest, hide, dead.</summary>
        public string Mode = "idle";
        public double Until, Tx, Tz;
        public double HurtUntil = double.NegativeInfinity, DeadAt = double.NegativeInfinity;
        public int Rolls, Deaths;
        public double DotShown;
    }

    public sealed class FaunaEvent
    {
        /// <summary>alert, flee, hide, hurt, dot, die, respawn.</summary>
        public string Type;
        public Animal Animal;
        /// <summary>flee: hero, predator, hurt, herd.</summary>
        public string From;
        /// <summary>die: hero, predator, world.</summary>
        public string By;
        public double Amount;
        /// <summary>die: таблица добычи.</summary>
        public string Loot;
    }

    /// <summary>Что существа знают о мире на этом шаге.</summary>
    public sealed class FaunaView
    {
        public double HeroX, HeroZ;
        public bool HeroAlive = true;
        /// <summary>Множитель «насколько герой виден» (туман, невидимость): 1 — обычно.</summary>
        public double HeroHidden = 1;
        /// <summary>Хищники рядом (волки): от них бегут, как от героя.</summary>
        public List<(double X, double Z)> Predators = new List<(double X, double Z)>();
        /// <summary>Час дня 0–24 (null — полдень).</summary>
        public double? Hour;
    }

    /// <summary>Добыча для хищников: живые и туши.</summary>
    public struct PreyView
    {
        public string Id, Species;
        public double X, Z;
        public bool Dead;
    }

    /// <summary>Мотылёк роя: своя орбита (из seed).</summary>
    public struct MothOrbit
    {
        public double R, H, Ph, Sp, Flap;
    }

    public struct MothPose
    {
        public double X, Y, Z, Yaw, Flap;
    }

    public sealed class Fauna
    {
        public readonly List<Animal> List = new List<Animal>();
        public readonly List<SwarmSpawn> Swarms;
        public readonly List<MothOrbit[]> Orbits = new List<MothOrbit[]>();
        /// <summary>Разлёт роёв 0…1 (по номеру роя).</summary>
        public readonly double[] Scatter;

        private readonly FaunaParams _p;
        private readonly Dictionary<string, StateDef> _defs;
        private readonly IFaunaGround _ground;
        private readonly int _seed;
        private readonly Dictionary<string, Animal> _byId = new Dictionary<string, Animal>();
        private double _night;
        private bool _heroWas;
        private double _heroWasX, _heroWasZ, _heroSpeed;
        private readonly List<PreyView> _prey = new List<PreyView>();

        private static readonly double[] Turns = { 0, 0.785, -0.785, 1.571, -1.571 };

        public Fauna(IReadOnlyList<AnimalSpawn> spawns, IReadOnlyList<SwarmSpawn> swarms, FaunaParams p, Dictionary<string, StateDef> defs, IFaunaGround ground, int seed)
        {
            _p = p;
            _defs = defs;
            _ground = ground;
            _seed = seed;
            var leaders = new Dictionary<int, Animal>();
            for (int i = 0; i < spawns.Count; i++)
            {
                var s = spawns[i];
                if (!p.Species.TryGetValue(s.Species, out var b)) continue; // вид без поведения — стоит как поставлен
                var a = new Animal
                {
                    Id = $"{s.Species}:{i}",
                    Index = i,
                    Species = s.Species,
                    B = b,
                    Herd = s.Herd,
                    Home = new[] { s.X, s.Z },
                    SpawnX = s.X,
                    SpawnZ = s.Z,
                    SpawnRot = s.Rot,
                    X = s.X,
                    Z = s.Z,
                    Yaw = s.Rot,
                    Scale = s.Scale,
                    Hp = b.Hp,
                    MaxHp = b.Hp,
                    Tags = b.Tags,
                    Tx = s.X,
                    Tz = s.Z,
                };
                StatusRules.Of(a.States, 0, defs, a.Status);
                if (leaders.TryGetValue(s.Herd, out var lead))
                {
                    a.Leader = lead;
                    a.Home = lead.Home;
                }
                else leaders[s.Herd] = a;
                List.Add(a);
                _byId[a.Id] = a;
            }
            Swarms = new List<SwarmSpawn>(swarms);
            for (int i = 0; i < Swarms.Count; i++) Orbits.Add(MothOrbits(Swarms[i], i, seed));
            Scatter = new double[Swarms.Count];
        }

        /// <summary>Правила роёв мотыльков (behavior.moths).</summary>
        public MothBehavior Moths => _p.Moths;

        /// <summary>Доля ночи 0…1 на последнем шаге.</summary>
        public double Night => _night;

        /// <summary>Яркость мотыльков сейчас (день → ночь).</summary>
        public double Glow => _p.Moths.GlowDay + (_p.Moths.GlowNight - _p.Moths.GlowDay) * _night;

        /// <summary>Множитель радиуса роёв сейчас (ночью шире).</summary>
        public double Wide => 1 + _p.Moths.Wider * _night;

        public Animal ById(string id) => _byId.TryGetValue(id, out var a) ? a : null;

        // ---------- общие правила (без состояния) ----------

        /// <summary>Доля ночи 0…1 по часу: рассвет и закат — плавные переходы.</summary>
        public static double Nightness(double hour, double[] dawn, double[] dusk)
        {
            double h = ((hour % 24) + 24) % 24;
            double d0 = dusk[0], d1 = dusk[1], a0 = dawn[0], a1 = dawn[1];
            if (h >= d0 && h < d1) return (h - d0) / (d1 - d0);
            if (h >= a0 && h < a1) return 1 - (h - a0) / (a1 - a0);
            return h >= d1 || h < a0 ? 1 : 0;
        }

        /// <summary>Орбиты мотыльков роя (номер no в списке роёв): от seed, без состояния.</summary>
        public static MothOrbit[] MothOrbits(SwarmSpawn swarm, int no, int seed)
        {
            var out_ = new MothOrbit[swarm.Count];
            for (int k = 0; k < swarm.Count; k++)
            {
                double R(int j) => Noise.Hash(unchecked(no * 31 + k), j, unchecked(seed + 404));
                out_[k] = new MothOrbit
                {
                    R = swarm.Radius * (0.35 + 0.65 * R(0)),
                    H = swarm.HeightMin + R(1) * (swarm.HeightMax - swarm.HeightMin),
                    Ph = R(2) * Math.PI * 2,
                    Sp = 0.3 + R(3) * 0.5,
                    Flap = R(4) * 10,
                };
            }
            return out_;
        }

        /// <summary>Где мотылёк в момент t: scatter — разлёт роя, wide — множитель радиуса (ночью шире).</summary>
        public static MothPose MothAt(SwarmSpawn swarm, MothOrbit o, double t, double scatter, double wide, MothBehavior m)
        {
            double a = o.Ph + t * o.Sp;
            double r = o.R * wide * (1 + scatter * m.Spread);
            return new MothPose
            {
                X = swarm.X + Math.Cos(a) * r,
                Z = swarm.Z + Math.Sin(a) * r,
                Y = swarm.Y + o.H + Math.Sin(t * 1.3 + o.Ph) * 0.35 + scatter * m.Lift,
                Yaw = -a,
                Flap = 0.25 + 0.75 * Math.Abs(Math.Cos(t * 11 + o.Flap)),
            };
        }

        /// <summary>Какой клип играть сейчас.</summary>
        public static string ClipOf(Animal a, double now)
        {
            if (a.Mode == "dead") return "death";
            if (now < a.HurtUntil) return "hurt";
            switch (a.Mode)
            {
                case "flee": return "run";
                case "walk":
                case "return": return "walk";
                default: return a.Mode;
            }
        }

        // ---------- одно существо ----------

        private static double Dist(double ax, double az, double bx, double bz) => Geo.Hypot(ax - bx, az - bz);

        /// <summary>Случайное 0..1 этого существа: каждый вызов — следующий бросок.</summary>
        private double Roll(Animal a) => Noise.Hash(a.Index, a.Rolls++, _seed);

        private double Between(Animal a, double[] r) => r[0] + Roll(a) * (r[1] - r[0]);

        /// <summary>Шаг к (tx, tz) (away — прочь от этой точки). Прямо нельзя — в обход под ±45° и ±90°.</summary>
        private bool Step(Animal a, double tx, double tz, double speed, double dt, bool away = false)
        {
            double dx = tx - a.X;
            double dz = tz - a.Z;
            double len = Geo.Hypot(dx, dz);
            if (len < 1e-6) return !away;
            dx /= len;
            dz /= len;
            if (away)
            {
                dx = -dx;
                dz = -dz;
            }
            double stepLen = (away ? speed * dt : Math.Min(len, speed * dt)) * a.Status.Move;
            if (stepLen <= 0) return true; // опутан — это не «упёрся»
            foreach (double turn in Turns)
            {
                double c = Math.Cos(turn);
                double s = Math.Sin(turn);
                double sx = dx * c - dz * s;
                double sz = dx * s + dz * c;
                double nx = a.X + sx * stepLen;
                double nz = a.Z + sz * stepLen;
                if (_ground.CanStep(a.X, a.Z, nx, nz))
                {
                    a.X = nx;
                    a.Z = nz;
                    a.Yaw = Math.Atan2(sx, sz);
                    return true;
                }
            }
            return false;
        }

        private static void Face(Animal a, double x, double z) => a.Yaw = Math.Atan2(x - a.X, z - a.Z);

        /// <summary>Остановка: пасётся или стоит pause с.</summary>
        private void PauseAt(Animal a, double now)
        {
            a.Mode = Roll(a) < a.B.Graze ? "graze" : "idle";
            a.Until = now + Between(a, a.B.Pause);
        }

        private static Animal LiveLeader(Animal a) => a.Leader != null && a.Leader.Mode != "dead" ? a.Leader : null;

        /// <summary>Новое место прогулки: вожак — у дома, остальные — рядом с вожаком.</summary>
        private void Wander(Animal a, double now)
        {
            var lead = LiveLeader(a);
            double cx = lead != null ? lead.X : a.Home[0];
            double cz = lead != null ? lead.Z : a.Home[1];
            double r = lead != null ? (a.B.Follow ?? a.B.Roam) * 0.6 : a.B.Roam;
            double ang = Roll(a) * Math.PI * 2;
            double rr = r * (0.3 + 0.7 * Roll(a));
            a.Tx = cx + Math.Sin(ang) * rr;
            a.Tz = cz + Math.Cos(ang) * rr;
            a.Mode = "walk";
            a.Until = now + 20;
        }

        private void StartFlee(Animal a, double fx, double fz, double now, string from, List<FaunaEvent> events)
        {
            if (a.B.FleeFor == null) return;
            bool was = a.Mode == "flee";
            a.Mode = "flee";
            a.Tx = fx;
            a.Tz = fz;
            if (!was)
            {
                a.Until = now + Between(a, a.B.FleeFor);
                events.Add(new FaunaEvent { Type = "flee", Animal = a, From = from });
            }
        }

        /// <summary>Испуг одного поднимает стадо в радиусе alarm: бегут от той же угрозы.</summary>
        private void AlarmHerd(Animal a, double now, List<FaunaEvent> events)
        {
            double r = a.B.Alarm ?? 0;
            if (r <= 0) return;
            foreach (var o in List)
            {
                if (o == a || o.Herd != a.Herd || o.Mode == "dead" || o.Mode == "flee") continue;
                if (Dist(o.X, o.Z, a.X, a.Z) > r) continue;
                StartFlee(o, a.Tx, a.Tz, now, "herd", events);
            }
        }

        private void Hide(Animal a, double now, List<FaunaEvent> events)
        {
            double until = now + Between(a, a.B.HideSeconds);
            if (a.Mode == "hide") a.Until = Math.Max(a.Until, until); // уже в панцире — сидит дольше
            else
            {
                events.Add(new FaunaEvent { Type = "hide", Animal = a });
                a.Mode = "hide";
                a.Until = until;
            }
        }

        private static void Die(Animal a, double now, string by, List<FaunaEvent> events)
        {
            a.Hp = 0;
            a.Mode = "dead";
            a.DeadAt = now;
            a.Deaths++;
            events.Add(new FaunaEvent { Type = "die", Animal = a, By = by, Loot = a.B.Loot });
        }

        private static void Revive(Animal a)
        {
            a.X = a.SpawnX;
            a.Z = a.SpawnZ;
            a.Yaw = a.SpawnRot;
            a.Hp = a.MaxHp;
            a.States.Clear();
            a.Mode = "idle";
            a.Until = 0;
            a.HurtUntil = double.NegativeInfinity;
            a.DotShown = 0;
        }

        /// <summary>Самая близкая угроза, от которой надо бежать (from = null — нет).</summary>
        private (double X, double Z, string From) ThreatFor(Animal a, FaunaView view, double sense)
        {
            var b = a.B;
            (double X, double Z, string From) best = (0, 0, null);
            double bd = double.PositiveInfinity;
            if (view.HeroAlive && ((b.Flee ?? 0) != 0 || (b.FleeRunning ?? 0) != 0))
            {
                double d = Dist(a.X, a.Z, view.HeroX, view.HeroZ) / Math.Max(0.05, view.HeroHidden);
                double r = Math.Max(b.Flee ?? 0, _heroSpeed > _p.HeroRun ? (b.FleeRunning ?? 0) : 0) * sense;
                if (d < r)
                {
                    best = (view.HeroX, view.HeroZ, "hero");
                    bd = d;
                }
            }
            if ((b.FleePredator ?? 0) != 0)
            {
                foreach (var q in view.Predators)
                {
                    double d = Dist(a.X, a.Z, q.X, q.Z);
                    if (d < b.FleePredator.Value * sense && d < bd)
                    {
                        best = (q.X, q.Z, "predator");
                        bd = d;
                    }
                }
            }
            return best;
        }

        private void Think(Animal a, FaunaView view, double now, double dt, List<FaunaEvent> events)
        {
            var b = a.B;
            double dHero = view.HeroAlive ? Dist(a.X, a.Z, view.HeroX, view.HeroZ) / Math.Max(0.05, view.HeroHidden) : double.PositiveInfinity;
            double sense = (a.Mode == "rest" ? (b.RestSense ?? 1) : 1) * a.Status.Sight;

            // Мохоспин: герой прямо рядом — в панцирь.
            if (b.HasHide && dHero < b.HideNear.Value && a.Mode != "hide") Hide(a, now, events);

            var threat = ThreatFor(a, view, sense);
            if (threat.From != null && a.Mode != "hide")
            {
                bool was = a.Mode == "flee";
                StartFlee(a, threat.X, threat.Z, now, threat.From, events);
                if (!was) AlarmHerd(a, now, events);
            }
            else if ((b.Notice ?? 0) != 0 && dHero < b.Notice.Value * sense && (a.Mode == "idle" || a.Mode == "graze" || a.Mode == "walk" || a.Mode == "return" || a.Mode == "rest"))
            {
                if (a.Mode != "alert") events.Add(new FaunaEvent { Type = "alert", Animal = a });
                a.Mode = "alert";
                a.Until = now + 2.5;
            }

            switch (a.Mode)
            {
                case "flee":
                    if (now >= a.Until || Dist(a.X, a.Z, a.Tx, a.Tz) > (b.Safe ?? double.PositiveInfinity))
                    {
                        a.Mode = "idle";
                        a.Until = now + Between(a, b.Calm ?? b.Pause);
                        return;
                    }
                    Step(a, a.Tx, a.Tz, b.SpeedRun, dt, true);
                    return;
                case "alert":
                    if (view.HeroAlive) Face(a, view.HeroX, view.HeroZ);
                    if (now >= a.Until) PauseAt(a, now);
                    return;
                case "hide":
                    if (now >= a.Until && dHero >= (b.HideNear ?? 0)) PauseAt(a, now);
                    return;
                case "rest":
                    if (!b.HasRest || _night < b.RestNight.Value) PauseAt(a, now);
                    return;
                case "walk":
                case "return":
                {
                    double d = Dist(a.X, a.Z, a.Tx, a.Tz);
                    if (d < 0.5 || now >= a.Until)
                    {
                        PauseAt(a, now);
                        return;
                    }
                    if (!Step(a, a.Tx, a.Tz, b.SpeedWalk, dt)) PauseAt(a, now); // упёрся — постоит и выберет другое место
                    return;
                }
                default:
                {
                    // idle / graze
                    if (now < a.Until) return;
                    double away = Dist(a.X, a.Z, a.Home[0], a.Home[1]);
                    if (away > b.Roam * 1.5 && a.Leader == null)
                    {
                        // Вожак далеко от дома (после бегства) — стадо идёт домой.
                        a.Mode = "return";
                        a.Tx = a.Home[0];
                        a.Tz = a.Home[1];
                        a.Until = now + 120;
                        return;
                    }
                    var lead = LiveLeader(a);
                    if (lead != null && (lead.Mode == "return" || Dist(a.X, a.Z, lead.X, lead.Z) > (b.Follow ?? double.PositiveInfinity)))
                    {
                        // Отстал от вожака — к нему.
                        a.Mode = lead.Mode == "return" ? "return" : "walk";
                        a.Tx = lead.X;
                        a.Tz = lead.Z;
                        a.Until = now + 30;
                        return;
                    }
                    if (b.HasRest && _night >= b.RestNight.Value && away < b.Roam * 1.5)
                    {
                        a.Mode = "rest";
                        return;
                    }
                    if (Roll(a) < 0.45) PauseAt(a, now);
                    else Wander(a, now);
                    return;
                }
            }
        }

        /// <summary>Существа одного стада не стоят друг в друге.</summary>
        private void Separate()
        {
            for (int i = 0; i < List.Count; i++)
            {
                var a = List[i];
                if (a.Mode == "dead") continue;
                for (int j = i + 1; j < List.Count && List[j].Herd == a.Herd; j++)
                {
                    var o = List[j];
                    if (o.Mode == "dead") continue;
                    double want = 0.9 * (a.Scale + o.Scale);
                    double d = Dist(a.X, a.Z, o.X, o.Z);
                    if (d >= want || d < 1e-6) continue;
                    double push = (want - d) / 2;
                    double ux = (o.X - a.X) / d;
                    double uz = (o.Z - a.Z) / d;
                    if (_ground.CanStep(a.X, a.Z, a.X - ux * push, a.Z - uz * push))
                    {
                        a.X -= ux * push;
                        a.Z -= uz * push;
                    }
                    if (_ground.CanStep(o.X, o.Z, o.X + ux * push, o.Z + uz * push))
                    {
                        o.X += ux * push;
                        o.Z += uz * push;
                    }
                }
            }
        }

        private void Tick(double now, double dt, FaunaView view, List<FaunaEvent> events)
        {
            foreach (var a in List)
            {
                double far = Dist(a.X, a.Z, view.HeroX, view.HeroZ);
                if (a.Mode == "dead")
                {
                    // Туша лежит corpse с; оживает у дома через respawn с, если героя нет рядом.
                    if (now - a.DeadAt >= a.B.Respawn && Dist(a.SpawnX, a.SpawnZ, view.HeroX, view.HeroZ) > a.B.RespawnFar)
                    {
                        Revive(a);
                        events.Add(new FaunaEvent { Type = "respawn", Animal = a });
                    }
                    continue;
                }
                // Далеко от героя и спокойно — стоит (как спящий лагерь врагов).
                if (far > _p.Wake && a.Mode != "flee" && a.States.Count == 0) continue;
                StatusRules.Prune(a.States, now);
                StatusRules.Of(a.States, now, _defs, a.Status);
                if (a.Status.Paused)
                {
                    foreach (var tag in a.States.Tags)
                        if (!(_defs.TryGetValue(tag, out var d) && d.Paused == true)) a.States.Set(tag, a.States.Until(tag) + dt);
                    a.Until += dt;
                    continue;
                }
                if (a.Status.Dps > 0)
                {
                    a.Hp -= a.Status.Dps * dt;
                    a.DotShown += a.Status.Dps * dt;
                    if (a.DotShown >= 1)
                    {
                        double amount = Math.Floor(a.DotShown);
                        a.DotShown -= amount;
                        events.Add(new FaunaEvent { Type = "dot", Animal = a, Amount = amount });
                    }
                    if (a.Hp <= 0)
                    {
                        Die(a, now, "world", events);
                        continue;
                    }
                    // Горит — бежит или прячется.
                    if (a.B.HasHide && a.Mode != "hide") Hide(a, now, events);
                    else if (a.Mode != "flee" && a.B.FleeFor != null)
                    {
                        StartFlee(a, a.X - Math.Sin(a.Yaw), a.Z - Math.Cos(a.Yaw), now, "hurt", events);
                        AlarmHerd(a, now, events);
                    }
                }
                if (!a.Status.Act && a.Mode != "flee") continue; // оглушён — стоит
                Think(a, view, now, dt, events);
            }
            Separate();
            // Мотыльки: герой у края роя — разлетаются, потом собираются.
            var m = _p.Moths;
            for (int i = 0; i < Swarms.Count; i++)
            {
                var w = Swarms[i];
                bool near = view.HeroAlive && Dist(view.HeroX, view.HeroZ, w.X, w.Z) < w.Radius + m.Scatter;
                Scatter[i] += ((near ? 1 : 0) - Scatter[i]) * Math.Min(1, dt * (near ? m.Flee : m.Gather));
            }
        }

        // ---------- снаружи ----------

        /// <summary>Шаг мира существ. dt дробится на шаги не длиннее 0,1 с.</summary>
        public List<FaunaEvent> Update(double now, double dt, FaunaView view)
        {
            var events = new List<FaunaEvent>();
            _night = Nightness(view.Hour ?? 12, _p.Dawn, _p.Dusk);
            _heroSpeed = _heroWas && dt > 0 ? Dist(_heroWasX, _heroWasZ, view.HeroX, view.HeroZ) / dt : 0;
            _heroWas = true;
            _heroWasX = view.HeroX;
            _heroWasZ = view.HeroZ;
            int steps = Math.Max(1, (int)Math.Ceiling(dt / 0.1 - 1e-9));
            double s = dt / steps;
            for (int i = 0; i < steps; i++) Tick(now - dt + s * (i + 1), s, view, events);
            return events;
        }

        /// <summary>
        /// Удар по существу: amount урона из точки (fx, fz). by — hero или predator.
        /// Росолень убегает (и стадо с ним), мохоспин прячется в панцирь (в панцире урон × hide.damage).
        /// </summary>
        public List<FaunaEvent> Hurt(Animal a, double amount, double fx, double fz, double now, string by = "hero")
        {
            var events = new List<FaunaEvent>();
            if (a.Mode == "dead" || amount <= 0) return events;
            double shell = a.Mode == "hide" && a.B.HasHide ? a.B.HideDamage.Value : 1;
            double taken = amount * a.Status.Damage * shell;
            a.Hp -= taken;
            a.HurtUntil = now + a.B.Hurt;
            events.Add(new FaunaEvent { Type = "hurt", Animal = a, Amount = taken });
            if (a.Hp <= 0)
            {
                Die(a, now, by, events);
                return events;
            }
            if (a.B.HasHide) Hide(a, now, events);
            else if (a.B.FleeFor != null)
            {
                bool was = a.Mode == "flee";
                StartFlee(a, fx, fz, now, "hurt", events);
                if (!was) AlarmHerd(a, now, events);
            }
            return events;
        }

        /// <summary>Состояние на существо (из реакции или действия заклинания).</summary>
        public void AddState(Animal a, string tag, double now, double? seconds = null)
        {
            StatusRules.Add(a.States, tag, now, _defs, seconds);
            StatusRules.Of(a.States, now, _defs, a.Status);
        }

        /// <summary>Добыча для хищников: живые существа и туши (пока лежат). Список переиспользуется.</summary>
        public IReadOnlyList<PreyView> Prey(double now)
        {
            _prey.Clear();
            foreach (var a in List)
            {
                if (a.Mode == "dead" && now - a.DeadAt > a.B.Corpse) continue;
                _prey.Add(new PreyView { Id = a.Id, Species = a.Species, X = a.X, Z = a.Z, Dead = a.Mode == "dead" });
            }
            return _prey;
        }

        /// <summary>Лежит ли туша (павший виден corpse с).</summary>
        public bool CorpseShown(Animal a, double now) => a.Mode != "dead" || now - a.DeadAt <= a.B.Corpse;

        public void Reset()
        {
            foreach (var a in List) Revive(a);
            Array.Clear(Scatter, 0, Scatter.Length);
            _heroWas = false;
        }

        // ---------- проверка данных ----------

        /// <summary>Проверка data/creatures.json → behavior (как validateFauna): те же сообщения.</summary>
        /// <param name="enemyOf">Вид → id врага (null — мирный); нет ключа — нет такого вида.</param>
        public static List<string> Validate(FaunaParams p, IReadOnlyDictionary<string, string> enemyOf, ICollection<string> knownTags, ICollection<string> lootTables)
        {
            var problems = new List<string>();
            bool Pos(double x) => x > 0;
            bool Range(double[] r) => r != null && r.Length == 2 && r[0] >= 0 && r[1] >= r[0];
            if (!Pos(p.Wake)) problems.Add("behavior.wake должен быть > 0");
            if (!Range(p.Dawn) || !Range(p.Dusk) || p.Dawn[1] > p.Dusk[0]) problems.Add("behavior.day: dawn и dusk — [начало, конец], рассвет раньше заката");
            foreach (var id in p.SpeciesOrder)
            {
                var b = p.Species[id];
                string where = $"behavior.species.{id}";
                if (!enemyOf.TryGetValue(id, out var enemy)) problems.Add($"{where}: нет такого вида в species");
                else if (!string.IsNullOrEmpty(enemy)) problems.Add($"{where}: враг — его поведение в combat.json");
                if (!Pos(b.Hp)) problems.Add($"{where}: hp должен быть > 0");
                if (!Pos(b.Roam)) problems.Add($"{where}: roam должен быть > 0");
                if (!Pos(b.Corpse)) problems.Add($"{where}: corpse должен быть > 0");
                if (!Pos(b.Respawn)) problems.Add($"{where}: respawn должен быть > 0");
                if (!Pos(b.SpeedWalk) || !Pos(b.SpeedRun)) problems.Add($"{where}: speed.walk и speed.run > 0");
                if (!Range(b.Pause)) problems.Add($"{where}: pause — [от, до]");
                if (!(b.Graze >= 0 && b.Graze <= 1)) problems.Add($"{where}: graze — доля 0…1");
                foreach (var t in b.Tags) if (!knownTags.Contains(t)) problems.Add($"{where}: неизвестная метка {t}");
                if (b.Loot == null || !lootTables.Contains(b.Loot)) problems.Add($"{where}: нет таблицы добычи {b.Loot} в loot.json");
                if (b.FleeFor != null && !Range(b.FleeFor)) problems.Add($"{where}: fleeFor — [от, до]");
                if (b.FleeFor != null && b.Notice.HasValue && b.Flee.HasValue && b.Notice < b.Flee) problems.Add($"{where}: notice меньше flee — существо убежит, не заметив");
                if (b.HasHide && !(b.HideDamage >= 0 && b.HideDamage <= 1)) problems.Add($"{where}: hide.damage — доля 0…1");
            }
            return problems;
        }
    }
}
