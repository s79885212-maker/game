// Призванные существа при импорте долины: из art/models/summons/*.glb (их разбирает glTFast) и data/summons.json собирает
// префабы — свои материалы, три уровня подробности, клипы под управление игрой — и кладёт ссылки в SummonModels на Valley.
// Своих чисел нет. Нет glTFast или файлов — предупреждение, а существа в игре остаются простыми фигурами.
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;
using OpenFW.Core;
using OpenFW.Game;
using OpenFW.World;

namespace OpenFW.Import
{
    public static class SummonBuilder
    {
        /// <summary>Возвращает строку для сводки импорта или null, если вида существ в данных нет.</summary>
        public static string Build(string dataDir, ModelLibrary library, GameObject valley)
        {
            if (string.IsNullOrEmpty(dataDir) || !File.Exists(Path.Combine(dataDir, "summons.json"))) return null;
            if (!SummonMaterials.Available())
            {
                Debug.LogWarning("OpenFW: шейдеры призванных существ не собрались (нужен URP) — существа будут простыми фигурами.");
                return null;
            }
            SummonLook look = SummonLook.Create(DataFiles.FromFolder(dataDir).Read("summons.json"));
            SummonModels shelf = valley.AddComponent<SummonModels>();
            shelf.figure = SummonMaterials.Figure();

            var effects = new List<SummonModels.Effect>();
            foreach (SummonEffect e in look.Effects.Values) effects.Add(new SummonModels.Effect { id = e.Id, material = SummonMaterials.Effect(e) });
            shelf.effects = effects.ToArray();

            var models = new List<SummonModels.Model>();
            foreach (SummonModelLook m in look.Models.Values)
            {
                string problem;
                SummonRig rig = BuildModel(m, look, library.Get(m.File), out problem);
                if (rig != null) models.Add(new SummonModels.Model { id = m.Id, prefab = rig });
                else Debug.LogWarning("OpenFW: существо " + m.Id + " — " + problem + "; в игре будет простая фигура.");
            }
            shelf.models = models.ToArray();
            return "Моделей призванных существ: " + models.Count + " из " + look.Models.Count + ".";
        }

        static SummonRig BuildModel(SummonModelLook m, SummonLook look, GameObject source, out string problem)
        {
            string path = ModelLibrary.Root + "/" + m.File;
            if (source == null)
            {
                problem = "модель не открылась (" + path + "): нужен пакет com.unity.cloud.gltfast и файлы Git LFS";
                return null;
            }
            AnimationClip[] clips = Clips(path, m.Id, out problem);
            if (clips == null) return null;

            GameObject go = Object.Instantiate(source);
            try
            {
                go.name = m.Id;
                foreach (Animator a in go.GetComponentsInChildren<Animator>(true)) Object.DestroyImmediate(a);
                foreach (Animation a in go.GetComponentsInChildren<Animation>(true)) Object.DestroyImmediate(a);

                Transform top = ClipRoot(go.transform, clips[0]);
                if (top == null)
                {
                    problem = "клипы не подходят к скелету";
                    return null;
                }
                SummonRig rig = go.AddComponent<SummonRig>();
                rig.clips = clips;
                rig.animator = top.gameObject.AddComponent<Animator>();
                rig.animator.applyRootMotion = false;
                rig.animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;

                if (!Materials(go, m, look, path, out problem)) return null;
                Levels(go, rig, look);

                GameObject prefab = PrefabUtility.SaveAsPrefabAsset(go, GeneratedAssets.Folder("Summons") + "/" + m.Id + ".prefab");
                return prefab.GetComponent<SummonRig>();
            }
            finally
            {
                Object.DestroyImmediate(go);
            }
        }

        /// <summary>Копии клипов в порядке SummonLook.Clips. Не legacy: ими управляет Playables, а не компонент Animation.</summary>
        static AnimationClip[] Clips(string path, string id, out string problem)
        {
            var found = new Dictionary<string, AnimationClip>();
            foreach (Object o in AssetDatabase.LoadAllAssetsAtPath(path))
            {
                AnimationClip c = o as AnimationClip;
                if (c != null) found[c.name] = c;
            }
            var clips = new AnimationClip[SummonLook.Clips.Length];
            for (int i = 0; i < clips.Length; i++)
            {
                AnimationClip c;
                if (!found.TryGetValue(SummonLook.Clips[i], out c))
                {
                    problem = "нет клипа " + SummonLook.Clips[i] + " (в настройках импорта .glb анимация должна быть включена)";
                    return null;
                }
                AnimationClip copy = Object.Instantiate(c);
                copy.legacy = false;
                clips[i] = GeneratedAssets.Save(copy, "Meshes", id + "_" + SummonLook.Clips[i]);
            }
            problem = null;
            return clips;
        }

        /// <summary>Узел, от которого отсчитаны пути кривых: на него и ставится Animator.</summary>
        internal static Transform ClipRoot(Transform root, AnimationClip clip)
        {
            EditorCurveBinding[] curves = AnimationUtility.GetCurveBindings(clip);
            if (curves.Length == 0) return null;
            foreach (Transform t in root.GetComponentsInChildren<Transform>(true)) if (t.Find(curves[0].path) != null) return t;
            return null;
        }

        static bool Materials(GameObject go, SummonModelLook m, SummonLook look, string path, out string problem)
        {
            Dictionary<string, GlbMaterial> glb = GlbInfo.Materials(File.ReadAllBytes(Path.Combine(Path.GetDirectoryName(Application.dataPath), path)));
            var made = new Dictionary<string, Material>();
            foreach (var kv in m.Materials)
            {
                GlbMaterial g;
                if (glb.TryGetValue(kv.Key, out g)) made[kv.Key] = SummonMaterials.Surface(g, look.Surfaces[kv.Value], "Summon_" + m.Id + "_" + kv.Key);
            }
            var fixedMeshes = new Dictionary<Mesh, Mesh>();
            foreach (Renderer r in go.GetComponentsInChildren<Renderer>(true))
            {
                Material[] slots = r.sharedMaterials;
                for (int i = 0; i < slots.Length; i++)
                {
                    Material mine;
                    if (slots[i] == null || !made.TryGetValue(slots[i].name, out mine))
                    {
                        problem = "у части " + r.name + " неизвестный материал " + (slots[i] == null ? "(пусто)" : slots[i].name);
                        return false;
                    }
                    slots[i] = mine;
                }
                r.sharedMaterials = slots;
                bool flame = slots.Length > 0 && slots[0].shader.name == "OpenFW/SummonFlame";
                r.shadowCastingMode = flame ? UnityEngine.Rendering.ShadowCastingMode.Off : UnityEngine.Rendering.ShadowCastingMode.On;
                SkinnedMeshRenderer skin = r as SkinnedMeshRenderer;
                if (skin == null) continue;
                foreach (Material s in slots)
                {
                    if (!s.HasProperty("_Sway") || s.GetVector("_Sway").x <= 0f || skin.sharedMesh.HasVertexAttribute(UnityEngine.Rendering.VertexAttribute.TexCoord1)) continue;
                    Debug.LogWarning("OpenFW: у " + m.Id + " (" + r.name + ") нет второй развёртки — листва не будет качаться. Пересоберите модель: npm run summons.");
                }
                skin.sharedMesh = WithTangents(skin.sharedMesh, m.Id, fixedMeshes);
                // Замах и волна выходят за границы спокойной позы — с запасом, чтобы существо не пропадало у края кадра.
                Bounds b = skin.localBounds;
                b.Expand(b.size.magnitude * 0.4f);
                skin.localBounds = b;
            }
            problem = null;
            return true;
        }

        /// <summary>Картам нормалей нужны касательные; если glTFast их не посчитал — копия сетки с ними.</summary>
        static Mesh WithTangents(Mesh mesh, string id, Dictionary<Mesh, Mesh> done)
        {
            if (mesh == null || mesh.HasVertexAttribute(UnityEngine.Rendering.VertexAttribute.Tangent)) return mesh;
            Mesh copy;
            if (done.TryGetValue(mesh, out copy)) return copy;
            copy = Object.Instantiate(mesh);
            copy.RecalculateTangents();
            return done[mesh] = GeneratedAssets.Save(copy, "Meshes", id + "_" + done.Count);
        }

        /// <summary>Уровни подробности: части с _lod1 и _lod2 в имени — дальние (tools/models/summon-glb.ts).</summary>
        static void Levels(GameObject go, SummonRig rig, SummonLook look)
        {
            rig.renderers = go.GetComponentsInChildren<Renderer>(true);
            var levels = new List<Renderer>[] { new List<Renderer>(), new List<Renderer>(), new List<Renderer>() };
            var bounds = new Bounds(new Vector3(0f, 1f, 0f), Vector3.zero);
            foreach (Renderer r in rig.renderers)
            {
                int level = Level(r.transform);
                levels[level].Add(r);
                if (level == 0) bounds.Encapsulate(MeshBounds(r));
            }
            rig.height = Mathf.Max(0.5f, bounds.max.y);
            LODGroup group = go.AddComponent<LODGroup>();
            group.SetLODs(new[]
            {
                new LOD((float)look.LodMid, levels[0].ToArray()),
                new LOD((float)look.LodFar, levels[1].ToArray()),
                new LOD((float)look.LodCull, levels[2].ToArray()),
            });
            group.localReferencePoint = new Vector3(0f, rig.height / 2f, 0f);
            group.size = rig.height;
        }

        static int Level(Transform t)
        {
            for (; t != null; t = t.parent)
            {
                if (t.name.Contains("_lod1")) return 1;
                if (t.name.Contains("_lod2")) return 2;
            }
            return 0;
        }

        /// <summary>Границы сетки в покое: у скелетной модели вершины записаны уже в осях всей модели.</summary>
        static Bounds MeshBounds(Renderer r)
        {
            SkinnedMeshRenderer skin = r as SkinnedMeshRenderer;
            return skin != null && skin.sharedMesh != null ? skin.sharedMesh.bounds : r.bounds;
        }
    }
}
