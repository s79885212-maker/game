// Разбор текста JSON в дерево Json (как JSON.parse). Ошибка в тексте — исключение FormatException
// с местом (строка:столбец): это ошибка файла данных, её чинит человек.

using System;
using System.Globalization;
using System.Text;

namespace OpenFW.Core
{
    public static class JsonReader
    {
        public static Json Parse(string text)
        {
            var p = new Parser(text);
            p.SkipSpace();
            var v = p.Value();
            p.SkipSpace();
            if (!p.End) throw p.Error("лишний текст после значения");
            return v;
        }

        private sealed class Parser
        {
            private readonly string _s;
            private int _i;

            public Parser(string s)
            {
                _s = s ?? "";
                // Метка порядка байтов в начале файла — не часть JSON.
                if (_s.Length > 0 && _s[0] == '﻿') _i = 1;
            }

            public bool End => _i >= _s.Length;

            public FormatException Error(string what)
            {
                int line = 1, col = 1;
                for (int k = 0; k < _i && k < _s.Length; k++)
                {
                    if (_s[k] == '\n') { line++; col = 1; }
                    else col++;
                }
                return new FormatException($"JSON {line}:{col}: {what}");
            }

            public void SkipSpace()
            {
                while (_i < _s.Length && (_s[_i] == ' ' || _s[_i] == '\t' || _s[_i] == '\n' || _s[_i] == '\r')) _i++;
            }

            public Json Value()
            {
                if (End) throw Error("неожиданный конец");
                char c = _s[_i];
                switch (c)
                {
                    case '{': return Obj();
                    case '[': return Arr();
                    case '"': return Json.Str(Str());
                    case 't': Word("true"); return Json.True;
                    case 'f': Word("false"); return Json.False;
                    case 'n': Word("null"); return Json.Null;
                    default:
                        if (c == '-' || (c >= '0' && c <= '9')) return Json.Num(Number());
                        throw Error($"неожиданный символ «{c}»");
                }
            }

            private void Word(string w)
            {
                if (string.CompareOrdinal(_s, _i, w, 0, w.Length) != 0) throw Error($"ожидалось {w}");
                _i += w.Length;
            }

            private void Expect(char c)
            {
                if (End || _s[_i] != c) throw Error($"ожидалось «{c}»");
                _i++;
            }

            private Json Obj()
            {
                Expect('{');
                var o = Json.NewObject();
                SkipSpace();
                if (!End && _s[_i] == '}') { _i++; return o; }
                while (true)
                {
                    SkipSpace();
                    if (End || _s[_i] != '"') throw Error("ожидался ключ в кавычках");
                    var key = Str();
                    SkipSpace();
                    Expect(':');
                    SkipSpace();
                    o.Set(key, Value());
                    SkipSpace();
                    if (!End && _s[_i] == ',') { _i++; continue; }
                    Expect('}');
                    return o;
                }
            }

            private Json Arr()
            {
                Expect('[');
                var a = Json.NewArray();
                SkipSpace();
                if (!End && _s[_i] == ']') { _i++; return a; }
                while (true)
                {
                    SkipSpace();
                    a.Add(Value());
                    SkipSpace();
                    if (!End && _s[_i] == ',') { _i++; continue; }
                    Expect(']');
                    return a;
                }
            }

            private string Str()
            {
                Expect('"');
                var sb = new StringBuilder();
                while (true)
                {
                    if (End) throw Error("незакрытая строка");
                    char c = _s[_i++];
                    if (c == '"') return sb.ToString();
                    if (c != '\\') { sb.Append(c); continue; }
                    if (End) throw Error("незакрытая строка");
                    char e = _s[_i++];
                    switch (e)
                    {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u':
                            if (_i + 4 > _s.Length) throw Error("короткий \\u");
                            sb.Append((char)int.Parse(_s.Substring(_i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                            _i += 4;
                            break;
                        default: throw Error($"неизвестное экранирование \\{e}");
                    }
                }
            }

            private double Number()
            {
                int start = _i;
                if (_s[_i] == '-') _i++;
                while (!End && ((_s[_i] >= '0' && _s[_i] <= '9') ||_s[_i] == '.' || _s[_i] == 'e' || _s[_i] == 'E' || _s[_i] == '+' || _s[_i] == '-')) _i++;
                var t = _s.Substring(start, _i - start);
                if (!double.TryParse(t, NumberStyles.Float, CultureInfo.InvariantCulture, out var v)) throw Error($"плохое число «{t}»");
                return v;
            }
        }
    }
}
