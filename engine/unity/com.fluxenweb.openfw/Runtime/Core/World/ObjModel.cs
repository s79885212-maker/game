// Чтение OBJ + MTL из npm run models (tools/models/export.ts → toObj) без UnityEngine — для природы в стиле Genshin.
//
// Встроенный импорт OBJ в Unity теряет то, на чём держится вид крон: цвет вершины (светотень «облака» листвы
// и мох на камнях — «v x y z r g b») и сводит всё к цветам материалов. Здесь файл читается сам:
//   цвет вершины = Kd материала × множитель вершины (sRGB 0..1);
//   детали делятся на две группы — Solid (кора, камень, трава: непрозрачное) и Foliage (карточки листьев:
//   атлас с вырезом по альфе — в MTL есть map_d, качаются от ветра).
// Редактор (Editor/NatureMeshes.cs) делает из этого Mesh с двумя подмешами и двумя общими материалами на весь лес.
// Формат узкий — ровно то, что пишет toObj: v (с цветом или без), vn, vt, usemtl, f a/a/a или a//a, треугольники.

using System;
using System.Collections.Generic;
using System.Globalization;

namespace OpenFW.World
{
    public sealed class ObjModel
    {
        /// <summary>Позиции, нормали — по 3 числа на вершину; Uv — по 2 (v снизу вверх, как в OBJ и Unity); Color — по 3 (sRGB).</summary>
        public readonly List<float> Position = new List<float>();
        public readonly List<float> Normal = new List<float>();
        public readonly List<float> Uv = new List<float>();
        public readonly List<float> Color = new List<float>();
        /// <summary>Треугольники непрозрачных деталей и листвы (номера вершин).</summary>
        public readonly List<int> Solid = new List<int>();
        public readonly List<int> Foliage = new List<int>();
        /// <summary>Файл атласа листвы из MTL (map_Kd, путь от папки модели) или null.</summary>
        public string Texture;

        public int VertexCount => Position.Count / 3;

        sealed class Mtl
        {
            public float[] Kd = { 1f, 1f, 1f };
            public string Map;
            public bool Cutout;
        }

        static float F(string s) => float.Parse(s, NumberStyles.Float, CultureInfo.InvariantCulture);

        static Dictionary<string, Mtl> ParseMtl(string mtl)
        {
            var mats = new Dictionary<string, Mtl>();
            Mtl cur = null;
            foreach (string raw in (mtl ?? "").Split('\n'))
            {
                string[] t = raw.Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                if (t.Length == 0 || t[0].StartsWith("#")) continue;
                switch (t[0])
                {
                    case "newmtl": mats[t[1]] = cur = new Mtl(); break;
                    case "Kd" when cur != null && t.Length >= 4: cur.Kd = new[] { F(t[1]), F(t[2]), F(t[3]) }; break;
                    case "map_Kd" when cur != null && t.Length >= 2: cur.Map = t[1]; break;
                    case "map_d" when cur != null: cur.Cutout = true; break;
                }
            }
            return mats;
        }

        /// <summary>Разбор OBJ и его MTL (текст файлов). Ошибка формата — исключение с номером строки.</summary>
        public static ObjModel Parse(string obj, string mtl)
        {
            var mats = ParseMtl(mtl);
            var m = new ObjModel();
            var p = new List<float>(); var c = new List<float>(); var n = new List<float>(); var uv = new List<float>();
            // Вершина OBJ «позиция/uv/нормаль» → своя вершина меша (toObj пишет одинаковые номера — обычно 1:1).
            var index = new Dictionary<(int, int, int, bool), int>();
            Mtl cur = new Mtl();
            string[] lines = obj.Split('\n');
            for (int ln = 0; ln < lines.Length; ln++)
            {
                string[] t = lines[ln].Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                if (t.Length == 0 || t[0].StartsWith("#")) continue;
                switch (t[0])
                {
                    case "v":
                        p.Add(F(t[1])); p.Add(F(t[2])); p.Add(F(t[3]));
                        if (t.Length >= 7) { c.Add(F(t[4])); c.Add(F(t[5])); c.Add(F(t[6])); }
                        else { c.Add(1f); c.Add(1f); c.Add(1f); }
                        break;
                    case "vn": n.Add(F(t[1])); n.Add(F(t[2])); n.Add(F(t[3])); break;
                    case "vt": uv.Add(F(t[1])); uv.Add(F(t[2])); break;
                    case "usemtl":
                        if (!mats.TryGetValue(t[1], out cur)) cur = new Mtl();
                        if (cur.Map != null && m.Texture == null) m.Texture = cur.Map;
                        break;
                    case "f":
                        if (t.Length != 4) throw new FormatException($"OBJ, строка {ln + 1}: ожидался треугольник");
                        List<int> dst = cur.Cutout ? m.Foliage : m.Solid;
                        for (int k = 1; k <= 3; k++)
                        {
                            string[] s = t[k].Split('/');
                            int pi = int.Parse(s[0], CultureInfo.InvariantCulture) - 1;
                            int ti = s.Length > 1 && s[1].Length > 0 ? int.Parse(s[1], CultureInfo.InvariantCulture) - 1 : -1;
                            int ni = s.Length > 2 && s[2].Length > 0 ? int.Parse(s[2], CultureInfo.InvariantCulture) - 1 : -1;
                            var key = (pi, ti, ni, cur.Cutout);
                            if (!index.TryGetValue(key, out int vi))
                            {
                                vi = m.VertexCount;
                                index[key] = vi;
                                for (int a = 0; a < 3; a++) m.Position.Add(p[pi * 3 + a]);
                                for (int a = 0; a < 3; a++) m.Normal.Add(ni >= 0 ? n[ni * 3 + a] : (a == 1 ? 1f : 0f));
                                // Деталь без UV (кора) у модели с атласом: белая полоса атласа не нужна — материал Solid без текстуры.
                                m.Uv.Add(ti >= 0 ? uv[ti * 2] : 0f);
                                m.Uv.Add(ti >= 0 ? uv[ti * 2 + 1] : 0f);
                                for (int a = 0; a < 3; a++) m.Color.Add(cur.Kd[a] * c[pi * 3 + a]);
                            }
                            dst.Add(vi);
                        }
                        break;
                }
            }
            return m;
        }
    }
}
