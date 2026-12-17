// Головоломки по-настоящему (перенос checkPuzzles из src/world/puzzles.ts): кастует заклинание решения (или бьёт оружием)
// в точку головоломки, ведёт время мира и ищет путь через проход (passage в area.json).
// Решение работает, если путь From → To открылся и стал не длиннее PuzzleDetour × прямая.

using System;
using System.Collections.Generic;
using OpenFW.Spell;

namespace OpenFW.World
{
    public enum SolutionHow { Walk, Spell, Weapon }

    public sealed class SolutionCheck
    {
        public Solution Solution;
        public SolutionHow How = SolutionHow.Walk;
        /// <summary>Проход открылся.</summary>
        public bool Opened;
        /// <summary>Через сколько секунд открылся и сколько держится (бесконечность — дольше, чем смотрели).</summary>
        public double OpenAt, OpenFor;
        /// <summary>Путь From → To, пока открыт, м.</summary>
        public double Length = double.PositiveInfinity;
        /// <summary>Сколько ударов понадобилось (оружие).</summary>
        public int Hits;
        /// <summary>Почему не сработало или не проверялось.</summary>
        public string Why = "";
        /// <summary>Мир в момент, когда проход открыт.</summary>
        public FrozenOverlay Overlay;
    }

    public sealed class PuzzleCheck
    {
        public AreaPoint Puzzle;
        /// <summary>Путь без решения, м; бесконечность — не пройти (или длиннее предела).</summary>
        public double ClosedLength;
        /// <summary>По прямой From → To, м.</summary>
        public double Straight;
        public List<SolutionCheck> Solutions = new List<SolutionCheck>();
    }

    public sealed class Puzzles
    {
        private readonly Area _area;
        private readonly Terrain _t;
        private readonly TerrainParams _p;
        private readonly List<Prop> _props;
        private readonly PropsParams _pp;
        private readonly EffectsParams _ep;
        private readonly MagicKit _kit;

        public Puzzles(Area area, Terrain t, TerrainParams p, List<Prop> props, PropsParams pp, EffectsParams ep, MagicKit kit)
        {
            _area = area;
            _t = t;
            _p = p;
            _props = props;
            _pp = pp;
            _ep = ep;
            _kit = kit;
        }

        /// <summary>Все головоломки области, у которых есть проход.</summary>
        public List<PuzzleCheck> CheckAll()
        {
            var out_ = new List<PuzzleCheck>();
            foreach (var pt in _area.Points) if (pt.Kind == "puzzle" && pt.Passage != null) out_.Add(Check(pt));
            return out_;
        }

        public PuzzleCheck Check(AreaPoint pt)
        {
            Vec2 from = pt.Passage.From, to = pt.Passage.To;
            double straight = Geo.Hypot(to.X - from.X, to.Z - from.Z);
            double limit = straight * _p.PuzzleDetour;
            // Предел поиска с запасом в пару клеток: всё, что длиннее, для проверки равно «не пройти».
            double bound = limit + 4 * _p.WalkStep;
            var check = new PuzzleCheck { Puzzle = pt, Straight = straight, ClosedLength = PassLength(pt.Passage, bound, null) };
            if (pt.Solutions == null) return check;
            foreach (var sol in pt.Solutions)
            {
                if (string.IsNullOrEmpty(sol.Chain) && string.IsNullOrEmpty(sol.Weapon))
                {
                    check.Solutions.Add(new SolutionCheck { Solution = sol, Length = check.ClosedLength, Why = "без магии и оружия: это путь без решения" });
                }
                else check.Solutions.Add(new Trial(this, pt, sol, limit, bound).Run());
            }
            return check;
        }

        private double PassLength(Passage pass, double maxDist, IWalkOverlay overlay)
        {
            var g = new WalkGrid(_area, new Walker(_area, _t, _p, _props, _pp, overlay), _p.WalkStep);
            var r = g.Search(g.CellsNear(pass.From, 1.5), new HashSet<int>(g.CellsNear(pass.To, 1.5)), maxDist);
            return r.Reached < 0 ? double.PositiveInfinity : r.Dist[r.Reached];
        }

        /// <summary>Одна попытка решения: свой мир магии, своё время.</summary>
        private sealed class Trial
        {
            private readonly Puzzles _o;
            private readonly AreaPoint _pt;
            private readonly Vec2 _dir;
            private readonly double _limit, _bound;
            private readonly GroundMagic _m;
            private readonly SolutionCheck _res;
            private int _lastPass = -1;
            private double _lastCheck = double.NegativeInfinity;
            private double _now, _openedAt = -1;

            public Trial(Puzzles o, AreaPoint pt, Solution sol, double limit, double bound)
            {
                _o = o;
                _pt = pt;
                _limit = limit;
                _bound = bound;
                _dir = new Vec2(pt.Pos.X - pt.Passage.From.X, pt.Pos.Z - pt.Passage.From.Z);
                _res = new SolutionCheck { Solution = sol };
                _m = new GroundMagic(o._area, o._t, o._props, o._pp, o._ep, o._kit.React, new[] { o._p.ClimbTag });
            }

            /// <summary>Длина прохода сейчас; null — проходимость не менялась (или проверяли меньше секунды назад).</summary>
            private double? Look(bool force = false)
            {
                if (_m.PassVersion == _lastPass || (!force && _now - _lastCheck < 1)) return null;
                _lastPass = _m.PassVersion;
                _lastCheck = _now;
                return _o.PassLength(_pt.Passage, _bound, _m);
            }

            private void Open(double length)
            {
                _openedAt = _now;
                _res.Length = length;
                _res.Overlay = _m.Snapshot();
            }

            public SolutionCheck Run()
            {
                _res.Why = string.IsNullOrEmpty(_res.Solution.Chain) ? ByWeapon() : BySpell();
                if (_res.Why != "") return _res;
                // Время мира: когда проход открылся и сколько держится.
                double start = _now;
                for (; _now <= start + _o._p.PuzzleWatch; _now += _o._ep.Tick)
                {
                    _m.Tick(_now);
                    double? len = Look();
                    if (!len.HasValue) continue;
                    if (_openedAt < 0 && len.Value <= _limit) Open(len.Value);
                    else if (_openedAt >= 0 && len.Value > _limit)
                    {
                        _res.OpenFor = _now - _openedAt;
                        break;
                    }
                }
                if (_openedAt < 0)
                {
                    _res.Why = "мир изменился, но проход не открылся";
                    return _res;
                }
                _res.Opened = true;
                _res.OpenAt = _openedAt;
                if (_res.OpenFor == 0) _res.OpenFor = double.PositiveInfinity;
                return _res;
            }

            private string BySpell()
            {
                _res.How = SolutionHow.Spell;
                var spell = _o._kit.Impact(_res.Solution.Chain);
                if (spell.Impact == null) return spell.Why;
                _m.Cast(spell.Impact, _pt.Pos, _dir, 0);
                return "";
            }

            /// <summary>Герой подходит к точке вплотную со стороны From и бьёт, пока проход не откроется.</summary>
            private string ByWeapon()
            {
                _res.How = SolutionHow.Weapon;
                var arm = _o._kit.Arm(_res.Solution.Weapon);
                if (arm == null) return $"нет оружия {_res.Solution.Weapon}";
                var w = arm.Weapon;
                double solidR = 0;
                foreach (var pr in _o._props)
                {
                    if (pr.Point == _pt.Id) solidR = Math.Max(solidR, (_o._pp.Kinds.Find(q => q.Id == pr.Kind)?.Radius ?? 0) * pr.Scale);
                }
                double back = (solidR + w.Reach * 0.6) / Math.Max(1, Geo.Hypot(_dir.X, _dir.Z));
                var stand = new Vec2(_pt.Pos.X - _dir.X * back, _pt.Pos.Z - _dir.Z * back);
                for (int hit = 1; hit <= _o._p.MaxHits; hit++)
                {
                    _now = hit * w.SwingTime;
                    _m.Strike(stand, _dir, w.Reach, w.Arc, tags => arm.Hit(tags), _now);
                    double? len = Look(true);
                    if (!len.HasValue || len.Value > _limit) continue;
                    _res.Hits = hit;
                    Open(len.Value);
                    return "";
                }
                return $"не открылось за {_o._p.MaxHits} ударов ({w.Name})";
            }
        }
    }
}
