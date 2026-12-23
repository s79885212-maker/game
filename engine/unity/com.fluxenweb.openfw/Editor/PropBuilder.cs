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
//
// Природа из npm run models (поле modelSet: сосна, ель, дуб, берёза, камни…): префаб на вариант модели с уровнями
// подробности (LODGroup: ближний, средний, дальний), вариант экземпляра — из выгрузки (variant), как в песочнице.
// Префаб с LODGroup годится в прототип дерева Terrain. Не проверено в Unity на момент написания.
using System.Collections.Generic;
using System.IO;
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
        public static readonly string[] ScatterKinds = { "pine", "spruce", "oak", "birch", "dead_tree", "log", "bush", "stone", "boulder", "crag", "reed", "haystack" };

        readonly DrawMeta draw;
        readonly ModelLibrary models;
        readonly string climbTag;
        readonly Dictionary<string, PropKind> kindById = new Dictionary<string, PropKind>();
        /// <summary>Расставленные объекты сцены по видам — чтобы участки нашли свой дом.</summary>
        readonly Dictionary<string, List<Transform>> placed = new Dictionary<string, List<Transform>>();
        readonly Dictionary<string, Mesh> shapes = new Dictionary<string, Mesh>();
        readonly Dictionary<string, Material> materials = new Dictionary<string, Material>();
        readonly Dictionary<string, GameObject> prefabs = new Dictionary<string, GameObject>();
        readonly NatureMeshes nature = new NatureMeshes();
        readonly ModelMaterials skins = new ModelMaterials();

        /// <summary>Модели природы этого импорта — их же берёт мелочь под ногами (общие материалы и сетки).</summary>
        public NatureMeshes Nature => nature;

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
                // Набор моделей природы: префаб на вариант (id#0, id#1…) с уровнями подробности.
                // Нет файлов — у вида остаётся префаб из фигур, как раньше.
                if (string.IsNullOrEmpty(kind.modelSet) || models == null) continue;
                int made = 0;
                for (int v = 0; v < Mathf.Max(1, kind.modelVariants); v++)
                {
                    GameObject vp = BuildSetPrefab(kind, v);
                    if (vp == null) continue;
                    prefabs[kind.id + "#" + v] = vp;
                    made++;
                }
                if (made > 0) ModelsUsed++;
                else Debug.LogWarning("OpenFW: у вида " + kind.id + " нет моделей " + ModelLibrary.Root + "/" + kind.modelSet +
                    "_a_lod0.obj (в репозитории — npm run models) — стоят фигуры.");
            }
        }

        /// <summary>Префаб, которым ставится экземпляр: вариант набора моделей, если он собран, иначе префаб вида.</summary>
        GameObject PrefabFor(PropInstance p, PropKind kind, out string key)
        {
            key = p.kind;
            GameObject prefab;
            if (kind != null && !string.IsNullOrEmpty(kind.modelSet) && prefabs.TryGetValue(p.kind + "#" + p.variant, out prefab))
            {
                key = p.kind + "#" + p.variant;
                return prefab;
            }
            return prefabs.TryGetValue(p.kind, out prefab) ? prefab : null;
        }

        /// <summary>
        /// Вариант v набора моделей природы: уровни подробности LODGroup — ближний (_lod0), средний (_lod1, если у вида
        /// две дальности) и общий дальний (_far); переход — на дальностях modelLods, дальше far (мелочь — smallFar) не
        /// рисуется. Модель ставится как сделана (ноль — земля под стволом), цвета — общими материалами фигур.
        /// null — нет ближнего уровня. Не проверено в Unity на момент написания.
        /// </summary>
        GameObject BuildSetPrefab(PropKind kind, int v)
        {
            string letter = ((char)('a' + v)).ToString();
            float[] lods = kind.modelLods ?? new float[0];
            // Дома (modelFar "own"): свой дальний уровень у варианта и материалы модели как есть — цвет в текстуре-атласе.
            bool textured = kind.modelFar == "own";
            List<string> files = new List<string> { kind.modelSet + "_" + letter + "_lod0" };
            List<float> from = new List<float> { 0f };
            if (lods.Length >= 2)
            {
                files.Add(kind.modelSet + "_" + letter + "_lod1");
                from.Add(lods[0]);
            }
            if (lods.Length >= 1)
            {
                files.Add(textured ? kind.modelSet + "_" + letter + "_lod2" : kind.modelSet + "_far");
                from.Add(lods[lods.Length - 1]);
            }
            if (models.Get(files[0] + ".obj") == null) return null;

            GameObject root = new GameObject(kind.id + "_" + letter);
            AddInfo(root, kind);
            float height = KindHeight(kind);
            bool castsShadow = height >= draw.casterHeight && kind.radius > 0f;
            float farLimit = height < draw.smallHeight ? draw.smallFar : draw.far;
            // Высокое дерево с дальним уровнем (_far, сотни треугольников) видно до bigFar: в Unity дымка доходит до
            // ~1100 м (look.json), и лес, оборванный на far, виден как край. Ближние уровни переключаются как раньше.
            bool hasFar = lods.Length >= 1 && models.Get(kind.modelSet + "_far.obj") != null;
            if (hasFar && draw.bigFar > farLimit && draw.bigHeight > 0f && height >= draw.bigHeight) farLimit = draw.bigFar;
            List<Renderer[]> levels = new List<Renderer[]>();
            List<float> until = new List<float>();
            for (int i = 0; i < files.Count; i++)
            {
                GameObject asset = models.Get(files[i] + ".obj");
                if (asset == null) continue; // нет уровня — предыдущий виден дальше
                GameObject level = new GameObject("LOD" + levels.Count);
                level.transform.SetParent(root.transform, false);
                // Природа — свой разбор OBJ (цвет вершин, листва из атласа: NatureMeshes); не вышло — обычный импорт Unity.
                GameObject model = textured ? null : nature.Build(files[i]);
                bool own3d = model != null;
                if (!own3d) model = (GameObject)PrefabUtility.InstantiatePrefab(asset);
                model.transform.SetParent(level.transform, false);
                List<Renderer> own = new List<Renderer>(model.GetComponentsInChildren<Renderer>());
                foreach (Renderer r in own)
                {
                    r.shadowCastingMode = castsShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
                    if (!own3d && !textured) r.sharedMaterials = SharedColors(r.sharedMaterials);
                }
                if (textured) skins.Apply(own);
                // Россыпь: уровень — один меш (подмеш на цвет), меньше вызовов отрисовки у дерева Terrain.
                if (IsScatter(kind)) Flatten(level, kind, castsShadow, own, "scatter_" + kind.id + "_" + letter + "_" + levels.Count);
                foreach (Transform t in level.GetComponentsInChildren<Transform>()) GameObjectUtility.SetStaticEditorFlags(t.gameObject, PropFlags);
                if (levels.Count > 0) until[until.Count - 1] = from[i];
                levels.Add(own.ToArray());
                until.Add(farLimit);
            }
            AddCollider(root, kind, height);

            LODGroup lod = root.AddComponent<LODGroup>();
            List<Renderer> all = new List<Renderer>();
            foreach (Renderer[] l in levels) all.AddRange(l);
            lod.SetLODs(new[] { new LOD(1f, all.ToArray()) });
            lod.RecalculateBounds();
            LOD[] set = new LOD[levels.Count];
            float last = 1f;
            for (int i = 0; i < levels.Count; i++)
            {
                // Доли экрана должны убывать от уровня к уровню.
                float h = Mathf.Min(ScreenHeightAt(lod.size, Mathf.Max(1f, until[i])), last * 0.999f);
                set[i] = new LOD(h, levels[i]);
                last = h;
            }
            lod.SetLODs(set);

            GameObjectUtility.SetStaticEditorFlags(root, PropFlags);
            string path = GeneratedAssets.Folder("Props") + "/" + kind.id + "_" + letter + ".prefab";
            GameObject prefab = SavePrefab(root, path);
            Object.DestroyImmediate(root);
            return prefab;
        }

        /// <summary>
        /// Материалы модели (OBJ + MTL: по материалу на цвет) → общие материалы фигур того же цвета: все деревья
        /// рисуются несколькими материалами на весь лес, и цвет одинаково выглядит в любом конвейере.
        /// </summary>
        Material[] SharedColors(Material[] mats)
        {
            Material[] outMats = new Material[mats.Length];
            for (int i = 0; i < mats.Length; i++)
            {
                Material m = mats[i];
                Color c = Color.white;
                if (m != null && m.HasProperty("_BaseColor")) c = m.GetColor("_BaseColor");
                else if (m != null && m.HasProperty("_Color")) c = m.color;
                outMats[i] = PartMaterial("#" + ColorUtility.ToHtmlStringRGB(c), 0f);
            }
            return outMats;
        }

        void AddInfo(GameObject root, PropKind kind)
        {
            PropInfo info = root.AddComponent<PropInfo>();
            info.kind = kind.id;
            info.displayName = kind.name;
            info.tags = kind.tags;
            info.radius = kind.radius;
            info.climb = kind.climb;
        }

        /// <summary>Твёрдый объект: ствол или стена не пускают героя и ловят заклинания (как solidAt в песочнице).</summary>
        static void AddCollider(GameObject root, PropKind kind, float height)
        {
            if (kind.radius <= 0f) return;
            CapsuleCollider c = root.AddComponent<CapsuleCollider>();
            // Нижняя полусфера капсулы уходит в землю (центр на уровне земли): у ног круг полного радиуса,
            // как в песочнице. Иначе невидимые опоры домов у земли тоньше и между ними протискивается герой.
            c.radius = kind.radius;
            c.height = height + kind.radius * 2f;
            c.center = new Vector3(0f, height / 2f, 0f);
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
            AddInfo(root, kind);

            float height = KindHeight(kind);
            bool castsShadow = height >= draw.casterHeight && kind.radius > 0f;
            List<Renderer> renderers = new List<Renderer>();
            List<Renderer[]> farLevels = new List<Renderer[]>();
            List<float> farFrom = new List<float>();
            if (!AddModel(root, kind, height, castsShadow, renderers, farLevels, farFrom)) AddParts(root, kind, castsShadow, renderers);
            // Россыпь — деревом Terrain: ему нужен один меш на корне префаба (фигуры-дети он может не понять).
            if (IsScatter(kind)) Flatten(root, kind, castsShadow, renderers);

            AddCollider(root, kind, height);

            // Дальность прорисовки: дальше far (мелочь — дальше smallFar) объект не рисуется.
            LODGroup lod = root.AddComponent<LODGroup>();
            lod.SetLODs(new[] { new LOD(1f, renderers.ToArray()) });
            lod.RecalculateBounds();
            float far = height < draw.smallHeight ? draw.smallFar : draw.far;
            if (farLevels.Count == 0) lod.SetLODs(new[] { new LOD(ScreenHeightAt(lod.size, far), renderers.ToArray()) });
            else
            {
                // Дом из набора: ближний уровень до webLods[0].from, дальше — упрощённые (_lod1, _lod2), последний — до far.
                LOD[] set = new LOD[farLevels.Count + 1];
                float last = 1f;
                for (int i = 0; i < set.Length; i++)
                {
                    float until = i < farFrom.Count ? farFrom[i] : far;
                    float h = Mathf.Min(ScreenHeightAt(lod.size, Mathf.Max(1f, until)), last * 0.999f); // доли убывают
                    set[i] = new LOD(h, i == 0 ? renderers.ToArray() : farLevels[i - 1]);
                    last = h;
                }
                lod.SetLODs(set);
            }

            GameObjectUtility.SetStaticEditorFlags(root, PropFlags);
            string path = GeneratedAssets.Folder("Props") + "/" + kind.id + ".prefab";
            GameObject prefab = SavePrefab(root, path);
            Object.DestroyImmediate(root);
            return prefab;
        }

        /// <summary>
        /// Сохраняет префаб (GUID у пути прежний — ссылки сцен не рвутся) и перечитывает его с диска.
        /// Без перечитывания переимпорт ломался: префаб, загруженный до очистки Generated/Materials (старой долиной
        /// в открытой сцене), оставался в памяти со ссылками на удалённые материалы, а SaveAsPrefabAsset с тем же
        /// содержимым его не обновлял — деревья Terrain пропадали («couldn't be instanced… materials is missing»).
        /// </summary>
        static GameObject SavePrefab(GameObject root, string path)
        {
            PrefabUtility.SaveAsPrefabAsset(root, path);
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate);
            return AssetDatabase.LoadAssetAtPath<GameObject>(path);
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
        /// <param name="farLevels">Упрощённые уровни модели (webLods: тот же путь, расширение model) — по одному набору рендереров.</param>
        /// <param name="farFrom">С какого расстояния (м) включается каждый из farLevels.</param>
        bool AddModel(GameObject root, PropKind kind, float height, bool castsShadow, List<Renderer> renderers,
            List<Renderer[]> farLevels, List<float> farFrom)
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
            skins.Apply(own);
            AddModelLevels(pivot, model.transform, kind, castsShadow, farLevels, farFrom);
            foreach (Transform t in pivot.GetComponentsInChildren<Transform>()) GameObjectUtility.SetStaticEditorFlags(t.gameObject, PropFlags);
            ModelsUsed++;
            return true;
        }

        /// <summary>
        /// Уровни подробности одиночной модели — те же, что у песочницы (webLods: дом вблизи, упрощённый, коробка),
        /// только файл берётся с расширением model (.obj рядом с .glb). Подгонка — как у ближнего уровня.
        /// Нет файла уровня — дальше рисуется предыдущий уровень.
        /// </summary>
        void AddModelLevels(GameObject pivot, Transform near, PropKind kind, bool castsShadow, List<Renderer[]> farLevels, List<float> farFrom)
        {
            if (kind.webLods == null) return;
            string ext = Path.GetExtension(kind.model);
            foreach (WebLod l in kind.webLods)
            {
                if (l == null || string.IsNullOrEmpty(l.model)) continue;
                string file = Path.ChangeExtension(l.model, ext).Replace('\\', '/');
                GameObject asset = models.Get(file);
                if (asset == null)
                {
                    Debug.LogWarning("OpenFW: у вида " + kind.id + " нет уровня " + ModelLibrary.Root + "/" + file + " — вдали остаётся предыдущий.");
                    continue;
                }
                GameObject level = (GameObject)PrefabUtility.InstantiatePrefab(asset);
                level.name = Path.GetFileNameWithoutExtension(file);
                level.transform.SetParent(pivot.transform, false);
                level.transform.localPosition = near.localPosition;
                level.transform.localRotation = near.localRotation;
                level.transform.localScale = near.localScale;
                Renderer[] own = level.GetComponentsInChildren<Renderer>();
                foreach (Renderer r in own) r.shadowCastingMode = castsShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
                skins.Apply(own);
                farLevels.Add(own);
                farFrom.Add(l.from);
            }
        }

        /// <summary>
        /// Сливает рендереры вида в один меш на корне (подмеш на материал), дети удаляются.
        /// Так префаб годится в прототип дерева Terrain и рисуется меньшим числом вызовов.
        /// Если слить нельзя (скин, нечитаемый меш модели) — префаб остаётся как был, с предупреждением.
        /// </summary>
        void Flatten(GameObject root, PropKind kind, bool castsShadow, List<Renderer> renderers, string meshName = null)
        {
            Matrix4x4 toRoot = root.transform.worldToLocalMatrix;
            List<Vector3> verts = new List<Vector3>();
            List<Vector3> normals = new List<Vector3>();
            List<Vector2> uvs = new List<Vector2>();
            List<Color> colors = new List<Color>(); // цвет вершин (природа: светотень кроны, мох) — не терять при слиянии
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
                Color[] c = mesh.colors;
                int start = verts.Count;
                for (int i = 0; i < v.Length; i++)
                {
                    verts.Add(m.MultiplyPoint3x4(v[i]));
                    normals.Add(i < n.Length ? nm.MultiplyVector(n[i]).normalized : Vector3.up);
                    uvs.Add(i < uv.Length ? uv[i] : Vector2.zero);
                    colors.Add(i < c.Length ? c[i] : Color.white);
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
            flat.SetColors(colors);
            flat.subMeshCount = mats.Count;
            for (int i = 0; i < mats.Count; i++) flat.SetTriangles(trisByMat[i], i);
            flat.RecalculateBounds();
            flat = GeneratedAssets.Save(flat, "Meshes", meshName ?? "scatter_" + kind.id);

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
        internal static float ScreenHeightAt(float size, float distance)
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
                PropKind kind;
                kindById.TryGetValue(p.kind, out kind);
                string key;
                GameObject prefab = PrefabFor(p, kind, out key);
                if (prefab == null)
                {
                    skipped++;
                    continue;
                }
                float scale = p.scale > 0f ? p.scale : 1f;
                Vector3 pos = new Vector3(p.x, p.y, -p.z); // z в файле — на юг

                if (td != null && string.IsNullOrEmpty(p.point) && IsScatter(kind))
                {
                    Vector3 local = pos - origin;
                    Vector3 size = td.size;
                    float u = local.x / size.x;
                    float v = local.z / size.z;
                    if (u >= 0f && u <= 1f && v >= 0f && v <= 1f)
                    {
                        int index;
                        // Прототип — на префаб: у вида с набором моделей по прототипу на вариант.
                        if (!prototypeOf.TryGetValue(key, out index))
                        {
                            index = prototypes.Count;
                            prototypeOf[key] = index;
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
                AddBecomes(g, kind);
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
                // Дальше far (render.json → props.far) деревья не рисуются; мелочь пропадает по LODGroup префаба (smallFar),
                // высокие деревья с дальним уровнем — дальше, до bigFar (тоже по LODGroup). Поэтому Terrain отсекает
                // только за наибольшей дальностью. Билборды у мешей-деревьев не строятся — граница билбордов там же.
                terrain.treeDistance = draw.TreeDistance;
                terrain.treeBillboardDistance = draw.TreeDistance;
                terrain.treeMaximumFullLODCount = Mathf.Max(1, trees.Count); // все в полной подробности (по умолчанию — 50)
                terrain.drawTreesAndFoliage = true;
                ScatterCount = trees.Count;
            }

            ScatterProps scatter = root.AddComponent<ScatterProps>();
            scatter.terrain = terrain;
            scatter.kinds = scatterKinds.ToArray();
            return root;
        }

        /// <summary>
        /// Во что объект превращается от магии (props.json → becomes: «дверь» → «открытая дверь»): префаб нового вида
        /// с моделью — чтобы PropViews поставил её, а не фигуры. У вида без модели — ничего: останутся фигуры.
        /// </summary>
        void AddBecomes(GameObject placedObject, PropKind kind)
        {
            PropInfo info = placedObject.GetComponent<PropInfo>();
            if (info == null || kind == null || kind.becomesKinds == null) return;
            List<PropSwap> swaps = new List<PropSwap>();
            foreach (string id in kind.becomesKinds)
            {
                PropKind next;
                GameObject prefab;
                if (!kindById.TryGetValue(id, out next) || string.IsNullOrEmpty(next.model) || !prefabs.TryGetValue(id, out prefab)) continue;
                swaps.Add(new PropSwap { kind = id, prefab = prefab });
            }
            if (swaps.Count > 0) info.becomes = swaps.ToArray();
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
