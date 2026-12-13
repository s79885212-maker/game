// Параметры генератора рельефа (data/terrain.json) — TerrainParams из src/world/terrain.ts.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class NoiseLayer
    {
        /// <summary>Размер холма, м.</summary>
        public double Scale;
        /// <summary>Сколько слоёв мелких деталей.</summary>
        public int Octaves;
        /// <summary>Только у mountains: целая степень гребней (power в JSON, по умолчанию 1).</summary>
        public int Power = 1;

        public static NoiseLayer FromJson(Json j)
        {
            var layer = new NoiseLayer { Scale = JsonGet.Num(j["scale"]), Octaves = (int)JsonGet.Num(j["octaves"]) };
            if (j["power"].Kind == JsonKind.Number) layer.Power = (int)j["power"].AsNumber;
            return layer;
        }
    }

    public sealed class TerrainParams
    {
        public int Resolution;
        public int Seed;
        public double MaxHeight;

        public NoiseLayer NoiseGentle, NoiseHills, NoiseMountains, NoisePlateau, NoiseBorder;
        public double NoiseContrast;

        /// <summary>Ширина перехода по relief зоны ("default", "flat", "hills"…), м.</summary>
        public Dictionary<string, double> Blend = new Dictionary<string, double>();

        public double CliffBlend, CliffEdgeTolerance;
        public double RoadMaxSlope, RoadShoulder;
        public double RiverBank, RiverBankSlope, RiverShallowDepth, RiverShoreAbove;
        public double SurfaceJitter, SurfaceJitterScale, SurfaceRockSlope;
        public string SurfaceShore;

        public double WalkableSlope, WadeDepth, SlopeProbe, WalkSpeed;
        public double JumpHeight, JumpGravity;
        public string ClimbTag;
        public double ClimbReach, ClimbSpeed;
        public double WalkStep, WalkOnRadius, WalkMaxTrapArea, PuzzleDetour, PuzzleWatch, MaxHits;
        public int SmoothPasses;

        /// <summary>Слой шума по типу рельефа (p.noise[relief]); у ровных типов слоя нет — null.</summary>
        public NoiseLayer Layer(Relief r)
        {
            switch (r)
            {
                case Relief.Gentle: return NoiseGentle;
                case Relief.Hills: return NoiseHills;
                case Relief.Mountains: return NoiseMountains;
                case Relief.Plateau: return NoisePlateau;
                default: return null;
            }
        }

        /// <summary>blend[relief] ?? blend.default.</summary>
        public double BlendFor(string relief)
        {
            if (relief != null && Blend.TryGetValue(relief, out var b)) return b;
            return Blend.TryGetValue("default", out var d) ? d : double.NaN;
        }

        public static TerrainParams FromJson(Json j)
        {
            var n = j["noise"];
            var p = new TerrainParams
            {
                Resolution = (int)JsonGet.Num(j["resolution"]),
                Seed = (int)JsonGet.Num(j["seed"]),
                MaxHeight = JsonGet.Num(j["maxHeight"]),
                NoiseGentle = NoiseLayer.FromJson(n["gentle"]),
                NoiseHills = NoiseLayer.FromJson(n["hills"]),
                NoiseMountains = NoiseLayer.FromJson(n["mountains"]),
                NoisePlateau = NoiseLayer.FromJson(n["plateau"]),
                NoiseBorder = NoiseLayer.FromJson(n["border"]),
                NoiseContrast = JsonGet.Num(n["contrast"]),
                CliffBlend = JsonGet.Num(j["cliff"]["blend"]),
                CliffEdgeTolerance = JsonGet.Num(j["cliff"]["edgeTolerance"]),
                RoadMaxSlope = JsonGet.Num(j["roads"]["maxSlope"]),
                RoadShoulder = JsonGet.Num(j["roads"]["shoulder"]),
                RiverBank = JsonGet.Num(j["river"]["bank"]),
                RiverBankSlope = JsonGet.Num(j["river"]["bankSlope"]),
                RiverShallowDepth = JsonGet.Num(j["river"]["shallowDepth"]),
                RiverShoreAbove = JsonGet.Num(j["river"]["shoreAbove"]),
                SurfaceJitter = JsonGet.Num(j["surfaces"]["jitter"]),
                SurfaceJitterScale = JsonGet.Num(j["surfaces"]["jitterScale"]),
                SurfaceRockSlope = JsonGet.Num(j["surfaces"]["rockSlope"]),
                SurfaceShore = j["surfaces"]["shore"].AsString,
                WalkableSlope = JsonGet.Num(j["walkableSlope"]),
                WadeDepth = JsonGet.Num(j["wadeDepth"]),
                SlopeProbe = JsonGet.Num(j["slopeProbe"]),
                WalkSpeed = JsonGet.Num(j["walkSpeed"]),
                JumpHeight = JsonGet.Num(j["jump"]["height"]),
                JumpGravity = JsonGet.Num(j["jump"]["gravity"]),
                ClimbTag = j["climb"]["tag"].AsString,
                ClimbReach = JsonGet.Num(j["climb"]["reach"]),
                ClimbSpeed = JsonGet.Num(j["climb"]["speed"]),
                WalkStep = JsonGet.Num(j["walkCheck"]["step"]),
                WalkOnRadius = JsonGet.Num(j["walkCheck"]["onRadius"]),
                WalkMaxTrapArea = JsonGet.Num(j["walkCheck"]["maxTrapArea"]),
                PuzzleDetour = JsonGet.Num(j["walkCheck"]["puzzleDetour"]),
                PuzzleWatch = JsonGet.Num(j["walkCheck"]["puzzleWatch"]),
                MaxHits = JsonGet.Num(j["walkCheck"]["maxHits"]),
                SmoothPasses = (int)JsonGet.Num(j["smoothPasses"]),
            };
            foreach (var kv in j["blend"].Entries) if (kv.Value.Kind == JsonKind.Number) p.Blend[kv.Key] = kv.Value.AsNumber;
            return p;
        }

        public static TerrainParams Parse(string text) => FromJson(JsonReader.Parse(text));
    }
}
