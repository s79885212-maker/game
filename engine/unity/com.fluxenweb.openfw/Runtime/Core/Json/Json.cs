// Значение JSON: дерево, как его видит JavaScript. Порядок ключей объекта сохраняется (как в JS), а чтение
// отсутствующего поля даёт Undefined, а не исключение (как x?.key в TypeScript) — так проверка данных
// переносится из src/spell/book.ts почти строчка в строчку.
// Своё, без Newtonsoft и System.Text.Json: ядро собирается и в Unity, и в dotnet без пакетов.

using System;
using System.Collections.Generic;

namespace OpenFW.Core
{
    public enum JsonKind { Undefined, Null, Bool, Number, String, Array, Object }

    public sealed class Json
    {
        public static readonly Json Undefined = new Json(JsonKind.Undefined);
        public static readonly Json Null = new Json(JsonKind.Null);
        public static readonly Json True = new Json(JsonKind.Bool) { _bool = true };
        public static readonly Json False = new Json(JsonKind.Bool) { _bool = false };

        public JsonKind Kind { get; }
        private bool _bool;
        private double _num;
        private string _str;
        private List<Json> _items;
        private List<string> _keys;
        private Dictionary<string, Json> _fields;

        private Json(JsonKind kind) { Kind = kind; }

        // --- Создание ---

        public static Json Num(double v) => new Json(JsonKind.Number) { _num = v };
        public static Json Str(string v) => v == null ? Null : new Json(JsonKind.String) { _str = v };
        public static Json Bool(bool v) => v ? True : False;
        public static Json NewArray() => new Json(JsonKind.Array) { _items = new List<Json>() };
        public static Json NewObject() => new Json(JsonKind.Object) { _keys = new List<string>(), _fields = new Dictionary<string, Json>() };

        public static Json Array(IEnumerable<Json> items)
        {
            var a = NewArray();
            foreach (var x in items) a._items.Add(x ?? Null);
            return a;
        }

        /// <summary>Добавить элемент в массив (возвращает сам массив — для цепочек).</summary>
        public Json Add(Json item)
        {
            if (Kind != JsonKind.Array) throw new InvalidOperationException("Add — только у массива");
            _items.Add(item ?? Null);
            return this;
        }

        /// <summary>Поставить поле объекта: новое — в конец, старое — на своё место (как в JS).</summary>
        public Json Set(string key, Json value)
        {
            if (Kind != JsonKind.Object) throw new InvalidOperationException("Set — только у объекта");
            if (!_fields.ContainsKey(key)) _keys.Add(key);
            _fields[key] = value ?? Null;
            return this;
        }

        /// <summary>Убрать поле объекта (как delete в JS).</summary>
        public void Remove(string key)
        {
            if (Kind == JsonKind.Object && _fields.Remove(key)) _keys.Remove(key);
        }

        public static implicit operator Json(double v) => Num(v);
        public static implicit operator Json(string v) => Str(v);
        public static implicit operator Json(bool v) => Bool(v);

        // --- Чтение ---

        /// <summary>Поле объекта; нет поля или это не объект — Undefined.</summary>
        public Json this[string key]
        {
            get
            {
                if (Kind != JsonKind.Object) return Undefined;
                return _fields.TryGetValue(key, out var v) ? v : Undefined;
            }
        }

        /// <summary>Элемент массива; нет такого — Undefined.</summary>
        public Json this[int i]
        {
            get
            {
                if (Kind != JsonKind.Array || i < 0 || i >= _items.Count) return Undefined;
                return _items[i];
            }
        }

        public bool IsUndefined => Kind == JsonKind.Undefined;
        public bool IsNullish => Kind == JsonKind.Undefined || Kind == JsonKind.Null;
        public bool IsString => Kind == JsonKind.String;
        public bool IsBool => Kind == JsonKind.Bool;
        public bool IsArray => Kind == JsonKind.Array;
        /// <summary>Объект, но не массив и не null (isObj в TS).</summary>
        public bool IsObject => Kind == JsonKind.Object;
        /// <summary>Конечное число (isNum в TS).</summary>
        public bool IsNumber => Kind == JsonKind.Number && !double.IsNaN(_num) && !double.IsInfinity(_num);
        /// <summary>Целое число (Number.isInteger).</summary>
        public bool IsInteger => IsNumber && Math.Floor(_num) == _num;

        public double AsNumber => Kind == JsonKind.Number ? _num : double.NaN;
        public string AsString => Kind == JsonKind.String ? _str : null;
        public bool AsBool => Kind == JsonKind.Bool && _bool;

        /// <summary>Длина массива или строки (0 у остального).</summary>
        public int Count => Kind == JsonKind.Array ? _items.Count : Kind == JsonKind.Object ? _keys.Count : Kind == JsonKind.String ? _str.Length : 0;

        public IReadOnlyList<Json> Items => Kind == JsonKind.Array ? _items : (IReadOnlyList<Json>)System.Array.Empty<Json>();
        public IReadOnlyList<string> Keys => Kind == JsonKind.Object ? _keys : (IReadOnlyList<string>)System.Array.Empty<string>();
        public bool Has(string key) => Kind == JsonKind.Object && _fields.ContainsKey(key);

        public IEnumerable<KeyValuePair<string, Json>> Entries
        {
            get
            {
                if (Kind != JsonKind.Object) yield break;
                foreach (var k in _keys) yield return new KeyValuePair<string, Json>(k, _fields[k]);
            }
        }

        /// <summary>Глубокая копия (JSON.parse(JSON.stringify(x))).</summary>
        public Json Clone()
        {
            switch (Kind)
            {
                case JsonKind.Array:
                    var a = NewArray();
                    foreach (var x in _items) a._items.Add(x.Clone());
                    return a;
                case JsonKind.Object:
                    var o = NewObject();
                    foreach (var k in _keys) o.Set(k, _fields[k].Clone());
                    return o;
                default:
                    return this;
            }
        }

        public override string ToString() => JsonWriter.Write(this);
    }
}
