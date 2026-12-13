// Объекты долины: по префабу на вид из props.json (фигуры-заглушки или 3D-модель + PropInfo + коллайдер
// ствола) и экземпляры по местам из выгрузки. Точки области — пустые объекты с AreaPoint.
//
// Модель (поле model у вида) подгоняется под высоту фигур и ставится основанием на землю, по центру:
// так высота, тень, дальность и коллайдер не зависят от того, в каком масштабе модель сохранили.
// Файла модели нет — предупреждение в Console и фигуры, как раньше.
//
// Как в песочнице: фигуры одного цвета делят один материал (Unity сам рисует их пачкой — SRP Batcher
// или GPU instancing), тень отбрасывают только высокие твёрдые объекты, мелочь пропадает раньше.
//
// Два пути расстановки (мир 2048×2048 м, ~26 000 объектов — по объекту сцены на каждый слишком тяжело):
//   россыпь (ScatterKinds: деревья, кусты, камни, валуны, тростник, стога — тысячи штук) — деревья Terrain:
//     префаб вида сливается в один меш (подмеш на материал), экземпляры — TerrainData.treeInstances.
//     Unity рисует их пачками и сам отсекает дальше treeDistance; коллайдер ствола (radius > 0) становится
//     коллайдером дерева Terrain, radius 0 — проходимо, как раньше. Метки и вид — в ScatterProps на Props.
//   остальное (дома, стены, колышки участков, объекты на точках) — объекты сцены из префабов, как раньше.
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

        /// <summary>
        /// Виды из россыпи data/props.json → scatter: их тысячи, они рисуются деревьями Terrain.
        /// Список — одно место, где это решается (пока в выгрузке нет поля scatter у вида).
        /// Экземпляр с точкой (point) и вид с меткой лазания остаются объектами сцены.
        /// </summary>
        public static readonly string[] ScatterKinds = { "pine", "oak", "dead_tree", "bush", "stone", "boulder", "reed", "haystack" };

        readonly DrawMeta draw;
        readonly ModelLibrary models;
        readonly string climbTag;
        readonly Dictionary<string, PropKind> kindById = new Dictionary<string, PropKind>();
        /// <summary>Расставленные объекты сцены по видам — чтобы участки нашли свой дом.</summary>
        readonly Dictionary<string, List<Transform>> placed = new Dictionary<string, List<Transform>>();
        readonly Dictionary<string, Mesh> shapes = new Dictionary<string, Mesh>();
        readonly Dictionary<string, Material> materials = new Dictionary<string, Material>();
        readonly Dictionary<string, GameObject> prefabs = new Dictionary<string, GameObject>();

        /// <summary>Сколько видов получили 3D-модель вместо фигур.</summary>
        public int ModelsUsed { get; private set; }
        /// <summary>Сколько объектов стало деревьями Terrain (россыпь).</summary>
        public int ScatterCount { get; private set; }
        /// <summary>Сколько объектов стало объектами сцены.</summary>
        public int ObjectCount { get; private set; }

        /// <param name="climbTag">Метка лазания (terrain.json → walk.climbTag): такие виды герой ищет среди объектов сцены.</param>
        public PropBuilder(DrawMeta draw, ModelLibrary models, string climbTag)
        {
            this.draw = draw;
            this.models = models;
            this.climbTag = climbTag;
        }

        /// <summary>Префабы всех видов в Generated/Props.</summary>
        public void BuildPrefabs(PropKind[] kinds)
        {
            foreach (PropKind kind in kinds)
            {
                kindById[kind.id] = kind;
                prefabs[kind.id] = BuildPrefab(kind);
            }
        }

        /// <summary>Вид рисуется деревьями Terrain: из россыпи и без метки лазания (её ищет HeroController среди PropInfo).</summary>
        public bool IsScatter(PropKind kind)
        {
            if (kind == null) return false;
            if (!kind.scatter && System.Array.IndexOf(ScatterKinds, kind.id) < 0) return false;
            return string.IsNullOrEmpty(climbTag) || kind.tags == null || System.Array.IndexOf(kind.tags, climbTag) < 0;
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
            // Россыпь — деревом Terrain: ему нужен один меш на корне префаба (фигуры-дети он может не понять).
            if (IsScatter(kind)) Flatten(root, kind, castsShadow, renderers);

            // Твёрдый объект: ствол или стена не пускают героя и ловят заклинания (как solidAt в песочнице).
            if (kind.radius > 0f)
            {
                CapsuleCollider c = root.AddComponent<CapsuleCollider>();
                // Нижняя полусфера капсулы уходит в землю (центр на уровне земли): у ног круг полного радиуса,
                // как в песочнице. Иначе невидимые опоры домов у земли тоньше и между ними протискивается герой.
                c.radius = kind.radius;
                c.height = height + kind.radius * 2f;
                c.center = new Vector3(0f, height / 2f, 0f);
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

        /// <summary>
        /// Сливает рендереры вида в один меш на корне (подмеш на материал), дети удаляются.
        /// Так префаб годится в прототип дерева Terrain и рисуется меньшим числом вызовов.
        /// Если слить нельзя (скин, нечитаемый меш модели) — префаб остаётся как был, с предупреждением.
        /// </summary>
        void Flatten(GameObject root, PropKind kind, bool castsShadow, List<Renderer> renderers)
        {
            Matrix4x4 toRoot = root.transform.worldToLocalMatrix;
            List<Vector3> verts = new List<Vector3>();
            List<Vector3> normals = new List<Vector3>();
            List<Vector2> uvs = new List<Vector2>();
            List<Material> mats = new List<Material>();
            List<List<int>> trisByMat = new List<List<int>>();
            foreach (Renderer r in renderers)
            {
                MeshFilter mf = r.GetComponent<MeshFilter>();
                Mesh mesh = mf != null ? mf.sharedMesh : null;
                if (!(r is MeshRenderer) || mesh == null || !mesh.isReadable)
                {
                    Debug.LogWarning("OpenFW: вид " + kind.id + " не слить в один меш (" + r.name +
                        ": не MeshRenderer или меш без Read/Write) — дерево Terrain может нарисоваться неверно.");
                    return;
                }
                Matrix4x4 m = toRoot * r.transform.localToWorldMatrix;
                Matrix4x4 nm = m.inverse.transpose;
                bool mirrored = m.determinant < 0f; // отражение выворачивает треугольники — развернуть
                Vector3[] v = mesh.vertices;
                Vector3[] n = mesh.normals;
                Vector2[] uv = mesh.uv;
                int start = verts.Count;
                for (int i = 0; i < v.Length; i++)
                {
                    verts.Add(m.MultiplyPoint3x4(v[i]));
                    normals.Add(i < n.Length ? nm.MultiplyVector(n[i]).normalized : Vector3.up);
                    uvs.Add(i < uv.Length ? uv[i] : Vector2.zero);
                }
                Material[] own = r.sharedMaterials;
                for (int sub = 0; sub < mesh.subMeshCount; sub++)
                {
                    Material mat = own.Length == 0 ? null : own[Mathf.Min(sub, own.Length - 1)];
                    int slot = mats.IndexOf(mat);
                    if (slot < 0)
                    {
                        slot = mats.Count;
                        mats.Add(mat);
                        trisByMat.Add(new List<int>());
                    }
                    int[] t = mesh.GetTriangles(sub);
                    for (int i = 0; i + 2 < t.Length; i += 3)
                    {
                        trisByMat[slot].Add(start + t[i]);
                        trisByMat[slot].Add(start + (mirrored ? t[i + 2] : t[i + 1]));
                        trisByMat[slot].Add(start + (mirrored ? t[i + 1] : t[i + 2]));
                    }
                }
            }
            if (verts.Count == 0) return;

            Mesh flat = new Mesh();
            flat.indexFormat = verts.Count > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16;
            flat.SetVertices(verts);
            flat.SetNormals(normals);
            flat.SetUVs(0, uvs);
            flat.subMeshCount = mats.Count;
            for (int i = 0; i < mats.Count; i++) flat.SetTriangles(trisByMat[i], i);
            flat.RecalculateBounds();
            flat = GeneratedAssets.Save(flat, "Meshes", "scatter_" + kind.id);

            for (int i = root.transform.childCount - 1; i >= 0; i--) Object.DestroyImmediate(root.transform.GetChild(i).gameObject);
            root.AddComponent<MeshFilter>().sharedMesh = flat;
            MeshRenderer mr = root.AddComponent<MeshRenderer>();
            mr.sharedMaterials = mats.ToArray();
            mr.shadowCastingMode = castsShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
            renderers.Clear();
            renderers.Add(mr);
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

        /// <summary>
        /// Расставляет объекты. Возвращает родителя "Props": объекты сцены сгруппированы по видам, на самом Props —
        /// ScatterProps (виды деревьев Terrain). Россыпь уходит в деревья terrain (см. начало файла).
        /// </summary>
        public GameObject PlaceInstances(PropInstance[] instances, Terrain terrain, out int skipped)
        {
            GameObject root = new GameObject("Props");
            Dictionary<string, Transform> groups = new Dictionary<string, Transform>();
            Dictionary<string, int> prototypeOf = new Dictionary<string, int>();
            List<TreePrototype> prototypes = new List<TreePrototype>();
            List<ScatterKind> scatterKinds = new List<ScatterKind>();
            List<TreeInstance> trees = new List<TreeInstance>();
            TerrainData td = terrain != null ? terrain.terrainData : null;
            Vector3 origin = terrain != null ? terrain.transform.position : Vector3.zero;
            skipped = 0;
            ScatterCount = 0;
            ObjectCount = 0;
            placed.Clear();
            foreach (PropInstance p in instances)
            {
                GameObject prefab;
                if (!prefabs.TryGetValue(p.kind, out prefab))
                {
                    skipped++;
                    continue;
                }
                float scale = p.scale > 0f ? p.scale : 1f;
                Vector3 pos = new Vector3(p.x, p.y, -p.z); // z в файле — на юг

                PropKind kind;
                kindById.TryGetValue(p.kind, out kind);
                if (td != null && string.IsNullOrEmpty(p.point) && IsScatter(kind))
                {
                    Vector3 local = pos - origin;
                    Vector3 size = td.size;
                    float u = local.x / size.x;
                    float v = local.z / size.z;
                    if (u >= 0f && u <= 1f && v >= 0f && v <= 1f)
                    {
                        int index;
                        if (!prototypeOf.TryGetValue(p.kind, out index))
                        {
                            index = prototypes.Count;
                            prototypeOf[p.kind] = index;
                            TreePrototype proto = new TreePrototype();
                            proto.prefab = prefab;
                            proto.bendFactor = 0f;
                            prototypes.Add(proto);
                            scatterKinds.Add(ScatterInfo(kind));
                        }
                        TreeInstance t = new TreeInstance();
                        t.prototypeIndex = index;
                        t.position = new Vector3(u, Mathf.Clamp01(local.y / size.y), v);
                        t.widthScale = scale;
                        t.heightScale = scale;
                        // rotY — против часовой сверху; дерево Terrain крутится как Unity, плюс — по часовой.
                        t.rotation = Mathf.Repeat(-p.rotY * Mathf.Deg2Rad, Mathf.PI * 2f);
                        t.color = Color.white;
                        t.lightmapColor = Color.white;
                        trees.Add(t);
                        continue;
                    }
                    // За краем земли — объектом сцены, чтобы ничего не потерять.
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
                g.transform.localPosition = pos;
                // rotY в файле — против часовой сверху, а в Unity плюс по Y — по часовой.
                g.transform.localRotation = Quaternion.Euler(0f, -p.rotY, 0f);
                g.transform.localScale = Vector3.one * scale;
                List<Transform> list;
                if (!placed.TryGetValue(p.kind, out list)) placed[p.kind] = list = new List<Transform>();
                list.Add(g.transform);
                ObjectCount++;
            }

            if (td != null)
            {
                td.treePrototypes = prototypes.ToArray();
                td.SetTreeInstances(trees.ToArray(), false); // высоту не трогать: y — из выгрузки, как у объектов
                td.RefreshPrototypes();
                EditorUtility.SetDirty(td);
                // Дальше far (render.json → props.far) деревья не рисуются; мелочь пропадает по LODGroup префаба (smallFar).
                // Билборды у мешей-деревьев не строятся, поэтому граница билбордов — там же.
                terrain.treeDistance = draw.far;
                terrain.treeBillboardDistance = draw.far;
                terrain.treeMaximumFullLODCount = Mathf.Max(1, trees.Count); // все в полной подробности (по умолчанию — 50)
                terrain.drawTreesAndFoliage = true;
                ScatterCount = trees.Count;
            }

            ScatterProps scatter = root.AddComponent<ScatterProps>();
            scatter.terrain = terrain;
            scatter.kinds = scatterKinds.ToArray();
            return root;
        }

        static ScatterKind ScatterInfo(PropKind kind)
        {
            ScatterKind k = new ScatterKind();
            k.kind = kind.id;
            k.displayName = kind.name;
            k.tags = kind.tags ?? new string[0];
            k.radius = kind.radius;
            k.climb = kind.climb;
            return k;
        }

        /// <summary>Объект сцены вида kind ближе tolerance м к точке Unity (по горизонтали) или null.</summary>
        public Transform FindPlaced(string kind, Vector3 at, float tolerance)
        {
            List<Transform> list;
            if (string.IsNullOrEmpty(kind) || !placed.TryGetValue(kind, out list)) return null;
            Transform best = null;
            float bestD = tolerance * tolerance;
            foreach (Transform t in list)
            {
                Vector3 d = t.position - at;
                d.y = 0f;
                if (d.sqrMagnitude <= bestD)
                {
                    bestD = d.sqrMagnitude;
                    best = t;
                }
            }
            return best;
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
