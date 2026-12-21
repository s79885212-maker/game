// Мелочь под ногами: пучки травы, цветы, папоротник, грибы, галька (перенос clutterAround из src/world/clutter.ts).
// Это только картинка: ходьба и магия её не видят. Расстановка детерминирована: карта бьётся на клетки,
// в клетке — одна штука или ничего, по хешу клетки (те же места, что в песочнице). Числа — data/clutter.json.
// Рисует Runtime/ClutterField.cs. Ковёр травы (field) не переносится — в Unity своя трава.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class ClutterKindDef
    {
        public string Id;
        /// <summary>Набор моделей без расширения: nature/grass → nature/grass_a_lod0.</summary>
        public string ModelSet;
        public int[] Variants;
        public double ScaleMin, ScaleMax;

        /// <summary>Файл модели варианта: nature/grass + 1 → nature/grass_b_lod0.</summary>
        public string Model(int variant) => ModelSet + "_" + (char)('a' + variant) + "_lod0";
    }

    public struct ClutterItem
    {
        public ClutterKindDef Kind;
        public int Variant;
        /// <summary>Точка схемы области.</summary>
        public double X, Z;
        /// <summary>Поворот, радианы, и размер.</summary>
        public double Rot, Scale;
    }

    public sealed class ClutterRules
    {
        public double Radius, Rebuild, Cell, ClumpScale, ClumpStrength, MaxSlope;
        public int Seed;
        public bool UnityEnabled;
        public double UnityRadius;
        public readonly List<ClutterKindDef> Kinds = new List<ClutterKindDef>();
        /// <summary>Поверхность → виды по порядку файла с вероятностью на клетку.</summary>
        public readonly Dictionary<string, List<KeyValuePair<ClutterKindDef, double>>> Surfaces = new Dictionary<string, List<KeyValuePair<ClutterKindDef, double>>>();

        /// <summary>Разобрать data/clutter.json. Проверка данных — в TS (validateClutter, npm test).</summary>
        public static ClutterRules Create(Json j)
        {
            var r = new ClutterRules
            {
                Radius = j["radius"].AsNumber, Rebuild = j["rebuild"].AsNumber, Cell = j["cell"].AsNumber,
                ClumpScale = j["clumps"]["scale"].AsNumber, ClumpStrength = j["clumps"]["strength"].AsNumber,
                MaxSlope = j["maxSlope"].AsNumber, Seed = (int)j["seed"].AsNumber,
            };
            r.UnityEnabled = !j["unity"].IsObject || j["unity"]["enabled"].AsBool;
            r.UnityRadius = j["unity"].IsObject ? j["unity"]["radius"].AsNumber : r.Radius;
            var byId = new Dictionary<string, ClutterKindDef>();
            foreach (var kv in j["kinds"].Entries)
            {
                var variants = new List<int>();
                foreach (Json v in kv.Value["variants"].Items) variants.Add((int)v.AsNumber);
                var k = new ClutterKindDef
                {
                    Id = kv.Key, ModelSet = kv.Value["modelSet"].AsString, Variants = variants.ToArray(),
                    ScaleMin = kv.Value["scale"][0].AsNumber, ScaleMax = kv.Value["scale"][1].AsNumber,
                };
                r.Kinds.Add(k);
                byId[kv.Key] = k;
            }
            foreach (var s in j["surfaces"].Entries)
            {
                var list = new List<KeyValuePair<ClutterKindDef, double>>();
                foreach (var kv in s.Value.Entries)
                    if (byId.TryGetValue(kv.Key, out ClutterKindDef k)) list.Add(new KeyValuePair<ClutterKindDef, double>(k, kv.Value.AsNumber));
                r.Surfaces[s.Key] = list;
            }
            return r;
        }

        /// <summary>
        /// Мелочь в круге (cx, cz, radius) схемы области. size — сторона области, м. surfaceAt — id поверхности под точкой
        /// или null (вода, за краем — ничего не растёт); free — не занято ли место и не круто ли там (после выбора вида).
        /// </summary>
        public void Around(double cx, double cz, double radius, double size, Func<double, double, string> surfaceAt, Func<double, double, bool> free, List<ClutterItem> into)
        {
            into.Clear();
            double c = Cell;
            int i0 = (int)Math.Floor((cx - radius) / c), i1 = (int)Math.Floor((cx + radius) / c);
            int j0 = (int)Math.Floor((cz - radius) / c), j1 = (int)Math.Floor((cz + radius) / c);
            for (int j = j0; j <= j1; j++)
            {
                for (int i = i0; i <= i1; i++)
                {
                    double x = (i + 0.1 + Noise.Hash(i, j, Seed) * 0.8) * c;
                    double z = (j + 0.1 + Noise.Hash(j, i, Seed + 1) * 0.8) * c;
                    if (x < 0 || z < 0 || x > size || z > size) continue;
                    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > radius * radius) continue;
                    string surface = surfaceAt(x, z);
                    if (surface == null || !Surfaces.TryGetValue(surface, out var kinds) || kinds.Count == 0) continue;
                    double clump = 1 + (Noise.ValueNoise(x / ClumpScale, z / ClumpScale, Seed + 3) - 0.5) * 2 * ClumpStrength;
                    double roll = Noise.Hash(i, j, Seed + 5) / Math.Max(0.05, clump);
                    ClutterKindDef pick = null;
                    foreach (var kv in kinds)
                    {
                        if (roll < kv.Value)
                        {
                            pick = kv.Key;
                            break;
                        }
                        roll -= kv.Value;
                    }
                    if (pick == null || !free(x, z)) continue;
                    int variant = pick.Variants[(int)Math.Floor(Noise.Hash(i, j, Seed + 7) * pick.Variants.Length) % pick.Variants.Length];
                    double scale = pick.ScaleMin + (pick.ScaleMax - pick.ScaleMin) * Noise.Hash(i, j, Seed + 11);
                    into.Add(new ClutterItem { Kind = pick, Variant = variant, X = x, Z = z, Rot = Noise.Hash(j, i, Seed + 13) * Math.PI * 2, Scale = scale });
                }
            }
        }
    }
}
