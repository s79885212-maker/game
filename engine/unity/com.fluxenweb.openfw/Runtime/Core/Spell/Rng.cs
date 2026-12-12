// Детерминированный генератор (mulberry32) — 1:1 с rng() из src/spell/cast.ts:
// тот же seed — та же последовательность в TypeScript и C#. Сбой, бросок и всё случайное — только через него.

using OpenFW.Core;

namespace OpenFW.Spell
{
    public sealed class Rng
    {
        private uint _a;

        public Rng(double seed)
        {
            _a = Js.ToUint32(seed);
        }

        /// <summary>Следующее число в [0, 1).</summary>
        public double Next()
        {
            unchecked
            {
                _a += 0x6d2b79f5;
                uint t = _a;
                t = (t ^ (t >> 15)) * (t | 1);
                t ^= t + (t ^ (t >> 7)) * (t | 61);
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }
    }
}
