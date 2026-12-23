// Вид долины в духе аниме (data/look.json → build/terrain/look.json): земля «кистью» со скалой на
// склонах, вода с пеной, трава с ветром, дальние горы за краем карты, небо, солнце и дымка.
// Только для URP: шейдеры OpenFW написаны под него. В другом конвейере (или без look.json)
// импорт оставляет простой вид — PipelineMaterials.
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW.Import
{
    public static class LookBuilder
    {
        const string TerrainShader = "OpenFW/ToonTerrain";
        const string WaterShader = "OpenFW/ToonWater";
        // Мелкая рябь и солнечная сетка на дне — до стольких метров (в песочнице — render.json → water.detail).
        const float WaterDetail = 120f;
        const string GrassShader = "OpenFW/ToonGrass";
        const string MountainsShader = "OpenFW/ToonMountains";
        const string SkyShader = "OpenFW/SkyGradient";

        /// <summary>Можно ли собрать вид: включён URP и шейдеры пакета на месте. Иначе — причина в reason.</summary>
        public static bool Available(LookFile look, out string reason)
        {
            reason = null;
            if (look == null) reason = "в папке выгрузки нет look.json — запустите npm run terrain";
            else if (GraphicsSettings.currentRenderPipeline == null || !GraphicsSettings.currentRenderPipeline.GetType().Name.Contains("Universal"))
                reason = "вид в духе аниме сделан под URP, а в проекте другой конвейер";
            else if (look.water == null || look.water.murk == null || string.IsNullOrEmpty(look.water.murk.shallow))
                reason = "look.json от старой версии (нет новых чисел воды) — запустите npm run terrain";
            else if (Shader.Find(TerrainShader) == null) reason = "не найден шейдер " + TerrainShader;
            return reason == null;
        }

        /// <summary>Собирает вид поверх уже построенных земли и воды; трава и горы — под root.</summary>
        public static void Build(ValleyFiles f, LookFile look, GroundDetail detail, GameObject root, Terrain terrain, GameObject water, ValleyData data)
        {
            TerrainMeta m = f.terrain;
            Vector4 rect = new Vector4(-m.size / 2f, -m.size / 2f, 1f / m.size, m.resolution);
            Texture2D baseTone, second, lightTone;
            GroundTones(f, look.ground, detail, out baseTone, out second, out lightTone);

            ValleyLook vl = root.AddComponent<ValleyLook>();
            ApplyToon(vl, look);

            Material ground = new Material(Shader.Find(TerrainShader));
            ground.SetTexture("_BaseTone", baseTone);
            ground.SetTexture("_SecondTone", second);
            ground.SetTexture("_LightTone", lightTone);
            ground.SetVector("_GroundRect", rect);
            ground.SetVector("_Blotch", new Vector4(look.ground.blotch.size, look.ground.blotch.strength, look.ground.fine.size, look.ground.fine.strength));
            ground.SetFloat("_EdgeNoise", look.ground.edgeNoise);
            SetRock(ground, look.rock);
            Texture2D waterMap = WaterMap(f);
            SetBottom(ground, look.water, waterMap);
            if (detail != null) detail.ApplyShared(ground);
            terrain.drawInstanced = false; // свой шейдер земли — обычные меши Terrain
            terrain.basemapDistance = 100000f; // без «упрощённой» земли вдали: шейдер и так дешёвый
            terrain.materialTemplate = GeneratedAssets.Save(ground, "Materials", "Terrain");

            BuildWater(f, look, water, rect, waterMap);
            BuildGrass(f, look, root, terrain, data, baseTone, second, rect);
            BuildMountains(f, look, root);
            BuildSky(look);
            // Время суток: в игре свет, небо и дымку ведёт DayNight (data/daycycle.json); сцена в редакторе — ясный день.
            root.AddComponent<DayNight>().sun = RenderSettings.sun;
            GraphicsSetup.Apply(look, vl, root);
        }

        // ---------- Свет ----------

        static void ApplyToon(ValleyLook vl, LookFile look)
        {
            ToonMeta t = look.toon;
            vl.lightColor = ValleyFiles.ParseColor(t.lightColor);
            vl.shadowColor = ValleyFiles.ParseColor(t.shadowColor);
            vl.threshold = t.threshold;
            vl.softness = t.softness;
            vl.ambient = t.ambient;
            vl.rimColor = ValleyFiles.ParseColor(t.rim.color);
            vl.rimStrength = t.rim.strength;
            vl.rimPower = t.rim.power;
            vl.waterTint = ValleyFiles.ParseColor(look.water.shallow);
            vl.windStrength = look.grass.wind.strength;
            vl.windSpeed = look.grass.wind.speed;
            vl.windGust = look.grass.wind.gust;
            vl.Apply();
        }

        static void SetRock(Material mat, RockMeta r)
        {
            mat.SetColor("_RockLight", ValleyFiles.ParseColor(r.light));
            mat.SetColor("_RockDark", ValleyFiles.ParseColor(r.dark));
            mat.SetColor("_Moss", ValleyFiles.ParseColor(r.moss));
            // Уклон в градусах → косинус нормали: чем круче, тем меньше normal.y.
            mat.SetVector("_RockSlope", new Vector4(Mathf.Cos(r.slope[0] * Mathf.Deg2Rad), Mathf.Cos(r.slope[1] * Mathf.Deg2Rad), r.strata, 0f));
        }

        // ---------- Земля: три карты тонов ----------

        /// <summary>
        /// Карты по узлам сетки (строка 0 — юг, как uv Terrain): основной тон — цвет поверхности из area.json,
        /// тёмный и светлый — из look.json или выведенные из основного. Билинейное чтение даёт мягкие границы.
        /// </summary>
        static void GroundTones(ValleyFiles f, GroundMeta g, GroundDetail detail, out Texture2D baseTone, out Texture2D second, out Texture2D lightTone)
        {
            TerrainMeta m = f.terrain;
            int n = m.surfaces.Length;
            Color[] b = new Color[n];
            Color[] s = new Color[n];
            Color[] l = new Color[n];
            float[] layer = new float[n];
            foreach (SurfaceMeta sm in m.surfaces)
            {
                layer[sm.index] = detail != null ? detail.LayerNumber(sm.id) : 1f;
                Color c = ValleyFiles.ParseColor(sm.color);
                b[sm.index] = c;
                // Тёмный тон: темнее и чуть холоднее (hue < 0) или теплее (hue > 0).
                Color d = c * g.blotch.dark;
                d.r *= 1f + g.blotch.hue * 0.6f;
                d.b *= 1f - g.blotch.hue * 0.6f;
                s[sm.index] = d;
                l[sm.index] = Color.Lerp(c, Color.white, 0.18f);
                foreach (SurfaceToneMeta t in g.surfaces)
                {
                    if (t.id != sm.id) continue;
                    if (!string.IsNullOrEmpty(t.@base)) b[sm.index] = ValleyFiles.ParseColor(t.@base);
                    if (!string.IsNullOrEmpty(t.second)) s[sm.index] = ValleyFiles.ParseColor(t.second);
                    if (!string.IsNullOrEmpty(t.light)) l[sm.index] = ValleyFiles.ParseColor(t.light);
                }
            }
            for (int i = 0; i < n; i++) b[i].a = layer[i]; // какой рисунок вблизи (ToonTerrain читает альфу)
            baseTone = ToneMap(f, b, "GroundBase");
            second = ToneMap(f, s, "GroundSecond");
            lightTone = ToneMap(f, l, "GroundLight");
        }

        static Texture2D ToneMap(ValleyFiles f, Color[] bySurface, string name)
        {
            int res = f.terrain.resolution;
            Color32[] px = new Color32[res * res];
            for (int iz = 0; iz < res; iz++)
            {
                int row = res - 1 - iz; // файл — с севера, текстура — с юга
                for (int ix = 0; ix < res; ix++)
                {
                    int s = f.lookSurfaces[ix + iz * res];
                    px[ix + row * res] = s < bySurface.Length ? bySurface[s] : Color.magenta;
                }
            }
            Texture2D tex = new Texture2D(res, res, TextureFormat.RGBA32, false);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            tex.SetPixels32(px);
            tex.Apply();
            return GeneratedAssets.Save(tex, "Layers", name);
        }

        /// <summary>Высота земли в точке Unity (x, z; z — на север): билинейно по карте высот.</summary>
        static float GroundHeight(ValleyFiles f, float x, float z)
        {
            return f.GroundHeight(x, -z); // в файлах z — на юг
        }

        // ---------- Вода ----------

        /// <summary>Материал воды: глубину шейдер считает сам по карте высот земли (метры), течение и берег — по карте вида воды.</summary>
        static void BuildWater(ValleyFiles f, LookFile look, GameObject water, Vector4 rect, Texture2D waterMap)
        {
            WaterMeta w = look.water;
            // Снимок кадра и глубины (GraphicsSetup.Lights) нужен для отражения берегов и преломления; нет его — обычная прозрачность.
            bool sceneCopy = look.lights != null && look.lights.sceneCopy;
            Material mat = new Material(Shader.Find(WaterShader));
            mat.SetTexture("_HeightMap", HeightMap(f));
            mat.SetTexture("_WaterMap", waterMap);
            mat.SetVector("_GroundRect", rect);
            mat.SetVector("_Depths", new Vector4(w.clear, w.deepAt, w.edge, sceneCopy ? 1f : 0f));
            mat.SetVector("_Opacity", new Vector4(w.opacity[0], w.opacity[1], 0f, 0f));
            mat.SetColor("_Shallow", ValleyFiles.ParseColor(w.shallow));
            mat.SetColor("_Deep", ValleyFiles.ParseColor(w.deep));
            mat.SetColor("_MurkShallow", ValleyFiles.ParseColor(w.murk.shallow));
            mat.SetColor("_MurkDeep", ValleyFiles.ParseColor(w.murk.deep));
            mat.SetColor("_Foam", ValleyFiles.ParseColor(w.foam.color));
            mat.SetVector("_FoamParams", new Vector4(w.foam.width, w.foam.strength, w.refract, w.caustics));
            mat.SetVector("_Ripple", new Vector4(w.ripple.size, w.ripple.speed, w.ripple.strength, w.sparkle));
            mat.SetVector("_Reflect", new Vector4(w.reflect.strength, w.reflect.@base, w.reflect.power, w.reflect.distort));
            mat.SetVector("_Trace", new Vector4(w.reflect.steps, w.reflect.reach, WaterDetail, 0f));
            mat.SetColor("_Zenith", ValleyFiles.ParseColor(look.sky.zenith));
            mat.SetColor("_Horizon", ValleyFiles.ParseColor(look.sky.horizon));
            CloudsMeta cl = look.clouds;
            if (cl != null && !string.IsNullOrEmpty(cl.color))
            {
                mat.SetColor("_CloudColor", ValleyFiles.ParseColor(cl.color));
                mat.SetVector("_Clouds", new Vector4(cl.cover, cl.softness, cl.scale, cl.speed));
            }
            mat = GeneratedAssets.Save(mat, "Materials", "Water");
            // Вода — несколько квадратов-кусков (TerrainBuilder.BuildWater): материал всем.
            foreach (MeshRenderer r in water.GetComponentsInChildren<MeshRenderer>()) r.sharedMaterial = mat;
        }

        /// <summary>Дно под водой: песок, камни, водоросли — рисует шейдер земли (WaterMath.hlsl → WtBottom).</summary>
        static void SetBottom(Material ground, WaterMeta w, Texture2D waterMap)
        {
            ground.SetTexture("_WaterMap", waterMap);
            ground.SetColor("_SandLight", ValleyFiles.ParseColor(w.bottom.sand[0]));
            ground.SetColor("_SandDark", ValleyFiles.ParseColor(w.bottom.sand[1]));
            ground.SetColor("_StoneLight", ValleyFiles.ParseColor(w.bottom.stone[0]));
            ground.SetColor("_StoneDark", ValleyFiles.ParseColor(w.bottom.stone[1]));
            ground.SetColor("_WeedLight", ValleyFiles.ParseColor(w.bottom.weed[0]));
            ground.SetColor("_WeedDark", ValleyFiles.ParseColor(w.bottom.weed[1]));
        }

        /// <summary>Карта вида воды (src/world/water-look.ts): строка 0 — север, как в файле; числа, а не цвет (linear).</summary>
        static Texture2D WaterMap(ValleyFiles f)
        {
            int res = f.terrain.resolution;
            byte[] px = f.waterLook;
            if (px == null)
            {
                // Старая выгрузка: стоячая чистая вода, берег по глубине.
                Debug.LogWarning("OpenFW: нет waterflow.rgba8 — вода без течения, дно без песка. Запустите npm run terrain.");
                px = new byte[res * res * 4];
                for (int i = 0; i < res * res; i++)
                {
                    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 128;
                    px[i * 4 + 3] = f.water[i] != 0 ? (byte)255 : (byte)0;
                }
            }
            Texture2D tex = new Texture2D(res, res, TextureFormat.RGBA32, false, true);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            tex.LoadRawTextureData(px);
            tex.Apply();
            return GeneratedAssets.Save(tex, "Layers", "WaterMap");
        }

        /// <summary>Высоты земли в метрах (строка 0 — юг), без сжатия и гаммы — для глубины воды.</summary>
        static Texture2D HeightMap(ValleyFiles f)
        {
            int res = f.terrain.resolution;
            Color[] px = new Color[res * res];
            for (int iz = 0; iz < res; iz++)
                for (int ix = 0; ix < res; ix++)
                    px[ix + (res - 1 - iz) * res] = new Color(f.heights[ix + iz * res] / 65535f * f.terrain.heightScale, 0f, 0f, 1f);
            Texture2D tex = new Texture2D(res, res, TextureFormat.RFloat, false, true);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            tex.SetPixels(px);
            tex.Apply();
            return GeneratedAssets.Save(tex, "Layers", "GroundHeight");
        }

        // ---------- Трава ----------

        static void BuildGrass(ValleyFiles f, LookFile look, GameObject root, Terrain terrain, ValleyData data, Texture2D baseTone, Texture2D second, Vector4 rect)
        {
            GrassMeta g = look.grass;
            Material mat = new Material(Shader.Find(GrassShader));
            mat.enableInstancing = true;
            mat.SetTexture("_BaseTone", baseTone);
            mat.SetTexture("_SecondTone", second);
            mat.SetVector("_GroundRect", rect);
            mat.SetColor("_Tip", ValleyFiles.ParseColor(g.tip));
            mat.SetVector("_Params", new Vector4(g.tipMix, g.radius, g.fadeFrom, look.ground.blotch.size));

            float[] density = new float[f.terrain.surfaces.Length];
            foreach (DensityMeta d in g.density)
                foreach (SurfaceMeta s in f.terrain.surfaces)
                    if (s.id == d.id) density[s.index] = d.value;

            GameObject go = new GameObject("Grass");
            go.transform.SetParent(root.transform, false);
            GrassField field = go.AddComponent<GrassField>();
            field.data = data;
            field.terrain = terrain;
            field.material = GeneratedAssets.Save(mat, "Materials", "Grass");
            field.clump = GeneratedAssets.Save(GrassClump(g.bladesPerClump, g.width, look.mountains.seed), "Meshes", "GrassClump");
            field.radius = g.radius;
            field.chunk = g.chunk;
            field.density = density;
            field.height = new Vector2(g.height[0], g.height[1]);
            field.minUp = Mathf.Cos(look.rock.slope[0] * Mathf.Deg2Rad);
            field.seed = look.mountains.seed;
            field.tufts = PathTufts(f, g);
        }

        // Пучок (GrassClump) — высотой 1 м, а размер пучка у дороги в выгрузке — доля обычной травы: переводим в метры.
        static GrassTufts PathTufts(ValleyFiles f, GrassMeta g)
        {
            float[] t = f.paths == null ? null : f.paths.tufts;
            if (t == null || t.Length < 4) return null;
            Vector4[] list = new Vector4[t.Length / 4];
            for (int i = 0; i < list.Length; i++)
                list[i] = new Vector4(t[i * 4], -t[i * 4 + 1], t[i * 4 + 2], t[i * 4 + 3] * (g.height[0] + g.height[1]) * 0.5f); // z в файле — на юг
            GrassTufts tufts = ScriptableObject.CreateInstance<GrassTufts>();
            tufts.places = list;
            return GeneratedAssets.Save(tufts, null, "GrassTufts");
        }

        /// <summary>Пучок высотой 1 м: травинки-ленты из трёх отрезков, сужаются к кончику и чуть гнутся.</summary>
        static Mesh GrassClump(int blades, float width, int seed)
        {
            System.Random rnd = new System.Random(seed);
            List<Vector3> v = new List<Vector3>();
            List<Vector2> uv = new List<Vector2>();
            List<int> t = new List<int>();
            float[] level = { 0f, 0.4f, 0.75f };
            for (int b = 0; b < blades; b++)
            {
                float ang = (float)rnd.NextDouble() * Mathf.PI * 2f;
                float r = (float)rnd.NextDouble() * 0.12f;
                Vector3 basePos = new Vector3(Mathf.Cos(ang) * r, 0f, Mathf.Sin(ang) * r);
                float face = (float)rnd.NextDouble() * Mathf.PI;
                Vector3 side = new Vector3(Mathf.Cos(face), 0f, Mathf.Sin(face));
                Vector3 lean = new Vector3(Mathf.Cos(ang), 0f, Mathf.Sin(ang)) * (0.15f + (float)rnd.NextDouble() * 0.2f);
                float tall = 0.75f + (float)rnd.NextDouble() * 0.25f;
                int start = v.Count;
                foreach (float k in level)
                {
                    Vector3 c = basePos + lean * (k * k) + Vector3.up * (k * tall);
                    float w = width * (1f - k) * 0.5f;
                    v.Add(c - side * w); uv.Add(new Vector2(0f, k));
                    v.Add(c + side * w); uv.Add(new Vector2(1f, k));
                }
                v.Add(basePos + lean + Vector3.up * tall);
                uv.Add(new Vector2(0.5f, 1f));
                for (int s = 0; s < 2; s++)
                {
                    int a = start + s * 2;
                    t.Add(a); t.Add(a + 2); t.Add(a + 1);
                    t.Add(a + 1); t.Add(a + 2); t.Add(a + 3);
                }
                t.Add(start + 4); t.Add(start + 6); t.Add(start + 5);
            }
            Mesh mesh = new Mesh();
            mesh.SetVertices(v);
            mesh.SetUVs(0, uv);
            mesh.SetTriangles(t, 0);
            mesh.RecalculateNormals();
            mesh.bounds = new Bounds(Vector3.up * 0.5f, new Vector3(2f, 2f, 2f)); // с запасом на ветер
            return mesh;
        }

        // ---------- Дальние горы ----------

        /// <summary>
        /// Кольцо гор вокруг квадрата карты: у края — та же высота, что у края земли (там уже горы
        /// border из area.json), дальше растёт до пиков. Чуть заходит под землю — чтобы не было щели.
        /// </summary>
        static void BuildMountains(ValleyFiles f, LookFile look, GameObject root)
        {
            MountainsMeta mt = look.mountains;
            float half = f.terrain.size / 2f;
            float extent = half + mt.width;
            int n = Mathf.CeilToInt(extent * 2f / mt.cell);
            float step = extent * 2f / n;
            int stride = n + 1;
            Vector3[] verts = new Vector3[stride * stride];
            bool[] outside = new bool[stride * stride];
            for (int iz = 0; iz <= n; iz++)
            {
                for (int ix = 0; ix <= n; ix++)
                {
                    float x = -extent + ix * step;
                    float z = -extent + iz * step;
                    float dx = Mathf.Max(Mathf.Abs(x) - half, 0f);
                    float dz = Mathf.Max(Mathf.Abs(z) - half, 0f);
                    float d = Mathf.Sqrt(dx * dx + dz * dz);
                    float edge = GroundHeight(f, Mathf.Clamp(x, -half, half), Mathf.Clamp(z, -half, half));
                    float y;
                    if (d <= 0f)
                    {
                        y = edge - 3f; // внутри карты — под землёй, закрывает щель у края
                    }
                    else
                    {
                        float ridge = Ridged(x / mt.peak, z / mt.peak, mt.seed);
                        float peaks = Mathf.Lerp(mt.height[0], mt.height[1], ridge);
                        y = edge + Mathf.SmoothStep(0f, 1f, d / mt.rise) * peaks;
                    }
                    verts[ix + iz * stride] = new Vector3(x, y, z);
                    outside[ix + iz * stride] = Mathf.Abs(x) > half - step || Mathf.Abs(z) > half - step;
                }
            }
            List<int> tris = new List<int>();
            for (int iz = 0; iz < n; iz++)
            {
                for (int ix = 0; ix < n; ix++)
                {
                    int a = ix + iz * stride;
                    int b = a + 1;
                    int c = a + stride;
                    int d = c + 1;
                    if (!(outside[a] || outside[b] || outside[c] || outside[d])) continue; // дыра под картой
                    tris.Add(a); tris.Add(c); tris.Add(b);
                    tris.Add(b); tris.Add(c); tris.Add(d);
                }
            }
            Mesh mesh = new Mesh();
            mesh.indexFormat = IndexFormat.UInt32;
            mesh.vertices = verts;
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            mesh = GeneratedAssets.Save(mesh, "Meshes", "Mountains");

            Material mat = new Material(Shader.Find(MountainsShader));
            SurfaceToneMeta forest = null;
            foreach (SurfaceToneMeta t in look.ground.surfaces) if (t.id == "forest") forest = t;
            if (forest != null)
            {
                mat.SetColor("_Green", ValleyFiles.ParseColor(forest.light));
                mat.SetColor("_GreenDark", ValleyFiles.ParseColor(forest.second));
            }
            mat.SetColor("_RockLight", ValleyFiles.ParseColor(look.rock.light));
            mat.SetColor("_RockDark", ValleyFiles.ParseColor(look.rock.dark));
            mat.SetColor("_Moss", ValleyFiles.ParseColor(look.rock.moss));
            mat.SetColor("_Snow", ValleyFiles.ParseColor(look.rock.snow.color));
            mat.SetVector("_Params", new Vector4(Mathf.Cos(look.rock.slope[0] * Mathf.Deg2Rad), Mathf.Cos(look.rock.slope[1] * Mathf.Deg2Rad), look.rock.strata * 3f, look.rock.snow.height));

            GameObject go = new GameObject("Mountains");
            go.transform.SetParent(root.transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            MeshRenderer r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = GeneratedAssets.Save(mat, "Materials", "Mountains");
            r.shadowCastingMode = ShadowCastingMode.Off;
            GameObjectUtility.SetStaticEditorFlags(go, StaticEditorFlags.BatchingStatic);
        }

        /// <summary>Хребты: 1 − |шум| в нескольких октавах, 0..1. Острые гребни, а не круглые холмы.</summary>
        static float Ridged(float x, float z, int seed)
        {
            float sum = 0f;
            float amp = 0.5f;
            float norm = 0f;
            float ox = seed * 17.31f;
            float oz = seed * 9.73f;
            for (int i = 0; i < 4; i++)
            {
                float v = 1f - Mathf.Abs(Mathf.PerlinNoise(x + ox, z + oz) * 2f - 1f);
                sum += v * v * amp;
                norm += amp;
                x *= 2.1f;
                z *= 2.1f;
                amp *= 0.5f;
            }
            return Mathf.Clamp01(sum / norm);
        }

        // ---------- Небо, солнце, дымка ----------

        /// <summary>
        /// Леса до дымки (look.json → trees.far), а не до дальности песочницы (render.json → props.far): иначе вдали
        /// тёмные пятна без деревьев. Вызывать после расстановки объектов — она ставит дальность из props.draw.
        /// </summary>
        public static void ApplyTreeDistance(LookFile look, Terrain terrain)
        {
            if (look == null || look.trees == null || look.trees.far <= 0f || terrain == null) return;
            terrain.treeDistance = look.trees.far;
            terrain.treeBillboardDistance = look.trees.far;
        }

        static void BuildSky(LookFile look)
        {
            SkyMeta s = look.sky;
            Material sky = new Material(Shader.Find(SkyShader));
            sky.SetColor("_Zenith", ValleyFiles.ParseColor(s.zenith));
            sky.SetColor("_Horizon", ValleyFiles.ParseColor(s.horizon));
            sky.SetFloat("_Sharpness", s.sharpness);
            sky.SetColor("_SunColor", ValleyFiles.ParseColor(look.sun.color));
            CloudsMeta cl = look.clouds;
            if (cl != null && !string.IsNullOrEmpty(cl.color))
            {
                sky.SetColor("_CloudColor", ValleyFiles.ParseColor(cl.color));
                sky.SetColor("_CloudShade", ValleyFiles.ParseColor(cl.shade));
                sky.SetVector("_Clouds", new Vector4(cl.cover, cl.softness, cl.scale, cl.speed));
                sky.SetFloat("_CloudOpacity", cl.opacity);
            }
            RenderSettings.skybox = GeneratedAssets.Save(sky, "Materials", "Sky");

            // Свет неба — тремя цветами: сверху голубой, у горизонта светлый, снизу — от травы.
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = ValleyFiles.ParseColor(s.zenith);
            RenderSettings.ambientEquatorColor = ValleyFiles.ParseColor(s.horizon);
            RenderSettings.ambientGroundColor = new Color(0.35f, 0.45f, 0.3f);

            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = ValleyFiles.ParseColor(s.fog.color);
            RenderSettings.fogStartDistance = s.fog.near;
            RenderSettings.fogEndDistance = s.fog.far;

            Light sun = Sun();
            sun.transform.rotation = Quaternion.Euler(look.sun.elevation, look.sun.azimuth + 180f, 0f);
            sun.color = ValleyFiles.ParseColor(look.sun.color);
            sun.intensity = look.sun.intensity;
            sun.shadows = LightShadows.Soft;
            RenderSettings.sun = sun;

            Camera cam = Camera.main;
            if (cam != null && cam.farClipPlane < s.fog.far + 200f) cam.farClipPlane = s.fog.far + 200f;
            DynamicGI.UpdateEnvironment();
        }

        /// <summary>Солнце сцены: заданное в Lighting, первый направленный свет или новый.</summary>
        static Light Sun()
        {
            if (RenderSettings.sun != null) return RenderSettings.sun;
#if UNITY_6000_7_OR_NEWER
            Light[] lights = Object.FindObjectsByType<Light>();
#else
            Light[] lights = Object.FindObjectsByType<Light>(FindObjectsSortMode.None);
#endif
            foreach (Light l in lights)
                if (l.type == LightType.Directional) return l;
            GameObject go = new GameObject("Sun");
            Light sun = go.AddComponent<Light>();
            sun.type = LightType.Directional;
            Undo.RegisterCreatedObjectUndo(go, "OpenFW: солнце");
            return sun;
        }
    }
}
