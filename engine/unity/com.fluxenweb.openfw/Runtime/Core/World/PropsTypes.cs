// Объекты мира (data/props.json) — типы src/world/props.ts: виды объектов из простых фигур, правила россыпи,
// и сам объект в мире (Prop).

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    /// <summary>Фигура объекта. Size — [ширина по x, высота, глубина по z]; Y — низ над землёй; X, Z — сдвиг.</summary>
    public sealed class PropPart
    {
        public string Shape, Color;
        public double[] Size;
        public double? X, Y, Z;
        /// <summary>Свечение 0..1 (огонь, кристаллы).</summary>
        public double? Glow;

        public static PropPart FromJson(Json j)
        {
            var part = new PropPart
            {
                Shape = j["shape"].AsString,
                Color = j["color"].AsString,
                X = JsonGet.OptNum(j["x"]),
                Y = JsonGet.OptNum(j["y"]),
                Z = JsonGet.OptNum(j["z"]),
                Glow = JsonGet.OptNum(j["glow"]),
            };
            if (j["size"].IsArray)
            {
                part.Size = new double[j["size"].Count];
                for (int i = 0; i < part.Size.Length; i++) part.Size[i] = JsonGet.Num(j["size"][i]);
            }
            return part;
        }
    }

    public sealed class WebLod
    {
        public string Model;
        public double From;
    }

    public sealed class PropKind
    {
        public string Id, Name, Model, WebModel, ModelFit;
        public List<string> Tags = new List<string>();
        /// <summary>Радиус «твёрдой» части (ствол, валун), м. 0 — проходим и не ловит заклинания.</summary>
        public double Radius;
        /// <summary>Разброс размера при россыпи: [мин, макс].</summary>
        public MinMax Scale;
        public List<PropPart> Parts = new List<PropPart>();
        /// <summary>Во что объект превращается в состоянии (id состояния → id вида, "" — объекта нет). Порядок — как в файле.</summary>
        public List<KeyValuePair<string, string>> Becomes;
        public double? Hp, Climb, ModelYaw;
        public List<WebLod> WebLods;

        /// <summary>Высота вида (верх самой высокой фигуры) при размере 1 — kindHeight.</summary>
        public double Height
        {
            get
            {
                double h = double.NegativeInfinity;
                foreach (var p in Parts) h = System.Math.Max(h, (p.Y ?? 0) + (p.Size != null && p.Size.Length > 1 ? p.Size[1] : double.NaN));
                return h;
            }
        }

        public static PropKind FromJson(Json j)
        {
            var k = new PropKind
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Model = j["model"].AsString,
                WebModel = j["webModel"].AsString,
                ModelFit = j["modelFit"].AsString,
                Tags = JsonGet.Strings(j["tags"]),
                Radius = JsonGet.Num(j["radius"]),
                Scale = j["scale"].IsArray ? MinMax.From(j["scale"]) : new MinMax(double.NaN, double.NaN),
                Hp = JsonGet.OptNum(j["hp"]),
                Climb = JsonGet.OptNum(j["climb"]),
                ModelYaw = JsonGet.OptNum(j["modelYaw"]),
            };
            foreach (var p in j["parts"].Items) k.Parts.Add(PropPart.FromJson(p));
            if (j["becomes"].IsObject)
            {
                k.Becomes = new List<KeyValuePair<string, string>>();
                foreach (var kv in j["becomes"].Entries) k.Becomes.Add(new KeyValuePair<string, string>(kv.Key, kv.Value.AsString));
            }
            if (j["webLods"].IsArray)
            {
                k.WebLods = new List<WebLod>();
                foreach (var l in j["webLods"].Items) k.WebLods.Add(new WebLod { Model = l["model"].AsString, From = JsonGet.Num(l["from"]) });
            }
            return k;
        }
    }

    /// <summary>Правило россыпи на поверхности: клетка (в ней не больше одного объекта) и вид → вероятность на клетку.</summary>
    public sealed class ScatterRule
    {
        public string Surface;
        public double Cell;
        /// <summary>Вид → вероятность, в порядке файла (порядок важен для выбора вида).</summary>
        public List<KeyValuePair<string, double>> Items = new List<KeyValuePair<string, double>>();
    }

    /// <summary>Один вид в рощице: сколько штук, на каком кольце (доли радиуса) и какой доли разброса размера.</summary>
    public sealed class GroveItem
    {
        public string Kind;
        public int CountMin, CountMax;
        public double RingFrom, RingTo;
        public double SizeFrom = 0, SizeTo = 1;
    }

    /// <summary>Тип рощицы (props.json → groveTypes): где уместна (where) и из чего состоит (items).</summary>
    public sealed class GroveType
    {
        public string Id, Name;
        public double Weight, Radius;
        public double? Water, Rise, MaxSlope, MinSlope;
        public List<GroveItem> Items = new List<GroveItem>();

        public static GroveType FromJson(Json j)
        {
            var w = j["where"];
            var g = new GroveType
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Weight = JsonGet.Num(j["weight"]),
                Radius = JsonGet.Num(j["radius"]),
                Water = w.IsObject ? JsonGet.OptNum(w["water"]) : null,
                Rise = w.IsObject ? JsonGet.OptNum(w["rise"]) : null,
                MaxSlope = w.IsObject ? JsonGet.OptNum(w["maxSlope"]) : null,
                MinSlope = w.IsObject ? JsonGet.OptNum(w["minSlope"]) : null,
            };
            foreach (var it in j["items"].Items)
            {
                var item = new GroveItem
                {
                    Kind = it["kind"].AsString,
                    CountMin = (int)JsonGet.Num(it["count"][0]),
                    CountMax = (int)JsonGet.Num(it["count"][1]),
                    RingFrom = JsonGet.Num(it["ring"][0]),
                    RingTo = JsonGet.Num(it["ring"][1]),
                };
                if (it["size"].IsArray)
                {
                    item.SizeFrom = JsonGet.Num(it["size"][0]);
                    item.SizeTo = JsonGet.Num(it["size"][1]);
                }
                g.Items.Add(item);
            }
            return g;
        }
    }

    /// <summary>Рощицы на поверхности: сетка Cell×Cell, в клетке не больше одной (Chance × пятна clumps).</summary>
    public sealed class GroveRule
    {
        public string Surface;
        public double Cell, Chance;
        public List<string> Types = new List<string>();
    }

    public sealed class PropsParams
    {
        public int Seed;
        public double Budget;
        public double HeroRadius;
        public List<PropKind> Kinds = new List<PropKind>();
        /// <summary>Поверхность → правило россыпи, в порядке файла (номер правила входит в seed).</summary>
        public List<ScatterRule> Scatter = new List<ScatterRule>();
        /// <summary>Поверхность → рощицы, в порядке файла (номер правила входит в seed).</summary>
        public List<GroveRule> Groves = new List<GroveRule>();
        public List<GroveType> GroveTypes = new List<GroveType>();
        public double ClumpScale, ClumpStrength;
        public double ClearRoadMargin, ClearPointRadius, ClearMaxSlope, ClearWaterMargin;
        public List<string> ClearZones = new List<string>();

        public static PropsParams FromJson(Json j)
        {
            var c = j["clear"];
            var p = new PropsParams
            {
                Seed = (int)JsonGet.Num(j["seed"]),
                Budget = JsonGet.Num(j["budget"]),
                HeroRadius = JsonGet.Num(j["heroRadius"]),
                ClumpScale = JsonGet.Num(j["clumps"]["scale"]),
                ClumpStrength = JsonGet.Num(j["clumps"]["strength"]),
                ClearRoadMargin = JsonGet.Num(c["roadMargin"]),
                ClearPointRadius = JsonGet.Num(c["pointRadius"]),
                ClearMaxSlope = JsonGet.Num(c["maxSlope"]),
                ClearWaterMargin = JsonGet.Num(c["waterMargin"]),
                ClearZones = JsonGet.Strings(c["zones"]),
            };
            foreach (var k in j["kinds"].Items) p.Kinds.Add(PropKind.FromJson(k));
            foreach (var kv in j["scatter"].Entries)
            {
                var rule = new ScatterRule { Surface = kv.Key, Cell = JsonGet.Num(kv.Value["cell"]) };
                foreach (var it in kv.Value["items"].Entries) rule.Items.Add(new KeyValuePair<string, double>(it.Key, JsonGet.Num(it.Value)));
                p.Scatter.Add(rule);
            }
            if (j["groves"].IsObject)
            {
                foreach (var kv in j["groves"].Entries)
                {
                    p.Groves.Add(new GroveRule
                    {
                        Surface = kv.Key,
                        Cell = JsonGet.Num(kv.Value["cell"]),
                        Chance = JsonGet.Num(kv.Value["chance"]),
                        Types = JsonGet.Strings(kv.Value["types"]),
                    });
                }
            }
            if (j["groveTypes"].IsArray) foreach (var g in j["groveTypes"].Items) p.GroveTypes.Add(GroveType.FromJson(g));
            return p;
        }

        public static PropsParams Parse(string text) => FromJson(JsonReader.Parse(text));
    }

    /// <summary>Один объект в мире. X, Z — координаты области, Y — высота основания, Rot — радианы против часовой.</summary>
    public sealed class Prop
    {
        public string Kind;
        public double X, Z, Y, Rot, Scale;
        /// <summary>"point", "placed" или "scatter".</summary>
        public string From;
        /// <summary>id точки, если объект стоит на точке.</summary>
        public string Point;

        public Json ToJson()
        {
            var o = Json.NewObject().Set("kind", Kind).Set("x", X).Set("z", Z).Set("y", Y).Set("rot", Rot).Set("scale", Scale).Set("from", From);
            JsonGet.SetOpt(o, "point", Point);
            return o;
        }
    }
}
