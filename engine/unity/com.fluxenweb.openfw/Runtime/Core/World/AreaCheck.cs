// Проверка схемы области — validateArea из src/world/area.ts, с теми же сообщениями.
// Пустой список — всё хорошо.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public static class AreaCheck
    {
        /// <summary>Сколько решений должно быть у головоломки (docs/ideas.md: «3+ решения у каждой»).</summary>
        public const int MinPuzzleSolutions = 3;

        private static readonly HashSet<string> Reliefs = new HashSet<string> { "flat", "gentle", "hills", "mountains", "plateau", "water", "keep" };
        private static readonly HashSet<string> PointKinds = new HashSet<string> { "start", "npc", "enemy", "puzzle", "landmark" };

        /// <summary>
        /// Проверяет схему области и возвращает список понятных проблем.
        /// knownTags — метки из data/tags.json: поверхность с неизвестной меткой не будет реагировать на магию.
        /// </summary>
        public static List<string> Validate(Area area, IEnumerable<string> knownTags)
        {
            var problems = new List<string>();
            var tags = new HashSet<string>(knownTags);
            double size = area.Size;
            string sizeText = Js.NumberToString(size);
            bool InMap(Vec2 p) => p.X >= 0 && p.Z >= 0 && p.X <= size && p.Z <= size;
            void CheckPoints(string where, IEnumerable<Vec2> pts)
            {
                foreach (var p in pts) if (!InMap(p)) problems.Add($"{where}: точка [{p}] за пределами карты 0..{sizeText}");
            }
            void Unique(string what, IEnumerable<string> ids)
            {
                var seen = new HashSet<string>();
                foreach (var id in ids) if (!seen.Add(id ?? "undefined")) problems.Add($"{what}: id «{Js.Str(id)}» повторяется");
            }

            if (!(size > 0)) problems.Add("size должен быть больше нуля");

            // Поверхности и их метки.
            var surfaceIds = new HashSet<string>();
            var surfaceList = new List<string>();
            foreach (var s in area.Surfaces)
            {
                surfaceList.Add(s.Id);
                if (s.Id != null) surfaceIds.Add(s.Id);
            }
            Unique("Поверхности", surfaceList);
            foreach (var s in area.Surfaces)
            {
                foreach (var t in s.Tags) if (t == null || !tags.Contains(t)) problems.Add($"Поверхность «{Js.Str(s.Id)}»: метки «{Js.Str(t)}» нет в data/tags.json");
            }
            void NeedSurface(string where, string id)
            {
                if (id == null || !surfaceIds.Contains(id)) problems.Add($"{where}: нет поверхности «{Js.Str(id)}» в surfaces");
            }
            NeedSurface("base", area.Base.Surface);
            NeedSurface("border", area.Border.Surface);

            // Зоны.
            Unique("Зоны", area.Zones.ConvertAll(z => z.Id));
            foreach (var z in area.Zones)
            {
                string where = $"Зона «{Js.Str(z.Id)}»";
                NeedSurface(where, z.Surface);
                if (z.ReliefName == null || !Reliefs.Contains(z.ReliefName)) problems.Add($"{where}: неизвестный relief «{Js.Str(z.ReliefName)}»");
                if (z.ReliefName != "keep" && (!z.Height.HasValue || z.Height.Value.Min > z.Height.Value.Max)) problems.Add($"{where}: нужна height [мин, макс]");
                if ((z.Polygon != null) == (z.Circle != null)) problems.Add($"{where}: нужен ровно один из polygon или circle");
                if (z.Blend.HasValue && !(z.Blend.Value > 0)) problems.Add($"{where}: blend — ширина перехода в метрах, больше 0");
                if (z.Polygon != null)
                {
                    if (z.Polygon.Length < 3) problems.Add($"{where}: в polygon меньше 3 точек");
                    CheckPoints(where, z.Polygon.Points);
                }
                if (z.Circle != null)
                {
                    if (!(z.Circle.Radius > 0)) problems.Add($"{where}: radius должен быть больше нуля");
                    CheckPoints(where, new[] { z.Circle.Center });
                }
                if (z.LabelAt.HasValue) CheckPoints($"{where}, labelAt", new[] { z.LabelAt.Value });
            }

            // Линии: реки, обрывы, тропы.
            foreach (var r in area.Rivers)
            {
                if (r.Points.Length < 2) problems.Add($"Река «{Js.Str(r.Id)}»: меньше 2 точек");
                if (!(r.Width > 0 && r.Depth > 0)) problems.Add($"Река «{Js.Str(r.Id)}»: width и depth должны быть больше нуля");
                var pts = new List<Vec2>(r.Points);
                if (r.Shallows != null) pts.AddRange(r.Shallows);
                CheckPoints($"Река «{Js.Str(r.Id)}»", pts);
            }
            foreach (var c in area.Cliffs)
            {
                if (c.Points.Length < 2) problems.Add($"Обрыв «{Js.Str(c.Id)}»: меньше 2 точек");
                CheckPoints($"Обрыв «{Js.Str(c.Id)}»", c.Points);
            }
            Unique("Тропы", area.Roads.ConvertAll(r => r.Id));
            foreach (var r in area.Roads)
            {
                if (r.Points.Length < 2) problems.Add($"Тропа «{Js.Str(r.Id)}»: меньше 2 точек");
                if (!(r.Width > 0)) problems.Add($"Тропа «{Js.Str(r.Id)}»: width должна быть больше нуля");
                if (r.Surface != null) NeedSurface($"Тропа «{Js.Str(r.Id)}»", r.Surface);
                CheckPoints($"Тропа «{Js.Str(r.Id)}»", r.Points);
            }

            // Точки: внутри играбельной части, у головоломок 3+ решения.
            Unique("Точки", area.Points.ConvertAll(p => p.Id));
            var questIds = new HashSet<string>();
            foreach (var q in area.Quests) if (q.Id != null) questIds.Add(q.Id);
            foreach (var p in area.Points)
            {
                string where = $"Точка «{Js.Str(p.Id)}»";
                if (p.Kind == null || !PointKinds.Contains(p.Kind)) problems.Add($"{where}: неизвестный kind «{Js.Str(p.Kind)}»");
                if (!InMap(p.Pos)) problems.Add($"{where}: за пределами карты");
                else if (Geo.InBorder(area, p.Pos)) problems.Add($"{where}: стоит в горах по краю, игрок туда не дойдёт");
                if (!string.IsNullOrEmpty(p.Quest) && !questIds.Contains(p.Quest)) problems.Add($"{where}: нет квеста «{p.Quest}»");
                if (p.On != null && p.On != "cliff" && p.On != "water") problems.Add($"{where}: on может быть только \"cliff\" или \"water\"");
                if (p.Kind == "puzzle" && (p.Solutions?.Count ?? 0) < MinPuzzleSolutions) problems.Add($"{where}: у головоломки меньше {MinPuzzleSolutions} решений");
                if (p.Passage != null)
                {
                    if (p.Kind != "puzzle") problems.Add($"{where}: passage бывает только у головоломки");
                    if (!p.Passage.Valid) problems.Add($"{where}: passage — {{ from: [x, z], to: [x, z] }}");
                    else CheckPoints($"{where}, passage", new[] { p.Passage.From, p.Passage.To });
                }
            }
            int starts = 0;
            foreach (var p in area.Points) if (p.Kind == "start") starts++;
            if (starts != 1) problems.Add("Нужна ровно одна точка kind \"start\"");
            if (!string.IsNullOrEmpty(area.Arena) && !area.Points.Exists(p => p.Id == area.Arena)) problems.Add($"arena: нет точки «{area.Arena}»");

            // Квесты ссылаются на существующие точки.
            Unique("Квесты", area.Quests.ConvertAll(q => q.Id));
            var pointIds = new HashSet<string>();
            foreach (var p in area.Points) if (p.Id != null) pointIds.Add(p.Id);
            foreach (var q in area.Quests)
            {
                foreach (var s in q.Steps) if (s == null || !pointIds.Contains(s)) problems.Add($"Квест «{Js.Str(q.Id)}»: нет точки «{Js.Str(s)}»");
            }
            return problems;
        }
    }
}
