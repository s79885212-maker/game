// Мелочи JavaScript, без которых перенос не совпадёт с TypeScript-эталоном бит в бит:
//   Math.round (половина — вверх, а не к чётному, как Math.Round в C#), число в строке (`${x}`),
//   правдивость (if (x)), сравнение с приведением (null >= 0), replace только первого вхождения.

using System;
using System.Globalization;
using System.Text;

namespace OpenFW.Core
{
    public static class Js
    {
        /// <summary>Math.round из JS: x.5 округляется вверх (−2.5 → −2).</summary>
        public static double Round(double x)
        {
            if (double.IsNaN(x) || double.IsInfinity(x)) return x;
            double f = Math.Floor(x);
            return x - f >= 0.5 ? f + 1 : f;
        }

        /// <summary>Math.sign из JS.</summary>
        public static double Sign(double x) => double.IsNaN(x) ? double.NaN : x > 0 ? 1 : x < 0 ? -1 : 0;

        /// <summary>x &gt;&gt;&gt; 0 из JS: число → беззнаковое 32-битное.</summary>
        public static uint ToUint32(double x)
        {
            if (double.IsNaN(x) || double.IsInfinity(x)) return 0;
            double t = Math.Truncate(x);
            double m = t % 4294967296.0;
            if (m < 0) m += 4294967296.0;
            return (uint)m;
        }

        /// <summary>Число как его пишет JavaScript (String(x)): 1.5, 10, 0.1, 1e-7.</summary>
        public static string NumberToString(double x)
        {
            if (double.IsNaN(x)) return "NaN";
            if (double.IsPositiveInfinity(x)) return "Infinity";
            if (double.IsNegativeInfinity(x)) return "-Infinity";
            if (x == 0) return "0";
            if (x < 0) return "-" + NumberToString(-x);

            // Самая короткая запись, которая читается обратно в то же число (как в JS).
            string e = null;
            for (int p = 1; p <= 17; p++)
            {
                e = x.ToString("E" + (p - 1), CultureInfo.InvariantCulture);
                if (double.Parse(e, NumberStyles.Float, CultureInfo.InvariantCulture) == x) break;
            }
            // e = d.dddE+xxx → цифры и порядок n (x = 0.digits × 10^n).
            int ePos = e.IndexOf('E');
            string digits = e.Substring(0, ePos).Replace(".", "").TrimEnd('0');
            if (digits.Length == 0) digits = "0";
            int n = int.Parse(e.Substring(ePos + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture) + 1;
            int k = digits.Length;

            // Number::toString из спецификации ECMAScript.
            if (k <= n && n <= 21) return digits + new string('0', n - k);
            if (0 < n && n <= 21) return digits.Substring(0, n) + "." + digits.Substring(n);
            if (-6 < n && n <= 0) return "0." + new string('0', -n) + digits;
            string exp = (n - 1 >= 0 ? "+" : "-") + Math.Abs(n - 1).ToString(CultureInfo.InvariantCulture);
            return k == 1 ? digits + "e" + exp : digits.Substring(0, 1) + "." + digits.Substring(1) + "e" + exp;
        }

        /// <summary>Значение в шаблонной строке `${v}`: undefined, null, числа и списки — как в JS.</summary>
        public static string Str(Json v)
        {
            switch (v.Kind)
            {
                case JsonKind.Undefined: return "undefined";
                case JsonKind.Null: return "null";
                case JsonKind.Bool: return v.AsBool ? "true" : "false";
                case JsonKind.Number: return NumberToString(v.AsNumber);
                case JsonKind.String: return v.AsString;
                case JsonKind.Array:
                    var sb = new StringBuilder();
                    for (int i = 0; i < v.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        if (!v[i].IsNullish) sb.Append(Str(v[i]));
                    }
                    return sb.ToString();
                default: return "[object Object]";
            }
        }

        /// <summary>Строка или «undefined» — для `${x}` со строкой, которой может не быть.</summary>
        public static string Str(string s) => s ?? "undefined";

        /// <summary>Правдивость значения (if (x) в JS).</summary>
        public static bool Truthy(Json v)
        {
            switch (v.Kind)
            {
                case JsonKind.Undefined:
                case JsonKind.Null: return false;
                case JsonKind.Bool: return v.AsBool;
                case JsonKind.Number: return v.AsNumber != 0 && !double.IsNaN(v.AsNumber);
                case JsonKind.String: return v.Count > 0;
                default: return true;
            }
        }

        /// <summary>Приведение к числу для сравнений (null &gt;= 0 — true, undefined &gt;= 0 — false).</summary>
        public static double ToNumber(Json v)
        {
            switch (v.Kind)
            {
                case JsonKind.Null: return 0;
                case JsonKind.Bool: return v.AsBool ? 1 : 0;
                case JsonKind.Number: return v.AsNumber;
                case JsonKind.String:
                    var s = v.AsString.Trim();
                    if (s.Length == 0) return 0;
                    return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : double.NaN;
                case JsonKind.Array:
                    if (v.Count == 0) return 0;
                    if (v.Count == 1) return ToNumber(Json.Str(Str(v[0])));
                    return double.NaN;
                default: return double.NaN;
            }
        }

        /// <summary>s.replace(what, by) из JS со строкой: только первое вхождение.</summary>
        public static string ReplaceFirst(string s, string what, string by)
        {
            int i = s.IndexOf(what, StringComparison.Ordinal);
            return i < 0 ? s : s.Substring(0, i) + by + s.Substring(i + what.Length);
        }
    }
}
