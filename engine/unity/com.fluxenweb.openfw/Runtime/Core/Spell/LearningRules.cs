// Откуда берутся блоки и готовые заклинания (data/magic/learning.json) — данные, проверка и состояние знаний мага
// (перенос типов и createLearningRules из src/spell/learning.ts; сами действия — Learning.cs).

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>Что даёт точка области: учёба у NPC или находка.</summary>
    public sealed class Gift
    {
        public string Point;
        public List<string> Blocks, Ready;
        public string Text;
    }

    public sealed class PeekRule
    {
        public string Enemy;
        public List<string> Blocks;
    }

    /// <summary>Открыть блок опытами: ровно одно из Makes (вещество), Uses (явление), Reaction (реакция с миром).</summary>
    public sealed class DiscoverRule
    {
        public string Block, Makes, Uses, Reaction;
        public double Times;
        public string Text;
    }

    public sealed class ReadySpell
    {
        public string Id, Name, Chain;
    }

    public sealed class LearningRules
    {
        public List<string> StartBlocks, StartReady;
        /// <summary>Как близко подойти к точке, м.</summary>
        public double VisitRadius;
        public List<Gift> Teach, Find;
        public double PeekTimes;
        public List<PeekRule> Peek;
        public List<DiscoverRule> Discover;
        /// <summary>Штраф готового заклинания, в котором есть незнакомые блоки.</summary>
        public SpellPenalty ReadyPenalty;
        public List<ReadySpell> Ready;

        /// <summary>Проверить learning.json: блоки, точки (area.json), враги (combat.json), готовые заклинания.</summary>
        public static LearningRules Create(Json raw, BlockBook book, IEnumerable<string> points, IEnumerable<string> enemies)
        {
            var c = new DataCheck();
            var pointSet = new HashSet<string>(points);
            var enemySet = new HashSet<string>(enemies);
            Json start = raw["start"], peek = raw["peek"], readyList = raw["ready"]["list"];
            var readyIds = new HashSet<string>(readyList.Items.Select(r => Js.Str(r["id"])));
            void Block(string id, string where) => c.Need(book.ById.ContainsKey(id), $"{where}: нет блока «{id}» в blocks.json");
            void NeedReady(string id, string where) => c.Need(readyIds.Contains(id), $"{where}: нет готового заклинания «{id}» в ready.list");

            var startBlocks = DataCheck.Strings(start["blocks"]);
            foreach (var b in startBlocks) Block(b, "start.blocks");
            foreach (var r in DataCheck.Strings(start["ready"])) NeedReady(r, "start.ready");
            c.Need(startBlocks.Any(b => book.Get(b)?.Stage == Stages.Energy), "start.blocks: нужна хотя бы одна энергия");
            c.Need(DataCheck.Gt(raw["visitRadius"], 0), "visitRadius: > 0");
            foreach (var kind in new[] { "teach", "find" })
            {
                foreach (var g in raw[kind]["list"].Items)
                {
                    var point = Js.Str(g["point"]);
                    c.Need(pointSet.Contains(point), $"{kind}: нет точки «{point}» в area.json");
                    foreach (var b in DataCheck.Strings(g["blocks"])) Block(b, $"{kind} {point}");
                    foreach (var r in DataCheck.Strings(g["ready"])) NeedReady(r, $"{kind} {point}");
                    c.Need(Js.Truthy(g["text"]), $"{kind} {point}: нужен text");
                }
            }
            c.Need(DataCheck.Ge(peek["times"], 1), "peek.times: ≥ 1");
            foreach (var p in peek["list"].Items)
            {
                var enemy = Js.Str(p["enemy"]);
                c.Need(enemySet.Contains(enemy), $"peek: нет врага «{enemy}» в combat.json");
                foreach (var b in DataCheck.Strings(p["blocks"])) Block(b, $"peek {enemy}");
            }
            foreach (var d in raw["discover"]["list"].Items) CheckDiscover(d, book, c);
            var pen = raw["ready"]["penalty"];
            c.Need(DataCheck.Gt(pen["powerMul"], 0) && DataCheck.Le(pen["powerMul"], 1), "ready.penalty.powerMul: от 0 до 1 (готовое слабее своего)");
            c.Need(DataCheck.Ge(pen["costMul"], 1), "ready.penalty.costMul: ≥ 1");
            c.Need(DataCheck.Ge(pen["stability"], 0) && DataCheck.Lt(pen["stability"], 1), "ready.penalty.stability: от 0 до 1");
            foreach (var r in readyList.Items)
                foreach (var t in Parse.Tokenize(Js.Str(r["chain"]))) Block(t.Id, $"ready {Js.Str(r["id"])}");

            // Каждый блок должен откуда-то браться — иначе он мёртвый.
            var sources = new HashSet<string>(startBlocks);
            foreach (var g in raw["teach"]["list"].Items.Concat(raw["find"]["list"].Items).Concat(peek["list"].Items)) sources.UnionWith(DataCheck.Strings(g["blocks"]));
            foreach (var d in raw["discover"]["list"].Items) sources.Add(Js.Str(d["block"]));
            foreach (var b in book.Blocks) c.Need(sources.Contains(b.Id), $"блок {b.Id}: его нигде не получить");
            c.ThrowIfAny("data/magic/learning.json");
            return Build(raw);
        }

        private static void CheckDiscover(Json d, BlockBook book, DataCheck c)
        {
            string id = Js.Str(d["block"]), makes = Js.Str(d["makes"]), uses = Js.Str(d["uses"]);
            c.Need(book.ById.ContainsKey(id), $"discover: нет блока «{id}» в blocks.json");
            c.Need(new[] { d["makes"], d["uses"], d["reaction"] }.Count(Js.Truthy) == 1, $"discover {id}: ровно одно из makes, uses, reaction");
            if (Js.Truthy(d["makes"])) c.Need(book.World.Materials.ContainsKey(makes), $"discover {id}: нет вещества «{makes}»");
            if (Js.Truthy(d["uses"])) c.Need(book.Get(uses)?.Stage == Stages.Phenomenon, $"discover {id}: «{uses}» — не явление");
            c.Need(DataCheck.Ge(d["times"], 1), $"discover {id}: times ≥ 1");
        }

        private static LearningRules Build(Json raw)
        {
            List<Gift> Gifts(string kind) => raw[kind]["list"].Items.Select(g => new Gift
            {
                Point = g["point"].AsString,
                Blocks = DataCheck.Strings(g["blocks"]),
                Ready = DataCheck.Strings(g["ready"]),
                Text = g["text"].AsString,
            }).ToList();
            var pen = raw["ready"]["penalty"];
            return new LearningRules
            {
                StartBlocks = DataCheck.Strings(raw["start"]["blocks"]),
                StartReady = DataCheck.Strings(raw["start"]["ready"]),
                VisitRadius = raw["visitRadius"].AsNumber,
                Teach = Gifts("teach"),
                Find = Gifts("find"),
                PeekTimes = raw["peek"]["times"].AsNumber,
                Peek = raw["peek"]["list"].Items.Select(p => new PeekRule { Enemy = p["enemy"].AsString, Blocks = DataCheck.Strings(p["blocks"]) }).ToList(),
                Discover = raw["discover"]["list"].Items.Select(d => new DiscoverRule
                {
                    Block = d["block"].AsString,
                    Makes = d["makes"].AsString,
                    Uses = d["uses"].AsString,
                    Reaction = d["reaction"].AsString,
                    Times = d["times"].AsNumber,
                    Text = d["text"].AsString,
                }).ToList(),
                ReadyPenalty = new SpellPenalty
                {
                    PowerMul = pen["powerMul"].AsNumber,
                    CostMul = pen["costMul"].AsNumber,
                    Stability = pen["stability"].AsNumber,
                    Text = pen["text"].AsString,
                },
                Ready = raw["ready"]["list"].Items.Select(r => new ReadySpell { Id = r["id"].AsString, Name = r["name"].AsString, Chain = r["chain"].AsString }).ToList(),
            };
        }
    }

    /// <summary>Что маг знает — кладётся в сохранение (ToJson/FromJson, тот же вид, что у веб-песочницы).</summary>
    public sealed class KnowledgeState
    {
        public List<string> Blocks = new List<string>();
        public List<string> Ready = new List<string>();
        /// <summary>Точки, где уже учился или нашёл (второй раз ничего не даёт).</summary>
        public List<string> Visited = new List<string>();
        /// <summary>Сколько раз видел блок в заклинаниях врагов.</summary>
        public Dictionary<string, int> Peeks = new Dictionary<string, int>();
        /// <summary>Счётчики опытов: по номеру правила discover.</summary>
        public Dictionary<string, int> Tries = new Dictionary<string, int>();

        public Json ToJson()
        {
            Json List(List<string> xs) => Json.Array(xs.Select(Json.Str));
            Json Counts(Dictionary<string, int> map)
            {
                var o = Json.NewObject();
                foreach (var kv in map) o.Set(kv.Key, kv.Value);
                return o;
            }
            return Json.NewObject().Set("blocks", List(Blocks)).Set("ready", List(Ready)).Set("visited", List(Visited)).Set("peeks", Counts(Peeks)).Set("tries", Counts(Tries));
        }

        public static KnowledgeState FromJson(Json j)
        {
            Dictionary<string, int> Counts(Json map) => DataCheck.NumberMap(map).ToDictionary(kv => kv.Key, kv => (int)kv.Value);
            return new KnowledgeState
            {
                Blocks = DataCheck.Strings(j["blocks"]),
                Ready = DataCheck.Strings(j["ready"]),
                Visited = DataCheck.Strings(j["visited"]),
                Peeks = Counts(j["peeks"]),
                Tries = Counts(j["tries"]),
            };
        }
    }
}
