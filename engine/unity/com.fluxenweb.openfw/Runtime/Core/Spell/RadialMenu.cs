// Круг заклинаний на Tab (перенос радиального меню web/grimoire.js): держишь клавишу — вокруг указателя встают занятые слоты,
// направление указателя выбирает слот, отпустил — колдуешь. Здесь только геометрия; рисует Game/GrimoireView.cs.
// Координаты — как на экране: x вправо, y вниз (так же и у мыши в IMGUI).
using System;
using System.Collections.Generic;

namespace OpenFW.Spell
{
    public sealed class RadialItem
    {
        /// <summary>Номер слота.</summary>
        public int Slot;
        public double X, Y;
    }

    public sealed class RadialMenu
    {
        /// <summary>Расстояние от центра до пунктов, пикселей.</summary>
        public double Radius = 110;
        /// <summary>Пока указатель ближе этого к центру — ничего не выбрано.</summary>
        public double Dead = 30;

        public bool Open { get; private set; }
        public double CenterX { get; private set; }
        public double CenterY { get; private set; }
        public readonly List<RadialItem> Items = new List<RadialItem>();
        /// <summary>Выбранный слот; −1 — никакой.</summary>
        public int Picked { get; private set; } = -1;

        /// <summary>Раскрыть круг в точке; пункты — только занятые слоты, по кругу от «12 часов» по часовой. Занятых нет — не раскрывается (false).</summary>
        public bool Show(double x, double y, IReadOnlyList<SlotSpell> slots)
        {
            Items.Clear();
            Picked = -1;
            CenterX = x;
            CenterY = y;
            var used = new List<int>();
            for (int i = 0; i < slots.Count; i++) if (slots[i] != null) used.Add(i);
            for (int k = 0; k < used.Count; k++)
            {
                double a = Angle(k, used.Count);
                Items.Add(new RadialItem { Slot = used[k], X = x + Math.Cos(a) * Radius, Y = y + Math.Sin(a) * Radius });
            }
            Open = used.Count > 0;
            return Open;
        }

        /// <summary>Угол пункта k из n: первый — вверх, дальше по часовой стрелке.</summary>
        public static double Angle(int k, int n) => (double)k / n * Math.PI * 2 - Math.PI / 2;

        /// <summary>Указатель сдвинулся: выбирается пункт, ближайший по направлению; рядом с центром — никакой.</summary>
        public void Move(double x, double y)
        {
            Picked = -1;
            if (!Open) return;
            double dx = x - CenterX, dy = y - CenterY;
            if (Math.Sqrt(dx * dx + dy * dy) <= Dead) return;
            double a = Math.Atan2(dy, dx), best = double.PositiveInfinity;
            foreach (RadialItem it in Items)
            {
                double b = Math.Atan2(it.Y - CenterY, it.X - CenterX);
                double d = Math.Abs(Math.Atan2(Math.Sin(b - a), Math.Cos(b - a)));
                if (d < best)
                {
                    best = d;
                    Picked = it.Slot;
                }
            }
        }

        /// <summary>Отпустили клавишу: круг закрылся; вернуть выбранный слот (−1 — не выбрали).</summary>
        public int Close()
        {
            int p = Picked;
            Open = false;
            Picked = -1;
            Items.Clear();
            return p;
        }
    }
}
