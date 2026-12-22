// Трава вокруг камеры. Карта бьётся на квадраты chunk×chunk м; в квадрате — пучки в случайных местах
// (тот же seed → те же места), плотность — по поверхности под пучком (data/look.json → grass.density).
// Рисуются только квадраты в радиусе от камеры, одним вызовом GPU-instancing на квадрат;
// вдали пучки плавно уменьшаются в шейдере (ToonGrass). Пучков нет в воде и на крутых склонах.
//
// Работает и в редакторе (видно в окне Scene): рисуется перед каждой камерой. Скорость: квадраты считаются один раз и
// хранятся, в кадре — только выбор квадратов и вызовы отрисовки, без новых объектов.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW
{
    [ExecuteAlways]
    [DisallowMultipleComponent]
    public class GrassField : MonoBehaviour
    {
        public ValleyData data;
        public Terrain terrain;
        public Material material;
        [Tooltip("Пучок травы: несколько травинок высотой 1 м (масштабируется по height)")] public Mesh clump;

        [Tooltip("Видно до, м")] public float radius = 38f;
        [Tooltip("Сторона квадрата, м")] public float chunk = 8f;
        [Tooltip("Пучков на м² по номеру поверхности (как surfaces в ValleyData)")] public float[] density = new float[0];
        [Tooltip("Высота пучка: мин, макс, м")] public Vector2 height = new Vector2(0.35f, 0.75f);
        [Tooltip("Круче этого уклона (cos угла) травы нет — там скала")] public float minUp = 0.85f;
        public int seed = 1;
        [Tooltip("Трава на клочьях у дорог и между колеями; пусто — только обычная трава")] public GrassTufts tufts;

        readonly Dictionary<long, Matrix4x4[]> cache = new Dictionary<long, Matrix4x4[]>();
        readonly List<long> evict = new List<long>();
        static readonly Matrix4x4[] Empty = new Matrix4x4[0];
        // Номера мест tufts по квадратам: раскладываются один раз, при первой нужде.
        Dictionary<long, List<int>> tuftGrid;
        // Больше экземпляров за один вызов Unity не рисует, а квадрат — один вызов.
        const int MaxPerCall = 1023;
        float maxDensity;

        void OnEnable()
        {
            cache.Clear();
            tuftGrid = null;
            RenderPipelineManager.beginCameraRendering += OnBeginCamera;
        }

        void OnValidate()
        {
            tuftGrid = null;
            cache.Clear(); // поменяли плотность или высоту в инспекторе — пересчитать пучки
        }

        void OnDisable()
        {
            RenderPipelineManager.beginCameraRendering -= OnBeginCamera;
        }

        // Перед каждой камерой (игра, окно Scene) — трава вокруг неё. Превью и отражения — без травы.
        void OnBeginCamera(ScriptableRenderContext context, Camera cam)
        {
            if (cam.cameraType != CameraType.Game && cam.cameraType != CameraType.SceneView) return;
            Draw(cam.transform.position, cam);
        }

        /// <summary>Рисует траву вокруг center для камеры cam (null — для всех камер кадра).</summary>
        public void Draw(Vector3 center, Camera cam)
        {
            // Плотность — каждый кадр заново (11 чисел): поля могли поменять после включения (импорт, инспектор).
            maxDensity = 0f;
            for (int i = 0; i < density.Length; i++) maxDensity = Mathf.Max(maxDensity, density[i]);
            if (data == null || material == null || clump == null || terrain == null || maxDensity <= 0f) return;
            RenderParams rp = new RenderParams(material);
            rp.shadowCastingMode = ShadowCastingMode.Off;
            rp.receiveShadows = true;
            rp.camera = cam;
            rp.worldBounds = new Bounds(center, Vector3.one * (radius * 2f + chunk * 2f) + Vector3.up * 500f);

            int c0x = Mathf.FloorToInt((center.x - radius) / chunk);
            int c1x = Mathf.FloorToInt((center.x + radius) / chunk);
            int c0z = Mathf.FloorToInt((center.z - radius) / chunk);
            int c1z = Mathf.FloorToInt((center.z + radius) / chunk);
            float reach = radius + chunk * 0.71f;
            for (int cz = c0z; cz <= c1z; cz++)
            {
                for (int cx = c0x; cx <= c1x; cx++)
                {
                    float mx = (cx + 0.5f) * chunk - center.x;
                    float mz = (cz + 0.5f) * chunk - center.z;
                    if (mx * mx + mz * mz > reach * reach) continue;
                    Matrix4x4[] m = Chunk(cx, cz);
                    if (m.Length > 0) Graphics.RenderMeshInstanced(rp, clump, 0, m);
                }
            }
            if (cache.Count > 4 * (c1x - c0x + 1) * (c1z - c0z + 1)) Evict(center);
        }

        static long Key(int cx, int cz)
        {
            return ((long)cx << 32) ^ (uint)cz;
        }

        Matrix4x4[] Chunk(int cx, int cz)
        {
            long key = Key(cx, cz);
            Matrix4x4[] m;
            if (cache.TryGetValue(key, out m)) return m;
            m = Build(cx, cz);
            cache[key] = m;
            return m;
        }

        /// <summary>Пучки квадрата: кандидаты по самой большой плотности, остаются с долей density/max.</summary>
        Matrix4x4[] Build(int cx, int cz)
        {
            float half = data.size / 2f;
            float x0 = cx * chunk;
            float z0 = cz * chunk;
            if (x0 + chunk < -half || x0 > half || z0 + chunk < -half || z0 > half) return Empty;

            System.Random rnd = new System.Random(seed ^ (cx * 73856093) ^ (cz * 19349663));
            int candidates = Mathf.CeilToInt(maxDensity * chunk * chunk);
            List<Matrix4x4> list = new List<Matrix4x4>(candidates);
            TerrainData td = terrain.terrainData;
            Vector3 origin = terrain.transform.position;
            for (int i = 0; i < candidates; i++)
            {
                float x = x0 + (float)rnd.NextDouble() * chunk;
                float z = z0 + (float)rnd.NextDouble() * chunk;
                float keep = (float)rnd.NextDouble();
                float rot = (float)rnd.NextDouble() * 360f;
                float h = Mathf.Lerp(height.x, height.y, (float)rnd.NextDouble());
                if (x < -half || x > half || z < -half || z > half) continue;
                Vector3 p = new Vector3(x, 0f, z);
                int s = data.SurfaceIndexAt(p);
                if (s >= density.Length || keep * maxDensity >= density[s]) continue;
                float u = (x - origin.x) / td.size.x;
                float v = (z - origin.z) / td.size.z;
                if (td.GetInterpolatedNormal(u, v).y < minUp) continue;
                p.y = origin.y + td.GetInterpolatedHeight(u, v);
                if (data.DepthAt(p) > 0.02f) continue;
                list.Add(Matrix4x4.TRS(p, Quaternion.Euler(0f, rot, 0f), new Vector3(1f, h, 1f)));
            }
            AddTufts(cx, cz, td, origin, list);
            return list.Count == 0 ? Empty : list.ToArray();
        }

        /// <summary>Трава у дорог в этом квадрате: места посчитаны выгрузкой (paths.json → tufts), здесь — только высота земли.</summary>
        void AddTufts(int cx, int cz, TerrainData td, Vector3 origin, List<Matrix4x4> list)
        {
            if (tufts == null || tufts.places.Length == 0) return;
            Vector4[] places = tufts.places;
            if (tuftGrid == null)
            {
                tuftGrid = new Dictionary<long, List<int>>();
                for (int i = 0; i < places.Length; i++)
                {
                    long key = Key(Mathf.FloorToInt(places[i].x / chunk), Mathf.FloorToInt(places[i].y / chunk));
                    List<int> cell;
                    if (!tuftGrid.TryGetValue(key, out cell)) tuftGrid[key] = cell = new List<int>();
                    cell.Add(i);
                }
            }
            List<int> here;
            if (!tuftGrid.TryGetValue(Key(cx, cz), out here)) return;
            foreach (int i in here)
            {
                if (list.Count >= MaxPerCall) return;
                Vector4 g = places[i];
                Vector3 p = new Vector3(g.x, 0f, g.y);
                p.y = origin.y + td.GetInterpolatedHeight((g.x - origin.x) / td.size.x, (g.y - origin.z) / td.size.z);
                if (data.DepthAt(p) > 0.02f) continue;
                list.Add(Matrix4x4.TRS(p, Quaternion.Euler(0f, g.z, 0f), new Vector3(0.8f, g.w, 0.8f)));
            }
        }

        void Evict(Vector3 center)
        {
            evict.Clear();
            float far = (radius + chunk) * 2f;
            foreach (long key in cache.Keys)
            {
                int cx = (int)(key >> 32);
                int cz = (int)(uint)(key & 0xffffffff);
                float mx = (cx + 0.5f) * chunk - center.x;
                float mz = (cz + 0.5f) * chunk - center.z;
                if (mx * mx + mz * mz > far * far) evict.Add(key);
            }
            foreach (long key in evict) cache.Remove(key);
        }
    }
}
