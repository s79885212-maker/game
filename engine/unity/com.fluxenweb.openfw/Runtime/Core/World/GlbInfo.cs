// Материалы готовой модели .glb без движка: цвет, сила свечения, шероховатость и имена карт. Нужно, потому что glTFast
// не читает KHR_materials_emissive_strength — свечение обрезалось бы до 1 и не доходило до Bloom.
// Сетки, скелет и клипы берёт glTFast; здесь — только JSON-кусок файла. Проверка — SummonLookTests.

using System;
using System.Collections.Generic;
using System.Text;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class GlbMaterial
    {
        public string Name;
        /// <summary>Множитель цвета RGBA и свечение RGB × сила — линейные, как в glTF.</summary>
        public double[] Color = { 1, 1, 1, 1 };
        public double[] Glow = { 0, 0, 0 };
        public double Roughness = 1, Metallic = 1;
        public bool DoubleSided;
        /// <summary>Имена карт в textures/ (без .png) или null.</summary>
        public string BaseMap, NormalMap, RoughnessMap, GlowMap;
    }

    public static class GlbInfo
    {
        private const uint Magic = 0x46546C67, JsonChunk = 0x4E4F534A;

        public static Dictionary<string, GlbMaterial> Materials(byte[] file)
        {
            var out_ = new Dictionary<string, GlbMaterial>();
            foreach (var j in Header(file)["materials"].Items)
            {
                var pbr = j["pbrMetallicRoughness"];
                var maps = j["extras"]["maps"];
                double strength = j["extensions"]["KHR_materials_emissive_strength"]["emissiveStrength"].AsNumber;
                if (double.IsNaN(strength)) strength = 1;
                var m = new GlbMaterial
                {
                    Name = j["name"].AsString,
                    Roughness = Or(pbr["roughnessFactor"], 1),
                    Metallic = Or(pbr["metallicFactor"], 1),
                    DoubleSided = j["doubleSided"].AsBool,
                    BaseMap = maps["base"].AsString,
                    NormalMap = maps["normal"].AsString,
                    RoughnessMap = maps["roughness"].AsString,
                    GlowMap = maps["emission"].AsString,
                };
                for (int i = 0; i < 4; i++) m.Color[i] = Or(pbr["baseColorFactor"][i], 1);
                for (int i = 0; i < 3; i++) m.Glow[i] = Or(j["emissiveFactor"][i], 0) * strength;
                out_[m.Name] = m;
            }
            return out_;
        }

        private static double Or(Json j, double d) => j.IsNumber ? j.AsNumber : d;

        private static Json Header(byte[] b)
        {
            if (b.Length < 20 || BitConverter.ToUInt32(b, 0) != Magic || BitConverter.ToUInt32(b, 16) != JsonChunk)
                throw new FormatException("это не .glb (возможно, файл Git LFS не скачан: git lfs pull)");
            return JsonReader.Parse(Encoding.UTF8.GetString(b, 20, (int)BitConverter.ToUInt32(b, 12)));
        }
    }
}
