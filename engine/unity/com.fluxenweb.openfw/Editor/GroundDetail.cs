// Рисунок земли вблизи (data/ground.json → npm run terrain → ground.json и ground_*.rgba): текстуры луга, утоптанной
// земли и шума, числа рельефа и дороги — в материалы земли (OpenFW/ToonTerrain) и троп (OpenFW/ToonPath).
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
        public GroundTonesMeta tones;
        public GroundReliefMeta relief;
        public GroundRoadMeta road;
        public GroundUnderMeta under;
        /// <summary>Цвета и ширина колеи дороги — из data/paths.json.</summary>
        public RoadColorsMeta colors;
        public float rutWidth;
    }
    [Serializable] public class GroundTexturesMeta { public int size; public int noiseSize; public GroundLayersMeta layers; }
    [Serializable] public class GroundLayersMeta { public GroundLayerMeta meadow; public GroundLayerMeta earth; }
    [Serializable] public class GroundLayerMeta { public float tile; }
    [Serializable] public class GroundTonesMeta { public GroundToneMeta meadow; public GroundToneMeta earth; }
    [Serializable] public class GroundToneMeta { public string @base; public string dark; public string light; public float contrast; public float macro; }
    [Serializable] public class GroundReliefMeta { public float strength; public float lit; public float shade; public string shadow; }
    [Serializable] public class GroundRoadMeta { public RoadGrassMeta grass; public RoadMiddleMeta middle; public RoadBandMeta edgeShade; public RoadBandMeta dry; public RoadRutMeta rut; public RoadBankMeta bank; public string stone; }
    [Serializable] public class GroundUnderMeta { public float strength; public float far; }
    [Serializable] public class RoadBankMeta { public float depth; public float width; public float turf; public float far; }
    [Serializable] public class RoadGrassMeta { public float shift; public float clump; public float fray; public float blades; public float soft; }
    [Serializable] public class RoadMiddleMeta { public float from; public float amount; }
    [Serializable] public class RoadBandMeta { public float width; public float strength; }
    [Serializable] public class RoadRutMeta { public float depth; public float dark; }
    [Serializable] public class RoadColorsMeta { public string center; public string worn; public string rut; public string edge; }

    public class GroundDetail
    {
        GroundFile file;
        Texture2D meadow;
        Texture2D earth;
        Texture2D noise;
        // Докуда растёт живая трава (look.json → grass.radius): до этого расстояния земля под ней темнее.
        float grassRadius;

        /// <summary>Рисунок из папки выгрузки или null. Звать после GeneratedAssets.Prepare: текстуры сохраняются ассетами.</summary>
        public static GroundDetail Load(string dir, float grassRadius)
        {
            string path = Path.Combine(dir, "ground.json");
            if (!File.Exists(path)) return null;
            GroundFile f = JsonUtility.FromJson<GroundFile>(File.ReadAllText(path));
            if (f == null || f.textures == null || f.textures.layers == null || f.colors == null) return null;
            GroundDetail d = new GroundDetail();
            d.file = f;
            d.grassRadius = grassRadius;
            d.meadow = Read(dir, "ground_meadow", f.textures.size);
            d.earth = Read(dir, "ground_earth", f.textures.size);
            d.noise = Read(dir, "ground_noise", f.textures.noiseSize);
            return d.meadow == null || d.earth == null || d.noise == null ? null : d;
        }

        /// <summary>
        /// Сырые RGBA: первая строка файла — v = 0, как и у текстур Unity, переворачивать не надо. Линейная (в каналах
        /// наклон и высота, а не цвет), с mip-уровнями и анизотропией: земля почти всегда видна под острым углом.
        /// </summary>
        static Texture2D Read(string dir, string name, int size)
        {
            string path = Path.Combine(dir, name + ".rgba");
            if (!File.Exists(path)) return null;
            byte[] bytes = File.ReadAllBytes(path);
            if (bytes.Length != size * size * 4)
            {
                Debug.LogWarning("OpenFW: " + name + ".rgba не того размера — рисунка земли не будет. Запустите npm run terrain.");
                return null;
            }
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, true, true);
            tex.wrapMode = TextureWrapMode.Repeat;
            tex.filterMode = FilterMode.Trilinear;
            tex.anisoLevel = 8;
            tex.SetPixelData(bytes, 0);
            tex.Apply(true);
            return GeneratedAssets.Save(tex, "Layers", name);
        }

        /// <summary>Поля OPENFW_GROUND_FIELDS — общие у земли и троп.</summary>
        public void ApplyShared(Material mat)
        {
            GroundToneMeta m = file.tones.meadow;
            GroundToneMeta e = file.tones.earth;
            mat.SetTexture("_MeadowDetail", meadow);
            mat.SetTexture("_EarthDetail", earth);
            mat.SetTexture("_GroundNoise", noise);
            mat.SetVector("_DetailTile", new Vector4(file.textures.layers.meadow.tile, file.textures.layers.earth.tile, m.contrast, e.contrast));
            mat.SetVector("_DetailMacro", new Vector4(m.macro, e.macro, 1f, 0f));
            mat.SetVector("_DetailRelief", new Vector4(file.relief.strength, file.relief.lit, file.relief.shade, 0f));
            mat.SetVector("_MeadowDark", Ratio(m.dark, m.@base));
            mat.SetVector("_MeadowLight", Ratio(m.light, m.@base));
            mat.SetVector("_EarthDark", Ratio(e.dark, e.@base));
            mat.SetVector("_EarthLight", Ratio(e.light, e.@base));
            mat.SetVector("_DetailUnder", new Vector4(file.under.strength, grassRadius, 0f, 0f));
            mat.SetColor("_ReliefShadow", ValleyFiles.ParseColor(file.relief.shadow));
            mat.SetColor("_Stone", ValleyFiles.ParseColor(file.road.stone));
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

        /// <summary>
        /// Поверхность → вес слоя в альфе карты тонов: 1 — луг, 0 — утоптанная земля, 0,5 — рисунка нет
        /// (layerCode в src/world/ground-shade.ts).
        /// </summary>
        public static float LayerCode(string surfaceId)
        {
            if (surfaceId == "meadow") return 1f;
            return surfaceId == "earth" ? 0f : 0.5f;
        }

        /// <summary>
        /// Во сколько раз оттенок темнее или светлее основного. Вектор Unity сам не переводит в линейное пространство
        /// (в отличие от SetColor), поэтому переводим здесь, если проект линейный.
        /// </summary>
        static Vector4 Ratio(string tone, string basis)
        {
            Color t = ValleyFiles.ParseColor(tone);
            Color b = ValleyFiles.ParseColor(basis);
            if (QualitySettings.activeColorSpace == ColorSpace.Linear)
            {
                t = t.linear;
                b = b.linear;
            }
            return new Vector4(t.r / Mathf.Max(b.r, 0.001f), t.g / Mathf.Max(b.g, 0.001f), t.b / Mathf.Max(b.b, 0.001f), 1f);
        }
    }
}
