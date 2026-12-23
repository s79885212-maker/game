// Звери при импорте долины: из build/terrain/creatures.json (npm run terrain) и art/models/creatures/*.glb (их разбирает glTFast)
// собирает префабы, ставит стада и рои мотыльков в сцену и отдаёт их CreatureLife, а модели волка и болотника — EnemyViews
// (CreatureModels). Своих чисел о мире нет. Нет glTFast или файлов — предупреждение: зверей не видно, враги остаются фигурами.
//
// У всех уровней подробности вида один и тот же скелет (tools/models/creatures.ts), поэтому в префабе он один — от ближнего
// уровня: дальние сетки привязаны к нему же, клип играет один раз на всех.
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;
using OpenFW.Game;
using OpenFW.World;

namespace OpenFW.Import
{
    public class CreatureBuilder
    {
        const string ToonShader = "OpenFW/ToonCreature";
        // Мотылёк светится своим окрасом чуть ярче, чем нарисован, — как в песочнице (web/valley-creatures.js).
        const float MothGlow = 1.6f;

        readonly ModelLibrary library;
        readonly Dictionary<string, Material> materials = new Dictionary<string, Material>();

        CreatureBuilder(ModelLibrary library)
        {
            this.library = library;
        }

        /// <summary>Собирает и ставит зверей внутрь valley. Возвращает строку для сводки импорта или null (старая выгрузка).</summary>
        public static string Build(ValleyFiles files, ModelLibrary library, GameObject valley)
        {
            CreaturesFile file = files.creatures;
            if (file == null || file.species == null) return null;
            CreatureBuilder b = new CreatureBuilder(library);
            var prefabs = new Dictionary<string, GameObject>();
            var enemies = new List<CreatureModels.Model>();
            foreach (SpeciesMeta s in file.species)
            {
                string problem;
                GameObject prefab = b.BuildSpecies(s, files.props.draw.far, out problem);
                if (prefab == null)
                {
                    Debug.LogWarning("OpenFW: зверь «" + s.name + "» — " + problem + (string.IsNullOrEmpty(s.enemy) ? "; в сцене его не будет." : "; враг останется фигурой."));
                    continue;
                }
                prefabs[s.id] = prefab;
                if (!string.IsNullOrEmpty(s.enemy)) enemies.Add(new CreatureModels.Model { enemy = s.enemy, prefab = prefab });
            }
            valley.AddComponent<CreatureModels>().models = enemies.ToArray();

            GameObject root = new GameObject("Creatures");
            root.transform.SetParent(valley.transform, false);
            CreatureLife life = root.AddComponent<CreatureLife>();
            life.valley = valley.GetComponent<ValleyRoot>();
            life.viewDistance = files.props.draw.far;
            int placed = PlaceHerds(file, prefabs, root.transform, life);
            int moths = PlaceSwarms(file, b.BuildMoth(file.moth), root.transform, life);
            return "Зверей: " + placed + ", роёв мотыльков: " + moths + ", врагов с моделью: " + enemies.Count + ".";
        }

        // ---------- расстановка ----------

        /// <summary>Порядок — как в файле: по нему ядро считает стада и случайность (как в песочнице).</summary>
        static int PlaceHerds(CreaturesFile file, Dictionary<string, GameObject> prefabs, Transform root, CreatureLife life)
        {
            int n = 0;
            foreach (CreatureMeta c in file.creatures ?? new CreatureMeta[0])
            {
                GameObject prefab;
                if (!prefabs.TryGetValue(c.species, out prefab)) continue;
                GameObject g = (GameObject)PrefabUtility.InstantiatePrefab(prefab, root);
                g.name = c.species + " " + n;
                // В файле z — на юг и rotY 0 — лицом на юг; в Unity z — на север, поэтому 180 − rotY.
                g.transform.localPosition = new Vector3(c.x, c.y, -c.z);
                g.transform.localRotation = Quaternion.Euler(0f, 180f - c.rotY, 0f);
                g.transform.localScale = Vector3.one * c.scale;
                life.creatures.Add(new CreatureBody { body = g.transform, species = c.species, herd = c.herd });
                n++;
            }
            return n;
        }

        static int PlaceSwarms(CreaturesFile file, GameObject moth, Transform root, CreatureLife life)
        {
            if (moth == null) return 0;
            int n = 0;
            foreach (SwarmMeta s in file.swarms ?? new SwarmMeta[0])
            {
                GameObject g = new GameObject("Swarm " + n + " (" + s.at + ")");
                g.transform.SetParent(root, false);
                g.transform.localPosition = new Vector3(s.x, s.y, -s.z);
                life.swarms.Add(new MothSwarmBody { centre = g.transform, moth = moth, count = s.count, radius = s.radius, height = new Vector2(s.heightMin, s.heightMax) });
                n++;
            }
            return n;
        }

        // ---------- префаб вида ----------

        GameObject BuildSpecies(SpeciesMeta s, float far, out string problem)
        {
            string near = s.file + "_lod0.glb";
            GameObject source = library.Get(near);
            if (source == null)
            {
                problem = "модель не открылась (" + ModelLibrary.Root + "/" + near + "): нужен пакет com.unity.cloud.gltfast, npm run models и файлы Git LFS";
                return null;
            }
            AnimationClip[] clips = Clips(near, s.id, out problem);
            if (clips == null) return null;

            GameObject root = new GameObject(s.id);
            try
            {
                Transform body = Copy(source, root.transform);
                Transform top = SummonBuilder.ClipRoot(body, clips[0]);
                if (top == null)
                {
                    problem = "клипы не подходят к скелету";
                    return null;
                }
                Animation anim = top.gameObject.AddComponent<Animation>();
                AnimationUtility.SetAnimationClips(anim, clips);
                anim.playAutomatically = false;
                anim.cullingType = AnimationCullingType.BasedOnRenderers;

                var bones = new Dictionary<string, Transform>();
                foreach (Transform t in body.GetComponentsInChildren<Transform>(true)) if (!bones.ContainsKey(t.name)) bones[t.name] = t;
                var levels = new List<Renderer[]> { body.GetComponentsInChildren<Renderer>(true) };
                Paint(levels[0], near);
                for (int k = 1; k < s.lodDistances.Length; k++)
                {
                    Renderer[] level = FarLevel(s.file + "_lod" + k + ".glb", root.transform, top, bones);
                    if (level == null) break; // нет дальнего уровня — вдали останется предыдущий
                    levels.Add(level);
                }
                foreach (Renderer[] level in levels) foreach (Renderer r in level) Widen(r as SkinnedMeshRenderer);
                Levels(root, levels, s, far);
                return PrefabUtility.SaveAsPrefabAsset(root, GeneratedAssets.Folder("Creatures") + "/" + s.id + ".prefab");
            }
            finally
            {
                Object.DestroyImmediate(root);
            }
        }

        /// <summary>Копия модели без проигрывателей glTFast: свой ставим сами.</summary>
        static Transform Copy(GameObject source, Transform parent)
        {
            GameObject g = Object.Instantiate(source, parent);
            g.name = source.name;
            foreach (Animator a in g.GetComponentsInChildren<Animator>(true)) Object.DestroyImmediate(a);
            foreach (Animation a in g.GetComponentsInChildren<Animation>(true)) Object.DestroyImmediate(a);
            return g.transform;
        }

        /// <summary>
        /// Копии клипов под компонент Animation (legacy). Имя файла — имя клипа: по нему его включает CreatureClips.
        /// </summary>
        static AnimationClip[] Clips(string file, string id, out string problem)
        {
            string folder = GeneratedAssets.Sub("Creatures", id);
            var clips = new List<AnimationClip>();
            foreach (Object o in AssetDatabase.LoadAllAssetsAtPath(ModelLibrary.Root + "/" + file))
            {
                AnimationClip c = o as AnimationClip;
                if (c == null || c.name.StartsWith("__preview__")) continue;
                AnimationClip copy = Object.Instantiate(c);
                copy.legacy = true;
                clips.Add(GeneratedAssets.Save(copy, folder, c.name));
            }
            problem = clips.Count > 0 ? null : "в .glb нет клипов (в настройках импорта анимация должна быть включена)";
            return clips.Count > 0 ? clips.ToArray() : null;
        }

        /// <summary>Дальний уровень: только сетки, пересаженные на скелет ближнего. null — модели нет или скелет другой.</summary>
        Renderer[] FarLevel(string file, Transform root, Transform top, Dictionary<string, Transform> bones)
        {
            GameObject source = library.Get(file);
            if (source == null) return null;
            Transform copy = Copy(source, root);
            var skins = new List<Renderer>();
            foreach (SkinnedMeshRenderer skin in copy.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            {
                Transform[] mine = skin.bones;
                bool ok = true;
                for (int i = 0; i < mine.Length; i++) ok &= mine[i] != null && bones.TryGetValue(mine[i].name, out mine[i]);
                if (!ok)
                {
                    Debug.LogWarning("OpenFW: у " + file + " другой скелет — уровень пропущен (npm run models creatures).");
                    foreach (Renderer r in skins) Object.DestroyImmediate(r.gameObject);
                    Object.DestroyImmediate(copy.gameObject);
                    return null;
                }
                // Своя пустышка вместо узла glTF: у того среди детей может быть скелет, который сейчас удалим.
                GameObject g = new GameObject(Path.GetFileNameWithoutExtension(file));
                g.transform.SetParent(top, false);
                SkinnedMeshRenderer to = g.AddComponent<SkinnedMeshRenderer>();
                to.sharedMesh = skin.sharedMesh;
                to.sharedMaterials = skin.sharedMaterials;
                to.bones = mine;
                Transform rootBone;
                to.rootBone = skin.rootBone != null && bones.TryGetValue(skin.rootBone.name, out rootBone) ? rootBone : mine[0];
                to.localBounds = skin.localBounds;
                skins.Add(to);
            }
            Object.DestroyImmediate(copy.gameObject);
            if (skins.Count == 0) return null;
            Paint(skins, file);
            return skins.ToArray();
        }

        /// <summary>Прыжок и падение выходят за границы спокойной позы — с запасом, чтобы зверь не пропадал у края кадра.</summary>
        static void Widen(SkinnedMeshRenderer skin)
        {
            if (skin == null) return;
            Bounds b = skin.localBounds;
            b.Expand(b.size.magnitude * 0.4f);
            skin.localBounds = b;
        }

        /// <summary>Уровни по дальностям из creatures.json → lods; последний — до дальности объектов (render.json → props.far).</summary>
        static void Levels(GameObject root, List<Renderer[]> levels, SpeciesMeta s, float far)
        {
            LODGroup group = root.AddComponent<LODGroup>();
            LOD[] set = new LOD[levels.Count];
            float last = 1f;
            for (int i = 0; i < set.Length; i++)
            {
                float until = i + 1 < set.Length ? s.lodDistances[i + 1] : far;
                last = Mathf.Min(PropBuilder.ScreenHeightAt(s.height, Mathf.Max(1f, until)), last * 0.999f); // доли убывают
                set[i] = new LOD(last, levels[i]);
            }
            group.SetLODs(set);
            group.localReferencePoint = new Vector3(0f, s.height / 2f, 0f);
            group.size = s.height;
        }

        // ---------- мотылёк ----------

        /// <summary>Мотылёк без скелета: одна сетка с цветом в вершинах и одна светящаяся краска — их в долине десятки.</summary>
        GameObject BuildMoth(string file)
        {
            GameObject source = library.Get(file + ".glb");
            Shader shader = Toon();
            if (source == null || shader == null)
            {
                Debug.LogWarning("OpenFW: мотыльков не будет — " + (source == null ? "нет модели " + file + ".glb." : "шейдер " + ToonShader + " не собрался (нужен URP)."));
                return null;
            }
            Dictionary<string, GlbMaterial> glb = Glb(file + ".glb");
            var v = new List<Vector3>();
            var normals = new List<Vector3>();
            var colors = new List<Color>();
            var t = new List<int>();
            foreach (SkinnedMeshRenderer r in source.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            {
                Mesh m = r.sharedMesh;
                if (m == null || !m.isReadable) continue;
                Vector3[] mv = m.vertices, mn = m.normals;
                Color[] mc = m.colors;
                for (int k = 0; k < m.subMeshCount; k++)
                {
                    GlbMaterial g;
                    Material part = k < r.sharedMaterials.Length ? r.sharedMaterials[k] : null;
                    Color paint = part != null && glb.TryGetValue(part.name, out g) ? new Color((float)g.Color[0], (float)g.Color[1], (float)g.Color[2]) : Color.white;
                    foreach (int i in m.GetTriangles(k))
                    {
                        t.Add(v.Count);
                        v.Add(mv[i]);
                        normals.Add(mn.Length > 0 ? mn[i] : Vector3.up);
                        colors.Add(mc.Length > 0 ? mc[i] * paint : paint);
                    }
                }
            }
            if (v.Count == 0)
            {
                Debug.LogWarning("OpenFW: сетка мотылька не читается — мотыльков не будет.");
                return null;
            }
            Mesh mesh = new Mesh();
            mesh.SetVertices(v);
            mesh.SetNormals(normals);
            mesh.SetColors(colors);
            mesh.SetTriangles(t, 0);
            mesh.RecalculateBounds();
            Material glow = new Material(shader);
            glow.SetVector("_Color", new Vector4(0f, 0f, 0f, 1f));
            glow.SetVector("_Glow", new Vector4(0f, 0f, 0f, MothGlow));
            glow.SetFloat("_Rim", 0f);
            glow.SetFloat("_Cull", 0f);

            GameObject go = new GameObject("rune_moth");
            go.AddComponent<MeshFilter>().sharedMesh = GeneratedAssets.Save(mesh, "Meshes", "rune_moth");
            MeshRenderer mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = GeneratedAssets.Save(glow, "Materials", "Creature_moth");
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            GameObject prefab = PrefabUtility.SaveAsPrefabAsset(go, GeneratedAssets.Folder("Creatures") + "/rune_moth.prefab");
            Object.DestroyImmediate(go);
            return prefab;
        }

        // ---------- краски ----------

        static Shader Toon()
        {
            Shader s = Shader.Find(ToonShader);
            return s != null && s.isSupported ? s : null;
        }

        static Dictionary<string, GlbMaterial> Glb(string file)
        {
            return GlbInfo.Materials(File.ReadAllBytes(Path.Combine(Path.GetDirectoryName(Application.dataPath), ModelLibrary.Root, file)));
        }

        /// <summary>Краски glTF → мультяшные: по имени, одни на всех зверей. Нет шейдера (не URP) — остаются краски glTFast.</summary>
        void Paint(IEnumerable<Renderer> renderers, string file)
        {
            Shader shader = Toon();
            if (shader == null) return;
            Dictionary<string, GlbMaterial> glb = Glb(file);
            foreach (Renderer r in renderers)
            {
                Material[] slots = r.sharedMaterials;
                for (int i = 0; i < slots.Length; i++)
                {
                    GlbMaterial g;
                    if (slots[i] != null && glb.TryGetValue(slots[i].name, out g)) slots[i] = Coat(g, shader);
                }
                r.sharedMaterials = slots;
            }
        }

        Material Coat(GlbMaterial g, Shader shader)
        {
            Material m;
            if (materials.TryGetValue(g.Name, out m)) return m;
            m = new Material(shader);
            m.SetVector("_Color", new Vector4((float)g.Color[0], (float)g.Color[1], (float)g.Color[2], 1f));
            m.SetVector("_Glow", new Vector4((float)g.Glow[0], (float)g.Glow[1], (float)g.Glow[2], 0f));
            m.SetFloat("_Gloss", 1f - (float)g.Roughness);
            m.SetFloat("_Cull", g.DoubleSided ? 0f : 2f);
            return materials[g.Name] = GeneratedAssets.Save(m, "Materials", "Creature_" + g.Name);
        }
    }
}
