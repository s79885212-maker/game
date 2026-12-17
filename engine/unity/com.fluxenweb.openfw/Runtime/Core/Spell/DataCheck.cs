// Общие помощники проверки и чтения данных магии (mastery, world, weapons, items, learning, growth, visual).
// Проверка идёт по сырому JSON и собирает ВСЕ проблемы списком — теми же словами и в том же порядке, что TS
// (сверяется с build/golden/magic.json → errors). Сравнения — как в JS: нет значения → любое сравнение ложно.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    internal sealed class DataCheck
    {
        public readonly List<string> Problems = new List<string>();

        public void Add(string problem) => Problems.Add(problem);

        /// <summary>Проблема, если условие не выполнено.</summary>
        public void Need(bool ok, string problem)
        {
            if (!ok) Problems.Add(problem);
        }

        /// <summary>Есть проблемы — одно исключение со всем списком; file — «data/growth.json».</summary>
        public void ThrowIfAny(string file)
        {
            if (Problems.Count > 0) throw new MagicDataException(file, Problems);
        }

        // --- Сравнения с приведением, как в JS ---

        public static bool Gt(Json v, double x) => Js.ToNumber(v) > x;
        public static bool Ge(Json v, double x) => Js.ToNumber(v) >= x;
        public static bool Le(Json v, double x) => Js.ToNumber(v) <= x;
        public static bool Lt(Json v, double x) => Js.ToNumber(v) < x;
        public static bool Is(Json v, double x) => v.IsNumber && v.AsNumber == x;
        public static bool Is(Json v, string s) => v.IsString && v.AsString == s;

        /// <summary>v ?? 0 — для сравнений с числом, которого может не быть.</summary>
        public static double OrZero(Json v) => v.IsNullish ? 0 : Js.ToNumber(v);

        /// <summary>Возрастающие числа, первое 0, не меньше двух (пороги уровней).</summary>
        public static bool Rising(Json xs)
        {
            if (!xs.IsArray || xs.Count < 2 || !Is(xs[0], 0)) return false;
            for (int i = 1; i < xs.Count; i++) if (!xs[i].IsNumber || xs[i].AsNumber <= xs[i - 1].AsNumber) return false;
            return true;
        }

        // --- Чтение проверенных данных ---

        public static double Num(Json v) => v.AsNumber;
        public static double? OptNum(Json v) => v.IsNumber ? v.AsNumber : (double?)null;
        public static List<string> Strings(Json v) => v.Items.Select(Js.Str).ToList();
        public static List<double> Numbers(Json v) => v.Items.Select(x => x.AsNumber).ToList();

        /// <summary>Объект «ключ → число» с порядком файла: порядок сложения важен для последнего знака.</summary>
        public static List<KeyValuePair<string, double>> NumberMap(Json v) =>
            v.Entries.Where(kv => kv.Value.IsNumber).Select(kv => new KeyValuePair<string, double>(kv.Key, kv.Value.AsNumber)).ToList();

        public static Dictionary<string, string> StringMap(Json v) =>
            v.Entries.Where(kv => kv.Value.IsString).ToDictionary(kv => kv.Key, kv => kv.Value.AsString);

        public static Dictionary<string, List<string>> ListMap(Json v) =>
            v.Entries.Where(kv => kv.Value.IsArray).ToDictionary(kv => kv.Key, kv => Strings(kv.Value));
    }

    /// <summary>Мелочи расчёта: округления и множества с порядком добавления (Set в JS).</summary>
    internal static class Calc
    {
        /// <summary>До десятых.</summary>
        public static double R1(double x) => Js.Round(x * 10) / 10;
        /// <summary>До сотых.</summary>
        public static double R2(double x) => Js.Round(x * 100) / 100;

        /// <summary>Число в тексте: «2.5».</summary>
        public static string N(double x) => Js.NumberToString(x);
        /// <summary>Число в тексте для игрока: сотые, запятая — «1,25».</summary>
        public static string Comma(double x) => Js.ReplaceFirst(Js.NumberToString(x), ".", ",");

        public static void AddUnique(List<string> set, IEnumerable<string> items)
        {
            foreach (var x in items) if (!set.Contains(x)) set.Add(x);
        }

        /// <summary>Списки подряд без повторов, в порядке появления: [...new Set([...a, ...b])].</summary>
        public static List<string> Union(params IEnumerable<string>[] lists)
        {
            var out_ = new List<string>();
            foreach (var l in lists) AddUnique(out_, l);
            return out_;
        }

        /// <summary>Уровень по порогам опыта (первый порог — 0).</summary>
        public static int Level(double xp, List<double> thresholds)
        {
            int level = 0;
            while (level + 1 < thresholds.Count && xp >= thresholds[level + 1]) level++;
            return level;
        }

        /// <summary>Порог следующего уровня; последний уровень — null.</summary>
        public static double? Next(int level, List<double> thresholds) =>
            level + 1 < thresholds.Count ? thresholds[level + 1] : (double?)null;
    }
}
