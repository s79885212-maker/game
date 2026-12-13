// Короткие помощники чтения и записи данных мира через дерево Json (Core/Json).
// Нет числа — NaN (как undefined в TS: сравнения ложны, проверка данных скажет, что не так).

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    internal static class JsonGet
    {
        public static double Num(Json j) => j.Kind == JsonKind.Number ? j.AsNumber : double.NaN;
        public static double? OptNum(Json j) => j.Kind == JsonKind.Number ? j.AsNumber : (double?)null;
        public static bool? OptBool(Json j) => j.IsBool ? j.AsBool : (bool?)null;

        public static List<string> Strings(Json j)
        {
            var out_ = new List<string>();
            foreach (var x in j.Items) out_.Add(x.AsString);
            return out_;
        }

        public static Json StringsToJson(IEnumerable<string> list)
        {
            var a = Json.NewArray();
            foreach (var s in list) a.Add(Json.Str(s));
            return a;
        }

        /// <summary>Поставить поле, только если значение есть (как необязательное поле TS).</summary>
        public static void SetOpt(Json o, string key, string v)
        {
            if (v != null) o.Set(key, v);
        }

        public static void SetOpt(Json o, string key, double? v)
        {
            if (v.HasValue) o.Set(key, v.Value);
        }

        public static void SetOpt(Json o, string key, bool? v)
        {
            if (v.HasValue) o.Set(key, v.Value);
        }
    }
}
