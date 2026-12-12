// Точка на карте и пара [мин, макс] — Vec2 и [number, number] из src/world/area.ts.
// Координаты в метрах: x — на восток, z — на юг, (0,0) — северо-западный угол карты.

using OpenFW.Core;

namespace OpenFW.World
{
    public struct Vec2
    {
        public double X;
        public double Z;

        public Vec2(double x, double z)
        {
            X = x;
            Z = z;
        }

        /// <summary>[x, z] из JSON; не пара чисел — NaN (как undefined в TS: все сравнения ложны).</summary>
        public static Vec2 From(Json j) => new Vec2(j[0].AsNumber, j[1].AsNumber);

        /// <summary>Ломаная [[x, z], …]; нет массива — null.</summary>
        public static Vec2[] ListFrom(Json j)
        {
            if (!j.IsArray) return null;
            var out_ = new Vec2[j.Count];
            for (int i = 0; i < out_.Length; i++) out_[i] = From(j[i]);
            return out_;
        }

        public Json ToJson() => Json.NewArray().Add(X).Add(Z);

        public static Json ListToJson(Vec2[] pts)
        {
            var a = Json.NewArray();
            foreach (var p in pts) a.Add(p.ToJson());
            return a;
        }

        public override string ToString() => Js.NumberToString(X) + "," + Js.NumberToString(Z);
    }

    /// <summary>Пара [мин, макс] (высота зоны, размер участка [ширина, глубина]).</summary>
    public struct MinMax
    {
        public double Min;
        public double Max;

        public MinMax(double min, double max)
        {
            Min = min;
            Max = max;
        }

        public static MinMax From(Json j) => new MinMax(j[0].AsNumber, j[1].AsNumber);

        /// <summary>Пара из JSON или null, если поля нет.</summary>
        public static MinMax? Opt(Json j) => j.IsArray ? From(j) : (MinMax?)null;

        public Json ToJson() => Json.NewArray().Add(Min).Add(Max);
    }
}
