// Объекты долины: по префабу на вид из props.json (фигуры-заглушки или 3D-модель + PropInfo + коллайдер
// ствола) и экземпляры по местам из выгрузки. Точки области — пустые объекты с AreaPoint.
//
// Модель (поле model у вида) подгоняется под высоту фигур и ставится основанием на землю, по центру:
// так высота, тень, дальность и коллайдер не зависят от того, в каком масштабе модель сохранили.
// Файла модели нет — предупреждение в Console и фигуры, как раньше.
//
// Как в песочнице: фигуры одного цвета делят один материал (Unity сам рисует их пачкой — SRP Batcher
// или GPU instancing), тень отбрасывают только высокие твёрдые объекты, мелочь пропадает раньше.
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW.Import
{
    public class PropBuilder
    {
        // Поле зрения, под которое считается дальность пропадания (LODGroup меряет не метры, а долю
        // высоты экрана). 60° — камера Unity по умолчанию; с другим углом дальность сдвинется.
        const float AssumedFov = 60f;
        // В 6000.7 OccludeeStatic устарел: заслонённое отсекает GPU Occlusion Culling без флагов.
#if UNITY_6000_7_OR_NEWER
        const StaticEditorFlags PropFlags = StaticEditorFlags.BatchingStatic;
#else
        const StaticEditorFlags PropFlags = StaticEditorFlags.BatchingStatic | StaticEditorFlags.OccludeeStatic;
#endif

        readonly DrawMeta draw;
        readonly ModelLibrary models;
        readonly Dictionary<string, Mesh> shapes = new Dictionary<string, Mesh>();
        readonly Dictionary<string, Material> materials = new Dictionary<string, Material>();
        readonly Dictionary<string, GameObject> prefabs = new Dictionary<string, GameObject>();

        /// <summary>Сколько видов получили 3D-модель вместо фигур.</summary>
        public int ModelsUsed { get; private set; }

        public PropBuilder(DrawMeta draw, ModelLibrary models)
        {
            this.draw = draw;
            this.models = models;
        }

        /// <summary>Префабы всех видов в Generated/Props.</summary>
        public void BuildPrefabs(PropKind[] kinds)
        {
            foreach (PropKind kind in kinds) prefabs[kind.id] = BuildPrefab(kind);
        }

        GameObject BuildPrefab(PropKind kind)
        {
            GameObject root = new GameObject(kind.id);
            PropInfo info = root.AddComponent<PropInfo>();
            info.kind = kind.id;
            info.displayName = kind.name;
            info.tags = kind.tags;
            info.radius = kind.radius;
            info.climb = kind.climb;

            float height = KindHeight(kind);
            bool castsShadow = height >= draw.casterHeight && kind.radius > 0f;
            List<Renderer> renderers = new List<Renderer>();
            if (!AddModel(root, kind, height, castsShadow, renderers)) AddParts(root, kind, castsShadow, renderers);

            // Твёрдый объект: ствол или стена не пускают героя и ловят заклинания (как solidAt в песочнице).
            if (kind.radius > 0f)
            {
                CapsuleCollider c = root.AddComponent<CapsuleCollider>();
                c.radius = kind.radius;
                c.height = Mathf.Max(height, kind.radius * 2f);
                c.center = new Vector3(0f, c.height / 2f, 0f);
            }

            // Дальность прорисовки: дальше far (мелочь — дальше smallFar) объект не рисуется.
            LODGroup lod = root.AddComponent<LODGroup>();
            lod.SetLODs(new[] { new LOD(1f, renderers.ToArray()) });
            lod.RecalculateBounds();
            float far = height < draw.smallHeight ? draw.smallFar : draw.far;
            lod.SetLODs(new[] { new LOD(ScreenHeightAt(lod.size, far), renderers.ToArray()) });

            GameObjectUtility.SetStaticEditorFlags(root, PropFlags);
            string path = GeneratedAssets.Folder("Props") + "/" + kind.id + ".prefab";
            GameObject prefab = PrefabUtility.SaveAsPrefabAsset(root, path);
            Object.DestroyImmediate(root);
            return prefab;
        }

        /// <summary>Фигуры-заглушки вида (cylinder, cone…) — когда 3D-модели нет.</summary>
        void AddParts(GameObject root, PropKind kind, bool castsShadow, List<Renderer> renderers)
        {
            foreach (PropPart part in kind.parts)
            {
                Mesh mesh = Shape(part.shape);
                if (mesh == null)
                {
                    Debug.LogWarning("OpenFW: у вида " + kind.id + " неизвестная фигура «" + part.shape + "» — пропущена.");
                    continue;
                }
                GameObject g = new GameObject(part.shape);
                g.transform.SetParent(root.transform, false);
                g.transform.localPosition = new Vector3(part.x, part.y, -part.z); // z в файле — на юг
                g.transform.localScale = new Vector3(part.size[0], part.size[1], part.size[2]);
                g.AddComponent<MeshFilter>().sharedMesh = mesh;
                MeshRenderer r = g.AddComponent<MeshRenderer>();
                r.sharedMaterial = PartMaterial(part.color, part.glow);
                r.shadowCastingMode = castsShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
                renderers.Add(r);
                GameObjectUtility.SetStaticEditorFlags(g, PropFlags);
            }
        }

        /// <summary>
        /// Ставит 3D-модель вида в root: высота — как у фигур, основание на земле, центр над точкой
        /// (modelFit "origin" — как сделана).
        /// false — модели нет (или она пустая), тогда вызывающий строит фигуры.
        /// </summary>
        bool AddModel(GameObject root, PropKind kind, float height, bool castsShadow, List<Renderer> renderers)
        {
            if (string.IsNullOrEmpty(kind.model) || models == null) return false;
            GameObject asset = models.Get(kind.model);
            if (asset == null)
            {
                Debug.LogWarning("OpenFW: у вида " + kind.id + " нет модели " + ModelLibrary.Root + "/" + kind.model +
                    " (в репозитории — art/models/" + kind.model + ") — стоят фигуры.");
                return false;
            }

            // pivot крутит модель вокруг вертикали, сама модель внутри него подгоняется по размеру.
            GameObject pivot = new GameObject("model");
            pivot.transform.SetParent(root.transform, false);
            GameObject model = (GameObject)PrefabUtility.InstantiatePrefab(asset);
            model.transform.SetParent(pivot.transform, false);

            Renderer[] own = model.GetComponentsInChildren<Renderer>();
            if (own.Length == 0 || Measure(own).size.y <= 0.0001f)
            {
                Debug.LogWarning("OpenFW: модель " + kind.model + " (вид " + kind.id + ") пустая — стоят фигуры.");
                Object.DestroyImmediate(pivot);
                return false;
            }
            // "origin" — модель как сделана (метры, ноль на земле): дом из набора зданий не поднимаем и не растягиваем.
            if (kind.modelFit != "origin")
            {
                model.transform.localScale = model.transform.localScale * (height / Measure(own).size.y);
                Bounds b = Measure(own);
                model.transform.localPosition -= new Vector3(b.center.x, b.min.y, b.center.z);
            }
            // modelYaw — против часовой сверху, а в Unity плюс по Y — по часовой.
            pivot.transform.localRotation = Quaternion.Euler(0f, -kind.modelYaw, 0f);

            foreach (Renderer r in own)
            {
                r.shadowCastingMode = castsShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
                renderers.Add(r);
            }
            foreach (Transform t in pivot.GetComponentsInChildren<Transform>()) GameObjectUtility.SetStaticEditorFlags(t.gameObject, PropFlags);
            ModelsUsed++;
            return true;
        }

        /// <summary>Общие границы рендереров в мировых координатах (root стоит в нуле без поворота).</summary>
        static Bounds Measure(Renderer[] rs)
        {
            Bounds b = rs[0].bounds;
            for (int i = 1; i < rs.Length; i++) b.Encapsulate(rs[i].bounds);
            return b;
        }

        /// <summary>Доля высоты экрана, которую объект размера size занимает с расстояния distance.</summary>
        static float ScreenHeightAt(float size, float distance)
        {
            return size / (distance * 2f * Mathf.Tan(AssumedFov * 0.5f * Mathf.Deg2Rad));
        }

        /// <summary>Верх самой высокой фигуры вида — как kindHeight в src/world/props.ts.</summary>
        static float KindHeight(PropKind kind)
        {
            float top = 0f;
            foreach (PropPart p in kind.parts) top = Mathf.Max(top, p.y + p.size[1]);
            return top;
        }

        Mesh Shape(string shape)
        {
            Mesh mesh;
            if (shapes.TryGetValue(shape, out mesh)) return mesh;
            mesh = ShapeMeshes.Create(shape);
            if (mesh != null) mesh = GeneratedAssets.Save(mesh, "Meshes", shape);
            shapes[shape] = mesh;
            return mesh;
        }

        Material PartMaterial(string hex, float glow)
        {
            string key = hex.TrimStart('#') + (glow > 0f ? "_glow" + glow.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) : "");
            Material mat;
            if (materials.TryGetValue(key, out mat)) return mat;
            mat = GeneratedAssets.Save(PipelineMaterials.Lit(ValleyFiles.ParseColor(hex), glow), "Materials", "prop_" + key);
            materials[key] = mat;
            return mat;
        }

        /// <summary>Экземпляры объектов, сгруппированные по виду. Возвращает родителя "Props".</summary>
        public GameObject PlaceInstances(PropInstance[] instances, out int skipped)
        {
            GameObject root = new GameObject("Props");
            Dictionary<string, Transform> groups = new Dictionary<string, Transform>();
            skipped = 0;
            foreach (PropInstance p in instances)
            {
                GameObject prefab;
                if (!prefabs.TryGetValue(p.kind, out prefab))
                {
                    skipped++;
                    continue;
                }
                Transform group;
                if (!groups.TryGetValue(p.kind, out group))
                {
                    group = new GameObject(p.kind).transform;
                    group.SetParent(root.transform, false);
                    groups[p.kind] = group;
                }
                GameObject g = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
                if (!string.IsNullOrEmpty(p.point)) g.name = p.kind + " (" + p.point + ")";
                g.transform.SetParent(group, false);
                g.transform.localPosition = new Vector3(p.x, p.y, -p.z);
                // rotY в файле — против часовой сверху, а в Unity плюс по Y — по часовой.
                g.transform.localRotation = Quaternion.Euler(0f, -p.rotY, 0f);
                g.transform.localScale = Vector3.one * (p.scale > 0f ? p.scale : 1f);
            }
            return root;
        }

        /// <summary>Точки области: пустые объекты с AreaPoint под родителем "Points".</summary>
        public static GameObject PlacePoints(PointMeta[] points)
        {
            GameObject root = new GameObject("Points");
            foreach (PointMeta p in points)
            {
                GameObject g = new GameObject(p.id);
                g.transform.SetParent(root.transform, false);
                g.transform.localPosition = new Vector3(p.x, p.y, -p.z);
                AreaPoint a = g.AddComponent<AreaPoint>();
                a.id = p.id;
                a.kind = p.kind;
                a.displayName = p.name;
                a.note = p.note;
                a.quest = p.quest;
                a.model = p.model;
                List<PuzzleSolution> solutions = new List<PuzzleSolution>();
                if (p.solutions != null)
                {
                    foreach (SolutionMeta s in p.solutions)
                    {
                        PuzzleSolution ps = new PuzzleSolution();
                        ps.text = s.text;
                        ps.chain = s.chain;
                        solutions.Add(ps);
                    }
                }
                a.solutions = solutions.ToArray();
            }
            return root;
        }
    }
}
