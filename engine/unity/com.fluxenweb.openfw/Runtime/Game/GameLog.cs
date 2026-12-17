// Журнал боя для HUD: последние строки («Огненный шар: −12 волку», «Не хватает маны…»). Старые уходят сами.
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW.Game
{
    public sealed class GameLog
    {
        public struct Line
        {
            public string Text;
            public Color Color;
            public float At;
        }

        const int Keep = 7;
        /// <summary>Сколько секунд строка видна.</summary>
        public const float Life = 8f;

        readonly List<Line> lines = new List<Line>();
        /// <summary>Растёт при каждой новой строке — HUD пересобирает текст, только когда он изменился.</summary>
        public int Version { get; private set; }

        public IReadOnlyList<Line> Lines => lines;

        public void Add(string text, Color color)
        {
            if (lines.Count >= Keep) lines.RemoveAt(0);
            lines.Add(new Line { Text = text, Color = color, At = Time.time });
            Version++;
        }

        public void Add(string text) => Add(text, Color.white);

        /// <summary>Убрать устаревшие строки; true — что-то убрали.</summary>
        public bool Prune()
        {
            int n = lines.RemoveAll(l => Time.time - l.At > Life);
            if (n > 0) Version++;
            return n > 0;
        }
    }
}
