// Детерминированный шум для рельефа и россыпи — перенос src/world/noise.ts бит в бит:
// целочисленный хеш (Math.imul, >>>) и те же формулы в double.

using System;

namespace OpenFW.World
{
    public static class Noise
    {
        /// <summary>Псевдослучайное число 0..1 для целой точки решётки (hash в noise.ts).</summary>
        public static double Hash(int ix, int iz, int seed)
        {
            unchecked
            {
                int h = (ix * 374761393) ^ (iz * 668265263) ^ (seed * 2147483647);
                h = (h ^ (int)((uint)h >> 13)) * 1274126177;
                h ^= (int)((uint)h >> 16);
                return (uint)h / 4294967296.0;
            }
        }

        private static double Fade(double t) => t * t * t * (t * (t * 6 - 15) + 10);

        /// <summary>Целое из JS-числа для Math.imul (ToInt32: остаток по модулю 2^32).</summary>
        internal static int ToInt32(double v)
        {
            if (v >= int.MinValue && v <= int.MaxValue) return (int)v;
            if (double.IsNaN(v) || double.IsInfinity(v)) return 0;
            double m = Math.Truncate(v) % 4294967296.0;
            if (m < 0) m += 4294967296.0;
            return unchecked((int)(uint)m);
        }

        /// <summary>Плавный шум 0..1: случайные значения в узлах решётки, сглаженные между ними.</summary>
        public static double ValueNoise(double x, double z, int seed)
        {
            double fxi = Math.Floor(x);
            double fzi = Math.Floor(z);
            int ix = ToInt32(fxi);
            int iz = ToInt32(fzi);
            double fx = Fade(x - fxi);
            double fz = Fade(z - fzi);
            double a = Hash(ix, iz, seed);
            double b = Hash(unchecked(ix + 1), iz, seed);
            double c = Hash(ix, unchecked(iz + 1), seed);
            double d = Hash(unchecked(ix + 1), unchecked(iz + 1), seed);
            return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
        }

        /// <summary>Несколько слоёв шума: крупные холмы + мелкие детали. Результат 0..1.</summary>
        public static double Fbm(double x, double z, int seed, int octaves)
        {
            double sum = 0, amp = 1, norm = 0, freq = 1;
            for (int o = 0; o < octaves; o++)
            {
                sum += ValueNoise(x * freq, z * freq, seed + o * 101) * amp;
                norm += amp;
                amp *= 0.5;
                freq *= 2;
            }
            return sum / norm;
        }

        /// <summary>Гребни для гор: острые хребты вместо круглых холмов. Результат 0..1.</summary>
        public static double Ridged(double x, double z, int seed, int octaves) => 1 - Math.Abs(2 * Fbm(x, z, seed, octaves) - 1);
    }
}
