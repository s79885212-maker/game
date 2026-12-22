// Графика долины при импорте: тени солнца, затенение в углах (SSAO) и постобработка. Числа — data/look.json →
// shadows, ssao, post, lights. Тени, SSAO, HDR и огни — настройки URP самого проекта (меняются ассеты конвейера и рендерера),
// поэтому их можно не трогать: enabled: false. Настройки меняются через SerializedObject по именам полей —
// чего в этой версии URP нет, то пропускается с предупреждением, импорт не падает.
using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
#if OPENFW_URP
using UnityEngine.Rendering.Universal;
#endif

namespace OpenFW.Import
{
    public static class GraphicsSetup
    {
        const string SsaoType = "UnityEngine.Rendering.Universal.ScreenSpaceAmbientOcclusion, Unity.RenderPipelines.Universal.Runtime";

        public static void Apply(LookFile look, ValleyLook vl, GameObject root)
        {
            RenderPipelineAsset pipeline = GraphicsSettings.currentRenderPipeline;
            if (pipeline == null) return;
            var so = new SerializedObject(pipeline);
            Shadows(look.shadows, so);
            Ssao(look.ssao, so);
            Lights(look.lights, look.post, so);
            Post(look.post, vl, root);
            AssetDatabase.SaveAssets();
        }

        // ---------- Тени ----------

        static void Shadows(ShadowsMeta s, SerializedObject pipeline)
        {
            if (s == null || !s.enabled) return;
            Set(pipeline, "m_MainLightShadowsSupported", p => p.boolValue = true);
            Set(pipeline, "m_ShadowDistance", p => p.floatValue = s.distance);
            Set(pipeline, "m_ShadowCascadeCount", p => p.intValue = s.cascades);
            Set(pipeline, "m_MainLightShadowmapResolution", p => p.intValue = s.resolution);
            Set(pipeline, "m_SoftShadowsSupported", p => p.boolValue = s.soft);
            pipeline.ApplyModifiedProperties();
        }

        // ---------- HDR, огни и снимок кадра ----------

        /// <summary>
        /// HDR — чтобы свечение ярче белого дошло до Bloom, а не обрезалось до 1. Огни в каждой точке — свет у груди существ.
        /// Снимок кадра и глубины — преломление воды и льда, марево, мягкие частицы (Shaders/Summon*.shader).
        /// </summary>
        static void Lights(LightsMeta s, PostMeta post, SerializedObject pipeline)
        {
            if (post != null && post.enabled) Set(pipeline, "m_SupportsHDR", p => p.boolValue = true);
            if (s != null)
            {
                if (s.perPixel)
                {
                    Set(pipeline, "m_AdditionalLightsRenderingMode", p => p.intValue = 1); // PerPixel
                    Set(pipeline, "m_AdditionalLightsPerObjectLimit", p => p.intValue = s.max);
                }
                if (s.sceneCopy)
                {
                    Set(pipeline, "m_RequireOpaqueTexture", p => p.boolValue = true);
                    Set(pipeline, "m_RequireDepthTexture", p => p.boolValue = true);
                }
            }
            pipeline.ApplyModifiedProperties();
        }

        // ---------- Затенение в углах ----------

        /// <summary>
        /// SSAO — дополнение рендерера URP. AfterOpaque: затенение ложится поверх готовой картинки, поэтому
        /// работает и со своими шейдерами долины; глубину берём готовую (Source = Depth).
        /// </summary>
        static void Ssao(SsaoMeta s, SerializedObject pipeline)
        {
            if (s == null) return;
            ScriptableObject renderer = DefaultRenderer(pipeline);
            Type type = Type.GetType(SsaoType);
            if (renderer == null || type == null)
            {
                if (s.enabled) Debug.LogWarning("OpenFW: SSAO не подключён — не найден рендерер URP или сам эффект.");
                return;
            }
            var so = new SerializedObject(renderer);
            SerializedProperty features = so.FindProperty("m_RendererFeatures");
            SerializedProperty map = so.FindProperty("m_RendererFeatureMap");
            if (features == null || map == null) return;

            UnityEngine.Object feature = null;
            for (int i = 0; i < features.arraySize; i++)
            {
                UnityEngine.Object f = features.GetArrayElementAtIndex(i).objectReferenceValue;
                if (f != null && f.GetType() == type) feature = f;
            }
            if (feature == null)
            {
                if (!s.enabled) return;
                ScriptableObject made = ScriptableObject.CreateInstance(type);
                made.name = "ScreenSpaceAmbientOcclusion";
                AssetDatabase.AddObjectToAsset(made, renderer);
                long id;
                string guid;
                AssetDatabase.TryGetGUIDAndLocalFileIdentifier(made, out guid, out id);
                features.arraySize++;
                features.GetArrayElementAtIndex(features.arraySize - 1).objectReferenceValue = made;
                map.arraySize++;
                map.GetArrayElementAtIndex(map.arraySize - 1).longValue = id;
                so.ApplyModifiedProperties();
                feature = made;
            }

            var fo = new SerializedObject(feature);
            Set(fo, "m_Active", p => p.boolValue = s.enabled);
            Set(fo, "m_Settings.AfterOpaque", p => p.boolValue = true);
            Set(fo, "m_Settings.Source", p => p.enumValueIndex = 0); // Depth
            Set(fo, "m_Settings.Intensity", p => p.floatValue = s.intensity);
            Set(fo, "m_Settings.Radius", p => p.floatValue = s.radius);
            fo.ApplyModifiedProperties();
            EditorUtility.SetDirty(renderer);
        }

        static ScriptableObject DefaultRenderer(SerializedObject pipeline)
        {
            SerializedProperty list = pipeline.FindProperty("m_RendererDataList");
            SerializedProperty index = pipeline.FindProperty("m_DefaultRendererIndex");
            if (list == null || index == null || index.intValue < 0 || index.intValue >= list.arraySize) return null;
            return list.GetArrayElementAtIndex(index.intValue).objectReferenceValue as ScriptableObject;
        }

        static void Set(SerializedObject so, string name, Action<SerializedProperty> write)
        {
            SerializedProperty p = so.FindProperty(name);
            if (p != null) write(p);
            else Debug.LogWarning("OpenFW: в этой версии URP нет настройки " + name + " — пропущена.");
        }

        // ---------- Постобработка ----------

        /// <summary>Общий Volume долины: свечение и цвет. Профиль — в Generated, камеру включает ValleyLook в игре.</summary>
        static void Post(PostMeta s, ValleyLook vl, GameObject root)
        {
            if (s == null || !s.enabled) return;
#if OPENFW_URP
            VolumeProfile profile = GeneratedAssets.Save(ScriptableObject.CreateInstance<VolumeProfile>(), "Materials", "PostProfile");

            Bloom bloom = Add<Bloom>(profile);
            bloom.intensity.Override(s.bloom.intensity);
            bloom.threshold.Override(s.bloom.threshold);
            if (s.bloom.scatter > 0f) bloom.scatter.Override(s.bloom.scatter); // в старой выгрузке поля нет
            bloom.highQualityFiltering.Override(true); // без него мелкие искры мерцают

            if (s.tonemapping == "neutral" || s.tonemapping == "aces")
            {
                Tonemapping tone = Add<Tonemapping>(profile);
                tone.mode.Override(s.tonemapping == "aces" ? TonemappingMode.ACES : TonemappingMode.Neutral);
            }
            if (s.vignette > 0f)
            {
                Vignette vignette = Add<Vignette>(profile);
                vignette.intensity.Override(s.vignette);
                vignette.smoothness.Override(0.4f);
            }

            ColorAdjustments color = Add<ColorAdjustments>(profile);
            color.postExposure.Override(s.exposure);
            color.contrast.Override(s.contrast);
            color.saturation.Override(s.saturation);
            EditorUtility.SetDirty(profile);

            GameObject go = new GameObject("PostProcessing");
            go.transform.SetParent(root.transform, false);
            Volume volume = go.AddComponent<Volume>();
            volume.isGlobal = true;
            volume.priority = 1f;
            volume.sharedProfile = profile;

            vl.postProcessing = true;
            vl.antialiasing = s.antialiasing;
#else
            Debug.LogWarning("OpenFW: постобработка не собрана — пакет URP старше 17 или не найден.");
#endif
        }

#if OPENFW_URP
        /// <summary>Эффект внутри профиля должен лежать в том же ассете — иначе пропадёт после перезапуска редактора.</summary>
        static T Add<T>(VolumeProfile profile) where T : VolumeComponent
        {
            T c = profile.Add<T>(false);
            c.name = typeof(T).Name;
            AssetDatabase.AddObjectToAsset(c, profile);
            return c;
        }
#endif
    }
}
