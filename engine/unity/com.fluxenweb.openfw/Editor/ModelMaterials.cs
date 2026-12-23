// Материалы моделей из art/models/ruins, которым мало обычного импорта Unity (OBJ + MTL):
//   RuinsGlow — тот же атлас, но светится сам (руны, кристаллы, знак святилища);
//   RuinsFlow — вода водопада: картинка с прозрачностью бежит вниз (OpenFW/ToonFall; не URP — стоячая вода с картинкой).
// Остальные материалы модели не трогаются. Не проверено в Unity на момент написания.
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW.Import
{
    public class ModelMaterials
    {
        const string FallShader = "OpenFW/ToonFall";
        // Сила свечения — как у фигур-заглушек рун и кристаллов в data/props.json (glow).
        const float Glow = 0.8f;

        readonly Dictionary<string, Material> made = new Dictionary<string, Material>();

        /// <summary>Заменяет особые материалы у частей модели на свои.</summary>
        public void Apply(IEnumerable<Renderer> renderers)
        {
            foreach (Renderer r in renderers)
            {
                Material[] mats = r.sharedMaterials;
                bool changed = false;
                for (int i = 0; i < mats.Length; i++)
                {
                    Material m = Special(mats[i]);
                    if (m == null) continue;
                    mats[i] = m;
                    changed = true;
                    // Струя тонкая и прозрачная — тени от неё нет, как в песочнице.
                    if (m == Made("fall") && mats.Length == 1) r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                }
                if (changed) r.sharedMaterials = mats;
            }
        }

        Material Special(Material source)
        {
            if (source == null) return null;
            if (source.name.Contains("RuinsGlow")) return Made("glow") ?? Keep("glow", GlowMaterial(source));
            if (source.name.Contains("RuinsFlow")) return Made("fall") ?? Keep("fall", FallMaterial(source));
            return null;
        }

        Material Made(string key)
        {
            Material m;
            return made.TryGetValue(key, out m) ? m : null;
        }

        Material Keep(string key, Material m)
        {
            return made[key] = GeneratedAssets.Save(m, "Materials", "ruins_" + key);
        }

        static Material GlowMaterial(Material source)
        {
            Texture atlas = Picture(source);
            Material m = PipelineMaterials.Lit(Color.white, Glow);
            Put(m, atlas);
            if (m.HasProperty("_EmissionMap")) m.SetTexture("_EmissionMap", atlas);
            return m;
        }

        static Material FallMaterial(Material source)
        {
            Texture water = Picture(source);
            Shader s = Shader.Find(FallShader);
            Material m = s != null && s.isSupported ? new Material(s) : PipelineMaterials.Water(Color.white, 0.9f);
            Put(m, water);
            return m;
        }

        static Texture Picture(Material m)
        {
            if (m.HasProperty("_BaseMap") && m.GetTexture("_BaseMap") != null) return m.GetTexture("_BaseMap");
            if (m.HasProperty("_BaseColorMap") && m.GetTexture("_BaseColorMap") != null) return m.GetTexture("_BaseColorMap");
            return m.HasProperty("_MainTex") ? m.GetTexture("_MainTex") : null;
        }

        static void Put(Material m, Texture t)
        {
            foreach (string slot in new[] { "_BaseMap", "_BaseColorMap", "_MainTex" })
                if (m.HasProperty(slot)) m.SetTexture(slot, t);
        }
    }
}
