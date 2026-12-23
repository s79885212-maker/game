// Правило шага (перенос makeWalker из src/world/walk.ts) — одно на героя, врагов, существ и проверку путей:
//   • не за край области; не внутрь «твёрдого» объекта (если уже внутри — можно только отходить);
//   • не в воду глубже WadeDepth (из глубокой — только туда, где мельче);
//   • вверх — только по земле не круче WalkableSlope; вниз — можно всегда;
//   • герой прыгает (уступ до JumpHeight с ровным верхом) и лазает у метки ClimbTag; враги — нет;
//   • магия меняет правило через IWalkOverlay: лёд и корни держат над водой, сгоревшие заросли не мешают.

using System;
using System.Collections.Generic;

namespace OpenFW.World
{
    /// <summary>Как магия меняет ходьбу: живой мир (GroundMagic) или его снимок (FrozenOverlay).</summary>
    public interface IWalkOverlay
    {
        /// <summary>Держит ли место героя над водой (лёд, корни).</summary>
        bool HoldsAt(double x, double z);
        /// <summary>Есть ли у места метка (лоза, груда камней дают ClimbTag).</summary>
        bool HasTag(double x, double z, string tag);
        /// <summary>Вид объекта сейчас: unchanged — если магия его не трогала, null — объекта нет.</summary>
        PropKind KindOf(Prop pr, PropKind unchanged);
    }

    public sealed class Walker
    {
        private readonly Terrain _t;
        private readonly TerrainParams _p;
        private readonly IWalkOverlay _overlay;
        private readonly Dictionary<string, PropKind> _kinds = new Dictionary<string, PropKind>();
        private readonly PropIndex _index, _climbIndex;
        private readonly Func<Prop, PropKind> _kindOf;
        private readonly double _maxRise, _reach, _heroRadius, _climbReach;
        private readonly bool _anyProps, _anyClimbProps, _anyClimbSurface;
        private readonly bool[] _climbSurface;
        private readonly List<Prop> _near = new List<Prop>();

        /// <summary>Край играбельной части: от Min до Max по обеим осям.</summary>
        public double Min { get; }
        public double Max { get; }

        public Walker(Area area, Terrain t, TerrainParams p, List<Prop> props = null, PropsParams pp = null, IWalkOverlay overlay = null)
        {
            _t = t;
            _p = p;
            _overlay = overlay;
            Min = area.Border.Width;
            Max = area.Size - area.Border.Width;
            _maxRise = Math.Tan((p.WalkableSlope * Math.PI) / 180);
            props = props ?? new List<Prop>();
            if (pp != null)
            {
                foreach (var k in pp.Kinds) _kinds[k.Id] = k;
                _reach = PropPlacer.MaxSolidRadius(pp);
                _heroRadius = pp.HeroRadius;
            }
            _index = new PropIndex(props);
            _anyProps = props.Count > 0;
            _kindOf = KindNow;

            // Лазание: метка у поверхности, у состояния места (overlay) или у объекта ближе ClimbReach.
            _climbSurface = new bool[area.Surfaces.Count];
            for (int i = 0; i < _climbSurface.Length; i++)
            {
                _climbSurface[i] = area.Surfaces[i].Tags.Contains(p.ClimbTag);
                _anyClimbSurface |= _climbSurface[i];
            }
            foreach (var k in _kinds.Values) if (k.Tags.Contains(p.ClimbTag)) _climbReach = Math.Max(_climbReach, k.Radius + (k.Climb ?? p.ClimbReach));
            // Объект может стать лазучим от магии (дверь открылась) — тогда смотрим все объекты рядом, иначе только лазучие.
            var climb = overlay != null ? props : props.FindAll(pr => _kinds.TryGetValue(pr.Kind, out var k) && k.Tags.Contains(p.ClimbTag));
            _climbIndex = overlay != null ? _index : new PropIndex(climb);
            _anyClimbProps = climb.Count > 0;
        }

        private PropKind KindNow(Prop pr)
        {
            _kinds.TryGetValue(pr.Kind, out var k);
            return _overlay != null ? _overlay.KindOf(pr, k) : k;
        }

        private Prop Solid(double x, double z) => _anyProps ? _index.SolidAt(_kinds, x, z, _heroRadius, _reach, _kindOf) : null;

        /// <summary>Глубина воды над дном (0 — суша или вода держит героя).</summary>
        private double Depth(double x, double z)
        {
            double? w = _t.WaterAt(x, z);
            if (!w.HasValue || (_overlay != null && _overlay.HoldsAt(x, z))) return 0;
            return w.Value - _t.HeightAt(x, z);
        }

        private bool Deep(double x, double z) => Depth(x, z) > _p.WadeDepth;

        /// <summary>Высота, по которой идут: на льду и корнях — уровень воды, иначе земля.</summary>
        public double Ground(double x, double z)
        {
            double h = _t.HeightAt(x, z);
            if (_overlay == null || !_overlay.HoldsAt(x, z)) return h;
            double? w = _t.WaterAt(x, z);
            return w.HasValue ? Math.Max(h, w.Value) : h;
        }

        private bool Inside(double x, double z) => x >= Min && x <= Max && z >= Min && z <= Max;

        private bool PropClimb(double x, double z)
        {
            if (!_anyClimbProps) return false;
            _climbIndex.Near(x, z, _climbReach + 1, _near);
            foreach (var pr in _near)
            {
                var k = KindNow(pr);
                if (k != null && k.Tags.Contains(_p.ClimbTag) && Geo.Hypot(x - pr.X, z - pr.Z) <= k.Radius * pr.Scale + (k.Climb ?? _p.ClimbReach)) return true;
            }
            return false;
        }

        /// <summary>Можно ли тут лезть вверх (метка ClimbTag у места или объекта рядом).</summary>
        public bool Climbable(double x, double z) =>
            (_anyClimbSurface && _climbSurface[_t.SurfaceAt(x, z)]) || (_overlay != null && _overlay.HasTag(x, z, _p.ClimbTag)) || PropClimb(x, z);

        /// <summary>Крутизна склона в точке (тангенс): разности высот на ±SlopeProbe/2 по обеим осям.</summary>
        private double Steepness(double x, double z)
        {
            double half = _p.SlopeProbe / 2;
            return Geo.Hypot(Ground(x + half, z) - Ground(x - half, z), Ground(x, z + half) - Ground(x, z - half)) / _p.SlopeProbe;
        }

        /// <summary>Можно ли стоять: внутри области, не в объекте, не глубоко в воде.</summary>
        public bool CanStand(double x, double z) => Inside(x, z) && Solid(x, z) == null && !Deep(x, z);

        /// <summary>Ближайшее к точке место, где можно стоять, не дальше reach м; нет такого — сама точка (standNear в web/valley.js).</summary>
        public Vec2 StandNear(double x, double z, double reach = 15)
        {
            for (double r = 0; r <= reach; r += 0.5)
            {
                int n = Math.Max(1, (int)Math.Ceiling((2 * Math.PI * r) / 0.5));
                for (int i = 0; i < n; i++)
                {
                    double a = ((double)i / n) * Math.PI * 2;
                    double px = x + Math.Cos(a) * r, pz = z + Math.Sin(a) * r;
                    if (CanStand(px, pz)) return new Vec2(px, pz);
                }
            }
            return new Vec2(x, z);
        }

        /// <summary>
        /// Можно ли шагнуть из (fx, fz) в (tx, tz). hero — шагает герой: он лазает там, где можно;
        /// airborne — герой в прыжке: берёт уступ до JumpHeight.
        /// </summary>
        public bool CanStep(double fx, double fz, double tx, double tz, bool hero = false, bool airborne = false)
        {
            if (!Inside(tx, tz)) return false;
            var blocker = Solid(tx, tz);
            if (blocker != null && Geo.Hypot(tx - blocker.X, tz - blocker.Z) <= Geo.Hypot(fx - blocker.X, fz - blocker.Z)) return false;
            if (Deep(tx, tz) && (!Deep(fx, fz) || Depth(tx, tz) > Depth(fx, fz))) return false;
            double run = Geo.Hypot(tx - fx, tz - fz);
            if (run == 0) return true;
            double k = _p.SlopeProbe / run;
            double px = fx + (tx - fx) * k, pz = fz + (tz - fz) * k;
            double rise = Ground(px, pz) - Ground(fx, fz);
            if (rise <= 0) return true;
            if (rise / _p.SlopeProbe <= _maxRise && Steepness(tx, tz) <= _maxRise) return true;
            if (!hero) return false;
            if (Climbable(fx, fz) || Climbable(tx, tz)) return true;
            // Прыжок: уступ не выше JumpHeight, а там, куда приземлился (SlopeProbe вперёд), — ровно.
            return airborne && rise <= _p.JumpHeight && Steepness(px, pz) <= _maxRise;
        }

        /// <summary>
        /// Дойдёт ли тот, кто дороги не ищет (враг: идёт прямо, упёрся — в обход под ±45° и ±90°), из (fx, fz) до (tx, tz):
        /// greedyReach из walk.ts. Топчется на месте 12 шагов подряд или упёрся совсем — не дойдёт.
        /// </summary>
        public bool GreedyReach(double fx, double fz, double tx, double tz, double step = 1)
        {
            double x = fx, z = fz;
            double best = Geo.Hypot(tx - x, tz - z);
            int idle = 0;
            double limit = (best / step) * 3 + 20;
            for (int i = 0; i < limit; i++)
            {
                double len = Geo.Hypot(tx - x, tz - z);
                if (len < step * 2) return true;
                double dx = ((tx - x) / len) * step, dz = ((tz - z) / len) * step;
                bool moved = false;
                foreach (double turn in Enemies.Turns)
                {
                    double c = Math.Cos(turn), s = Math.Sin(turn);
                    double nx = x + dx * c - dz * s, nz = z + dx * s + dz * c;
                    if (!CanStep(x, z, nx, nz)) continue;
                    x = nx;
                    z = nz;
                    moved = true;
                    break;
                }
                if (!moved) return false;
                double d = Geo.Hypot(tx - x, tz - z);
                if (d < best - step / 2)
                {
                    best = d;
                    idle = 0;
                }
                else if (++idle > 12) return false;
            }
            return false;
        }
    }
}
