// Вид призванных существ без движка: чтение data/summons.json (проверка файла — src/world/summon-look.ts) и мерцание света.
// Что куда идёт: поверхности — в материалы (Editor/SummonBuilder.cs), модель, свет и частицы — в Runtime/Game/AllyViews.cs.
// Проверка — SummonLookTests.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Когда играют частицы: всё время, на шаге, при ударе, при появлении и исчезании.</summary>
    public enum FxMoment { Always, Step, Strike, Spawn, Vanish }

    /// <summary>Частицы на кости: at — метры в осях существа (x — вправо, y — вверх, z — вперёд).</summary>
    public sealed class SummonFxSpot
    {
        public string Effect, Bone;
        public double[] At;
        public FxMoment On;
    }

    public sealed class SummonLightLook
    {
        public string Bone, Color;
        public double[] At;
        public double Intensity, Range;
        /// <summary>Скорость, глубина 0..1, сдвиг места в метрах.</summary>
        public double[] Flicker;
        /// <summary>Волна рун поверхности, в такт которой светит огонёк (surfaces.runes), или null.</summary>
        public double[] Runes;
        /// <summary>Во сколько раз ярче на замахе и ударе (surfaces.rage).</summary>
        public double Rage = 1;

        /// <summary>В такт рунам: та же волна, что в Shaders/SummonMath.hlsl → SmRunes. y — высота в мире, м; fury — 0..1.</summary>
        public double Beat(double y, double t, double fury)
        {
            double wave = Runes == null ? 1 : Runes[0] + Runes[1] * Math.Sin(y * Runes[2] - t * Runes[3]);
            return wave * (1 + (Rage - 1) * fury);
        }

        /// <summary>Сила света сейчас, 1 − глубина … 1; seed — чтобы соседи не мигали в такт.</summary>
        public double Power(double t, double seed)
        {
            double q = t * Flicker[0] + seed * 17;
            double n = 0.5 + 0.28 * Math.Sin(q) + 0.15 * Math.Sin(q * 2.3 + 1.7) + 0.07 * Math.Sin(q * 5.1 + 0.4);
            return 1 - Flicker[1] * (1 - n);
        }

        /// <summary>Сдвиг огонька по оси axis (0..2), м.</summary>
        public double Sway(double t, double seed, int axis) => Flicker[2] * Math.Sin(t * Flicker[0] * (1 + axis * 0.37) + seed * 11 + axis * 2.1);
    }

    public sealed class SummonModelLook
    {
        public string Id, File, Edge;
        public double Scale = 1, Stride, MaxWalk = 1, HitAt;
        public double[] Steps;
        /// <summary>Материал модели → поверхность (Surfaces).</summary>
        public Dictionary<string, string> Materials = new Dictionary<string, string>();
        public readonly List<SummonLightLook> Lights = new List<SummonLightLook>();
        public List<SummonFxSpot> Fx = new List<SummonFxSpot>();
    }

    /// <summary>Набор частиц (summons.json → effects).</summary>
    public sealed class SummonEffect
    {
        public string Id, Look, Shape, ColorFrom, ColorTo;
        public double OpacityFrom, OpacityTo, Cover, Lit, Glow, Soft, Haze, Rate, Grow, Gravity, Radius, Pull, Turbulence, Stretch;
        public int Burst, Max;
        public double[] Life, Speed, Size;
        public bool Flat;
        /// <summary>Объёмные осколки (stone, ice) — сетка, а не картинка.</summary>
        public bool Solid => Look == "stone" || Look == "ice";
    }

    public sealed class SummonLook
    {
        /// <summary>Клипы моделей; порядок — как в SummonPose.</summary>
        public static readonly string[] Clips = { "idle", "walk", "windup", "strike", "vanish", "spawn" };

        public readonly Dictionary<string, string> ByMaterial = new Dictionary<string, string>();
        public readonly Dictionary<string, SummonModelLook> Models = new Dictionary<string, SummonModelLook>();
        public readonly Dictionary<string, SummonEffect> Effects = new Dictionary<string, SummonEffect>();
        /// <summary>Поверхности — как в файле: их поля раскладывает по материалам импорт.</summary>
        public Json Surfaces;
        public double LodMid, LodFar, LodCull, FxDistance, ReflectEvery;
        public int ReflectSize;
        public double Blend, Turn, Flash, Appear, Vanish;
        public string GhostEnemy, GhostAlly, GhostIllusion;
        public List<string> HeavyTags;
        public double FallbackGlow;
        /// <summary>Длины «клипов» простой фигуры, в порядке Clips.</summary>
        public readonly double[] FallbackLengths = new double[Clips.Length];
        public readonly List<PropPart> Heavy = new List<PropPart>(), Light = new List<PropPart>(), Human = new List<PropPart>();

        /// <summary>Модель существа или null — тогда простая фигура (Parts). Двойник мага — всегда фигура человека.</summary>
        public SummonModelLook ModelOf(Summon s)
        {
            if (s.Illusion || s.Material == null || !ByMaterial.TryGetValue(s.Material, out var id)) return null;
            return Models.TryGetValue(id, out var m) ? m : null;
        }

        /// <summary>Простая фигура: двойник — человек, тяжёлое — глыба, остальное — парящий дух.</summary>
        public List<PropPart> Parts(Summon s)
        {
            if (s.Illusion) return Human;
            foreach (var t in s.Tags) if (HeavyTags.Contains(t)) return Heavy;
            return Light;
        }

        public static SummonLook Create(Json j)
        {
            var l = new SummonLook { Surfaces = j["surfaces"] };
            foreach (var kv in Data(j["byMaterial"])) l.ByMaterial[kv.Key] = kv.Value.AsString;
            foreach (var kv in Data(j["models"])) l.Models[kv.Key] = Model(kv.Key, kv.Value, l.Surfaces);
            foreach (var kv in Data(j["effects"])) l.Effects[kv.Key] = Effect(kv.Key, kv.Value);
            var lod = j["lod"];
            l.LodMid = lod["mid"].AsNumber;
            l.LodFar = lod["far"].AsNumber;
            l.LodCull = lod["cull"].AsNumber;
            l.FxDistance = lod["fxDistance"].AsNumber;
            l.ReflectSize = (int)lod["reflect"]["size"].AsNumber;
            l.ReflectEvery = lod["reflect"]["every"].AsNumber;
            var m = j["motion"];
            l.Blend = m["blend"].AsNumber;
            l.Turn = m["turn"].AsNumber;
            l.Flash = m["flash"].AsNumber;
            l.Appear = m["appear"].AsNumber;
            l.Vanish = m["vanish"].AsNumber;
            var g = j["ghost"];
            l.GhostEnemy = g["enemy"].AsString;
            l.GhostAlly = g["ally"].AsString;
            l.GhostIllusion = g["illusion"].AsString;
            var f = j["fallback"];
            l.HeavyTags = JsonGet.Strings(f["heavyTags"]);
            l.FallbackGlow = f["glow"].AsNumber;
            for (int i = 0; i < Clips.Length; i++) l.FallbackLengths[i] = f["clips"][Clips[i]].AsNumber;
            foreach (var p in f["heavy"].Items) l.Heavy.Add(PropPart.FromJson(p));
            foreach (var p in f["light"].Items) l.Light.Add(PropPart.FromJson(p));
            foreach (var p in f["human"].Items) l.Human.Add(PropPart.FromJson(p));
            return l;
        }

        /// <summary>Записи раздела без пояснений «_…».</summary>
        private static IEnumerable<KeyValuePair<string, Json>> Data(Json section)
        {
            foreach (var kv in section.Entries) if (!kv.Key.StartsWith("_", StringComparison.Ordinal)) yield return kv;
        }

        private static double[] Nums(Json j)
        {
            var a = new double[j.Count];
            for (int i = 0; i < a.Length; i++) a[i] = j[i].AsNumber;
            return a;
        }

        private static double Opt(Json j) => JsonGet.OptNum(j) ?? 0;

        private static SummonModelLook Model(string id, Json j, Json surfaces)
        {
            var m = new SummonModelLook
            {
                Id = id,
                File = j["file"].AsString,
                Edge = j["edge"].AsString,
                Scale = j["scale"].AsNumber,
                Stride = j["stride"].AsNumber,
                MaxWalk = j["maxWalk"].AsNumber,
                HitAt = j["hitAt"].AsNumber,
                Steps = Nums(j["steps"]),
            };
            foreach (var light in j["lights"].Items)
            {
                var one = new SummonLightLook
                {
                    Bone = light["bone"].AsString,
                    Color = light["color"].AsString,
                    At = Nums(light["at"]),
                    Intensity = light["intensity"].AsNumber,
                    Range = light["range"].AsNumber,
                    Flicker = Nums(light["flicker"]),
                };
                if (light["beat"].IsString)
                {
                    var surface = surfaces[light["beat"].AsString];
                    one.Runes = Nums(surface["runes"]);
                    one.Rage = JsonGet.OptNum(surface["rage"]) ?? 1;
                }
                m.Lights.Add(one);
            }
            foreach (var kv in Data(j["materials"])) m.Materials[kv.Key] = kv.Value.AsString;
            foreach (var f in j["fx"].Items)
            {
                m.Fx.Add(new SummonFxSpot { Effect = f["effect"].AsString, Bone = f["bone"].AsString, At = Nums(f["at"]), On = Moment(f["on"].AsString) });
            }
            return m;
        }

        private static FxMoment Moment(string s)
        {
            switch (s)
            {
                case "step": return FxMoment.Step;
                case "strike": return FxMoment.Strike;
                case "spawn": return FxMoment.Spawn;
                case "vanish": return FxMoment.Vanish;
                default: return FxMoment.Always;
            }
        }

        private static SummonEffect Effect(string id, Json j) => new SummonEffect
        {
            Id = id,
            Look = j["look"].AsString,
            Shape = j["shape"].AsString,
            ColorFrom = j["color"][0].AsString,
            ColorTo = j["color"][1].AsString,
            OpacityFrom = j["opacity"][0].AsNumber,
            OpacityTo = j["opacity"][1].AsNumber,
            Cover = j["cover"].AsNumber,
            Lit = j["lit"].AsNumber,
            Glow = j["glow"].AsNumber,
            Soft = j["soft"].AsNumber,
            Haze = Opt(j["haze"]),
            Rate = Opt(j["rate"]),
            Burst = (int)Opt(j["burst"]),
            Life = Nums(j["life"]),
            Speed = Nums(j["speed"]),
            Size = Nums(j["size"]),
            Grow = j["grow"].AsNumber,
            Gravity = j["gravity"].AsNumber,
            Radius = j["radius"].AsNumber,
            Pull = Opt(j["pull"]),
            Turbulence = Opt(j["turbulence"]),
            Stretch = Opt(j["stretch"]),
            Flat = j["flat"].AsBool,
            Max = (int)j["max"].AsNumber,
        };
    }
}
