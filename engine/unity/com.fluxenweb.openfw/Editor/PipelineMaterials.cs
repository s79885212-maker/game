// Материалы под конвейер рендера проекта: URP, HDRP или встроенный (Built-in). Шейдер выбирается
// по тому, какой конвейер включён в Project Settings → Graphics, — иначе материалы будут розовыми.
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW.Import
{
    public static class PipelineMaterials
    {
        enum Pipeline { BuiltIn, Universal, HighDefinition }

        static Pipeline Current
        {
            get
            {
                RenderPipelineAsset rp = GraphicsSettings.currentRenderPipeline;
                if (rp == null) return Pipeline.BuiltIn;
                string type = rp.GetType().Name;
                if (type.Contains("Universal")) return Pipeline.Universal;
                if (type.Contains("HD")) return Pipeline.HighDefinition;
                return Pipeline.BuiltIn;
            }
        }

        /// <summary>Первый найденный шейдер из списка — на случай, если пакет конвейера назвал его иначе.</summary>
        static Shader Find(params string[] names)
        {
            foreach (string n in names)
            {
                Shader s = Shader.Find(n);
                if (s != null) return s;
            }
            return null;
        }

        static Shader LitShader()
        {
            switch (Current)
            {
                case Pipeline.Universal: return Find("Universal Render Pipeline/Lit", "Universal Render Pipeline/Simple Lit");
                case Pipeline.HighDefinition: return Find("HDRP/Lit");
                default: return Find("Standard");
            }
        }

        /// <summary>Непрозрачный материал цвета color; glow > 0 — светится (руны, кристаллы).</summary>
        public static Material Lit(Color color, float glow)
        {
            Shader shader = LitShader();
            if (shader == null)
            {
                throw new System.Exception("Не найден шейдер Lit для конвейера " + Current + ". Проверьте Project Settings → Graphics.");
            }
            Material m = new Material(shader);
            m.color = color; // и _BaseColor в URP/HDRP: он помечен [MainColor]
            if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", color);
            if (glow > 0f)
            {
                m.EnableKeyword("_EMISSION");
                m.SetColor("_EmissionColor", color * glow);
#if UNITY_6000_7_OR_NEWER
                m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeIndirectEmission;
#else
                m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
#endif
            }
            m.enableInstancing = true;
            return m;
        }

        /// <summary>Полупрозрачная гладь воды. В HDRP останется непрозрачной — там прозрачность настраивается иначе.</summary>
        public static Material Water(Color color, float opacity)
        {
            color.a = opacity;
            Material m = Lit(color, 0f);
            switch (Current)
            {
                case Pipeline.Universal:
                    m.SetFloat("_Surface", 1f); // Transparent
                    m.SetFloat("_Blend", 0f); // Alpha
                    m.SetOverrideTag("RenderType", "Transparent");
                    m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                    SetBlend(m, BlendMode.SrcAlpha, BlendMode.OneMinusSrcAlpha);
                    break;
                case Pipeline.BuiltIn:
                    m.SetFloat("_Mode", 3f); // Transparent
                    m.SetOverrideTag("RenderType", "Transparent");
                    m.EnableKeyword("_ALPHAPREMULTIPLY_ON");
                    SetBlend(m, BlendMode.One, BlendMode.OneMinusSrcAlpha);
                    break;
                default:
                    return m;
            }
            m.SetFloat("_ZWrite", 0f);
            m.renderQueue = (int)RenderQueue.Transparent;
            if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", 0.85f);
            if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", 0.85f);
            return m;
        }

        static void SetBlend(Material m, BlendMode src, BlendMode dst)
        {
            m.SetFloat("_SrcBlend", (float)src);
            m.SetFloat("_DstBlend", (float)dst);
            if (m.HasProperty("_SrcBlendAlpha")) m.SetFloat("_SrcBlendAlpha", (float)BlendMode.One);
            if (m.HasProperty("_DstBlendAlpha")) m.SetFloat("_DstBlendAlpha", (float)dst);
        }

        /// <summary>Материал земли (Terrain) или null — тогда Unity берёт материал земли по умолчанию.</summary>
        public static Material Terrain()
        {
            Shader s;
            switch (Current)
            {
                case Pipeline.Universal: s = Find("Universal Render Pipeline/Terrain/Lit"); break;
                case Pipeline.HighDefinition: s = Find("HDRP/TerrainLit"); break;
                default: s = Find("Nature/Terrain/Standard"); break;
            }
            return s == null ? null : new Material(s);
        }
    }
}
