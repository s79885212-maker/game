// Материалы призванных существ: из .glb — цвет, сила свечения и имена карт (GlbInfo), из data/summons.json — поверхность
// (что светится, течёт, преломляет) и частицы. Цвета в этих шейдерах — векторы в линейном пространстве, как в glTF.
using UnityEditor;
using UnityEngine;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Import
{
    public static class SummonMaterials
    {
        const string Maps = ModelLibrary.Root + "/summons/textures/";
        const string Particles = ModelLibrary.Root + "/summons/particles/";

        /// <summary>Есть ли шейдеры (в проекте без URP они не соберутся).</summary>
        public static bool Available()
        {
            foreach (string n in new[] { "Body", "Flame", "Glass", "Particle" })
            {
                Shader s = Shader.Find("OpenFW/Summon" + n);
                if (s == null || !s.isSupported) return false;
            }
            return true;
        }

        public static Material Surface(GlbMaterial g, Json s, string name)
        {
            string kind = s["kind"].AsString;
            var m = new Material(Shader.Find(kind == "glass" ? "OpenFW/SummonGlass" : kind == "flame" ? "OpenFW/SummonFlame" : "OpenFW/SummonBody"));
            Map(m, "_BaseMap", g.BaseMap);
            if (kind != "flame")
            {
                Map(m, "_BumpMap", g.NormalMap);
                Map(m, "_RoughMap", g.RoughnessMap);
                m.SetVector("_Color", V(g.Color));
            }
            if (kind == "glass") Glass(m, s);
            else
            {
                double k = s["glow"].AsNumber;
                m.SetVector("_Glow", new Vector4((float)(g.Glow[0] * k), (float)(g.Glow[1] * k), (float)(g.Glow[2] * k), 1f));
                Json heat = s["heat"];
                if (heat.IsObject)
                {
                    m.SetVector("_HeatCenter", Linear(heat["center"], 1));
                    m.SetVector("_HeatEdge", Linear(heat["edge"], 1));
                    m.SetFloat("_HeatPower", (float)heat["power"].AsNumber);
                }
                if (kind == "flame")
                {
                    m.SetVector("_Distort", V(s["distort"]));
                    m.SetVector("_Lift", V(s["lift"]));
                    m.SetFloat("_Cover", (float)s["cover"].AsNumber);
                }
                else Body(m, g, s);
            }
            return GeneratedAssets.Save(m, "Materials", name);
        }

        static void Body(Material m, GlbMaterial g, Json s)
        {
            Map(m, "_GlowMap", g.GlowMap);
            m.SetVector("_Surface2", new Vector4((float)g.Roughness, (float)g.Metallic, 0f, 0f));
            if (s["pulse"].IsArray) m.SetVector("_Pulse", V(s["pulse"]));
            if (s["flow"].IsArray) m.SetVector("_Flow", V(s["flow"]));
            if (s["runes"].IsArray) m.SetVector("_Runes", V(s["runes"]));
            if (s["rage"].IsNumber) m.SetFloat("_Rage", F(s["rage"]));
            if (s["sway"].IsArray) m.SetVector("_Sway", V(s["sway"]));
            if (s["through"].IsNumber) m.SetFloat("_Through", F(s["through"]));
            Json gleam = s["gleam"];
            if (!gleam.IsObject) return;
            m.SetVector("_Gleam", Linear(gleam["color"], gleam["strength"].AsNumber));
            m.SetFloat("_GleamPower", (float)gleam["power"].AsNumber);
        }

        static void Glass(Material m, Json s)
        {
            m.SetVector("_Deep", Linear(s["deep"], 1));
            m.SetVector("_Edge", Linear(s["edge"], s["edgeGlow"].AsNumber));
            m.SetVector("_Glass", new Vector4(F(s["refract"]), F(s["density"]), F(s["milk"]), F(s["mirror"])));
            m.SetVector("_Gloss", new Vector4(F(s["rough"]), F(s["rim"]), F(s["spark"]), 0f));
            m.SetVector("_Ripple", V(s["ripple"]));
            m.SetVector("_Wave", V(s["wave"]));
            m.SetVector("_Frost", V(s["frost"]));
        }

        /// <summary>Материал частиц: картинка — свой прозрачный шейдер, осколок — непрозрачное тело.</summary>
        public static Material Effect(SummonEffect e)
        {
            Material m;
            if (e.Solid)
            {
                Vector4 c = Linear(Json.Str(e.ColorFrom), 1);
                m = new Material(Shader.Find("OpenFW/SummonBody"));
                m.SetVector("_Color", c);
                m.SetVector("_Glow", c * (float)(e.Glow * (1 - e.Lit)));
                m.SetVector("_Surface2", new Vector4(e.Look == "ice" ? 0.1f : 0.9f, 0f, 0f, 0f));
            }
            else
            {
                m = new Material(Shader.Find("OpenFW/SummonParticle"));
                m.SetTexture("_BaseMap", AssetDatabase.LoadAssetAtPath<Texture2D>(Particles + e.Look + ".png"));
                m.SetFloat("_Glow", (float)e.Glow);
                m.SetFloat("_Cover", (float)e.Cover);
                m.SetFloat("_Lit", (float)e.Lit);
                m.SetFloat("_Soft", (float)e.Soft);
                m.SetFloat("_Haze", (float)e.Haze);
                // Марево искажает снимок кадра без прозрачного — рисуем его до пламени, иначе оно стёрло бы языки.
                if (e.Haze > 0) m.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 5;
            }
            return GeneratedAssets.Save(m, "Materials", "SummonFx_" + e.Id);
        }

        /// <summary>Материал простых фигур и призраков: цвет и свечение вид ставит сам.</summary>
        public static Material Figure()
        {
            var m = new Material(Shader.Find("OpenFW/SummonBody"));
            m.SetVector("_Surface2", new Vector4(0.8f, 0f, 0f, 0f));
            return GeneratedAssets.Save(m, "Materials", "SummonFigure");
        }

        static void Map(Material m, string property, string file)
        {
            if (file == null) return;
            Texture2D t = AssetDatabase.LoadAssetAtPath<Texture2D>(Maps + file + ".png");
            if (t != null) m.SetTexture(property, t);
            else Debug.LogWarning("OpenFW: нет карты " + file + ".png для призванного существа.");
        }

        static float F(Json j) => (float)j.AsNumber;
        static Vector4 V(double[] a) => new Vector4((float)a[0], (float)a[1], (float)a[2], (float)a[3]);
        static Vector4 V(Json a) => new Vector4(At(a, 0), At(a, 1), At(a, 2), At(a, 3));
        static float At(Json a, int i) => i < a.Count ? (float)a[i].AsNumber : 0f;

        static Vector4 Linear(Json hex, double power)
        {
            Color c = ValleyFiles.ParseColor(hex.AsString).linear;
            float k = (float)power;
            return new Vector4(c.r * k, c.g * k, c.b * k, 1f);
        }
    }
}
