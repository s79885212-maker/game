// Поселения (data/settlements.json) — типы src/world/settlement.ts и чтение из Json.
// Поселение описано в своих координатах от точки at; в мир его переносит Settlements.Expand.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    /// <summary>Назначение участка: что там будет стоять и какого он обычно размера.</summary>
    public sealed class LotUse
    {
        public string Id, Name, Group, Note;
        /// <summary>[ширина по фасаду, глубина], м; null — поля нет.</summary>
        public MinMax? Size;

        public static LotUse FromJson(Json j) => new LotUse { Id = j["id"].AsString, Name = j["name"].AsString, Group = j["group"].AsString, Note = j["note"].AsString, Size = MinMax.Opt(j["size"]) };
    }

    public sealed class Lot
    {
        public string Id, Use, Name, Status, Building, District, Note;
        /// <summary>Середина участка (локальные координаты поселения).</summary>
        public Vec2 Center;
        /// <summary>[ширина вдоль фасада, глубина], м; null — поля нет.</summary>
        public MinMax? Size;
        /// <summary>Поворот, градусы против часовой; 0 — фасад смотрит на юг (+z).</summary>
        public double? Rot;

        public static Lot FromJson(Json j) => new Lot
        {
            Id = j["id"].AsString,
            Use = j["use"].AsString,
            Name = j["name"].AsString,
            Status = j["status"].AsString,
            Building = j["building"].AsString,
            District = j["district"].AsString,
            Note = j["note"].AsString,
            Center = Vec2.From(j["center"]),
            Size = MinMax.Opt(j["size"]),
            Rot = JsonGet.OptNum(j["rot"]),
        };
    }

    public sealed class Gate
    {
        public string Id, Name;
        public Vec2 Pos;
        public double? Rot;
        /// <summary>Ширина проезда между башнями, м.</summary>
        public double Width;

        public static Gate FromJson(Json j) => new Gate { Id = j["id"].AsString, Name = j["name"].AsString, Pos = Vec2.From(j["pos"]), Rot = JsonGet.OptNum(j["rot"]), Width = JsonGet.Num(j["width"]) };
    }

    public sealed class Wall
    {
        public string Id, Name, Kind, Tower, GateKind;
        public double Spacing;
        public List<Vec2[]> Runs = new List<Vec2[]>();
        public List<Gate> Gates = new List<Gate>();

        public static Wall FromJson(Json j)
        {
            var w = new Wall
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Kind = j["kind"].AsString,
                Tower = j["tower"].AsString,
                GateKind = j["gateKind"].AsString,
                Spacing = JsonGet.Num(j["spacing"]),
            };
            foreach (var r in j["runs"].Items) w.Runs.Add(Vec2.ListFrom(r) ?? new Vec2[0]);
            foreach (var g in j["gates"].Items) w.Gates.Add(Gate.FromJson(g));
            return w;
        }
    }

    public sealed class Settlement
    {
        public string Id, Name, Note;
        /// <summary>Мировая точка, от которой отсчитываются локальные координаты.</summary>
        public Vec2 At;
        /// <summary>false — at в файле не пара [x, z] (проверка скажет).</summary>
        public bool AtValid;
        /// <summary>Поворот всего плана, градусы против часовой.</summary>
        public double? Rot;
        public List<Zone> Zones = new List<Zone>();
        public List<Road> Roads = new List<Road>();
        public List<Wall> Walls = new List<Wall>();
        public List<Lot> Lots = new List<Lot>();
        public List<Placed> Placed = new List<Placed>();
        public List<AreaPoint> Points = new List<AreaPoint>();

        public static Settlement FromJson(Json j)
        {
            var s = new Settlement
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Note = j["note"].AsString,
                At = Vec2.From(j["at"]),
                AtValid = j["at"].IsArray && j["at"].Count == 2,
                Rot = JsonGet.OptNum(j["rot"]),
            };
            foreach (var z in j["zones"].Items) s.Zones.Add(Zone.FromJson(z));
            foreach (var r in j["roads"].Items) s.Roads.Add(Road.FromJson(r));
            foreach (var w in j["walls"].Items) s.Walls.Add(Wall.FromJson(w));
            foreach (var l in j["lots"].Items) s.Lots.Add(Lot.FromJson(l));
            foreach (var p in j["placed"].Items) s.Placed.Add(World.Placed.FromJson(p));
            foreach (var p in j["points"].Items) s.Points.Add(AreaPoint.FromJson(p));
            return s;
        }
    }

    public sealed class SettlementsData
    {
        /// <summary>Каталог назначений участков.</summary>
        public List<LotUse> Uses = new List<LotUse>();
        /// <summary>Чем отмечать свободный участок (виды props.json); null — нет поля marker.</summary>
        public string MarkerStake, MarkerSign;
        /// <summary>Поверхность свободного участка, id из area.surfaces.</summary>
        public string LotSurface;
        public List<Settlement> Settlements = new List<Settlement>();

        public static SettlementsData FromJson(Json j)
        {
            var d = new SettlementsData
            {
                MarkerStake = j["marker"]["stake"].AsString,
                MarkerSign = j["marker"]["sign"].AsString,
                LotSurface = j["lotSurface"].AsString,
            };
            foreach (var u in j["uses"].Items) d.Uses.Add(LotUse.FromJson(u));
            foreach (var s in j["settlements"].Items) d.Settlements.Add(Settlement.FromJson(s));
            return d;
        }

        public static SettlementsData Parse(string text) => FromJson(JsonReader.Parse(text));
    }

    /// <summary>Участок в мировых координатах — для выгрузки в Unity, карт и отчёта.</summary>
    public sealed class WorldLot
    {
        public string Settlement, Id, Use, UseName, Group, Name, Status, Building, District, Note;
        public Vec2 Center;
        public MinMax Size;
        /// <summary>Поворот, градусы против часовой (вместе с поворотом поселения).</summary>
        public double Rot;
        /// <summary>Углы по часовой, начиная с левого переднего (если смотреть на фасад).</summary>
        public Vec2[] Corners;

        public Json ToJson()
        {
            var o = Json.NewObject().Set("settlement", Settlement).Set("id", Id).Set("use", Use).Set("useName", UseName)
                .Set("group", Group).Set("name", Name).Set("status", Status);
            JsonGet.SetOpt(o, "building", Building);
            JsonGet.SetOpt(o, "district", District);
            o.Set("center", Center.ToJson()).Set("size", Size.ToJson()).Set("rot", Rot).Set("corners", Vec2.ListToJson(Corners));
            JsonGet.SetOpt(o, "note", Note);
            return o;
        }
    }
}
