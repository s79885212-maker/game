// Гримуар без движка (перенос логики web/grimoire.js, этап М7–М8): сборка заклинания из блоков, сохранённые заклинания и части,
// слоты быстрого каста, что маг знает (блоки открываются по ходу игры) и сохранение в Json.
// Здесь только правила и состояние; нарисовать их — дело Game/GrimoireView.cs (в песочнице — сам grimoire.js).
// Ничего не бросает на ввод игрока: незнакомый блок, чужой номер, пустое имя — просто «нет».
using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>Сохранённое заклинание или часть без энергии (её вставляют в другие заклинания).</summary>
    public sealed class SavedSpell
    {
        public string Name, Chain;
        public bool Part;
    }

    /// <summary>Что лежит в слоте быстрого каста. Ready — готовое (свиток): колдуется и с незнакомыми блоками, но слабее.</summary>
    public sealed class SlotSpell
    {
        public string Name, Chain;
        public bool Ready;
    }

    /// <summary>Ряд палитры: ступень рецепта и её блоки.</summary>
    public sealed class PaletteRow
    {
        public string Stage, Name;
        public List<Block> Blocks = new List<Block>();
    }

    public enum AddResult { Added, Locked, NoSuchBlock }

    public sealed class Grimoire
    {
        /// <summary>Ступени в порядке палитры и их названия (как в песочнице).</summary>
        public static readonly string[][] StageNames =
        {
            new[] { Stages.Energy, "Энергия" }, new[] { Stages.Object, "Объект" }, new[] { Stages.Phenomenon, "Явление" },
            new[] { Stages.Direction, "Направление" }, new[] { Stages.Amplifier, "Усилитель" }, new[] { Stages.Modifier, "Модификатор" },
            new[] { Stages.Condition, "Условие" },
        };

        /// <summary>С чего начинается сборка, пока ничего не сохранено (как в песочнице).</summary>
        public const string StartChain = "MOIST:10-WATER-ORB-COOL-THROW-FORWARD";
        // Имя заклинания без имени — не длиннее.
        const int NameLength = 40;

        private readonly BlockBook _book;
        private readonly LearningRules _rules;

        public List<Token> Tokens { get; private set; }
        public KnowledgeState Know { get; private set; }
        public List<SavedSpell> Saved { get; } = new List<SavedSpell>();
        public SlotSpell[] Slots { get; }
        /// <summary>Какой источник энергии показан в палитре: pure или natural.</summary>
        public string EnergySource = "pure";
        /// <summary>Что выбрано для слота («В слот»); null — ничего.</summary>
        public SlotSpell Pick { get; private set; }
        /// <summary>Растёт при каждой правке: вид и предпросмотр пересчитываются, только когда число изменилось.</summary>
        public int Version { get; private set; }
        /// <summary>Есть то, чего нет на диске.</summary>
        public bool Dirty { get; private set; }

        public Grimoire(BlockBook book, LearningRules rules, int slotCount, bool progress)
        {
            _book = book;
            _rules = rules;
            Slots = new SlotSpell[Math.Max(0, slotCount)];
            Know = progress ? Learning.New(rules) : Learning.All(rules, book);
            Tokens = Parse.Tokenize(StartChain);
        }

        // ---------- цепочка ----------

        private static string Format(Token t) => t.Amount == null ? t.Id : t.Id + ":" + Js.NumberToString(t.Amount.Value);

        public string Chain => string.Join("-", Tokens.Select(Format));

        private void Changed()
        {
            Version++;
            Dirty = true;
        }

        public void SetChain(string text)
        {
            Tokens = Parse.Tokenize(text);
            Changed();
        }

        public void Clear() => SetChain("");

        public bool Knows(string id) => Know.Blocks.Contains(id);

        /// <summary>Положить блок в конец. Незнакомый — «закрыт» (подсказка — Hint), несуществующий — «нет такого».</summary>
        public AddResult Add(string id)
        {
            Block b = _book.Get(id);
            if (b == null) return AddResult.NoSuchBlock;
            if (!Knows(id)) return AddResult.Locked;
            Tokens.Add(new Token { Id = id, Amount = b.Stage == Stages.Energy ? _book.Rules.Mana.Default : (double?)null });
            Changed();
            return AddResult.Added;
        }

        public void Remove(int i)
        {
            if (i < 0 || i >= Tokens.Count) return;
            Tokens.RemoveAt(i);
            Changed();
        }

        /// <summary>Сдвинуть блок: −1 раньше, +1 позже.</summary>
        public void Move(int i, int dir)
        {
            int j = i + dir;
            if (i < 0 || i >= Tokens.Count || j < 0 || j >= Tokens.Count || dir == 0) return;
            Token t = Tokens[i];
            Tokens[i] = Tokens[j];
            Tokens[j] = t;
            Changed();
        }

        /// <summary>Уровень усилителя ±1: нуля на шкале нет, пределы — rules.json → levels.</summary>
        public void Level(int i, int dir)
        {
            if (i < 0 || i >= Tokens.Count || dir == 0) return;
            Token t = Tokens[i];
            double l = (t.Amount ?? 1) + Math.Sign(dir);
            if (l == 0) l = Math.Sign(dir);
            t.Amount = Math.Min(_book.Rules.Levels.Max, Math.Max(_book.Rules.Levels.Min, l));
            Changed();
        }

        /// <summary>Мана у энергии: целое; ерунда — как по умолчанию (пределы проверит ядро при касте).</summary>
        public void SetMana(int i, double value)
        {
            if (i < 0 || i >= Tokens.Count) return;
            double v = Math.Round(value);
            Tokens[i].Amount = double.IsNaN(v) || v == 0 ? _book.Rules.Mana.Default : v;
            Changed();
        }

        // ---------- палитра ----------

        /// <summary>Ряды палитры; энергия — только выбранного источника (чистая или природная).</summary>
        public List<PaletteRow> Palette()
        {
            var rows = new List<PaletteRow>();
            foreach (string[] st in StageNames)
            {
                var row = new PaletteRow { Stage = st[0], Name = st[1] };
                foreach (Block b in _book.Blocks)
                {
                    if (b.Stage != st[0]) continue;
                    if (b.Stage == Stages.Energy && b.Source != EnergySource) continue;
                    row.Blocks.Add(b);
                }
                if (row.Blocks.Count > 0) rows.Add(row);
            }
            return rows;
        }

        // ---------- сохранённые и готовые ----------

        /// <summary>Название по умолчанию: часть — первые два блока, целое — шаги заклинания.</summary>
        public string DefaultName(bool part)
        {
            if (part) return string.Join(" + ", Tokens.Where(t => _book.Get(t.Id)?.Stage != Stages.Energy).Select(Format).Take(2));
            string text = Parse.DescribeSteps(Parse.Spell(Chain, _book));
            return text.Length > NameLength ? text.Substring(0, NameLength) : text;
        }

        /// <summary>Сохранить собранное; часть — без энергии. Нечего сохранять — null. Пустое имя — по умолчанию.</summary>
        public SavedSpell Save(string name, bool part)
        {
            List<Token> ts = part ? Tokens.Where(t => _book.Get(t.Id)?.Stage != Stages.Energy).ToList() : Tokens;
            if (ts.Count == 0) return null;
            string chain = string.Join("-", ts.Select(Format));
            var s = new SavedSpell { Name = string.IsNullOrWhiteSpace(name) ? DefaultName(part) : name.Trim(), Chain = chain, Part = part };
            Saved.Add(s);
            Changed();
            return s;
        }

        /// <summary>Взять сохранённое в сборку: целое заменяет, часть — вставляется в конец.</summary>
        public void Use(int i)
        {
            if (i < 0 || i >= Saved.Count) return;
            SavedSpell s = Saved[i];
            if (s.Part) Tokens.AddRange(Parse.Tokenize(s.Chain));
            else Tokens = Parse.Tokenize(s.Chain);
            Changed();
        }

        public void DeleteSaved(int i)
        {
            if (i < 0 || i >= Saved.Count) return;
            Saved.RemoveAt(i);
            Changed();
        }

        /// <summary>Готовые заклинания, которые маг имеет (свитки).</summary>
        public List<ReadySpell> Ready() => Know.Ready.Select(id => Learning.Ready(Know, id, _rules)).Where(r => r != null).ToList();

        /// <summary>Разобрать готовое в сборку: своё — без штрафа, но только из изученных блоков.</summary>
        public void Take(ReadySpell r)
        {
            if (r == null) return;
            SetChain(r.Chain);
        }

        // ---------- слоты ----------

        /// <summary>Выбрать сохранённое для слота (части в слот не кладут).</summary>
        public bool PickSaved(int i)
        {
            if (i < 0 || i >= Saved.Count || Saved[i].Part) return false;
            Pick = new SlotSpell { Name = Saved[i].Name, Chain = Saved[i].Chain };
            Version++;
            return true;
        }

        public void PickReady(ReadySpell r)
        {
            if (r == null) return;
            Pick = new SlotSpell { Name = r.Name, Chain = r.Chain, Ready = true };
            Version++;
        }

        public void CancelPick()
        {
            if (Pick == null) return;
            Pick = null;
            Version++;
        }

        /// <summary>Положить выбранное в слот. false — ничего не выбрано или нет такого слота.</summary>
        public bool Place(int slot)
        {
            if (Pick == null || slot < 0 || slot >= Slots.Length) return false;
            Slots[slot] = Pick;
            Pick = null;
            Changed();
            return true;
        }

        public void ClearSlot(int slot)
        {
            if (slot < 0 || slot >= Slots.Length || Slots[slot] == null) return;
            Slots[slot] = null;
            Changed();
        }

        /// <summary>
        /// Стартовые заклинания в слоты по порядку (visual.json → slots.start). Те, в которых есть незнакомые блоки, —
        /// «свитки учителя»: колдуются со штрафом готового; остальные — свои. Уже занятые слоты не трогает.
        /// </summary>
        public void FillStart(IEnumerable<string> chains)
        {
            int i = 0;
            foreach (string chain in chains)
            {
                if (i >= Slots.Length) break;
                if (Slots[i] == null) Slots[i] = new SlotSpell { Name = NameOf(chain), Chain = chain, Ready = Unknown(chain).Count > 0 };
                i++;
            }
            Version++;
        }

        /// <summary>Имя записи: название готового заклинания, если это оно, иначе шаги.</summary>
        public string NameOf(string chain)
        {
            ReadySpell r = _rules.Ready.Find(x => x.Chain == chain);
            if (r != null) return r.Name;
            string text = Parse.DescribeSteps(Parse.Spell(chain, _book));
            return text.Length > NameLength ? text.Substring(0, NameLength) : text;
        }

        // ---------- знания ----------

        /// <summary>Каких блоков цепочки маг не знает — своё с ними не собрать.</summary>
        public List<string> Unknown(string chain) => Learning.Unknown(Know, chain, _book);

        /// <summary>Как получить блок: «научит: …; найти: …» или «пока нигде».</summary>
        public string Hint(string block, Func<string, string> pointName, Func<string, string> enemyName)
        {
            string s = string.Join("; ", Learning.HowToGet(block, _rules, pointName, enemyName));
            return s.Length > 0 ? s : "пока нигде";
        }

        public string BlockName(string id) => _book.Get(id)?.Name ?? id;

        private Learned Note(Learned l)
        {
            if (l.Blocks.Count > 0 || l.Ready.Count > 0)
            {
                Dirty = true;
                Version++;
            }
            return l;
        }

        /// <summary>Подошёл к точке: учёба у NPC и находки.</summary>
        public Learned Visit(string point) => Note(Learning.Visit(Know, point, _rules));

        /// <summary>Враг-маг колдует на глазах: подсмотреть блоки.</summary>
        public Learned Peek(string enemy, string chain) => Note(Learning.Peek(Know, enemy, chain, _rules));

        /// <summary>После каста: что получилось, чем колдовал, какие реакции — открывают блоки опытами.</summary>
        public Learned Experiment(CastFacts facts)
        {
            Learned l = Learning.Experiment(Know, facts, _rules);
            Dirty = true; // счётчики опытов тоже копятся
            return Note(l);
        }

        /// <summary>Что сказать, когда маг узнал новое («Новое: Огонь, Жар» и пояснение). null — ничего.</summary>
        public string Describe(Learned l)
        {
            if (l.Blocks.Count == 0 && l.Ready.Count == 0) return null;
            var what = l.Blocks.Select(BlockName).Concat(l.Ready.Select(id => "свиток «" + (_rules.Ready.Find(r => r.Id == id)?.Name ?? id) + "»"));
            string text = string.Join(" ", l.Text);
            return "Новое: " + string.Join(", ", what) + (text.Length > 0 ? " — " + text : "");
        }

        // ---------- сохранение ----------

        public void MarkSaved() => Dirty = false;

        public Json ToJson()
        {
            var saved = Json.NewArray();
            foreach (SavedSpell s in Saved) saved.Add(Json.NewObject().Set("name", Json.Str(s.Name)).Set("chain", Json.Str(s.Chain)).Set("part", Json.Bool(s.Part)));
            var slots = Json.NewArray();
            foreach (SlotSpell s in Slots)
            {
                slots.Add(s == null ? Json.Null : Json.NewObject().Set("name", Json.Str(s.Name)).Set("chain", Json.Str(s.Chain)).Set("ready", Json.Bool(s.Ready)));
            }
            return Json.NewObject().Set("chain", Json.Str(Chain)).Set("source", Json.Str(EnergySource)).Set("saved", saved).Set("slots", slots).Set("know", Know.ToJson());
        }

        /// <summary>
        /// Прочитать сохранение. Испорченное или чужое — не бросает: что прочиталось, то взято, остальное как было.
        /// Слоты, которых в сохранении нет, остаются пустыми (их заполнит FillStart). knowledge: false — знания не брать (маг знает всё, полигон).
        /// </summary>
        public void Load(Json j, bool knowledge = true)
        {
            if (j == null || !j.IsObject) return;
            if (j["chain"].IsString) Tokens = Parse.Tokenize(j["chain"].AsString);
            string src = j["source"].AsString;
            if (src == "pure" || src == "natural") EnergySource = src;
            Saved.Clear();
            foreach (Json s in j["saved"].Items)
            {
                if (!s["chain"].IsString) continue;
                Saved.Add(new SavedSpell { Name = s["name"].AsString ?? s["chain"].AsString, Chain = s["chain"].AsString, Part = s["part"].AsBool });
            }
            for (int i = 0; i < Slots.Length; i++)
            {
                Json s = j["slots"][i];
                Slots[i] = s.IsObject && s["chain"].IsString ? new SlotSpell { Name = s["name"].AsString ?? s["chain"].AsString, Chain = s["chain"].AsString, Ready = s["ready"].AsBool } : null;
            }
            if (knowledge && j["know"].IsObject)
            {
                try { Know = KnowledgeState.FromJson(j["know"]); }
                catch (Exception) { /* испорченные знания — остаются прежними */ }
            }
            Version++;
            Dirty = false;
        }
    }
}
