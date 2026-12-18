// Полёт заклинания мимо земли и объектов: куда упирается снаряд. В песочнице это web/scene.js (forwardShot) и
// web/valley.js (topAt, blocksShot) — вид, а не правило мира, поэтому в src/world/ эталона нет; проверка — ShotPathTests.
//   • земля, вода и лёд ловят снаряд сверху: над рекой он падает на воду, а не на дно;
//   • «твёрдый» объект (ствол, валун, дверь) ловит его ниже своей высоты; сгоревшие заросли и открытая дверь — нет.
// Координаты — схемы области: x на восток, z на юг, y — высота, м.

using System;

namespace OpenFW.World
{
    /// <summary>Где кончился полёт.</summary>
    public struct ShotEnd
    {
        public double X, Y, Z;
        /// <summary>Упёрся во что-то; false — пролетел всю дальность.</summary>
        public bool Hit;
        /// <summary>Объект, в который упёрся; null — земля, вода или ничего.</summary>
        public Prop Prop;
    }

    public sealed class ShotPath
    {
        /// <summary>Шаг проверки вдоль полёта, м: тоньше самого тонкого ствола вместе с толщиной снаряда.</summary>
        public const double Step = 0.4;
        /// <summary>Толщина снаряда, м.</summary>
        private const double Thickness = 0.15;

        private readonly Terrain _t;
        private readonly GroundMagic _ground;

        public ShotPath(Terrain t, GroundMagic ground)
        {
            _t = t;
            _ground = ground;
        }

        /// <summary>Верх места: земля, а где вода (или лёд на ней) — её уровень.</summary>
        public double Top(double x, double z)
        {
            double h = _t.HeightAt(x, z);
            double? w = _t.WaterAt(x, z);
            return w.HasValue ? Math.Max(h, w.Value) : h;
        }

        /// <summary>Объект, который держит снаряд в этой точке, или null.</summary>
        public Prop Blocker(double x, double y, double z)
        {
            var pr = _ground.SolidNear(x, z, Thickness);
            return pr != null && y < pr.Y + _ground.KindOf(pr, null).Height * pr.Scale ? pr : null;
        }

        /// <summary>Полёт из (x, y, z) по направлению (dx, dy, dz) не дальше range.</summary>
        public ShotEnd Trace(double x, double y, double z, double dx, double dy, double dz, double range)
        {
            double len = Math.Sqrt(dx * dx + dy * dy + dz * dz);
            if (len < 1e-9) return new ShotEnd { X = x, Y = y, Z = z };
            dx /= len;
            dy /= len;
            dz /= len;
            for (double s = 0; ;)
            {
                s = Math.Min(range, s + Step);
                var end = new ShotEnd { X = x + dx * s, Y = y + dy * s, Z = z + dz * s };
                end.Prop = Blocker(end.X, end.Y, end.Z);
                double top = Top(end.X, end.Z);
                end.Hit = end.Prop != null || end.Y <= top;
                if (end.Prop == null && end.Hit) end.Y = top; // лёг на землю, а не под неё
                if (end.Hit || s >= range) return end;
            }
        }
    }
}
