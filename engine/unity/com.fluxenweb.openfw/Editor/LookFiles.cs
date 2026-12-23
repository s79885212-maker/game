// Чтение build/terrain/look.json — вида мира из data/look.json (npm run terrain его проверяет).
// Классы повторяют поля JSON. Словари «id → значение» выгрузка превращает в списки — JsonUtility
// словарей не понимает. Цвета — строки #rrggbb (ValleyFiles.ParseColor).
using System;
using System.IO;
using UnityEngine;

namespace OpenFW.Import
{
    [Serializable] public class LookFile
    {
        public ToonMeta toon;
        public SunMeta sun;
        public GroundMeta ground;
        public RockMeta rock;
        public GrassMeta grass;
        public WaterMeta water;
        public MountainsMeta mountains;
        public SkyMeta sky;
        public TreesMeta trees;
        // Разделы графики; в старой выгрузке их нет — тогда поля null и ничего не меняется.
        public CloudsMeta clouds;
        public ShadowsMeta shadows;
        public SsaoMeta ssao;
        public PostMeta post;
        public LightsMeta lights;

        /// <summary>look.json из папки выгрузки или null, если файла нет (старая выгрузка).</summary>
        public static LookFile Load(string dir)
        {
            string path = Path.Combine(dir, "look.json");
            if (!File.Exists(path)) return null;
            return JsonUtility.FromJson<LookFile>(File.ReadAllText(path));
        }
    }

    [Serializable] public class ToonMeta { public string lightColor; public string shadowColor; public float threshold; public float softness; public float ambient; public RimMeta rim; }
    [Serializable] public class RimMeta { public string color; public float strength; public float power; }
    [Serializable] public class SunMeta { public float elevation; public float azimuth; public string color; public float intensity; }

    [Serializable] public class GroundMeta
    {
        public BlotchMeta blotch;
        public FineMeta fine;
        public float edgeNoise;
        public SurfaceToneMeta[] surfaces;
    }
    [Serializable] public class BlotchMeta { public float size; public float strength; public float dark; public float hue; }
    [Serializable] public class FineMeta { public float size; public float strength; }
    [Serializable] public class SurfaceToneMeta { public string id; public string @base; public string second; public string light; }

    [Serializable] public class RockMeta { public float[] slope; public string light; public string dark; public string moss; public float strata; public SnowMeta snow; }
    [Serializable] public class SnowMeta { public float height; public string color; }

    [Serializable] public class GrassMeta
    {
        public float radius;
        public float fadeFrom;
        public float chunk;
        public int bladesPerClump;
        public float[] height;
        public float width;
        public DensityMeta[] density;
        public string tip;
        public float tipMix;
        public WindMeta wind;
    }
    [Serializable] public class DensityMeta { public string id; public float value; }
    [Serializable] public class WindMeta { public float strength; public float speed; public float gust; }

    [Serializable] public class WaterMeta
    {
        public string shallow;
        public string deep;
        /// <summary>До этой глубины (м) вода прозрачна, с deepAt дна не видно.</summary>
        public float clear;
        public float deepAt;
        public float[] opacity;
        public FoamMeta foam;
        public float sparkle;
        public RippleMeta ripple;
        public float edge;
        public ReflectMeta reflect;
        public float refract;
        public float caustics;
        public BottomMeta bottom;
        public MurkMeta murk;
    }
    [Serializable] public class ReflectMeta { public float strength; public float @base; public float power; public float distort; public int steps; public float reach; }
    [Serializable] public class BottomMeta { public string[] sand; public string[] stone; public string[] weed; }
    [Serializable] public class MurkMeta { public string shallow; public string deep; }
    [Serializable] public class FoamMeta { public float width; public string color; public float strength; }
    [Serializable] public class RippleMeta { public float size; public float speed; public float strength; }

    [Serializable] public class CloudsMeta { public string color; public string shade; public float cover; public float softness; public float scale; public float speed; public float opacity; }
    [Serializable] public class ShadowsMeta { public bool enabled; public float distance; public int cascades; public int resolution; public bool soft; }
    [Serializable] public class SsaoMeta { public bool enabled; public float intensity; public float radius; }
    [Serializable] public class PostMeta { public bool enabled; public string tonemapping; public float vignette; public BloomMeta bloom; public float exposure; public float contrast; public float saturation; public bool antialiasing; }
    [Serializable] public class BloomMeta { public float intensity; public float threshold; public float scatter; }
    [Serializable] public class LightsMeta { public bool perPixel; public int max; public bool sceneCopy; }
    [Serializable] public class MountainsMeta { public float width; public float cell; public float rise; public float[] height; public float peak; public int seed; }
    [Serializable] public class TreesMeta { public float far; }
    [Serializable] public class SkyMeta { public string zenith; public string horizon; public float sharpness; public FogMeta fog; }
    [Serializable] public class FogMeta { public string color; public float near; public float far; }
}
