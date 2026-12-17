// Книга блоков из data/magic/*.json (перенос createBlockBook из src/spell/book.ts).
// Сначала проверка (BookCheck) — все проблемы списком, потом сборка типизированных данных.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>Сырые файлы магии: blocks.json, rules.json, materials.json, stability.json.</summary>
    public sealed class RawMagic
    {
        public Json Blocks = Json.Undefined;
        public Json Rules = Json.Undefined;
        public Json Materials = Json.Undefined;
        public Json Stability = Json.Undefined;

        /// <summary>Из golden или теста: { blocks, rules, materials, stability }.</summary>
        public static RawMagic FromJson(Json raw) => new RawMagic
        {
            Blocks = raw["blocks"],
            Rules = raw["rules"],
            Materials = raw["materials"],
            Stability = raw["stability"],
        };

        public static RawMagic Read(DataFiles files) => new RawMagic
        {
            Blocks = files.Read("magic/blocks.json"),
            Rules = files.Read("magic/rules.json"),
            Materials = files.Read("magic/materials.json"),
            Stability = files.Read("magic/stability.json"),
        };
    }

    /// <summary>Ошибки данных магии — списком (Problems), текст — как в TS.</summary>
    public sealed class MagicDataException : Exception
    {
        public readonly IReadOnlyList<string> Problems;

        public MagicDataException(IReadOnlyList<string> problems)
            : base("Ошибки в data/magic:\n- " + string.Join("\n- ", problems))
        {
            Problems = problems;
        }

        /// <summary>Ошибки одного файла: where — «data/growth.json».</summary>
        public MagicDataException(string where, IReadOnlyList<string> problems)
            : base($"Ошибки в {where}:\n- " + string.Join("\n- ", problems))
        {
            Problems = problems;
        }
    }

    public static class Book
    {
        public const int PropMin = BookCheck.PropMin;
        public const int PropMax = BookCheck.PropMax;

        public static BlockBook Load(DataFiles files) => Create(RawMagic.Read(files));

        public static BlockBook Create(RawMagic raw)
        {
            var check = new BookCheck();
            check.CheckWorld(raw.Materials);
            check.CheckBlocks(raw.Blocks);
            check.CheckRules(raw.Rules);
            check.CheckStability(raw.Stability);
            check.CheckStagesPresent();
            if (check.Problems.Count > 0) throw new MagicDataException(check.Problems);

            var book = new BlockBook { World = BuildWorld(check, raw.Materials) };
            for (int code = 0; code < raw.Blocks["blocks"].Count; code++)
            {
                var b = BuildBlock(raw.Blocks["blocks"][code], code);
                book.Blocks.Add(b);
                book.ById[b.Id] = b;
            }
            book.Rules = BuildRules(raw.Rules);
            BuildStability(book, raw.Stability);
            return book;
        }

        private static double N(Json v) => v.AsNumber;
        private static double? OptN(Json v) => v.IsNumber ? v.AsNumber : (double?)null;
        private static string S(Json v) => v.IsString ? v.AsString : null;

        public static Props ToProps(Json obj)
        {
            var p = new Props();
            foreach (var kv in obj.Entries) p[kv.Key] = (int)kv.Value.AsNumber;
            return p;
        }

        private static Range ToRange(Json c) => new Range { Min = OptN(c["min"]), Max = OptN(c["max"]) };

        private static MagicWorld BuildWorld(BookCheck check, Json raw)
        {
            var w = new MagicWorld();
            foreach (var kv in check.WorldProps.Entries)
            {
                w.PropOrder.Add(kv.Key);
                w.Props[kv.Key] = new PropInfo
                {
                    Name = S(kv.Value["name"]),
                    Low = kv.Value["low"].Items.Select(Js.Str).ToArray(),
                    High = kv.Value["high"].Items.Select(Js.Str).ToArray(),
                };
            }
            foreach (var id in check.MaterialOrder)
            {
                var m = check.Materials[id];
                var mat = new Material { Id = id, Name = S(m["name"]), Props = ToProps(m["props"]) };
                foreach (var r in m["responses"].Items)
                {
                    var resp = new MaterialResponse { Becomes = S(r["becomes"]), Adds = S(r["adds"]), Removes = S(r["removes"]), Text = S(r["text"]) };
                    foreach (var c in r["when"].Entries)
                    {
                        resp.WhenOrder.Add(c.Key);
                        resp.When[c.Key] = ToRange(c.Value);
                    }
                    mat.Responses.Add(resp);
                }
                w.Materials[id] = mat;
            }
            foreach (var kv in check.Aspects.Entries)
            {
                var a = kv.Value;
                w.AspectOrder.Add(kv.Key);
                w.Aspects[kv.Key] = new Aspect
                {
                    Name = S(a["name"]),
                    Natural = a["natural"].AsBool,
                    Affinity = a["affinity"].IsArray ? a["affinity"].Items.Select(Js.Str).ToList() : null,
                    Material = S(a["material"]),
                    Adds = ToProps(a["adds"]),
                };
            }
            foreach (var x in raw["mixes"].Items)
                w.Mixes.Add(new Mix { A = S(x["of"][0]), B = S(x["of"][1]), Makes = S(x["makes"]), Adds = x["adds"].IsObject ? ToProps(x["adds"]) : null });
            foreach (var kv in check.States.Entries) w.States[kv.Key] = Js.Str(kv.Value);
            foreach (var k in raw["carry"].Items) w.Carry.Add(Js.Str(k));
            return w;
        }

        private static Block BuildBlock(Json j, int code)
        {
            var b = new Block
            {
                Id = S(j["id"]),
                Name = S(j["name"]),
                Stage = S(j["stage"]),
                Cost = N(j["cost"]),
                Text = S(j["text"]),
                Code = code,
                High = j["high"].AsBool,
                Source = S(j["source"]),
                Aspect = S(j["aspect"]),
                Kind = S(j["kind"]),
                Material = S(j["material"]),
                Shape = S(j["shape"]),
                Group = S(j["group"]),
                Aim = S(j["aim"]),
                Affects = S(j["affects"]),
                WeakName = S(j["weakName"]),
                Adds = S(j["adds"]),
                MetMul = j["metMul"].IsNumber ? j["metMul"].AsNumber : 0,
                MissMul = j["missMul"].IsNumber ? j["missMul"].AsNumber : 0,
                Delay = OptN(j["delay"]),
            };
            if (j["effect"].IsObject)
            {
                var e = j["effect"];
                b.Effect = new PhenomenonEffect { Props = e["props"].IsObject ? ToProps(e["props"]) : null, Motion = S(e["motion"]), Adds = S(e["adds"]) };
            }
            if (j["requires"].IsObject)
            {
                b.Requires = new Dictionary<string, Range>();
                foreach (var kv in j["requires"].Entries) b.Requires[kv.Key] = ToRange(kv.Value);
            }
            return b;
        }

        private static MagicRules BuildRules(Json r) => new MagicRules
        {
            Mana = new ManaRules { Default = N(r["mana"]["default"]), Min = N(r["mana"]["min"]), Max = N(r["mana"]["max"]) },
            Levels = new LevelRules { Min = N(r["levels"]["min"]), Max = N(r["levels"]["max"]) },
            Environment = new EnvironmentRules
            {
                PureBasePowerMul = N(r["environment"]["pureBasePowerMul"]),
                PureNearPowerMul = N(r["environment"]["pureNearPowerMul"]),
                NaturalNearCostMul = N(r["environment"]["naturalNearCostMul"]),
                NaturalAbsentCostMul = N(r["environment"]["naturalAbsentCostMul"]),
            },
            Power = new PowerRules
            {
                Base = N(r["power"]["base"]),
                ManaExp = N(r["power"]["manaExp"]),
                PerLevel = N(r["power"]["perLevel"]),
                WeakFloor = N(r["power"]["weakFloor"]),
                AffinityMul = N(r["power"]["affinityMul"]),
            },
            Scale = new ScaleRules { PerLevel = N(r["scale"]["perLevel"]), Floor = N(r["scale"]["floor"]) },
            Cost = new CostRules
            {
                PureCreateMul = N(r["cost"]["pureCreateMul"]),
                WeakenDiscountPerLevel = N(r["cost"]["weakenDiscountPerLevel"]),
                MaxDiscount = N(r["cost"]["maxDiscount"]),
            },
            Mastery = new MasteryBonus
            {
                PowerBonus = N(r["mastery"]["powerBonus"]),
                CostDiscount = N(r["mastery"]["costDiscount"]),
                SpeedBonus = N(r["mastery"]["speedBonus"]),
            },
            CastTime = new CastTimeRules { Base = N(r["castTime"]["base"]), PerBlock = N(r["castTime"]["perBlock"]) },
        };

        private static void BuildStability(BlockBook book, Json raw)
        {
            var p = raw["penalties"];
            book.Penalties = new StabilityRules
            {
                FreeBlocks = N(p["freeBlocks"]),
                PerBlock = N(p["perBlock"]),
                PerPositiveLevel = N(p["perPositiveLevel"]),
                PerNegativeLevel = N(p["perNegativeLevel"]),
                Unmastered = N(p["unmastered"]),
                WeakMage = N(p["weakMage"]),
                PureAbsent = N(p["pureAbsent"]),
                PerExtraManaStep = N(p["perExtraManaStep"]),
                PerWorldPhenomenon = N(p["perWorldPhenomenon"]),
                HighMinLevel = Js.ToNumber(p["high"]["minLevel"]),
                HighPerLevelBelow = N(p["high"]["perLevelBelow"]),
                HandsBusy = Js.ToNumber(p["hands"]["busy"]),
            };
            foreach (var kv in p["oddities"].Entries) book.Penalties.Oddities[kv.Key] = Js.ToNumber(kv.Value);
            foreach (var f in raw["failures"].Items)
            {
                book.Failures.Add(new FailureKind
                {
                    Id = S(f["id"]),
                    Name = S(f["name"]),
                    Weight = N(f["weight"]),
                    Needs = f["needs"].Items.Select(Js.Str).ToList(),
                    PowerMul = N(f["powerMul"]),
                    CostMul = OptN(f["costMul"]),
                    Text = S(f["text"]),
                });
            }
        }
    }
}
