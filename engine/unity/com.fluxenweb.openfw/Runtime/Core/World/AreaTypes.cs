// Схема области (data/area.json) — типы src/world/area.ts. Чтение из Json и запись обратно
// (запись нужна для сверки с эталоном TS и для выгрузок). Поля — как в JSON, необязательные — null.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    public enum Relief { Flat, Gentle, Hills, Mountains, Plateau, Water, Keep, Unknown }

    public static class Reliefs
    {
        public static Relief Parse(string s)
        {
            switch (s)
            {
                case "flat": return Relief.Flat;
                case "gentle": return Relief.Gentle;
                case "hills": return Relief.Hills;
                case "mountains": return Relief.Mountains;
                case "plateau": return Relief.Plateau;
                case "water": return Relief.Water;
                case "keep": return Relief.Keep;
                default: return Relief.Unknown;
            }
        }
    }

    public sealed class Surface
    {
        public string Id, Name, Color;
        public List<string> Tags = new List<string>();

        public static Surface FromJson(Json j) => new Surface { Id = j["id"].AsString, Name = j["name"].AsString, Color = j["color"].AsString, Tags = JsonGet.Strings(j["tags"]) };

        public Json ToJson() => Json.NewObject().Set("id", Id).Set("name", Name).Set("tags", JsonGet.StringsToJson(Tags)).Set("color", Color);
    }

    public sealed class Circle
    {
        public Vec2 Center;
        public double Radius;
    }

    public sealed class Zone
    {
        public string Id, Name, Surface;
        /// <summary>relief как в файле (для сообщений проверки) и он же разобранный.</summary>
        public string ReliefName;
        public Relief Relief;
        public MinMax? Height;
        public Polygon Polygon;
        public Circle Circle;
        public Vec2? LabelAt;
        public double? Blend;
        public bool? Clear;

        /// <summary>Поверхностная копия ({ ...zone } в TS).</summary>
        public Zone Copy() => (Zone)MemberwiseClone();

        public static Zone FromJson(Json j)
        {
            var z = new Zone
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Surface = j["surface"].AsString,
                ReliefName = j["relief"].AsString,
                Height = MinMax.Opt(j["height"]),
                Blend = JsonGet.OptNum(j["blend"]),
                Clear = JsonGet.OptBool(j["clear"]),
            };
            z.Relief = Reliefs.Parse(z.ReliefName);
            var poly = Vec2.ListFrom(j["polygon"]);
            if (poly != null) z.Polygon = new Polygon(poly);
            var c = j["circle"];
            if (c.IsObject) z.Circle = new Circle { Center = Vec2.From(c["center"]), Radius = JsonGet.Num(c["radius"]) };
            if (j["labelAt"].IsArray) z.LabelAt = Vec2.From(j["labelAt"]);
            return z;
        }

        public Json ToJson()
        {
            var o = Json.NewObject().Set("id", Id).Set("name", Name).Set("surface", Surface).Set("relief", ReliefName);
            if (Height.HasValue) o.Set("height", Height.Value.ToJson());
            if (Polygon != null) o.Set("polygon", Vec2.ListToJson(Polygon.Points));
            if (Circle != null) o.Set("circle", Json.NewObject().Set("center", Circle.Center.ToJson()).Set("radius", Circle.Radius));
            if (LabelAt.HasValue) o.Set("labelAt", LabelAt.Value.ToJson());
            JsonGet.SetOpt(o, "blend", Blend);
            JsonGet.SetOpt(o, "clear", Clear);
            return o;
        }
    }

    public sealed class River
    {
        public string Id, Name;
        public double Width, Depth;
        public Vec2[] Points;
        public Vec2[] Shallows;
        /// <summary>Уровень воды в этом русле; null — waterLevel области.</summary>
        public double? WaterLevel;

        public static River FromJson(Json j) => new River
        {
            Id = j["id"].AsString,
            Name = j["name"].AsString,
            Width = JsonGet.Num(j["width"]),
            Depth = JsonGet.Num(j["depth"]),
            Points = Vec2.ListFrom(j["points"]) ?? new Vec2[0],
            Shallows = Vec2.ListFrom(j["shallows"]),
            WaterLevel = JsonGet.OptNum(j["waterLevel"]),
        };
    }

    public sealed class Cliff
    {
        public string Id, Name;
        public double Height;
        public Vec2[] Points;

        public static Cliff FromJson(Json j) => new Cliff { Id = j["id"].AsString, Name = j["name"].AsString, Height = JsonGet.Num(j["height"]), Points = Vec2.ListFrom(j["points"]) ?? new Vec2[0] };
    }

    public sealed class Road
    {
        public string Id, Name;
        public double Width;
        public Vec2[] Points;
        /// <summary>Чем покрыта (id из surfaces); null — утоптанная земля earth.</summary>
        public string Surface;
        /// <summary>Мост: русло под полотном не прорезается.</summary>
        public bool? Bridge;

        public Road Copy() => (Road)MemberwiseClone();

        public static Road FromJson(Json j) => new Road
        {
            Id = j["id"].AsString,
            Name = j["name"].AsString,
            Width = JsonGet.Num(j["width"]),
            Points = Vec2.ListFrom(j["points"]) ?? new Vec2[0],
            Surface = j["surface"].AsString,
            Bridge = JsonGet.OptBool(j["bridge"]),
        };

        public Json ToJson()
        {
            var o = Json.NewObject().Set("id", Id).Set("name", Name).Set("width", Width).Set("points", Vec2.ListToJson(Points));
            JsonGet.SetOpt(o, "surface", Surface);
            JsonGet.SetOpt(o, "bridge", Bridge);
            return o;
        }
    }

    public sealed class Solution
    {
        public string Text, Chain, Weapon;

        public static Solution FromJson(Json j) => new Solution { Text = j["text"].AsString, Chain = j["chain"].AsString, Weapon = j["weapon"].AsString };

        public Json ToJson()
        {
            var o = Json.NewObject().Set("text", Text);
            JsonGet.SetOpt(o, "chain", Chain);
            JsonGet.SetOpt(o, "weapon", Weapon);
            return o;
        }
    }

    public sealed class Passage
    {
        public Vec2 From, To;
        /// <summary>false — from или to в файле не пара [x, z] (проверка скажет).</summary>
        public bool Valid = true;
    }

    public sealed class AreaPoint
    {
        public string Id, Kind, Name, Note, Quest, On, Model;
        public Vec2 Pos;
        public List<Solution> Solutions;
        public Passage Passage;
        /// <summary>Поворот объекта, градусы против часовой; 0 — лицом на юг.</summary>
        public double? Rot;
        /// <summary>Своя высота основания объекта, м.</summary>
        public double? Y;

        public AreaPoint Copy() => (AreaPoint)MemberwiseClone();

        public static AreaPoint FromJson(Json j)
        {
            var p = new AreaPoint
            {
                Id = j["id"].AsString,
                Kind = j["kind"].AsString,
                Name = j["name"].AsString,
                Note = j["note"].AsString,
                Quest = j["quest"].AsString,
                On = j["on"].AsString,
                Model = j["model"].AsString,
                Pos = Vec2.From(j["pos"]),
                Rot = JsonGet.OptNum(j["rot"]),
                Y = JsonGet.OptNum(j["y"]),
            };
            if (j["solutions"].IsArray)
            {
                p.Solutions = new List<Solution>();
                foreach (var s in j["solutions"].Items) p.Solutions.Add(Solution.FromJson(s));
            }
            var pa = j["passage"];
            if (pa.IsObject) p.Passage = new Passage { From = Vec2.From(pa["from"]), To = Vec2.From(pa["to"]), Valid = pa["from"].IsArray && pa["to"].IsArray };
            return p;
        }

        public Json ToJson()
        {
            var o = Json.NewObject().Set("id", Id).Set("kind", Kind).Set("name", Name).Set("pos", Pos.ToJson());
            JsonGet.SetOpt(o, "note", Note);
            JsonGet.SetOpt(o, "quest", Quest);
            if (Solutions != null)
            {
                var a = Json.NewArray();
                foreach (var s in Solutions) a.Add(s.ToJson());
                o.Set("solutions", a);
            }
            if (Passage != null) o.Set("passage", Json.NewObject().Set("from", Passage.From.ToJson()).Set("to", Passage.To.ToJson()));
            JsonGet.SetOpt(o, "on", On);
            JsonGet.SetOpt(o, "model", Model);
            JsonGet.SetOpt(o, "rot", Rot);
            JsonGet.SetOpt(o, "y", Y);
            return o;
        }
    }

    /// <summary>Объект, поставленный руками (pos), или ряд одинаковых объектов вдоль ломаной (along + spacing).</summary>
    public sealed class Placed
    {
        public string Kind;
        public Vec2? Pos;
        public double? Rot;
        public Vec2[] Along;
        public double? Spacing;

        public Placed Copy() => (Placed)MemberwiseClone();

        public static Placed FromJson(Json j) => new Placed
        {
            Kind = j["kind"].AsString,
            Pos = j["pos"].IsArray ? Vec2.From(j["pos"]) : (Vec2?)null,
            Rot = JsonGet.OptNum(j["rot"]),
            Along = Vec2.ListFrom(j["along"]),
            Spacing = JsonGet.OptNum(j["spacing"]),
        };

        public Json ToJson()
        {
            var o = Json.NewObject().Set("kind", Kind);
            if (Pos.HasValue) o.Set("pos", Pos.Value.ToJson());
            JsonGet.SetOpt(o, "rot", Rot);
            if (Along != null) o.Set("along", Vec2.ListToJson(Along));
            JsonGet.SetOpt(o, "spacing", Spacing);
            return o;
        }
    }

    public sealed class Quest
    {
        public string Id, Name, Note;
        public List<string> Steps = new List<string>();

        public static Quest FromJson(Json j) => new Quest { Id = j["id"].AsString, Name = j["name"].AsString, Note = j["note"].AsString, Steps = JsonGet.Strings(j["steps"]) };
    }

    public sealed class AreaBase
    {
        public string Surface;
        public string ReliefName;
        public Relief Relief;
        public MinMax Height;
    }

    public sealed class AreaBorder
    {
        public double Width;
        public string Surface;
        public MinMax Height;
    }
}
