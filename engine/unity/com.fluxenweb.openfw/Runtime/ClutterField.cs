// Мелочь под ногами вокруг камеры: камешки, цветы, пучки травы, папоротник, грибы. Где что растёт — Core/World/Clutter.cs
// (те же места, что в песочнице), числа — data/clutter.json (импорт кладёт текст файла сюда вместе с моделями).
// Не объекты мира: ходьба и магия их не видят. Список пересчитывается, только когда камера отошла на rebuild м;
// в кадре — по вызову GPU-instancing на модель и материал, без новых объектов.
using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW
{
    /// <summary>Сетка и материалы одного варианта модели (nature/grass_b_lod0).</summary>
    [Serializable]
    public class ClutterModel
    {
        public string file;
        public Mesh mesh;
        public Material[] materials;
    }

    [ExecuteAlways]
    [DisallowMultipleComponent]
    public class ClutterField : MonoBehaviour
    {
        public ValleyData data;
        public UnityEngine.Terrain terrain;
        [Tooltip("Текст data/clutter.json")] [TextArea(3, 8)] public string rulesJson;
        public ClutterModel[] models = new ClutterModel[0];
        [Tooltip("Где не растёт: дома и стены — x, z (схема области), радиус")] public Vector3[] blocked = new Vector3[0];
        [Tooltip("Тропы: отрезки x1, z1, x2, z2 (схема области)")] public Vector4[] roads = new Vector4[0];
        [Tooltip("Ширина свободной середины по отрезкам roads, м (половина)")] public float[] roadHalf = new float[0];

        // Дом или стена крупнее этого не помещается в соседние клетки поиска.
        const float Bucket = 8f;
        // Больше за один вызов Unity не рисует.
        const int PerCall = 1023;

        ClutterRules rules;
        readonly List<ClutterItem> items = new List<ClutterItem>();
        readonly Dictionary<string, List<Matrix4x4>> matrices = new Dictionary<string, List<Matrix4x4>>();
        readonly Dictionary<long, List<Vector3>> blockGrid = new Dictionary<long, List<Vector3>>();
        Vector2 builtAt;
        bool built;
        Func<double, double, string> surfaceAt;
        Func<double, double, bool> free;

        void OnEnable()
        {
            Load();
            RenderPipelineManager.beginCameraRendering += OnBeginCamera;
        }

        void OnValidate()
        {
            Load();
        }

        void OnDisable()
        {
            RenderPipelineManager.beginCameraRendering -= OnBeginCamera;
        }

        /// <summary>Разобрать правила и разложить препятствия по клеткам. Звать после того, как поля заданы.</summary>
        public void Load()
        {
            built = false;
            rules = null;
            if (string.IsNullOrEmpty(rulesJson)) return;
            try { rules = ClutterRules.Create(JsonReader.Parse(rulesJson)); }
            catch (Exception e) { Debug.LogWarning("[OpenFW] clutter.json не прочитан: " + e.Message); }
            blockGrid.Clear();
            foreach (Vector3 b in blocked)
            {
                int x0 = Mathf.FloorToInt((b.x - b.z) / Bucket), x1 = Mathf.FloorToInt((b.x + b.z) / Bucket);
                int z0 = Mathf.FloorToInt((b.y - b.z) / Bucket), z1 = Mathf.FloorToInt((b.y + b.z) / Bucket);
                for (int gz = z0; gz <= z1; gz++)
                    for (int gx = x0; gx <= x1; gx++)
                    {
                        long key = Key(gx, gz);
                        if (!blockGrid.TryGetValue(key, out List<Vector3> list)) blockGrid[key] = list = new List<Vector3>();
                        list.Add(b);
                    }
            }
            surfaceAt = SurfaceAt;
            free = Free;
        }

        static long Key(int x, int z)
        {
            return ((long)x << 32) ^ (uint)z;
        }

        // Поле Vector3 препятствия: x, y — точка (схема области x, z), z — радиус.
        bool Free(double x, double z)
        {
            float fx = (float)x, fz = (float)z;
            Vector3 world = data.ToWorld(fx, fz, 0f);
            Vector3 origin = terrain.transform.position;
            TerrainData td = terrain.terrainData;
            Vector3 n = td.GetInterpolatedNormal((world.x - origin.x) / td.size.x, (world.z - origin.z) / td.size.z);
            if (n.y < Mathf.Cos((float)rules.MaxSlope * Mathf.Deg2Rad)) return false;
            if (blockGrid.TryGetValue(Key(Mathf.FloorToInt(fx / Bucket), Mathf.FloorToInt(fz / Bucket)), out List<Vector3> list))
            {
                foreach (Vector3 b in list)
                    if ((fx - b.x) * (fx - b.x) + (fz - b.y) * (fz - b.y) < b.z * b.z) return false;
            }
            var p = new Vector2(fx, fz);
            for (int i = 0; i < roads.Length; i++)
            {
                var a = new Vector2(roads[i].x, roads[i].y);
                var ab = new Vector2(roads[i].z, roads[i].w) - a;
                float t = ab.sqrMagnitude > 1e-6f ? Mathf.Clamp01(Vector2.Dot(p - a, ab) / ab.sqrMagnitude) : 0f;
                if ((p - a - ab * t).sqrMagnitude < roadHalf[i] * roadHalf[i]) return false;
            }
            return true;
        }

        string SurfaceAt(double x, double z)
        {
            Vector3 world = data.ToWorld((float)x, (float)z, 0f);
            world.y = terrain.SampleHeight(world) + terrain.transform.position.y;
            return data.DepthAt(world) > 0.02f ? null : data.SurfaceAt(world).id;
        }

        // Перед каждой камерой (игра, окно Scene) — мелочь вокруг неё.
        void OnBeginCamera(ScriptableRenderContext context, Camera cam)
        {
            if (cam.cameraType != CameraType.Game && cam.cameraType != CameraType.SceneView) return;
            if (rules == null || !rules.UnityEnabled || data == null || terrain == null || models.Length == 0) return;
            Vector2 at = data.ToArea(cam.transform.position);
            if (!built || (at - builtAt).sqrMagnitude > rules.Rebuild * rules.Rebuild) Rebuild(at);
            Draw(cam);
        }

        void Rebuild(Vector2 at)
        {
            builtAt = at;
            built = true;
            rules.Around(at.x, at.y, rules.UnityRadius, data.size, surfaceAt, free, items);
            foreach (List<Matrix4x4> l in matrices.Values) l.Clear();
            foreach (ClutterItem it in items)
            {
                string file = it.Kind.Model(it.Variant);
                if (!matrices.TryGetValue(file, out List<Matrix4x4> list)) matrices[file] = list = new List<Matrix4x4>();
                Vector3 world = data.ToWorld((float)it.X, (float)it.Z, 0f);
                world.y = terrain.SampleHeight(world) + terrain.transform.position.y;
                list.Add(Matrix4x4.TRS(world, Quaternion.Euler(0f, (float)it.Rot * Mathf.Rad2Deg, 0f), Vector3.one * (float)it.Scale));
            }
        }

        void Draw(Camera cam)
        {
            var bounds = new Bounds(cam.transform.position, Vector3.one * ((float)rules.UnityRadius * 2f + 20f) + Vector3.up * 500f);
            foreach (ClutterModel m in models)
            {
                if (m.mesh == null || !matrices.TryGetValue(m.file, out List<Matrix4x4> list) || list.Count == 0) continue;
                for (int s = 0; s < m.materials.Length && s < m.mesh.subMeshCount; s++)
                {
                    var rp = new RenderParams(m.materials[s])
                    {
                        camera = cam, worldBounds = bounds, receiveShadows = true, shadowCastingMode = ShadowCastingMode.Off,
                    };
                    for (int start = 0; start < list.Count; start += PerCall)
                        Graphics.RenderMeshInstanced(rp, m.mesh, s, list, Mathf.Min(PerCall, list.Count - start), start);
                }
            }
        }
    }
}
