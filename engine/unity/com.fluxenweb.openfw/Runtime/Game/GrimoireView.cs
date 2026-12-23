// Экран гримуара и круг заклинаний (этап М7; в песочнице — web/grimoire.js). K — открыть и закрыть, Tab — круг: держишь клавишу,
// движением мыши выбираешь слот, отпускаешь — колдуешь. Игра не на паузе: гримуар открыт и в бою.
// Все правила — в ядре (Core/Spell/Grimoire.cs, RadialMenu.cs; тесты — GrimoireTests): блоки и цепочка, сохранённое, слоты, знания.
// Здесь только рисунок на IMGUI — как и HUD, временно: тот же код правил подойдёт будущему интерфейсу на UI Toolkit.
// Рисуется, только пока окно открыто или держат Tab: в обычной игре OnGUI ничего не делает. Изменения (клик по блоку, ввод)
// откладываются до конца кадра интерфейса — иначе IMGUI путается, когда число элементов меняется посреди рисования.
using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using OpenFW.Spell;

namespace OpenFW.Game
{
    [RequireComponent(typeof(HeroMagic))]
    public class GrimoireView : MonoBehaviour
    {
        const int WindowId = 7011;
        // Окно: не больше этого и с полем по краям экрана.
        const float MaxWidth = 1000, MaxHeight = 780, Margin = 24;
        // Мана энергии меняется кнопками на столько; точное число — в записи цепочки.
        const int ManaStep = 5;
        // Как часто пересчитывается «что получится», пока окно открыто (мастерство растёт от колдовства), с.
        const double PreviewEvery = 0.5;
        // Размеры пунктов круга Tab, пикселей.
        const float RadialW = 150, RadialH = 30;

        // Цвета ступеней — как в песочнице (web/grimoire.js → STAGE_COLOR).
        static readonly Dictionary<string, string> StageColor = new Dictionary<string, string>
        {
            { Stages.Energy, "#ff7a45" }, { Stages.Object, "#c9a27a" }, { Stages.Phenomenon, "#7fb8ff" }, { Stages.Direction, "#6fe0a8" },
            { Stages.Amplifier, "#f0c75a" }, { Stages.Modifier, "#c3a6ff" }, { Stages.Condition, "#ff8fb1" },
        };

        HeroMagic magic;
        GameWorld game;
        Grimoire g;
        bool open, showWhy, styled;
        Rect win;
        Vector2 scroll;
        string inputText = "", saveName = "";
        int inputVersion = -1, previewVersion = -1, previewGear = -1, contentVersion = -1, itemsVersion = -1;
        double previewAt;
        SpellCast preview;
        SpellMasteryInfo mastery;
        MageStats stats;
        Action pending;
        float used, avail;
        readonly RadialMenu radial = new RadialMenu();
        readonly Dictionary<string, GUIContent> blockContent = new Dictionary<string, GUIContent>();
        readonly Dictionary<string, float> blockWidth = new Dictionary<string, float>();
        readonly Dictionary<string, Color> colors = new Dictionary<string, Color>();
        readonly List<GUIContent> itemContent = new List<GUIContent>();
        readonly StringBuilder sb = new StringBuilder();
        GUIStyle box, label, small, block, lockedBlock, chip, tiny, slotStyle, heading;
        Texture2D white;

        void Awake()
        {
            magic = GetComponent<HeroMagic>();
            game = magic.game != null ? magic.game : FindAnyObjectByType<GameWorld>();
        }

        // ---------- ввод (до OnGUI) ----------

        void Update()
        {
            if (game == null || game.Core == null || magic.Grimoire == null) return;
            g = magic.Grimoire;
            if (HeroInput.Pressed(game.Core.GrimoireKey)) open = !open;
            if (!open)
            {
                HeroInput.Typing = false;
                HeroInput.OverUi = false;
            }
            RadialInput();
        }

        /// <summary>Tab: нажал — круг раскрылся у указателя; держишь — выбираешь; отпустил — колдуешь выбранное.</summary>
        void RadialInput()
        {
            string key = game.Core.Kit.VisualRules.RadialKey;
            if (HeroInput.Pressed(key))
            {
                Vector2 m = HeroInput.MouseGui();
                if (!radial.Show(m.x, m.y, g.Slots)) magic.Log.Add("Слоты пусты — положите заклинание в слот в гримуаре (" + game.Core.GrimoireKey.Replace("Key", "") + ")", Palette.Info);
            }
            if (!radial.Open) return;
            Vector2 p = HeroInput.MouseGui();
            radial.Move(p.x, p.y);
            if (HeroInput.Held(key)) return;
            int slot = radial.Close();
            if (slot >= 0) magic.CastSlot(slot);
        }

        // ---------- рисунок ----------

        void OnGUI()
        {
            if (g == null) return;
            if (radial.Open) DrawRadial();
            if (!open) return;
            if (!styled) Styles();
            if (g.Version != contentVersion)
            {
                // Знания изменились: подписи блоков (открыт/закрыт) собираются заново.
                contentVersion = g.Version;
                blockContent.Clear();
                blockWidth.Clear();
            }
            float w = Mathf.Min(MaxWidth, Screen.width - Margin * 2), h = Mathf.Min(MaxHeight, Screen.height - Margin * 2);
            win = new Rect((Screen.width - w) / 2f, (Screen.height - h) / 2f, w, h);
            avail = w - 70f;
            win = GUI.Window(WindowId, win, Draw, "Гримуар");
            // Указатель над окном — клик не бьёт мечом; поле ввода в фокусе — клавиши игры молчат.
            HeroInput.OverUi = win.Contains(HeroInput.MouseGui());
            HeroInput.Typing = GUI.GetNameOfFocusedControl().StartsWith("gr_", StringComparison.Ordinal);
            Event e = Event.current;
            if (e.type == EventType.KeyDown && e.keyCode == KeyCode.Escape)
            {
                if (HeroInput.Typing) GUI.FocusControl("");
                else open = false;
                e.Use();
            }
            if (pending != null)
            {
                Action run = pending;
                pending = null;
                run();
            }
        }

        void Draw(int id)
        {
            scroll = GUILayout.BeginScrollView(scroll);
            Header();
            Chips();
            ChainField();
            Preview();
            Actions();
            Slots();
            Items();
            Blocks();
            Ready();
            Saved();
            GUILayout.EndScrollView();
            GUILayout.Label(GUI.tooltip, small);
        }

        void Header()
        {
            Recount();
            sb.Length = 0;
            sb.Append("маг ").Append(stats.Level).Append(" ур. · запас ").Append(Math.Round(stats.Pool)).Append(" · контроль ").Append(Math.Round(stats.Control * 100)).Append("% · блоков ")
              .Append(g.Know.Blocks.Count).Append('/').Append(game.Core.Kit.Book.Blocks.Count);
            GUILayout.Label(sb.ToString(), heading);
        }

        // ---------- цепочка ----------

        void Chips()
        {
            if (g.Tokens.Count == 0)
            {
                GUILayout.Label("Пусто. Начните с энергии ↓", small);
                return;
            }
            BlockBook book = game.Core.Kit.Book;
            FlowStart();
            for (int i = 0; i < g.Tokens.Count; i++)
            {
                int at = i;
                Token t = g.Tokens[i];
                Block b = book.Get(t.Id);
                string name = b == null ? t.Id : (b.Stage == Stages.Amplifier && (t.Amount ?? 1) < 0 && b.WeakName != null ? b.WeakName : b.Name);
                bool mana = b != null && b.Stage == Stages.Energy, level = b != null && b.Stage == Stages.Amplifier;
                float width = chip.CalcSize(new GUIContent(name)).x + 64f + (mana ? 78f : level ? 74f : 0f);
                FlowItem(width);
                Color c = b == null ? new Color(1f, 0.42f, 0.42f) : ColorOf(b.Stage);
                Color was = GUI.color;
                GUI.color = c;
                GUILayout.BeginHorizontal(box);
                GUI.color = was;
                if (Btn("<", tiny, "Раньше")) Defer(() => g.Move(at, -1));
                GUILayout.Label(name, chip);
                if (mana)
                {
                    if (Btn("-", tiny, "Меньше маны")) Defer(() => g.SetMana(at, Math.Max(book.Rules.Mana.Min, (g.Tokens[at].Amount ?? book.Rules.Mana.Default) - ManaStep)));
                    GUILayout.Label(((int)(t.Amount ?? book.Rules.Mana.Default)).ToString(), chip);
                    if (Btn("+", tiny, "Больше маны")) Defer(() => g.SetMana(at, Math.Min(book.Rules.Mana.Max, (g.Tokens[at].Amount ?? book.Rules.Mana.Default) + ManaStep)));
                }
                if (level)
                {
                    if (Btn("-", tiny, "Слабее")) Defer(() => g.Level(at, -1));
                    double l = t.Amount ?? 1;
                    GUILayout.Label(l > 0 ? "+" + l : l.ToString(), chip);
                    if (Btn("+", tiny, "Сильнее")) Defer(() => g.Level(at, 1));
                }
                if (Btn(">", tiny, "Позже")) Defer(() => g.Move(at, 1));
                if (Btn("x", tiny, "Убрать")) Defer(() => g.Remove(at));
                GUILayout.EndHorizontal();
            }
            FlowEnd();
        }

        /// <summary>Запись цепочки текстом: пока в поле печатают, оно не перезаписывается; иначе показывает собранное.</summary>
        void ChainField()
        {
            bool focused = GUI.GetNameOfFocusedControl() == "gr_chain";
            if (!focused && inputVersion != g.Version)
            {
                inputVersion = g.Version;
                inputText = g.Chain;
            }
            GUI.SetNextControlName("gr_chain");
            string t = GUILayout.TextField(inputText);
            if (t == inputText) return;
            inputText = t;
            Defer(() => g.SetChain(t));
        }

        // ---------- что получится ----------

        void Recount()
        {
            double now = Time.timeAsDouble;
            if (g.Version == previewVersion && magic.GearVersion == previewGear && now - previewAt < PreviewEvery && stats != null) return;
            previewVersion = g.Version;
            previewGear = magic.GearVersion;
            previewAt = now;
            MagicKit kit = game.Core.Kit;
            stats = Mastery.Stats(magic.Mage, kit.MasteryRules);
            if (g.Tokens.Count == 0)
            {
                preview = null;
                mastery = null;
                return;
            }
            string chain = g.Chain;
            preview = Mastery.CastAsMage(chain, magic.Mage, kit.Book, kit.MasteryRules, new CastOptions { Gear = magic.Gear });
            mastery = Mastery.OfSpell(magic.Mage, chain, kit.Book, kit.MasteryRules);
        }

        void Preview()
        {
            Recount();
            SpellCast c = preview;
            if (c == null) return;
            int pct = Mathf.RoundToInt((float)(c.Stability * 100));
            Rect r = GUILayoutUtility.GetRect(10, 22, GUILayout.ExpandWidth(true));
            Color tone = c.Stability >= 0.75 ? new Color(0.35f, 0.75f, 0.4f) : c.Stability >= 0.5 ? new Color(0.9f, 0.7f, 0.3f) : new Color(0.85f, 0.3f, 0.3f);
            Fill(r, new Color(0.12f, 0.13f, 0.17f));
            Fill(new Rect(r.x, r.y, r.width * Mathf.Clamp01((float)c.Stability), r.height), tone);
            GUI.Label(r, "Стабильность " + pct + "% · шанс сбоя " + Mathf.RoundToInt((float)(c.FailChance * 100)) + "%", label);

            showWhy = GUILayout.Toggle(showWhy, "Что снижает стабильность");
            if (showWhy)
            {
                foreach (Part p in c.StabilityParts)
                {
                    GUILayout.Label((p.Value > 0 ? "−" : "+") + Mathf.RoundToInt((float)Math.Abs(p.Value) * 100) + "% " + p.Text, small);
                }
            }
            sb.Length = 0;
            sb.Append("Цена <b>").Append(Math.Round(c.Cost * 10) / 10).Append("</b>   Сила <b>").Append(Math.Round(c.Power * 10) / 10).Append("</b>   Каст <b>").Append(Math.Round(c.CastTime * 10) / 10).Append(" с</b>");
            if (mastery != null) sb.Append("   Мастерство <b>").Append(mastery.Name).Append("</b> ").Append(Mathf.RoundToInt((float)(mastery.Mastery * 100))).Append('%');
            GUILayout.Label(sb.ToString(), small);
            GUILayout.Label(Parse.DescribeSteps(c.Run.Spell), small);
            foreach (SpellEvent e in c.Run.Events) GUILayout.Label((e.InFlight ? "  ~ " : "  · ") + e.Text, small);
            foreach (string id in g.Unknown(g.Chain))
            {
                GUILayout.Label("<color=#ff9d5c>«" + g.BlockName(id) + "» ещё не изучен — своё не собрать. " + Hint(id) + "</color>", small);
            }
            foreach (Oddity o in c.Run.Oddities)
            {
                GUILayout.Label("<color=#ffd166>⚠ " + o.Text + (string.IsNullOrEmpty(o.Fix) ? "" : " — " + o.Fix) + "</color>", small);
            }
        }

        void Actions()
        {
            GUILayout.BeginHorizontal();
            if (Btn("Колдовать", GUI.skin.button, "Колдовать собранное — из изученных блоков")) Defer(() => magic.CastChain(g.Chain, false));
            GUI.SetNextControlName("gr_name");
            saveName = GUILayout.TextField(saveName, GUILayout.Width(200));
            if (Btn("Сохранить", GUI.skin.button, "Сохранить заклинание целиком (имя — из поля слева, пусто — по шагам)")) Defer(() => { if (g.Save(saveName, false) != null) saveName = ""; });
            if (Btn("Часть", GUI.skin.button, "Сохранить часть без энергии — вставлять в другие заклинания")) Defer(() => { if (g.Save(saveName, true) != null) saveName = ""; });
            if (Btn("Очистить", GUI.skin.button, null)) Defer(g.Clear);
            if (Btn("Закрыть", GUI.skin.button, "Esc")) Defer(() => open = false);
            GUILayout.EndHorizontal();
        }

        // ---------- слоты ----------

        void Slots()
        {
            GUILayout.Label("Слоты — клавиши в игре, Tab — круг", heading);
            if (g.Pick != null)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Label("Выберите слот для «" + g.Pick.Name + "»", small);
                if (Btn("Отмена", tiny, null)) Defer(g.CancelPick);
                GUILayout.EndHorizontal();
            }
            GUILayout.BeginHorizontal();
            IReadOnlyList<string> keys = magic.SlotKeys;
            for (int i = 0; i < g.Slots.Length; i++)
            {
                int at = i;
                SlotSpell s = g.Slots[i];
                string key = i < keys.Count ? keys[i].Replace("Key", "") : "?";
                GUILayout.BeginVertical(box, GUILayout.Width(Mathf.Max(120f, (avail - 20f) / Mathf.Max(1, g.Slots.Length))));
                var content = new GUIContent("[" + key + "] " + (s == null ? "пусто" : s.Name + (s.Ready ? " (свиток)" : "")), s == null ? "Пустой слот: «В слот» у сохранённого или готового заклинания" : s.Chain);
                if (GUILayout.Button(content, slotStyle))
                {
                    GUI.FocusControl("");
                    if (g.Pick != null) Defer(() => g.Place(at));
                    else if (s != null) Defer(() => magic.CastChain(s.Chain, s.Ready));
                }
                if (s != null && Btn("убрать", tiny, "Очистить слот")) Defer(() => g.ClearSlot(at));
                GUILayout.EndVertical();
            }
            GUILayout.EndHorizontal();
        }

        // ---------- предметы мага ----------

        /// <summary>Жезл и кольца: надет — подсвечен, надет, но не действует — приглушён (почему — в подсказке).</summary>
        void Items()
        {
            GUILayout.Label("Предметы мага — нажмите, чтобы надеть или снять", heading);
            List<MageItem> list = game.Core.Kit.ItemRules.Wearable;
            if (itemsVersion != magic.GearVersion)
            {
                itemsVersion = magic.GearVersion;
                itemContent.Clear();
                foreach (MageItem it in list)
                {
                    IdleItem idle = magic.Gear.Off.Find(x => x.Item == it);
                    itemContent.Add(new GUIContent((magic.Wears(it.Id) ? "✓ " : "") + it.Name, magic.ItemText(it) + "\n" + it.Text + (idle != null ? "\nНе действует: " + idle.Why : "")));
                }
            }
            FlowStart();
            for (int i = 0; i < list.Count; i++)
            {
                string id = list[i].Id;
                FlowItem(block.CalcSize(itemContent[i]).x + 6f);
                Color was = GUI.color;
                if (magic.Gear.Items.Contains(list[i])) GUI.color = new Color(0.8f, 0.7f, 1f);
                else if (magic.Wears(id)) GUI.color = new Color(1f, 0.7f, 0.5f);
                bool hit = GUILayout.Button(itemContent[i], block);
                GUI.color = was;
                if (!hit) continue;
                GUI.FocusControl("");
                Defer(() => magic.ToggleItem(id));
            }
            FlowEnd();
            if (magic.Gear.BusyHands != null) GUILayout.Label("<color=#ff9d5c>Руки заняты (" + magic.Gear.BusyHands + "): заклинания держатся хуже</color>", small);
        }

        // ---------- палитра ----------

        void Blocks()
        {
            GUILayout.Label("Блоки", heading);
            foreach (PaletteRow row in g.Palette())
            {
                GUILayout.Label("<color=" + StageColor[row.Stage] + ">" + row.Name + "</color>", small);
                if (row.Stage == Stages.Energy)
                {
                    GUILayout.BeginHorizontal();
                    SourceButton("pure", "Чистая", "Из ничего: любой аспект или без типа. Немного сильнее, вещество из неё дороже.");
                    SourceButton("natural", "Природная", "Из мира: только то, что есть в природе. Дешевле рядом со своим аспектом.");
                    GUILayout.EndHorizontal();
                }
                FlowStart();
                foreach (Block b in row.Blocks)
                {
                    GUIContent c = ContentOf(b);
                    bool isOpen = g.Knows(b.Id);
                    FlowItem(WidthOf(b, c));
                    if (!GUILayout.Button(c, isOpen ? block : lockedBlock)) continue;
                    GUI.FocusControl("");
                    Block pick = b;
                    Defer(() => Take(pick));
                }
                FlowEnd();
            }
        }

        void SourceButton(string source, string text, string tip)
        {
            Color was = GUI.color;
            if (g.EnergySource == source) GUI.color = new Color(1f, 0.8f, 0.5f);
            if (Btn(text, tiny, tip)) Defer(() => { g.EnergySource = source; g.CancelPick(); });
            GUI.color = was;
        }

        /// <summary>Положить блок в цепочку; закрытый — подсказка, где его взять.</summary>
        void Take(Block b)
        {
            AddResult r = g.Add(b.Id);
            if (r == AddResult.Locked) magic.Log.Add("«" + b.Name + "» ещё не изучен — " + Hint(b.Id), Palette.Warn);
        }

        // ---------- готовые и сохранённые ----------

        void Ready()
        {
            GUILayout.Label("Готовые заклинания — слабее своих", heading);
            List<ReadySpell> list = g.Ready();
            if (list.Count == 0) GUILayout.Label("Нет. Свитки находят в мире и получают наградой.", small);
            foreach (ReadySpell r in list)
            {
                ReadySpell spell = r;
                List<string> unknown = g.Unknown(r.Chain);
                GUILayout.BeginHorizontal();
                GUILayout.Label("<b>" + r.Name + "</b>" + (unknown.Count > 0 ? " <i>на вырост: " + string.Join(", ", unknown.ConvertAll(g.BlockName)) + "</i>" : "") + "\n" + r.Chain, small);
                if (Btn("Колдовать", tiny, null)) Defer(() => magic.CastChain(spell.Chain, true));
                if (Btn("В слот", tiny, null)) Defer(() => g.PickReady(spell));
                if (Btn("Разобрать", tiny, "В сборку: своё — без штрафа, но только из изученных блоков")) Defer(() => g.Take(spell));
                GUILayout.EndHorizontal();
            }
        }

        void Saved()
        {
            GUILayout.Label("Сохранённые", heading);
            if (g.Saved.Count == 0) GUILayout.Label("Пока ничего. «Сохранить» — целиком, «Часть» — без энергии.", small);
            for (int i = 0; i < g.Saved.Count; i++)
            {
                int at = i;
                SavedSpell s = g.Saved[i];
                GUILayout.BeginHorizontal();
                GUILayout.Label("<b>" + s.Name + "</b>" + (s.Part ? " <i>часть</i>" : "") + "\n" + s.Chain, small);
                if (Btn(s.Part ? "Вставить" : "Взять", tiny, null)) Defer(() => g.Use(at));
                if (!s.Part && Btn("В слот", tiny, null)) Defer(() => g.PickSaved(at));
                if (Btn("x", tiny, "Удалить")) Defer(() => g.DeleteSaved(at));
                GUILayout.EndHorizontal();
            }
        }

        // ---------- круг на Tab ----------

        void DrawRadial()
        {
            if (!styled) Styles();
            Fill(new Rect((float)radial.CenterX - 3f, (float)radial.CenterY - 3f, 6f, 6f), new Color(1f, 1f, 1f, 0.7f));
            foreach (RadialItem it in radial.Items)
            {
                SlotSpell s = g.Slots[it.Slot];
                var r = new Rect((float)it.X - RadialW / 2f, (float)it.Y - RadialH / 2f, RadialW, RadialH);
                Color was = GUI.color;
                GUI.color = radial.Picked == it.Slot ? new Color(1f, 0.85f, 0.45f) : new Color(1f, 1f, 1f, 0.85f);
                GUI.Box(r, s.Name + (s.Ready ? " (свиток)" : ""), slotStyle);
                GUI.color = was;
            }
        }

        // ---------- мелочи ----------

        string Hint(string id) => g.Hint(id, PointName, EnemyName);

        string PointName(string id)
        {
            OpenFW.World.AreaPoint p = game.Core.Area.Points.Find(q => q.Id == id);
            return p != null && !string.IsNullOrEmpty(p.Name) ? p.Name : id;
        }

        string EnemyName(string id)
        {
            foreach (OpenFW.World.Enemy e in game.Core.Combat.Enemies.List) if (e.Kind.Id == id) return e.Kind.Name;
            return id;
        }

        void Defer(Action a) => pending = a;

        /// <summary>Кнопка со снятием фокуса поля: иначе поле ввода осталось бы «печатающим» и ловило клавиши игры.</summary>
        bool Btn(string text, GUIStyle style, string tip)
        {
            if (!GUILayout.Button(new GUIContent(text, tip ?? ""), style)) return false;
            GUI.FocusControl("");
            return true;
        }

        GUIContent ContentOf(Block b)
        {
            GUIContent c;
            if (blockContent.TryGetValue(b.Id, out c)) return c;
            bool known = g.Knows(b.Id);
            string aspect = b.Stage == Stages.Energy && b.Aspect != null ? " [" + b.Aspect + "]" : "";
            c = new GUIContent((known ? "" : "(закрыт) ") + b.Name + "  " + b.Cost, known ? b.Id + aspect + " — " + b.Text : "Не изучен. Где взять: " + Hint(b.Id));
            blockContent[b.Id] = c;
            return c;
        }

        float WidthOf(Block b, GUIContent c)
        {
            float w;
            if (!blockWidth.TryGetValue(b.Id, out w)) blockWidth[b.Id] = w = block.CalcSize(c).x + 6f;
            return w;
        }

        Color ColorOf(string stage)
        {
            Color c;
            if (!colors.TryGetValue(stage, out c)) colors[stage] = c = Shapes.Parse(StageColor[stage]);
            return c;
        }

        // Строка кнопок с переносом: сколько уже занято, и если следующая не влезает — новая строка.
        void FlowStart()
        {
            used = 0f;
            GUILayout.BeginHorizontal();
        }

        void FlowItem(float width)
        {
            if (used > 0f && used + width > avail)
            {
                GUILayout.FlexibleSpace();
                GUILayout.EndHorizontal();
                GUILayout.BeginHorizontal();
                used = 0f;
            }
            used += width + 4f;
        }

        void FlowEnd()
        {
            GUILayout.FlexibleSpace();
            GUILayout.EndHorizontal();
        }

        void Fill(Rect r, Color c)
        {
            Color was = GUI.color;
            GUI.color = c;
            GUI.DrawTexture(r, white);
            GUI.color = was;
        }

        void Styles()
        {
            styled = true;
            white = Texture2D.whiteTexture;
            box = new GUIStyle(GUI.skin.box) { padding = new RectOffset(4, 4, 3, 3) };
            label = new GUIStyle(GUI.skin.label) { fontSize = 13, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            label.normal.textColor = Color.white;
            small = new GUIStyle(GUI.skin.label) { fontSize = 13, richText = true, wordWrap = true };
            heading = new GUIStyle(GUI.skin.label) { fontSize = 14, fontStyle = FontStyle.Bold };
            block = new GUIStyle(GUI.skin.button) { fontSize = 12, padding = new RectOffset(6, 6, 3, 3) };
            lockedBlock = new GUIStyle(block);
            lockedBlock.normal.textColor = new Color(0.55f, 0.58f, 0.65f);
            lockedBlock.hover.textColor = new Color(0.75f, 0.78f, 0.85f);
            chip = new GUIStyle(GUI.skin.label) { fontSize = 13, alignment = TextAnchor.MiddleCenter, padding = new RectOffset(2, 2, 0, 0) };
            tiny = new GUIStyle(GUI.skin.button) { fontSize = 12, padding = new RectOffset(5, 5, 2, 2) };
            slotStyle = new GUIStyle(GUI.skin.button) { fontSize = 13, wordWrap = true, richText = false };
        }
    }
}
