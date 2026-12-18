// Как магия меняет мир — данные (data/effects.json) и их проверка; перенос начала src/world/effects.ts.
// Правила — GroundMagic.cs.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Как состояние ползёт к соседним клеткам.</summary>
    public sealed class Spread
    {
        /// <summary>Куда: клетки и объекты хотя бы с одной из этих меток.</summary>
        public List<string> Into;
        /// <summary>Как часто пробует, с; вероятность перейти на соседа за попытку.</summary>
        public double Every, Chance;
        /// <summary>На сколько клеток дальше места попадания может уйти.</summary>
        public int Steps;
    }

    /// <summary>Что место делает с тем, кто на нём стоит: урон в секунду и состояние (null — нет).</summary>
    public sealed class Harm
    {
        public double Dps;
        public string Adds;
    }

    public sealed class WorldStateDef
    {
        public string Id, Name;
        /// <summary>Реакции, которые создают состояние.</summary>
        public List<string> From;
        /// <summary>Какие метки места добавляет и снимает.</summary>
        public List<string> Add, Remove;
        public double Duration;
        /// <summary>Во что переходит; null — место снова как было.</summary>
        public string Then;
        /// <summary>Метки заклинания, которые снимают состояние; метки места, на котором оно не держится.</summary>
        public List<string> EndsWith, BlockedBy;
        /// <summary>Держит героя над водой.</summary>
        public bool Holds;
        /// <summary>null — не ползёт.</summary>
        public Spread Spread;
        /// <summary>null — безвредно.</summary>
        public Harm Harm;
        public string Color;
        public bool Glow;

        public static WorldStateDef FromJson(Json j)
        {
            var s = new WorldStateDef
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                From = JsonGet.Strings(j["from"]),
                Add = JsonGet.Strings(j["add"]),
                Remove = JsonGet.Strings(j["remove"]),
                Duration = JsonGet.Num(j["duration"]),
                Then = j["then"].AsString,
                EndsWith = JsonGet.Strings(j["endsWith"]),
                BlockedBy = JsonGet.Strings(j["blockedBy"]),
                Holds = j["holds"].AsBool,
                Color = j["color"].AsString,
                Glow = j["glow"].AsBool,
            };
            var sp = j["spread"];
            if (sp.IsObject) s.Spread = new Spread { Into = JsonGet.Strings(sp["into"]), Every = JsonGet.Num(sp["every"]), Chance = JsonGet.Num(sp["chance"]), Steps = (int)JsonGet.Num(sp["steps"]) };
            var h = j["harm"];
            if (h.IsObject) s.Harm = new Harm { Dps = JsonGet.Num(h["dps"]), Adds = h["adds"].AsString };
            return s;
        }
    }

    /// <summary>Форма попадания: круг (Radius) или полоса вдоль направления от мага (Length × Width).</summary>
    public sealed class ShapeDef
    {
        public double? Radius, Length, Width;

        public static ShapeDef FromJson(Json j) => new ShapeDef { Radius = JsonGet.OptNum(j["radius"]), Length = JsonGet.OptNum(j["length"]), Width = JsonGet.OptNum(j["width"]) };
    }

    public sealed class EffectsParams
    {
        /// <summary>Клетка земли, м; шаг расчёта, с.</summary>
        public double Cell, Tick;
        public int Seed;
        public Dictionary<string, ShapeDef> Shapes = new Dictionary<string, ShapeDef>();
        /// <summary>Состояние объекта, у которого кончилась прочность.</summary>
        public string Broken;
        public List<WorldStateDef> States = new List<WorldStateDef>();

        /// <summary>Форма по geometry заклинания; нет своей строки — default.</summary>
        public ShapeDef Shape(string geometry) => geometry != null && Shapes.TryGetValue(geometry, out var s) ? s : Shapes["default"];

        public static EffectsParams FromJson(Json j)
        {
            var e = new EffectsParams { Cell = JsonGet.Num(j["cell"]), Tick = JsonGet.Num(j["tick"]), Seed = (int)JsonGet.Num(j["seed"]), Broken = j["broken"].AsString };
            foreach (var kv in j["shapes"].Entries) if (kv.Value.IsObject) e.Shapes[kv.Key] = ShapeDef.FromJson(kv.Value);
            foreach (var s in j["states"].Items) e.States.Add(WorldStateDef.FromJson(s));
            return e;
        }
    }

    /// <summary>Проверка data/effects.json: те же слова и порядок, что validateEffects. Пустой список — всё в порядке.</summary>
    public static class EffectsCheck
    {
        private static bool Pos(Json v) => v.IsNumber && v.AsNumber > 0;

        /// <summary>Цвет в виде #rrggbb.</summary>
        internal static bool IsColor(Json v)
        {
            var s = v.AsString;
            if (s == null || s.Length != 7 || s[0] != '#') return false;
            for (int i = 1; i < 7; i++) if (!Uri.IsHexDigit(s[i])) return false;
            return true;
        }

        public static List<string> Validate(Json e, IEnumerable<string> reactionIds, IEnumerable<string> knownTags, PropsParams pp = null)
        {
            var c = new DataCheck();
            var reactions = new HashSet<string>(reactionIds);
            var tags = new HashSet<string>(knownTags);
            var ids = new HashSet<string>();
            foreach (var s in e["states"].Items) ids.Add(Js.Str(s["id"]));
            c.Need(Pos(e["cell"]), "cell должен быть > 0");
            c.Need(Pos(e["tick"]), "tick должен быть > 0");
            c.Need(Js.Truthy(e["shapes"]["default"]), "shapes: нужна строка default");
            foreach (var kv in e["shapes"].Entries)
            {
                if (kv.Key.StartsWith("_", StringComparison.Ordinal)) continue;
                var s = kv.Value;
                bool strip = !s["length"].IsUndefined || !s["width"].IsUndefined;
                c.Need(strip ? Pos(s["length"]) && Pos(s["width"]) : Pos(s["radius"]), $"shapes.{kv.Key}: нужен radius > 0 или length и width > 0");
            }
            c.Need(ids.Contains(Js.Str(e["broken"])), $"broken: нет состояния {Js.Str(e["broken"])}");
            var seen = new HashSet<string>();
            var fromSeen = new Dictionary<string, string>();
            foreach (var s in e["states"].Items) CheckState(c, s, ids, seen, fromSeen, reactions, tags);
            if (pp == null) return c.Problems;
            foreach (var k in pp.Kinds)
            {
                if (k.Becomes == null) continue;
                foreach (var b in k.Becomes) c.Need(ids.Contains(b.Key), $"вид {k.Id}: becomes — нет состояния {b.Key} в effects.json");
            }
            return c.Problems;
        }

        private static void CheckState(DataCheck c, Json s, HashSet<string> ids, HashSet<string> seen, Dictionary<string, string> fromSeen, HashSet<string> reactions, HashSet<string> tags)
        {
            string id = Js.Str(s["id"]);
            string where = $"состояние {id}";
            c.Need(seen.Add(id), $"{where}: id повторяется");
            c.Need(Js.Truthy(s["name"]), $"{where}: нет name");
            c.Need(Pos(s["duration"]), $"{where}: duration должен быть > 0");
            if (Js.Truthy(s["then"])) c.Need(ids.Contains(Js.Str(s["then"])), $"{where}: then — нет состояния {Js.Str(s["then"])}");
            c.Need(IsColor(s["color"]), $"{where}: цвет в виде #rrggbb");
            foreach (var r in JsonGet.Strings(s["from"]))
            {
                c.Need(reactions.Contains(r), $"{where}: from — нет реакции {r} в reactions.json");
                if (fromSeen.TryGetValue(r, out var other)) c.Add($"{where}: реакция {r} уже даёт состояние {other}");
                fromSeen[r] = id;
            }
            var harm = s["harm"];
            if (Js.Truthy(harm)) c.Need(DataCheck.Ge(harm["dps"], 0), $"{where}: harm.dps должен быть ≥ 0");
            var sp = s["spread"];
            var all = new List<string>();
            foreach (var list in new[] { s["add"], s["remove"], s["endsWith"], s["blockedBy"], sp["into"] }) all.AddRange(JsonGet.Strings(list));
            if (Js.Truthy(harm["adds"])) all.Add(Js.Str(harm["adds"]));
            foreach (var t in all) c.Need(tags.Contains(t), $"{where}: неизвестная метка {t} (нет в tags.json)");
            if (!Js.Truthy(sp)) return;
            c.Need(
                Pos(sp["every"]) && DataCheck.Ge(sp["chance"], 0) && DataCheck.Le(sp["chance"], 1) && sp["steps"].IsInteger && sp["steps"].AsNumber >= 0,
                $"{where}: spread — every > 0, chance 0..1, steps — целое ≥ 0");
        }
    }
}
