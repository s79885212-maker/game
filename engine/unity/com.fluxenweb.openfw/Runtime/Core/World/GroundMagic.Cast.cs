// Заклинание и удар оружием по месту — вторая часть GroundMagic (cast и strike из src/world/effects.ts).

using System;
using System.Collections.Generic;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Что изменилось: «Лес — Горит: 12 клеток».</summary>
    public sealed class GroundChange
    {
        public string What, State;
        public int Count;
    }

    public sealed class ImpactReport
    {
        /// <summary>Во что попали в центре: имя объекта или поверхности; метки места до изменения.</summary>
        public string Surface;
        public List<string> Tags;
        public bool Object;
        /// <summary>Реакции заклинания (удара) с местом и объектами, без повторов.</summary>
        public List<TagReaction> Reactions = new List<TagReaction>();
        public List<GroundChange> Changes = new List<GroundChange>();

        internal void Saw(List<TagReaction> found)
        {
            foreach (var r in found) if (!Reactions.Exists(x => x.Id == r.Id)) Reactions.Add(r);
        }

        internal void Changed(string what, string state)
        {
            var c = Changes.Find(x => x.What == what && x.State == state);
            if (c == null) Changes.Add(c = new GroundChange { What = what, State = state });
            c.Count++;
        }
    }

    public sealed partial class GroundMagic
    {
        private static readonly List<TagReaction> NoReactions = new List<TagReaction>();

        /// <summary>Место попадания: круг или полоса вдоль направления от мага.</summary>
        private readonly struct Shape
        {
            private readonly Vec2 _at;
            private readonly bool _strip;
            private readonly double _ux, _uz, _r, _halfLength, _halfWidth;
            /// <summary>Габарит — для перебора клеток и объектов.</summary>
            public readonly double Extent;

            public Shape(ShapeDef def, Vec2 at, Vec2 dir)
            {
                _at = at;
                double len = Geo.Hypot(dir.X, dir.Z);
                _ux = len > 1e-6 ? dir.X / len : 0;
                _uz = len > 1e-6 ? dir.Z / len : 1;
                _strip = def.Length.HasValue;
                _halfLength = (def.Length ?? 0) / 2;
                _halfWidth = (def.Width ?? 1) / 2;
                _r = def.Radius ?? 1;
                Extent = _strip ? Geo.Hypot(_halfLength, _halfWidth) : _r;
            }

            public bool Has(double x, double z, double margin = 0)
            {
                double dx = x - _at.X, dz = z - _at.Z;
                if (!_strip) return Geo.Hypot(dx, dz) <= _r + margin;
                return Math.Abs(dx * _ux + dz * _uz) <= _halfLength + margin && Math.Abs(-dx * _uz + dz * _ux) <= _halfWidth + margin;
            }
        }

        /// <summary>Метки заклинания снимают состояние (вода тушит огонь)?</summary>
        private bool Ends(int s, List<string> tags) => s != 0 && State(s).EndsWith.Exists(tags.Contains);

        /// <summary>Состояние из реакций: первое, которое не запрещено метками места и ещё не стоит; 0 — никакое.</summary>
        private int StateFrom(List<TagReaction> first, List<TagReaction> then, List<string> placeTags, int current)
        {
            for (int k = 0; k < first.Count + then.Count; k++)
            {
                var r = k < first.Count ? first[k] : then[k - first.Count];
                if (!_byReaction.TryGetValue(r.Id, out int s) || s == current) continue;
                if (!State(s).BlockedBy.Exists(placeTags.Contains)) return s;
            }
            return 0;
        }

        /// <summary>Отчёт с центром попадания: «твёрдый» объект рядом или земля.</summary>
        private ImpactReport ReportAt(Vec2 at)
        {
            var pr = _index.SolidAt(_kinds, at.X, at.Z, 0.6, _solidReach, p => KindNow(_propNo[p]));
            if (pr != null)
            {
                int i = _propNo[pr];
                return new ImpactReport { Surface = KindNow(i).Name, Tags = PropTagsOf(i), Object = true };
            }
            int c = CellOf(at.X, at.Z);
            var surface = _area.Surfaces[c < 0 ? 0 : _cellSurface[c]];
            return new ImpactReport { Surface = surface.Name, Tags = c < 0 ? new List<string>(surface.Tags) : CellTags(c) };
        }

        /// <summary>Заклинание попало в точку at; dir — направление от мага (для полосы «стены»).</summary>
        public ImpactReport Cast(WorldImpact spell, Vec2 at, Vec2 dir, double now)
        {
            Tick(now);
            var shape = new Shape(Params.Shape(spell.Geometry), at, dir);
            var report = ReportAt(at);

            double r = shape.Extent;
            int x0 = (int)Math.Max(0, Math.Floor((at.X - r) / _cell)), x1 = (int)Math.Min(N - 1, Math.Floor((at.X + r) / _cell));
            int z0 = (int)Math.Max(0, Math.Floor((at.Z - r) / _cell)), z1 = (int)Math.Min(N - 1, Math.Floor((at.Z + r) / _cell));
            for (int iz = z0; iz <= z1; iz++)
            {
                for (int ix = x0; ix <= x1; ix++)
                {
                    if (shape.Has((ix + 0.5) * _cell, (iz + 0.5) * _cell)) CastCell(ix + iz * N, spell, now, report);
                }
            }

            // Объекты: центр внутри формы (с запасом на толщину ствола).
            foreach (var pr in _index.Near(at.X, at.Z, r + _solidReach))
            {
                int i = _propNo[pr];
                var k = KindNow(i);
                if (k == null || !shape.Has(pr.X, pr.Z, k.Radius * pr.Scale)) continue;
                HitProp(i, spell.Tags, tags => _react(spell.Tags, tags), spell.Reactions, spell.Power, now, report);
            }
            return report;
        }

        private void CastCell(int i, WorldImpact spell, double now, ImpactReport report)
        {
            if (Ends(CellStateNo(i), spell.Tags)) SetCell(i, 0, now, 0);
            var tags = CellTags(i);
            var cross = _react(spell.Tags, tags);
            report.Saw(cross);
            int before = CellStateNo(i);
            int s = StateFrom(cross, spell.Reactions, tags, before);
            if (s == 0) return;
            // Своё вещество заклинания (а не реакция с местом) живёт, пока держится энергия.
            bool own = s != StateFrom(cross, NoReactions, tags, before);
            SetCell(i, s, now, State(s).Spread?.Steps ?? 0, own ? now + spell.Lasts : (double?)null);
            report.Changed(_area.Surfaces[_cellSurface[i]].Name, State(s).Name);
        }

        /// <summary>
        /// Удар оружием по объектам перед героем: не дальше reach и в пределах arcDeg градусов от dir.
        /// hit(метки объекта) → урон и реакции удара (KitWeapon.Hit, MoveUse.Hit).
        /// </summary>
        public ImpactReport Strike(Vec2 at, Vec2 dir, double reach, double arcDeg, Func<List<string>, StrikeResult> hit, double now)
        {
            Tick(now);
            var report = new ImpactReport { Surface = "", Tags = new List<string>() };
            double len = Geo.Hypot(dir.X, dir.Z);
            if (len == 0) len = 1;
            double half = ((arcDeg / 2) * Math.PI) / 180;
            foreach (var pr in _index.Near(at.X, at.Z, reach + _solidReach))
            {
                int i = _propNo[pr];
                var k = KindNow(i);
                if (k == null || k.Radius <= 0) continue;
                double dx = pr.X - at.X, dz = pr.Z - at.Z;
                double d = Geo.Hypot(dx, dz);
                if (d - k.Radius * pr.Scale > reach) continue;
                // Ствол толще, чем угол удара: проверяем ближайший край, а не центр.
                double slack = Math.Atan2(k.Radius * pr.Scale, Math.Max(d, 0.01));
                if (d > 0.3 && Math.Acos(Math.Max(-1, Math.Min(1, (dx * dir.X + dz * dir.Z) / (d * len)))) > half + slack) continue;
                var tags = PropTagsOf(i);
                if (!report.Object)
                {
                    report.Object = true;
                    report.Surface = k.Name;
                    report.Tags = tags;
                }
                var res = hit(tags);
                HitProp(i, res.Tags, t => hit(t).Reactions, NoReactions, res.Damage, now, report);
            }
            return report;
        }

        /// <summary>
        /// Заклинание или удар по объекту: до двух проходов. Первый — реакции с метками объекта и реакции внутри заклинания;
        /// объект получил состояние — второй, с новыми метками: лёд делает заросли хрупкими, и удар их раскалывает.
        /// </summary>
        private void HitProp(int i, List<string> tags, Func<List<string>, List<TagReaction>> reactionsWith, List<TagReaction> own, double damage, double now, ImpactReport report)
        {
            for (int pass = 0; pass < 2; pass++)
            {
                if (KindNow(i) == null) return;
                if (Ends(_propState[i], tags)) SetProp(i, 0, now);
                var propTags = PropTagsOf(i);
                var cross = reactionsWith(propTags);
                report.Saw(cross);
                int s = StateFrom(cross, pass == 0 ? own : NoReactions, propTags, _propState[i]);
                if (s == 0) break;
                string name = KindNow(i).Name;
                SetProp(i, s, now, State(s).Spread?.Steps ?? 0);
                report.Changed(name, State(s).Name);
            }
            if (!(damage > 0) || KindNow(i) == null || double.IsPositiveInfinity(_propHp[i])) return;
            _propHp[i] -= damage;
            if (_propHp[i] > 0) return;
            string broke = KindNow(i).Name;
            SetProp(i, _stateNo.TryGetValue(Params.Broken ?? "", out int b) ? b : 0, now);
            report.Changed(broke, _propState[i] != 0 ? State(_propState[i]).Name : "");
        }
    }
}
