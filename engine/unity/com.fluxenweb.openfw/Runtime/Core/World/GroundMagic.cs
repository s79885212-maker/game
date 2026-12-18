// Магия меняет мир (перенос createWorldMagic из src/world/effects.ts): клетки земли и объекты получают состояния из реакций —
// горит, лёд, корни, пепелище. Всё временно: состояние держится Duration секунд и переходит в Then. Огонь ползёт к соседям
// с меткой из Spread.Into, не дальше Steps клеток от места попадания. Случайность — от клетки, шага и seed: повторяемо.
// Числа — data/effects.json. Касты и удары — GroundMagic.Cast.cs; имя WorldMagic в TS, здесь — чтобы не путать с MagicWorldRules.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Реакции двух наборов меток (MagicKit.React).</summary>
    public delegate List<TagReaction> ReactFn(IEnumerable<string> a, IEnumerable<string> b);

    public sealed partial class GroundMagic : IWalkOverlay
    {
        private static readonly List<string> NoTags = new List<string>();

        private readonly Area _area;
        private readonly ReactFn _react;
        private readonly double _cell;
        private readonly List<WorldStateDef> _states;
        private readonly Dictionary<string, int> _stateNo = new Dictionary<string, int>();
        /// <summary>Реакция → номер состояния, которое она создаёт.</summary>
        private readonly Dictionary<string, int> _byReaction = new Dictionary<string, int>();
        /// <summary>Чем состояние меняет ходьбу: держит над водой или даёт метку лазания (номер состояния → ключ).</summary>
        private readonly string[] _passKey;

        private readonly GroundCells _cells = new GroundCells();
        /// <summary>Поверхность клетки — по её центру.</summary>
        private readonly byte[] _cellSurface;

        private readonly Dictionary<string, PropKind> _kinds = new Dictionary<string, PropKind>();
        private readonly List<Prop> _props;
        private readonly Dictionary<Prop, int> _propNo = new Dictionary<Prop, int>();
        private readonly int[] _propState;
        private readonly double[] _propUntil, _propHp;
        private readonly List<int> _activeProps = new List<int>();
        private readonly PropIndex _index;
        private readonly double _solidReach;
        private Func<Prop, PropKind> _kindOf;

        private double _lastTick;
        private int _step;
        private readonly List<int> _work = new List<int>();
        private readonly List<Prop> _near = new List<Prop>();

        public EffectsParams Params { get; }
        /// <summary>Клеток по стороне: клетка i — (i % N, i / N).</summary>
        public int N { get; }
        /// <summary>Растёт при любом изменении земли — пора перерисовать пятна.</summary>
        public int Version { get; private set; }
        /// <summary>Растёт при изменении объектов (состояние, вид).</summary>
        public int PropVersion { get; private set; }
        /// <summary>Растёт, когда меняется проходимость (лёд, корни, исчезнувший объект).</summary>
        public int PassVersion { get; private set; }
        /// <summary>Сколько клеток изменено.</summary>
        public int ActiveCells => _cells.Count;
        /// <summary>Номера изменённых объектов в Props, в порядке изменения.</summary>
        public IReadOnlyList<int> ActiveProps => _activeProps;
        public IReadOnlyList<Prop> Props => _props;

        /// <summary>passTags — метки, от которых зависит ходьба (terrain.json → climb.tag): с ними растёт PassVersion.</summary>
        public GroundMagic(Area area, Terrain t, List<Prop> props, PropsParams pp, EffectsParams ep, ReactFn react, IReadOnlyList<string> passTags = null)
        {
            _area = area;
            _react = react;
            Params = ep;
            _cell = ep.Cell;
            _states = ep.States;
            N = (int)Math.Ceiling(area.Size / _cell);

            _passKey = new string[_states.Count + 1];
            _passKey[0] = "";
            for (int k = 0; k < _states.Count; k++)
            {
                var s = _states[k];
                _stateNo[s.Id] = k + 1;
                foreach (var r in s.From) _byReaction[r] = k + 1;
                _passKey[k + 1] = (s.Holds ? "h" : "") + string.Join(",", (passTags ?? NoTags).Where(s.Add.Contains));
            }

            _cellSurface = new byte[N * N];
            for (int iz = 0; iz < N; iz++)
            {
                for (int ix = 0; ix < N; ix++) _cellSurface[ix + iz * N] = (byte)t.SurfaceAt((ix + 0.5) * _cell, (iz + 0.5) * _cell);
            }

            foreach (var k in pp.Kinds) _kinds[k.Id] = k;
            _props = props;
            _propState = new int[props.Count];
            _propUntil = new double[props.Count];
            _propHp = new double[props.Count];
            for (int i = 0; i < props.Count; i++)
            {
                _propNo[props[i]] = i;
                _propHp[i] = BaseKind(i)?.Hp ?? double.PositiveInfinity;
            }
            _index = new PropIndex(props);
            _solidReach = PropPlacer.MaxSolidRadius(pp);
        }

        // ---------- метки ----------

        private WorldStateDef State(int no) => _states[no - 1];
        private int CellStateNo(int i) => _cells.TryGet(i, out var c) ? c.State : 0;

        private List<string> WithState(List<string> tags, int s)
        {
            if (s == 0) return new List<string>(tags);
            var def = State(s);
            var out_ = tags.FindAll(t => !def.Remove.Contains(t));
            foreach (var t in def.Add) if (!out_.Contains(t)) out_.Add(t);
            return out_;
        }

        private List<string> CellTags(int i) => WithState(_area.Surfaces[_cellSurface[i]].Tags, CellStateNo(i));

        private bool CellHas(int i, int s, string tag)
        {
            if (s != 0 && State(s).Add.Contains(tag)) return true;
            return _area.Surfaces[_cellSurface[i]].Tags.Contains(tag) && !(s != 0 && State(s).Remove.Contains(tag));
        }

        /// <summary>Есть ли у клетки хотя бы одна из меток — без создания списков (горячий путь).</summary>
        private bool CellHasAny(int i, IReadOnlyList<string> tags)
        {
            int s = CellStateNo(i);
            for (int k = 0; k < tags.Count; k++) if (CellHas(i, s, tags[k])) return true;
            return false;
        }

        private PropKind BaseKind(int i) => _kinds.TryGetValue(_props[i].Kind, out var k) ? k : null;

        /// <summary>Вид объекта с учётом состояния; null — объекта нет.</summary>
        private PropKind KindNow(int i)
        {
            var k = BaseKind(i);
            if (_propState[i] == 0 || k?.Becomes == null) return k;
            string id = State(_propState[i]).Id;
            foreach (var b in k.Becomes)
            {
                if (b.Key != id) continue;
                return b.Value == "" ? null : _kinds.TryGetValue(b.Value, out var to) ? to : k;
            }
            return k;
        }

        private List<string> PropTagsOf(int i) => WithState(KindNow(i)?.Tags ?? NoTags, _propState[i]);

        private int CellOf(double x, double z)
        {
            double ix = Math.Floor(x / _cell), iz = Math.Floor(z / _cell);
            return ix >= 0 && iz >= 0 && ix < N && iz < N ? (int)ix + (int)iz * N : -1;
        }

        // ---------- состояния ----------

        private void SetCell(int i, int s, double now, int left, double? until = null)
        {
            int before = CellStateNo(i);
            if (s != 0)
            {
                var def = State(s);
                _cells.Set(new GroundCell { Index = i, State = s, Until = until ?? now + def.Duration, Next = now + (def.Spread?.Every ?? 0), Left = left });
            }
            else _cells.Remove(i);
            Version++;
            if (_passKey[before] != _passKey[s]) PassVersion++;
        }

        /// <summary>
        /// Состояние объекта. left — запас распространения: горящее дерево поджигает землю под собой с тем же запасом,
        /// поэтому пожар не уходит через лес дальше Steps клеток от попадания.
        /// </summary>
        private void SetProp(int i, int s, double now, int left = 0)
        {
            var before = KindNow(i);
            _propState[i] = s;
            if (s != 0)
            {
                var def = State(s);
                _propUntil[i] = now + def.Duration;
                if (!_activeProps.Contains(i)) _activeProps.Add(i);
                if (def.Spread != null && left > 0) IgniteAround(i, s, def, now, left);
            }
            else
            {
                _activeProps.Remove(i);
                _propHp[i] = BaseKind(i)?.Hp ?? double.PositiveInfinity; // вернулся — с полной прочностью
            }
            PropVersion++;
            if (KindNow(i) != before) PassVersion++;
        }

        /// <summary>Горящий объект поджигает землю под собой и вокруг ствола — так огонь с зарослей уходит в лес.</summary>
        private void IgniteAround(int i, int s, WorldStateDef def, double now, int left)
        {
            var pr = _props[i];
            double r = BaseKind(i).Radius * pr.Scale + _cell;
            for (double z = pr.Z - r; z <= pr.Z + r; z += _cell)
            {
                for (double x = pr.X - r; x <= pr.X + r; x += _cell)
                {
                    int c = CellOf(x, z);
                    if (c < 0 || CellStateNo(c) != 0 || Geo.Hypot(x - pr.X, z - pr.Z) > r) continue;
                    if (CellHasAny(c, def.Spread.Into) && !CellHasAny(c, def.BlockedBy)) SetCell(c, s, now, left);
                }
            }
        }

        // ---------- время ----------

        /// <summary>Время вперёд: окончания состояний и распространение. true — что-то изменилось.</summary>
        public bool Tick(double now)
        {
            // Долгий перерыв (игра была свёрнута) — догоняем не больше минуты, чтобы не подвиснуть.
            if (now - _lastTick > 60) _lastTick = now - 60;
            bool changed = false;
            while (_lastTick + Params.Tick <= now)
            {
                _lastTick += Params.Tick;
                _step++;
                if (_cells.Count > 0 || _activeProps.Count > 0) changed |= StepAt(_lastTick);
            }
            return changed;
        }

        private bool StepAt(double t)
        {
            bool changed = false;
            _cells.CopyTo(_work);
            foreach (int i in _work)
            {
                if (!_cells.TryGet(i, out var cell)) continue;
                var def = State(cell.State);
                if (cell.Until <= t)
                {
                    SetCell(i, def.Then != null ? _stateNo[def.Then] : 0, t, 0);
                    changed = true;
                    continue;
                }
                if (def.Spread == null || cell.Left == 0 || t < cell.Next) continue;
                cell.Next += def.Spread.Every;
                _cells.Set(cell);
                changed |= SpreadFrom(cell, def, t);
            }
            _work.Clear();
            _work.AddRange(_activeProps);
            foreach (int i in _work)
            {
                if (_propUntil[i] > t) continue;
                var def = State(_propState[i]);
                SetProp(i, def.Then != null ? _stateNo[def.Then] : 0, t);
                changed = true;
            }
            return changed;
        }

        private bool SpreadFrom(GroundCell cell, WorldStateDef def, double t)
        {
            bool changed = false;
            int i = cell.Index, ix = i % N, iz = i / N;
            for (int d = 0; d < 4; d++)
            {
                // Порядок соседей: восток, запад, юг, север.
                int jx = ix + (d == 0 ? 1 : d == 1 ? -1 : 0), jz = iz + (d == 2 ? 1 : d == 3 ? -1 : 0);
                if (jx < 0 || jz < 0 || jx >= N || jz >= N) continue;
                int j = jx + jz * N;
                if (CellStateNo(j) != 0 || !CellHasAny(j, def.Spread.Into) || CellHasAny(j, def.BlockedBy)) continue;
                if (Noise.Hash(j, _step, Params.Seed) >= def.Spread.Chance) continue;
                SetCell(j, cell.State, t, cell.Left - 1);
                changed = true;
            }
            // Огонь с земли перекидывается на деревья и заросли в клетке.
            double cx = (ix + 0.5) * _cell, cz = (iz + 0.5) * _cell;
            _index.Near(cx, cz, _cell, _near);
            foreach (var pr in _near)
            {
                int p = _propNo[pr];
                if (_propState[p] != 0 || Math.Abs(pr.X - cx) > _cell / 2 || Math.Abs(pr.Z - cz) > _cell / 2) continue;
                var k = KindNow(p);
                if (k == null || !def.Spread.Into.Exists(k.Tags.Contains)) continue;
                SetProp(p, cell.State, t, cell.Left - 1);
                changed = true;
            }
            return changed;
        }

        /// <summary>Всё как было.</summary>
        public void Reset()
        {
            _cells.CopyTo(_work);
            foreach (int i in _work) SetCell(i, 0, _lastTick, 0);
            _work.Clear();
            _work.AddRange(_activeProps);
            foreach (int i in _work) SetProp(i, 0, _lastTick);
        }

        // ---------- вопросы о мире ----------

        /// <summary>Метки места: поверхность и состояние; за краем карты — пусто.</summary>
        public List<string> TagsAt(double x, double z)
        {
            int c = CellOf(x, z);
            return c < 0 ? new List<string>() : CellTags(c);
        }

        /// <summary>Состояние места; null — нет.</summary>
        public WorldStateDef StateAt(double x, double z)
        {
            int c = CellOf(x, z);
            int s = c < 0 ? 0 : CellStateNo(c);
            return s == 0 ? null : State(s);
        }

        /// <summary>Что место делает со стоящим на нём; null — безвредно.</summary>
        public Harm HarmAt(double x, double z) => StateAt(x, z)?.Harm;

        public bool HoldsAt(double x, double z) => StateAt(x, z)?.Holds ?? false;

        public bool HasTag(double x, double z, string tag)
        {
            int c = CellOf(x, z);
            return c >= 0 && CellHas(c, CellStateNo(c), tag);
        }

        /// <summary>Есть ли у места хотя бы одна из меток.</summary>
        public bool HasAnyTag(double x, double z, IReadOnlyList<string> tags)
        {
            int c = CellOf(x, z);
            return c >= 0 && CellHasAny(c, tags);
        }

        public PropKind KindOf(Prop pr, PropKind unchanged) => _propNo.TryGetValue(pr, out int i) ? KindNow(i) : unchanged;

        /// <summary>«Твёрдый» сейчас объект, до края которого от точки меньше extra; null — нет.</summary>
        public Prop SolidNear(double x, double z, double extra) => _index.SolidAt(_kinds, x, z, extra, _solidReach, _kindOf ??= p => KindNow(_propNo[p]));

        /// <summary>Состояние объекта; null — нет (или объект не из этого мира).</summary>
        public WorldStateDef PropState(Prop pr) => _propNo.TryGetValue(pr, out int i) && _propState[i] != 0 ? State(_propState[i]) : null;

        /// <summary>Метки объекта сейчас (вид и состояние).</summary>
        public List<string> PropTags(Prop pr) => _propNo.TryGetValue(pr, out int i) ? PropTagsOf(i) : new List<string>();

        /// <summary>Изменённые клетки по порядку: номер клетки и номер состояния (Params.States[номер − 1]) — для отрисовки.</summary>
        public void CopyCells(List<(int cell, int state)> out_)
        {
            out_.Clear();
            _cells.CopyTo(_work);
            foreach (int i in _work) out_.Add((i, CellStateNo(i)));
        }

        /// <summary>Снимок для проверки пути: мир дальше живёт сам.</summary>
        public FrozenOverlay Snapshot()
        {
            var cells = new Dictionary<int, WorldStateDef>();
            _cells.CopyTo(_work);
            foreach (int i in _work) cells[i] = State(CellStateNo(i));
            var kinds = new Dictionary<Prop, PropKind>();
            foreach (int i in _activeProps) kinds[_props[i]] = KindNow(i);
            return new FrozenOverlay(_cell, N, cells, kinds);
        }
    }

    /// <summary>Что держит героя, где можно лезть и какие объекты изменились — копия на момент снимка.</summary>
    public sealed class FrozenOverlay : IWalkOverlay
    {
        private readonly double _cell;
        private readonly int _n;
        private readonly Dictionary<int, WorldStateDef> _cells;
        private readonly Dictionary<Prop, PropKind> _kinds;

        internal FrozenOverlay(double cell, int n, Dictionary<int, WorldStateDef> cells, Dictionary<Prop, PropKind> kinds)
        {
            _cell = cell;
            _n = n;
            _cells = cells;
            _kinds = kinds;
        }

        private WorldStateDef At(double x, double z)
        {
            double ix = Math.Floor(x / _cell), iz = Math.Floor(z / _cell);
            return ix >= 0 && iz >= 0 && ix < _n && iz < _n && _cells.TryGetValue((int)ix + (int)iz * _n, out var s) ? s : null;
        }

        public bool HoldsAt(double x, double z) => At(x, z)?.Holds ?? false;
        /// <summary>Метка от состояния места; метки поверхности Walker смотрит сам.</summary>
        public bool HasTag(double x, double z, string tag) => At(x, z)?.Add.Contains(tag) ?? false;
        public PropKind KindOf(Prop pr, PropKind unchanged) => _kinds.TryGetValue(pr, out var k) ? k : unchanged;
    }
}
