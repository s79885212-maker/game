// Рисунок земли вблизи (data/ground.json → npm run terrain → ground.json и ground_*.rgba): рисунки всех слоёв, шум,
// числа слоёв, рельефа и дороги — в материалы земли (OpenFW/ToonTerrain) и троп (OpenFW/ToonPath).
// Нет файлов (старая выгрузка) — Load вернёт null, земля и тропы остаются гладкими, как раньше.
//
// Не проверено в Unity на момент написания.
using System;
using System.IO;
using UnityEngine;

namespace OpenFW.Import
{
    // Классы повторяют поля JSON (JsonUtility).
    [Serializable] public class GroundFile
    {
        public GroundTexturesMeta textures;
        /// <summary>Слои по порядку номеров — тому же, что в стопке рисунков и в карте земли.</summary>
        public GroundLayerMeta[] layerList;
        /// <summary>Номера слоёв поверхностей; поверхности без рисунка здесь нет.</summary>
        public SurfaceLayerMeta[] surfaceLayers;
        public GroundBlendMeta blend;
        public GroundReliefMeta relief;
        public string sky;
        public GroundRoadMeta road;
        /// <summary>Цвета и ширина колеи дороги — из data/paths.json.</summary>
        public RoadColorsMeta colors;
        public float rutWidth;
    }
    [Serializable] public class GroundTexturesMeta { public int size; public int noiseSize; }
    [Serializable] public class GroundLayerMeta
    {
        public string id;
        public float tile; public float depth; public bool turn; public float under; public float contrast; public float macro;
        public string @base; public string dark; public string light;
        /// <summary>Второй цвет (камешек, лист, мох) и третий (лужа, шов); пусто — нет.</summary>
        public string accent;
        public GroundLowMeta low;
    }
    [Serializable] public class GroundLowMeta { public string color; public float to; public float shine; }
    [Serializable] public class SurfaceLayerMeta { public string surface; public int layer; }
    [Serializable] public class GroundBlendMeta { public float warp; public float mix; public float far; }
    [Serializable] public class GroundReliefMeta { public float strength; public float lit; public float shade; public string shadow; }
    [Serializable] public class GroundRoadMeta { public RoadGrassMeta grass; public RoadMiddleMeta middle; public RoadBandMeta edgeShade; public RoadBandMeta dry; public RoadRutMeta rut; public RoadBankMeta bank; }
    [Serializable] public class RoadBankMeta { public float depth; public float width; public float turf; public float far; }
    [Serializable] public class RoadGrassMeta { public float shift; public float clump; public float fray; public float blades; public float soft; }
    [Serializable] public class RoadMiddleMeta { public float from; public float amount; }
    [Serializable] public class RoadBandMeta { public float width; public float strength; }
    [Serializable] public class RoadRutMeta { public float depth; public float dark; }
    [Serializable] public class RoadColorsMeta { public string center; public string worn; public string rut; public string edge; }

    public class GroundDetail
    {
        /// <summary>Номер «рисунка нет» в альфе карты тонов (NO_LAYER в src/world/ground-shade.ts).</summary>
        const int NoLayer = 255;
        /// <summary>Точек по четыре числа в строке таблицы слоёв (OpenFWGroundRow в шейдере).</summary>
        const int TableWidth = 6;

        GroundFile file;
        Texture2DArray layers;
        Texture2D table;
        Texture2D noise;
        // Докуда растёт живая трава (look.json → grass.radius): до этого расстояния земля под ней темнее.
        float grassRadius;

        /// <summary>Рисунок из папки выгрузки или null. Звать после GeneratedAssets.Prepare: текстуры сохраняются ассетами.</summary>
        public static GroundDetail Load(string dir, float grassRadius)
        {
            string path = Path.Combine(dir, "ground.json");
            if (!File.Exists(path)) return null;
            GroundFile f = JsonUtility.FromJson<GroundFile>(File.ReadAllText(path));
            if (f == null || f.textures == null || f.layerList == null || f.layerList.Length == 0 || f.colors == null) return null;
            GroundDetail d = new GroundDetail();
            d.file = f;
            d.grassRadius = grassRadius;
            d.layers = ReadLayers(dir, f);
            byte[] bytes = ReadBytes(dir, "ground_noise", f.textures.noiseSize);
            if (d.layers == null || bytes == null) return null;
            Texture2D n = new Texture2D(f.textures.noiseSize, f.textures.noiseSize, TextureFormat.RGBA32, true, true);
            Setup(n);
            n.SetPixelData(bytes, 0);
            n.Apply(true);
            d.noise = GeneratedAssets.Save(n, "Layers", "ground_noise");
            d.table = GeneratedAssets.Save(Table(f.layerList), "Layers", "ground_table");
            return d;
        }

        /// <summary>Рисунки слоёв стопкой, с mip-уровнями. 10 слоёв по 1024 — около 56 МБ памяти видеокарты.</summary>
        static Texture2DArray ReadLayers(string dir, GroundFile f)
        {
            int size = f.textures.size;
            Texture2DArray tex = new Texture2DArray(size, size, f.layerList.Length, TextureFormat.RGBA32, true, true);
            Setup(tex);
            for (int k = 0; k < f.layerList.Length; k++)
            {
                byte[] bytes = ReadBytes(dir, "ground_" + f.layerList[k].id, size);
                if (bytes == null) return null;
                tex.SetPixelData(bytes, 0, k);
            }
            tex.Apply(true);
            return GeneratedAssets.Save(tex, "Layers", "ground_layers");
        }

        /// <summary>Сырые RGBA: первая строка файла — v = 0, как и у текстур Unity, переворачивать не надо.</summary>
        static byte[] ReadBytes(string dir, string name, int size)
        {
            string path = Path.Combine(dir, name + ".rgba");
            byte[] bytes = File.Exists(path) ? File.ReadAllBytes(path) : null;
            if (bytes != null && bytes.Length == size * size * 4) return bytes;
            Debug.LogWarning("OpenFW: " + name + ".rgba нет или он не того размера — рисунка земли не будет. Запустите npm run terrain.");
            return null;
        }

        /// <summary>Повтор и анизотропия: земля почти всегда видна под острым углом.</summary>
        static void Setup(Texture tex)
        {
            tex.wrapMode = TextureWrapMode.Repeat;
            tex.filterMode = FilterMode.Trilinear;
            tex.anisoLevel = 8;
        }

        /// <summary>
        /// Числа слоёв текстурой: строка — слой. Массив векторов материал не сохраняет в ассет, а текстуру — сохраняет.
        /// Порядок чисел — как в OpenFWGroundRow (OpenFWGround.hlsl).
        /// </summary>
        static Texture2D Table(GroundLayerMeta[] list)
        {
            Texture2D tex = new Texture2D(TableWidth, list.Length, TextureFormat.RGBAFloat, false, true);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Point;
            Color[] px = new Color[TableWidth * list.Length];
            for (int k = 0; k < list.Length; k++)
            {
                GroundLayerMeta l = list[k];
                bool hasAccent = !string.IsNullOrEmpty(l.accent);
                bool hasLow = l.low != null && !string.IsNullOrEmpty(l.low.color);
                int at = k * TableWidth;
                px[at] = new Color(l.tile, l.contrast, l.macro, l.depth);
                px[at + 1] = new Color(l.under, hasLow ? l.low.shine : 0f, hasLow ? l.low.to : 0f, l.turn ? 1f : 0f);
                px[at + 2] = Ratio(l.dark, l.@base, hasAccent);
                px[at + 3] = Ratio(l.light, l.@base, hasLow);
                px[at + 4] = hasAccent ? Shade(l.accent) : Color.black;
                px[at + 5] = hasLow ? Shade(l.low.color) : Color.black;
            }
            tex.SetPixels(px);
            tex.Apply(false);
            return tex;
        }

        /// <summary>Поля OPENFW_GROUND_FIELDS — общие у земли и троп.</summary>
        public void ApplyShared(Material mat)
        {
            mat.SetTexture("_GroundLayers", layers);
            mat.SetTexture("_GroundTable", table);
            mat.SetTexture("_GroundNoise", noise);
            mat.SetVector("_DetailRelief", new Vector4(file.relief.strength, file.relief.lit, file.relief.shade, 1f));
            mat.SetVector("_GroundBlend", new Vector4(file.blend.warp, file.blend.mix, file.blend.far, grassRadius));
            mat.SetColor("_ReliefShadow", ValleyFiles.ParseColor(file.relief.shadow));
            mat.SetColor("_GroundSky", ValleyFiles.ParseColor(file.sky));
        }

        /// <summary>Поля дороги — только у троп.</summary>
        public void ApplyRoad(Material mat, Vector4 groundRect)
        {
            ApplyShared(mat);
            GroundRoadMeta r = file.road;
            mat.SetVector("_GroundRect", groundRect);
            mat.SetVector("_RoadGrass", new Vector4(r.grass.shift, r.grass.clump, r.grass.fray, r.grass.blades));
            mat.SetVector("_RoadShape", new Vector4(r.grass.soft, file.rutWidth / 2f, r.rut.depth, r.rut.dark));
            mat.SetVector("_RoadBorder", new Vector4(r.edgeShade.width, r.edgeShade.strength, r.dry.width, r.dry.strength));
            mat.SetVector("_RoadBank", new Vector4(r.bank.depth, r.bank.width, r.bank.turf, r.bank.far));
            mat.SetVector("_RoadMiddle", new Vector4(r.middle.from, r.middle.amount, 0f, 0f));
            mat.SetColor("_RoadCenter", ValleyFiles.ParseColor(file.colors.center));
            mat.SetColor("_RoadWorn", ValleyFiles.ParseColor(file.colors.worn));
            mat.SetColor("_RoadRut", ValleyFiles.ParseColor(file.colors.rut));
            mat.SetColor("_RoadEdge", ValleyFiles.ParseColor(file.colors.edge));
        }

        /// <summary>Поверхность → номер её слоя / 255 в альфе карты тонов; рисунка нет — 1.</summary>
        public float LayerNumber(string surfaceId)
        {
            foreach (SurfaceLayerMeta s in file.surfaceLayers)
                if (s.surface == surfaceId) return s.layer / (float)NoLayer;
            return 1f;
        }

        /// <summary>Цвет для таблицы: текстура чисел сама не переводит в линейное пространство (в отличие от SetColor).</summary>
        static Color Shade(string hex)
        {
            Color c = ValleyFiles.ParseColor(hex);
            return QualitySettings.activeColorSpace == ColorSpace.Linear ? c.linear : c;
        }

        /// <summary>Во сколько раз оттенок темнее или светлее основного; flag — четвёртым числом.</summary>
        static Color Ratio(string tone, string basis, bool flag)
        {
            Color t = Shade(tone);
            Color b = Shade(basis);
            return new Color(t.r / Mathf.Max(b.r, 0.001f), t.g / Mathf.Max(b.g, 0.001f), t.b / Mathf.Max(b.b, 0.001f), flag ? 1f : 0f);
        }
    }
}
