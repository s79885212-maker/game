// Результаты C#-ядра → JSON того же вида, что пишет tools/golden/serialize.ts (поля менять вместе).
// И обратно: опции каста и окружение из golden → типы C#.

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public static class GoldenView
    {
        private static Json Str(string s) => s == null ? Json.Null : Json.Str(s);
        private static Json Strings(IEnumerable<string> list) => Json.Array(list.Select(Json.Str));
        private static Json Ints(IEnumerable<int> list) => Json.Array(list.Select(i => Json.Num(i)));

        public static Json Props(Props p)
        {
            var o = Json.NewObject();
            foreach (var kv in p.Entries) o.Set(kv.Key, kv.Value);
            return o;
        }

        public static Json Placed(Placed p)
        {
            var o = Json.NewObject().Set("id", p.Block.Id).Set("index", p.Index);
            if (p.Amount != null) o.Set("amount", p.Amount.Value);
            return o;
        }

        private static Json PlacedList(IEnumerable<Placed> list) => Json.Array(list.Select(Placed));

        public static Json Step(Step s)
        {
            var o = Json.NewObject().Set("kind", s.KindName);
            switch (s.Kind)
            {
                case StepKind.Energy: return o.Set("energy", Placed(s.Energy));
                case StepKind.Object: return o.Set("objects", PlacedList(s.Objects)).Set("modifiers", PlacedList(s.Modifiers));
                case StepKind.Phenomenon: return o.Set("phenomenon", Placed(s.Phenomenon)).Set("amplifiers", PlacedList(s.Amplifiers));
                default: return o.Set("direction", Placed(s.Direction));
            }
        }

        public static Json Oddity(Oddity x)
        {
            var o = Json.NewObject().Set("code", x.Code).Set("at", Ints(x.At)).Set("text", x.Text);
            if (x.Fix != null) o.Set("fix", x.Fix);
            return o;
        }

        public static Json Parsed(ParsedSpell s) => Json.NewObject()
            .Set("text", s.Text)
            .Set("canonical", s.Canonical)
            .Set("placed", PlacedList(s.Placed))
            .Set("steps", Json.Array(s.Steps.Select(Step)))
            .Set("conditions", PlacedList(s.Conditions))
            .Set("mana", s.Mana)
            .Set("oddities", Json.Array(s.Oddities.Select(Oddity)))
            .Set("describe", Parse.DescribeSteps(s));

        public static Json Thing(Thing t) => Json.NewObject()
            .Set("id", t.Id)
            .Set("origin", t.Origin)
            .Set("material", Str(t.Material))
            .Set("shape", Str(t.Shape))
            .Set("props", Props(t.Props))
            .Set("states", Strings(t.States))
            .Set("motion", Str(t.Motion))
            .Set("aim", Str(t.Aim))
            .Set("pending", Props(t.Pending));

        public static Json Event(SpellEvent e) => Json.NewObject()
            .Set("step", e.Step)
            .Set("at", e.At)
            .Set("things", Strings(e.Things))
            .Set("inFlight", e.InFlight)
            .Set("text", e.Text);

        public static Json RunView(SpellRun r) => Json.NewObject()
            .Set("energy", Json.Array(r.Energy.Select(e => Json.NewObject().Set("id", e.Block.Id).Set("mana", e.Mana).Set("costMul", e.CostMul).Set("powerMul", e.PowerMul))))
            .Set("things", Json.Array(r.Things.Select(Thing)))
            .Set("events", Json.Array(r.Events.Select(Event)))
            .Set("oddities", Json.Array(r.Oddities.Select(Oddity)));

        private static Json Parts(IEnumerable<Part> parts) => Json.Array(parts.Select(p => Json.NewObject().Set("text", p.Text).Set("value", p.Value)));

        public static Json CastView(SpellCast c) => Json.NewObject()
            .Set("cost", c.Cost)
            .Set("costParts", Parts(c.CostParts))
            .Set("power", c.Power)
            .Set("powerParts", Parts(c.PowerParts))
            .Set("phenomena", Json.Array(c.Phenomena.Select(p => Json.NewObject()
                .Set("at", p.At).Set("id", p.Id).Set("name", p.Name).Set("power", p.Power).Set("size", p.Size).Set("duration", p.Duration))))
            .Set("condition", c.Condition == null
                ? Json.Null
                : Json.NewObject().Set("blocks", Strings(c.Condition.Blocks.Select(b => b.Id))).Set("metMul", c.Condition.MetMul).Set("missMul", c.Condition.MissMul))
            .Set("stability", c.Stability)
            .Set("stabilityParts", Parts(c.StabilityParts))
            .Set("castTime", c.CastTime)
            .Set("failChance", c.FailChance)
            .Set("fizzled", c.Fizzled)
            .Set("failure", c.Failure == null ? Json.Null : Json.NewObject().Set("kind", c.Failure.Kind.Id).Set("text", c.Failure.Text));

        // --- golden → C# ---

        private static double? OptNum(Json v) => v.IsNumber ? v.AsNumber : (double?)null;
        private static List<string> OptStrings(Json v) => v.IsArray ? v.Items.Select(Js.Str).ToList() : null;

        public static CastEnv Env(Json j) => new CastEnv { Near = OptStrings(j["near"]), Absent = OptStrings(j["absent"]) };

        public static CastOptions Options(Json j)
        {
            var o = new CastOptions
            {
                Env = j["env"].IsObject ? Env(j["env"]) : null,
                Mastery = OptNum(j["mastery"]),
                Control = OptNum(j["control"]),
                Available = OptNum(j["available"]),
                Seed = OptNum(j["seed"]),
                Level = OptNum(j["level"]),
            };
            var p = j["penalty"];
            if (p.IsObject)
                o.Penalty = new SpellPenalty { PowerMul = p["powerMul"].AsNumber, CostMul = p["costMul"].AsNumber, Stability = p["stability"].AsNumber, Text = p["text"].AsString };
            var g = j["gear"];
            if (g.IsObject)
            {
                o.Gear = new CastGear { BusyHands = g["busyHands"].AsString };
                foreach (var it in g["items"].Items)
                {
                    o.Gear.Items.Add(new MageItem
                    {
                        Id = it["id"].AsString,
                        Name = it["name"].AsString,
                        Kind = it["kind"].AsString,
                        Hands = it["hands"].AsNumber,
                        Stability = it["stability"].AsNumber,
                        Control = it["control"].AsNumber,
                        Mana = it["mana"].AsNumber,
                        Aspect = it["aspect"].AsString,
                        AspectPower = it["aspectPower"].AsNumber,
                        Text = it["text"].AsString,
                    });
                }
            }
            return o;
        }

        public static ConditionTarget Target(Json j) => new ConditionTarget
        {
            Props = j["props"].IsObject ? Book.ToProps(j["props"]) : null,
            StillThere = j["stillThere"].IsBool ? j["stillThere"].AsBool : (bool?)null,
        };
    }
}
