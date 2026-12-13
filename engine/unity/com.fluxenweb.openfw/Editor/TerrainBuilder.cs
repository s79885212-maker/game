// Земля и вода из build/terrain/: Terrain с картой высот и поверхностями-слоями + меш глади воды.
//
// Строки в файлах идут с севера на юг (iz = 0 — северный край), а в Terrain строка 0 — южный край,
// поэтому строки переворачиваются: h[res − 1 − iz, ix].
//
// Размер: мир 2048×2048 м, карта 1025×1025 узлов. Веса слоёв пишутся полосами (не держим в памяти
// весь массив 1024×1024×слои), вода режется на квадраты WaterTile×WaterTile клеток — каждый кусок
// со своими границами, поэтому невидимые отсекаются, а вершин в куске заведомо меньше 65 535.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW.Import
{
    public static class TerrainBuilder
    {
        // Вид слоёв-заглушек: однотонная текстура с лёгкой рябью, чтобы глаз видел масштаб.
        const int LayerTextureSize = 64;
        const float LayerTileMeters = 4f;
        const float LayerSpeckle = 0.08f;
        // Вода — как в песочнице (web/valley.js → buildWater).
        const float WaterOpacity = 0.78f;
        const string WaterFallbackColor = "#3d7fc0";
        // Сторона куска воды в клетках сетки (128 клеток по 2 м = 256 м).
        const int WaterTile = 128;
        // Веса слоёв — полосами по столько строк.
        const int AlphamapBand = 128;

        /// <summary>Объект Terrain (с коллайдером) в (−size/2, 0, −size/2): центр долины — в начале координат.</summary>
        public static GameObject BuildTerrain(ValleyFiles f)
        {
            TerrainMeta m = f.terrain;
            int res = m.resolution;
            if (!Mathf.IsPowerOfTwo(res - 1))
            {
                throw new System.Exception("Разрешение карты высот должно быть 2ⁿ + 1 (513, 1025…), а оно " + res + ". Поправьте data/terrain.json.");
            }
            TerrainLayer[] layers = Layers(m.surfaces);

            TerrainData data = new TerrainData();
            data.heightmapResolution = res; // до size: смена разрешения сбрасывает размер
            data.size = new Vector3(m.size, m.heightScale, m.size);
            data.SetHeights(0, 0, Heights(f));
            data.terrainLayers = layers;
            data.alphamapResolution = res - 1;
            int am = res - 1;
            for (int y0 = 0; y0 < am; y0 += AlphamapBand)
            {
                data.SetAlphamaps(0, y0, Alphamaps(f, am, y0, Mathf.Min(AlphamapBand, am - y0), layers.Length));
            }
            data = GeneratedAssets.Save(data, null, "Terrain");

            GameObject go = Terrain.CreateTerrainGameObject(data);
            go.name = "Terrain";
            go.transform.position = new Vector3(-m.size / 2f, 0f, -m.size / 2f);
            Terrain terrain = go.GetComponent<Terrain>();
            terrain.drawInstanced = true; // земля рисуется на видеокарте, без пересборки мешей на процессоре
            Material mat = PipelineMaterials.Terrain();
            if (mat != null) terrain.materialTemplate = GeneratedAssets.Save(mat, "Materials", "Terrain");
            return go;
        }

        static float[,] Heights(ValleyFiles f)
        {
            int res = f.terrain.resolution;
            float[,] h = new float[res, res];
            for (int iz = 0; iz < res; iz++)
                for (int ix = 0; ix < res; ix++)
                    h[res - 1 - iz, ix] = f.heights[ix + iz * res] / 65535f;
            return h;
        }

        /// <summary>Один слой на поверхность, в порядке index — номера в surfaces.r8.</summary>
        static TerrainLayer[] Layers(SurfaceMeta[] surfaces)
        {
            TerrainLayer[] layers = new TerrainLayer[surfaces.Length];
            foreach (SurfaceMeta s in surfaces)
            {
                if (s.index < 0 || s.index >= surfaces.Length)
                {
                    throw new System.Exception("terrain.json: у поверхности " + s.id + " неверный index " + s.index + ".");
                }
                Texture2D tex = SpeckledTexture(ValleyFiles.ParseColor(s.color), s.index + 1);
                tex = GeneratedAssets.Save(tex, "Layers", s.id);
                TerrainLayer layer = new TerrainLayer();
                layer.diffuseTexture = tex;
                layer.tileSize = new Vector2(LayerTileMeters, LayerTileMeters);
                layers[s.index] = GeneratedAssets.Save(layer, "Layers", s.id);
            }
            return layers;
        }

        static Texture2D SpeckledTexture(Color color, int seed)
        {
            System.Random rnd = new System.Random(seed);
            Color[] px = new Color[LayerTextureSize * LayerTextureSize];
            for (int i = 0; i < px.Length; i++)
            {
                float k = 1f + ((float)rnd.NextDouble() * 2f - 1f) * LayerSpeckle;
                px[i] = new Color(color.r * k, color.g * k, color.b * k, 1f);
            }
            Texture2D tex = new Texture2D(LayerTextureSize, LayerTextureSize, TextureFormat.RGBA32, true);
            tex.wrapMode = TextureWrapMode.Repeat;
            tex.SetPixels(px);
            tex.Apply();
            return tex;
        }

        /// <summary>
        /// Веса слоёв для строк ay0..ay0+rows−1: в каждом текселе — билинейная смесь поверхностей четырёх
        /// ближайших узлов, поэтому граница между лугом и галькой мягкая, а не лесенкой.
        /// </summary>
        static float[,,] Alphamaps(ValleyFiles f, int am, int ay0, int rows, int layerCount)
        {
            TerrainMeta m = f.terrain;
            int res = m.resolution;
            float[,,] a = new float[rows, am, layerCount];
            for (int row = 0; row < rows; row++)
            {
                int ay = ay0 + row;
                // Строка 0 — юг; в сетке узлов z растёт к югу.
                float gz = (m.size - (ay + 0.5f) / am * m.size) / m.cellSize;
                int z0 = Mathf.Clamp(Mathf.FloorToInt(gz), 0, res - 2);
                float fz = Mathf.Clamp01(gz - z0);
                for (int ax = 0; ax < am; ax++)
                {
                    float gx = (ax + 0.5f) / am * m.size / m.cellSize;
                    int x0 = Mathf.Clamp(Mathf.FloorToInt(gx), 0, res - 2);
                    float fx = Mathf.Clamp01(gx - x0);
                    Add(a, row, ax, f.surfaces[x0 + z0 * res], (1f - fx) * (1f - fz), layerCount);
                    Add(a, row, ax, f.surfaces[x0 + 1 + z0 * res], fx * (1f - fz), layerCount);
                    Add(a, row, ax, f.surfaces[x0 + (z0 + 1) * res], (1f - fx) * fz, layerCount);
                    Add(a, row, ax, f.surfaces[x0 + 1 + (z0 + 1) * res], fx * fz, layerCount);
                }
            }
            return a;
        }

        static void Add(float[,,] a, int y, int x, byte layer, float w, int layerCount)
        {
            if (layer < layerCount) a[y, x, layer] += w;
        }

        /// <summary>
        /// Гладь воды: объект Water, под ним куски-квадраты (только там, где есть вода). Как в песочнице:
        /// уровень у берега продлевается на сушу на шаг сетки (иначе редкая сетка не дойдёт до кромки),
        /// лишнее прячется под землёй.
        /// </summary>
        public static GameObject BuildWater(ValleyFiles f)
        {
            TerrainMeta m = f.terrain;
            int res = m.resolution;
            int step = m.waterStep;
            float[] wy = new float[res * res];
            for (int iz = 0; iz < res; iz++)
                for (int ix = 0; ix < res; ix++)
                    wy[ix + iz * res] = f.Water(ix, iz);
            // С запасом в два шага: лишнее над сушей отрезает шейдер воды (или прячет земля), а кромка не идёт ступеньками.
            for (int ring = 0; ring < step * 2; ring++) wy = Dilate(wy, res);

            string hex = WaterFallbackColor;
            foreach (SurfaceMeta s in m.surfaces) if (s.id == "water") hex = s.color;
            Material mat = GeneratedAssets.Save(PipelineMaterials.Water(ValleyFiles.ParseColor(hex), WaterOpacity), "Materials", "Water");

            GameObject go = new GameObject("Water");
            // Кусок — целое число шагов сетки, чтобы клетки соседних кусков стыковались без щелей.
            int tile = Mathf.Max(step, WaterTile / step * step);
            for (int tz = 0; tz < res - 1; tz += tile)
            {
                for (int tx = 0; tx < res - 1; tx += tile)
                {
                    Mesh mesh = WaterTileMesh(f, wy, tx, tz, tile);
                    if (mesh == null) continue; // в квадрате нет воды
                    string name = "Water_" + (tx / tile) + "_" + (tz / tile);
                    mesh = GeneratedAssets.Save(mesh, "Meshes", name);
                    GameObject part = new GameObject(name);
                    part.transform.SetParent(go.transform, false);
                    part.AddComponent<MeshFilter>().sharedMesh = mesh;
                    MeshRenderer r = part.AddComponent<MeshRenderer>();
                    r.sharedMaterial = mat;
                    r.shadowCastingMode = ShadowCastingMode.Off;
                }
            }
            return go;
        }

        /// <summary>Меш куска воды с клетками от (tx, tz) на tile клеток; null — воды в куске нет.</summary>
        static Mesh WaterTileMesh(ValleyFiles f, float[] wy, int tx, int tz, int tile)
        {
            TerrainMeta m = f.terrain;
            int res = m.resolution;
            int step = m.waterStep;
            List<Vector3> verts = new List<Vector3>();
            List<Vector3> normals = new List<Vector3>();
            List<int> tris = new List<int>();
            Dictionary<int, int> vertexOf = new Dictionary<int, int>();
            for (int z0 = tz; z0 < tz + tile && z0 + step < res; z0 += step)
            {
                for (int x0 = tx; x0 < tx + tile && x0 + step < res; x0 += step)
                {
                    int x1 = x0 + step;
                    int z1 = z0 + step;
                    if (!KeepCell(f, wy, res, x0, z0, x1, z1)) continue;
                    int nw = Node(x0, z0, wy, m, vertexOf, verts, normals);
                    int ne = Node(x1, z0, wy, m, vertexOf, verts, normals);
                    int sw = Node(x0, z1, wy, m, vertexOf, verts, normals);
                    int se = Node(x1, z1, wy, m, vertexOf, verts, normals);
                    // Лицом вверх: в Unity лицевая сторона — по часовой, если смотреть на неё.
                    tris.Add(sw); tris.Add(nw); tris.Add(se);
                    tris.Add(nw); tris.Add(ne); tris.Add(se);
                }
            }
            if (tris.Count == 0) return null;

            Mesh mesh = new Mesh();
            // Кусок 128×128 клеток с шагом 1 — до 16 641 вершины, но шаг и запас могут поменяться в данных.
            mesh.indexFormat = verts.Count > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16;
            mesh.SetVertices(verts);
            // Нормали — по уровню воды в узлах, а не RecalculateNormals: на стыке кусков они совпадают.
            mesh.SetNormals(normals);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>Сухой узел получает самый высокий уровень из соседних мокрых (одно кольцо).</summary>
        static float[] Dilate(float[] wy, int res)
        {
            float[] next = (float[])wy.Clone();
            for (int iz = 0; iz < res; iz++)
            {
                for (int ix = 0; ix < res; ix++)
                {
                    if (!float.IsNaN(wy[ix + iz * res])) continue;
                    float best = float.NaN;
                    for (int dz = -1; dz <= 1; dz++)
                    {
                        for (int dx = -1; dx <= 1; dx++)
                        {
                            int jx = ix + dx;
                            int jz = iz + dz;
                            if (jx < 0 || jz < 0 || jx >= res || jz >= res) continue;
                            float w = wy[jx + jz * res];
                            if (!float.IsNaN(w) && (float.IsNaN(best) || w > best)) best = w;
                        }
                    }
                    next[ix + iz * res] = best;
                }
            }
            return next;
        }

        /// <summary>Клетка рисуется, если у всех углов есть уровень и внутри есть настоящая вода.</summary>
        static bool KeepCell(ValleyFiles f, float[] wy, int res, int x0, int z0, int x1, int z1)
        {
            if (float.IsNaN(wy[x0 + z0 * res]) || float.IsNaN(wy[x1 + z0 * res]) ||
                float.IsNaN(wy[x0 + z1 * res]) || float.IsNaN(wy[x1 + z1 * res])) return false;
            for (int z = z0; z <= z1; z++)
                for (int x = x0; x <= x1; x++)
                    if (f.water[x + z * res] != 0) return true;
            return false;
        }

        static int Node(int ix, int iz, float[] wy, TerrainMeta m, Dictionary<int, int> vertexOf, List<Vector3> verts, List<Vector3> normals)
        {
            int key = ix + iz * m.resolution;
            int v;
            if (vertexOf.TryGetValue(key, out v)) return v;
            v = verts.Count;
            verts.Add(new Vector3(ix * m.cellSize - m.size / 2f, wy[key], m.size / 2f - iz * m.cellSize));
            normals.Add(WaterNormal(ix, iz, wy, m));
            vertexOf[key] = v;
            return v;
        }

        /// <summary>Нормаль глади в узле по соседним уровням (без уровня — берётся свой).</summary>
        static Vector3 WaterNormal(int ix, int iz, float[] wy, TerrainMeta m)
        {
            int res = m.resolution;
            float c = wy[ix + iz * res];
            float w = Level(ix - 1, iz, wy, res, c);
            float e = Level(ix + 1, iz, wy, res, c);
            float n = Level(ix, iz - 1, wy, res, c);
            float s = Level(ix, iz + 1, wy, res, c);
            // В Unity X — на восток, Z — на север (а iz растёт к югу).
            float dx = (e - w) / (2f * m.cellSize);
            float dz = (n - s) / (2f * m.cellSize);
            return new Vector3(-dx, 1f, -dz).normalized;
        }

        static float Level(int ix, int iz, float[] wy, int res, float fallback)
        {
            if (ix < 0 || iz < 0 || ix >= res || iz >= res) return fallback;
            float v = wy[ix + iz * res];
            return float.IsNaN(v) ? fallback : v;
        }
    }
}
