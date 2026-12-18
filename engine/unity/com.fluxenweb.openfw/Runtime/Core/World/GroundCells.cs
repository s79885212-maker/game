// Изменённые клетки земли для GroundMagic: номер клетки → состояние и сроки, в порядке появления (как Set в TS —
// от порядка зависит, кто первым подожжёт соседа). Хранятся только изменённые клетки: на карте 2 км их единицы
// из четырёх миллионов, и отдельные массивы сроков на всю карту заняли бы сто мегабайт.

using System.Collections.Generic;

namespace OpenFW.World
{
    internal struct GroundCell
    {
        public int Index;
        /// <summary>Номер состояния; 0 — запись удалена.</summary>
        public int State;
        /// <summary>Когда состояние кончится и когда снова пробует ползти.</summary>
        public double Until, Next;
        /// <summary>На сколько клеток ещё может уйти.</summary>
        public int Left;
    }

    internal sealed class GroundCells
    {
        private readonly List<GroundCell> _cells = new List<GroundCell>();
        private readonly Dictionary<int, int> _at = new Dictionary<int, int>();

        public int Count => _at.Count;

        public bool TryGet(int index, out GroundCell cell)
        {
            if (_at.TryGetValue(index, out int k))
            {
                cell = _cells[k];
                return true;
            }
            cell = default;
            return false;
        }

        /// <summary>Новая клетка — в конец; уже изменённая остаётся на своём месте.</summary>
        public void Set(GroundCell cell)
        {
            if (_at.TryGetValue(cell.Index, out int k)) _cells[k] = cell;
            else
            {
                _at[cell.Index] = _cells.Count;
                _cells.Add(cell);
            }
        }

        public void Remove(int index)
        {
            if (!_at.TryGetValue(index, out int k)) return;
            _cells[k] = default;
            _at.Remove(index);
            if (_cells.Count > 64 && _cells.Count > 2 * _at.Count) Compact();
        }

        private void Compact()
        {
            _cells.RemoveAll(c => c.State == 0);
            for (int k = 0; k < _cells.Count; k++) _at[_cells[k].Index] = k;
        }

        /// <summary>Номера клеток по порядку — в out_ (он очищается): дальше их можно менять.</summary>
        public void CopyTo(List<int> out_)
        {
            out_.Clear();
            foreach (var c in _cells) if (c.State != 0) out_.Add(c.Index);
        }
    }
}
