// Сравнение двух деревьев JSON: числа — с допуском (1e-6, для больших — относительно), строки — точно,
// undefined и null — одно и то же (TS не пишет undefined в файл). Возвращает список расхождений с путём.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Tests
{
    public static class JsonCompare
    {
        public const double Tolerance = 1e-6;

        public static List<string> Diff(Json expected, Json actual, string path = "$", int limit = 5)
        {
            var out_ = new List<string>();
            Walk(expected, actual, path, out_, limit);
            return out_;
        }

        private static string Show(Json v)
        {
            var s = v.IsUndefined ? "undefined" : v.ToString();
            return s.Length > 200 ? s.Substring(0, 200) + "…" : s;
        }

        private static void Walk(Json e, Json a, string path, List<string> out_, int limit)
        {
            if (out_.Count >= limit) return;
            if (e.IsNullish && a.IsNullish) return;
            if (e.Kind != a.Kind)
            {
                out_.Add($"{path}: ждали {Show(e)}, вышло {Show(a)}");
                return;
            }
            switch (e.Kind)
            {
                case JsonKind.Number:
                    double x = e.AsNumber, y = a.AsNumber;
                    if (Math.Abs(x - y) > Tolerance * Math.Max(1, Math.Abs(x))) out_.Add($"{path}: ждали {Show(e)}, вышло {Show(a)}");
                    return;
                case JsonKind.String:
                case JsonKind.Bool:
                    if (e.ToString() != a.ToString()) out_.Add($"{path}: ждали {Show(e)}, вышло {Show(a)}");
                    return;
                case JsonKind.Array:
                    if (e.Count != a.Count)
                    {
                        out_.Add($"{path}: длина {e.Count}, вышло {a.Count}: ждали {Show(e)}, вышло {Show(a)}");
                        return;
                    }
                    for (int i = 0; i < e.Count; i++) Walk(e[i], a[i], $"{path}[{i}]", out_, limit);
                    return;
                case JsonKind.Object:
                    foreach (var k in e.Keys.Union(a.Keys)) Walk(e[k], a[k], $"{path}.{k}", out_, limit);
                    return;
            }
        }
    }
}
