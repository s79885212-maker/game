// Получение блоков и готовые заклинания (перенос src/spell/learning.ts, этап М8, vision §13, §15).
//
// Маг начинает с горстки блоков, остальные находит, учит у NPC, подсматривает у врагов-магов или открывает опытами.
// Своё заклинание собирается только из известных блоков; готовое кастуется и с незнакомыми, но слабее
// (LearningRules.ReadyPenalty → CastOptions.Penalty).

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace OpenFW.Spell
{
    /// <summary>Что маг только что узнал — для сообщений.</summary>
    public sealed class Learned
    {
        public List<string> Blocks = new List<string>();
        public List<string> Ready = new List<string>();
        public List<string> Text = new List<string>();
    }

    /// <summary>Что случилось при касте — для опытов.</summary>
    public sealed class CastFacts
    {
        /// <summary>Вещества, которые получились.</summary>
        public List<string> Made = new List<string>();
        /// <summary>Явления заклинания (id блоков).</summary>
        public List<string> Used = new List<string>();
        /// <summary>Реакции с миром (id из reactions.json).</summary>
        public List<string> Reactions = new List<string>();
    }

    public static class Learning
    {
        private static readonly List<string> None = new List<string>();

        public static KnowledgeState New(LearningRules rules) => new KnowledgeState { Blocks = rules.StartBlocks.ToList(), Ready = rules.StartReady.ToList() };

        /// <summary>Всё сразу — для полигона, где опыты без прогресса.</summary>
        public static KnowledgeState All(LearningRules rules, BlockBook book) =>
            new KnowledgeState { Blocks = book.Blocks.Select(b => b.Id).ToList(), Ready = rules.Ready.Select(r => r.Id).ToList() };

        private static void Learn(KnowledgeState k, Learned out_, List<string> blocks, List<string> ready, string text)
        {
            var nb = blocks.Where(b => !k.Blocks.Contains(b)).ToList();
            var nr = ready.Where(r => !k.Ready.Contains(r)).ToList();
            k.Blocks.AddRange(nb);
            k.Ready.AddRange(nr);
            out_.Blocks.AddRange(nb);
            out_.Ready.AddRange(nr);
            if (!string.IsNullOrEmpty(text) && nb.Count + nr.Count > 0) out_.Text.Add(text);
        }

        /// <summary>Маг пришёл к точке: учёба у NPC и находки. Второй раз — ничего.</summary>
        public static Learned Visit(KnowledgeState k, string point, LearningRules rules)
        {
            var out_ = new Learned();
            if (k.Visited.Contains(point)) return out_;
            var gifts = rules.Teach.Concat(rules.Find).Where(g => g.Point == point).ToList();
            if (gifts.Count == 0) return out_;
            k.Visited.Add(point);
            foreach (var g in gifts) Learn(k, out_, g.Blocks, g.Ready, g.Text);
            return out_;
        }

        /// <summary>Прибавить к счётчику и вернуть новое значение.</summary>
        private static int Tick(Dictionary<string, int> map, string key) => map[key] = (map.TryGetValue(key, out var n) ? n : 0) + 1;

        /// <summary>Враг-маг колдует chain: каждый блок, который у него можно подсмотреть, засчитывается.</summary>
        public static Learned Peek(KnowledgeState k, string enemy, string chain, LearningRules rules)
        {
            var out_ = new Learned();
            var ids = new HashSet<string>(Parse.Tokenize(chain).Select(t => t.Id));
            foreach (var p in rules.Peek.Where(x => x.Enemy == enemy))
            {
                foreach (var b in p.Blocks)
                {
                    if (!ids.Contains(b) || k.Blocks.Contains(b)) continue;
                    if (Tick(k.Peeks, b) >= rules.PeekTimes) Learn(k, out_, new List<string> { b }, None, $"Подсмотрено у врага: {b}");
                }
            }
            return out_;
        }

        /// <summary>После каста: опыты, которые открывают блоки сами.</summary>
        public static Learned Experiment(KnowledgeState k, CastFacts facts, LearningRules rules)
        {
            var out_ = new Learned();
            bool Has(List<string> list, string id) => !string.IsNullOrEmpty(id) && list.Contains(id);
            for (int i = 0; i < rules.Discover.Count; i++)
            {
                var d = rules.Discover[i];
                if (k.Blocks.Contains(d.Block)) continue;
                if (!Has(facts.Made, d.Makes) && !Has(facts.Used, d.Uses) && !Has(facts.Reactions, d.Reaction)) continue;
                if (Tick(k.Tries, i.ToString(CultureInfo.InvariantCulture)) >= d.Times) Learn(k, out_, new List<string> { d.Block }, None, d.Text);
            }
            return out_;
        }

        /// <summary>Каких блоков цепочки маг не знает — своё заклинание с ними не собрать.</summary>
        public static List<string> Unknown(KnowledgeState k, string chain, BlockBook book) =>
            Parse.Tokenize(chain).Select(t => t.Id).Distinct().Where(id => book.ById.ContainsKey(id) && !k.Blocks.Contains(id)).ToList();

        /// <summary>Готовое заклинание по id, если маг его имеет; иначе null.</summary>
        public static ReadySpell Ready(KnowledgeState k, string id, LearningRules rules) => k.Ready.Contains(id) ? rules.Ready.Find(r => r.Id == id) : null;

        /// <summary>Как получить блок — подсказка в гримуаре у закрытого блока.</summary>
        public static List<string> HowToGet(string block, LearningRules rules, Func<string, string> pointName, Func<string, string> enemyName)
        {
            var out_ = new List<string>();
            out_.AddRange(rules.Teach.Where(g => g.Blocks.Contains(block)).Select(g => $"научит: {pointName(g.Point)}"));
            out_.AddRange(rules.Find.Where(g => g.Blocks.Contains(block)).Select(g => $"найти: {pointName(g.Point)}"));
            out_.AddRange(rules.Peek.Where(p => p.Blocks.Contains(block)).Select(p => $"подсмотреть: {enemyName(p.Enemy)} ({Calc.N(rules.PeekTimes)} раза)"));
            out_.AddRange(rules.Discover.Where(d => d.Block == block).Select(d => $"открыть самому: {d.Text}"));
            return out_;
        }
    }
}
