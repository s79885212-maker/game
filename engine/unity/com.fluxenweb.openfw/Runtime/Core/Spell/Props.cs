// Свойства вещества: ступени −2…+2 по имени свойства; нет ключа — 0 («обычное»).
// Порядок ключей — как в JS-объекте: новый ключ в конец, старый остаётся на месте.

using System.Collections.Generic;

namespace OpenFW.Spell
{
    public sealed class Props
    {
        private readonly List<string> _keys = new List<string>();
        private readonly Dictionary<string, int> _values = new Dictionary<string, int>();

        /// <summary>Ступень свойства; нет — 0.</summary>
        public int this[string key]
        {
            get => _values.TryGetValue(key, out var v) ? v : 0;
            set
            {
                if (!_values.ContainsKey(key)) _keys.Add(key);
                _values[key] = value;
            }
        }

        public bool Has(string key) => _values.ContainsKey(key);
        public int Count => _keys.Count;
        public IReadOnlyList<string> Keys => _keys;

        public IEnumerable<KeyValuePair<string, int>> Entries
        {
            get
            {
                foreach (var k in _keys) yield return new KeyValuePair<string, int>(k, _values[k]);
            }
        }

        public Props Clone()
        {
            var p = new Props();
            foreach (var k in _keys) p[k] = _values[k];
            return p;
        }

        /// <summary>Сумма по ключам (sumProps в run.ts): без ограничения ступеней.</summary>
        public static Props Sum(Props a, Props b)
        {
            var o = a.Clone();
            foreach (var kv in b.Entries) o[kv.Key] = o[kv.Key] + kv.Value;
            return o;
        }
    }
}
