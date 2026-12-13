// Область целиком (data/area.json) — interface Area из src/world/area.ts — и чтение из Json.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class Area
    {
        public string Id, Name;
        public double Size;
        public double WaterLevel;
        /// <summary>id точки, где в песочнице стоит полигон с манекенами.</summary>
        public string Arena;
        public List<Surface> Surfaces = new List<Surface>();
        public AreaBase Base = new AreaBase();
        public AreaBorder Border = new AreaBorder();
        public List<Zone> Zones = new List<Zone>();
        public List<River> Rivers = new List<River>();
        public List<Cliff> Cliffs = new List<Cliff>();
        public List<Road> Roads = new List<Road>();
        public List<AreaPoint> Points = new List<AreaPoint>();
        public List<Quest> Quests = new List<Quest>();
        /// <summary>Объекты, расставленные руками; null — поля нет в файле.</summary>
        public List<Placed> Placed;

        /// <summary>Копия со своими списками зон, троп, точек и placed (для expandSettlements); сами элементы общие.</summary>
        public Area CopyLists()
        {
            var a = (Area)MemberwiseClone();
            a.Zones = new List<Zone>(Zones);
            a.Roads = new List<Road>(Roads);
            a.Points = new List<AreaPoint>(Points);
            a.Placed = Placed != null ? new List<Placed>(Placed) : new List<Placed>();
            return a;
        }

        /// <summary>Номер поверхности по id или -1.</summary>
        public int SurfaceIndex(string id)
        {
            for (int i = 0; i < Surfaces.Count; i++) if (Surfaces[i].Id == id) return i;
            return -1;
        }

        public static Area FromJson(Json j)
        {
            var a = new Area
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Size = JsonGet.Num(j["size"]),
                WaterLevel = JsonGet.Num(j["waterLevel"]),
                Arena = j["arena"].AsString,
            };
            foreach (var s in j["surfaces"].Items) a.Surfaces.Add(Surface.FromJson(s));
            var b = j["base"];
            a.Base = new AreaBase { Surface = b["surface"].AsString, ReliefName = b["relief"].AsString, Relief = Reliefs.Parse(b["relief"].AsString), Height = MinMax.From(b["height"]) };
            var bo = j["border"];
            a.Border = new AreaBorder { Width = JsonGet.Num(bo["width"]), Surface = bo["surface"].AsString, Height = MinMax.From(bo["height"]) };
            foreach (var z in j["zones"].Items) a.Zones.Add(Zone.FromJson(z));
            foreach (var r in j["rivers"].Items) a.Rivers.Add(River.FromJson(r));
            foreach (var c in j["cliffs"].Items) a.Cliffs.Add(Cliff.FromJson(c));
            foreach (var r in j["roads"].Items) a.Roads.Add(Road.FromJson(r));
            foreach (var p in j["points"].Items) a.Points.Add(AreaPoint.FromJson(p));
            foreach (var q in j["quests"].Items) a.Quests.Add(Quest.FromJson(q));
            if (j["placed"].IsArray)
            {
                a.Placed = new List<Placed>();
                foreach (var p in j["placed"].Items) a.Placed.Add(World.Placed.FromJson(p));
            }
            return a;
        }

        public static Area Parse(string text) => FromJson(JsonReader.Parse(text));
    }
}
