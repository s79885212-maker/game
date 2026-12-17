// Общие фигуры и материал игрового слоя: один материал на всё, цвет — через MaterialPropertyBlock
// (никаких материалов «под конкретное заклинание» или врага). Конус собирается один раз.
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW.Game
{
    public static class Shapes
    {
        static Material lit, glow;
        static Mesh cone;
        static readonly Dictionary<string, Color> colors = new Dictionary<string, Color>();
        static readonly int BaseColor = Shader.PropertyToID("_BaseColor");
        static readonly int ColorId = Shader.PropertyToID("_Color");
        static readonly int Emission = Shader.PropertyToID("_EmissionColor");

        /// <summary>Матовый материал (враги): URP Lit, без URP — Standard.</summary>
        public static Material Lit => lit != null ? lit : (lit = Make(false));

        /// <summary>Светящийся материал (заклинания): Unlit — цвет не зависит от света, как магия в песочнице.</summary>
        public static Material Glow => glow != null ? glow : (glow = Make(true));

        static Material Make(bool unlit)
        {
            Shader s = Shader.Find(unlit ? "Universal Render Pipeline/Unlit" : "Universal Render Pipeline/Lit");
            if (s == null) s = Shader.Find(unlit ? "Unlit/Color" : "Standard");
            var m = new Material(s) { name = unlit ? "OpenFW Spell" : "OpenFW Figure", enableInstancing = true };
            return m;
        }

        /// <summary>«#ff7a3d» → цвет; кэш, чтобы не разбирать строку каждый кадр.</summary>
        public static Color Parse(string hex)
        {
            if (string.IsNullOrEmpty(hex)) return Color.white;
            Color c;
            if (colors.TryGetValue(hex, out c)) return c;
            if (!ColorUtility.TryParseHtmlString(hex, out c)) c = Color.white;
            colors[hex] = c;
            return c;
        }

        /// <summary>Покрасить рендерер, не трогая общий материал.</summary>
        public static void Paint(Renderer r, MaterialPropertyBlock block, Color c, float glowAmount = 0f)
        {
            r.GetPropertyBlock(block);
            block.SetColor(BaseColor, c);
            block.SetColor(ColorId, c);
            if (glowAmount > 0f) block.SetColor(Emission, c * glowAmount);
            r.SetPropertyBlock(block);
        }

        /// <summary>Фигура из данных: box, sphere, cone, rock (камень — приплюснутая сфера), cylinder.</summary>
        public static GameObject Make(string shape, string name, Material material)
        {
            GameObject g;
            switch (shape)
            {
                case "box": g = GameObject.CreatePrimitive(PrimitiveType.Cube); break;
                case "cylinder": g = GameObject.CreatePrimitive(PrimitiveType.Cylinder); break;
                case "cone":
                    g = new GameObject();
                    g.AddComponent<MeshFilter>().sharedMesh = Cone;
                    g.AddComponent<MeshRenderer>();
                    break;
                default: g = GameObject.CreatePrimitive(PrimitiveType.Sphere); break;
            }
            g.name = name;
            // Столкновения не нужны: бой считает ядро, а коллайдер мешал бы CharacterController героя.
            Collider c = g.GetComponent<Collider>();
            if (c != null) Object.Destroy(c);
            Renderer r = g.GetComponent<Renderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
            return g;
        }

        /// <summary>Конус высотой 1 и диаметром 1, основание на y = −0,5 (как CreatePrimitive — центр в середине).</summary>
        public static Mesh Cone
        {
            get
            {
                if (cone != null) return cone;
                const int n = 16;
                var v = new List<Vector3>();
                var t = new List<int>();
                v.Add(new Vector3(0f, 0.5f, 0f));   // вершина
                v.Add(new Vector3(0f, -0.5f, 0f));  // центр дна
                for (int i = 0; i < n; i++)
                {
                    float a = i * Mathf.PI * 2f / n;
                    v.Add(new Vector3(Mathf.Cos(a) * 0.5f, -0.5f, Mathf.Sin(a) * 0.5f));
                }
                for (int i = 0; i < n; i++)
                {
                    int a = 2 + i, b = 2 + (i + 1) % n;
                    t.Add(0); t.Add(b); t.Add(a);
                    t.Add(1); t.Add(a); t.Add(b);
                }
                cone = new Mesh { name = "OpenFW Cone" };
                cone.SetVertices(v);
                cone.SetTriangles(t, 0);
                cone.RecalculateNormals();
                cone.RecalculateBounds();
                return cone;
            }
        }
    }
}
