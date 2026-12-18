// Гримуар в игре (UI Toolkit, как web/grimoire.js, проще): Tab (visual.json → slots.radialKey) — открыть и закрыть.
//   Сверху — собранная запись: блоки по порядку (клик — убрать), мана энергии (− +).
//   Ниже — что посчитало ядро сразу: цена, сила, стабильность, время каста, странности, незнакомые блоки.
//   Кнопки: колдовать, очистить, положить в слот (Q E R T G). Палитра — блоки по ступеням: изученные нажимаются,
//   закрытые серые, клик по закрытому — где его получить (Learning.HowToGet). Готовые заклинания — со штрафом.
// Игра не встаёт на паузу (как в песочнице): враги не ждут, пока маг листает книгу.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using OpenFW.Spell;

namespace OpenFW.Game
{
    [RequireComponent(typeof(HeroMagic))]
    public class Grimoire : MonoBehaviour
    {
        [Tooltip("Мана энергии по умолчанию")] public int startMana = 10;
        [Tooltip("Настройки панели с темой UI Toolkit (ставит меню «Добавить героя»); пусто — создаются в Play без темы")]
        public PanelSettings panelSettings;

        static readonly string[] Order = { Stages.Energy, Stages.Object, Stages.Phenomenon, Stages.Amplifier, Stages.Modifier, Stages.Direction, Stages.Condition };
        static readonly Dictionary<string, string> StageNames = new Dictionary<string, string>
        {
            { Stages.Energy, "Энергия" }, { Stages.Object, "Вещество и форма" }, { Stages.Phenomenon, "Явления" },
            { Stages.Amplifier, "Усилители" }, { Stages.Modifier, "Особое" }, { Stages.Direction, "Направление" }, { Stages.Condition, "Условие" },
        };
        static readonly Color Ink = new Color(0.91f, 0.92f, 0.95f), Dim = new Color(0.5f, 0.53f, 0.6f), Gold = new Color(0.94f, 0.78f, 0.38f);
        static readonly Color Panel = new Color(0.07f, 0.08f, 0.11f, 0.93f), Chip = new Color(0.2f, 0.23f, 0.3f), Locked = new Color(0.14f, 0.15f, 0.19f);

        HeroMagic magic;
        UIDocument doc;
        VisualElement root, chainRow, palette, readyList;
        Label preview, hint, manaLabel;
        readonly List<string> chain = new List<string>();
        int mana;
        int shownKnowledge = -1;
        string toggleKey;

        public bool Open => root != null && root.style.display == DisplayStyle.Flex;
        /// <summary>Запись, как её поймёт ядро: FLAME:10-ORB-THROW-FORWARD.</summary>
        public string Chain => string.Join("-", chain);

        void Awake()
        {
            magic = GetComponent<HeroMagic>();
            mana = startMana;
        }

        void Update()
        {
            GameCore core = magic.game != null ? magic.game.Core : null;
            if (core == null || magic.Knowledge == null) return;
            if (root == null) Build(core);
            if (HeroInput.Pressed(toggleKey)) Show(!Open);
            if (Open && magic.KnowledgeVersion != shownKnowledge) FillPalette(core);
        }

        public void Show(bool on)
        {
            root.style.display = on ? DisplayStyle.Flex : DisplayStyle.None;
            if (on) Refresh();
        }

        // ---------- сборка интерфейса ----------

        void Build(GameCore core)
        {
            toggleKey = core.Kit.VisualRules.RadialKey;
            PanelSettings settings = panelSettings;
            if (settings == null)
            {
                settings = ScriptableObject.CreateInstance<PanelSettings>();
                settings.scaleMode = PanelScaleMode.ScaleWithScreenSize;
                settings.referenceResolution = new Vector2Int(1600, 900);
            }
            doc = gameObject.AddComponent<UIDocument>();
            doc.panelSettings = settings;
            VisualElement top = doc.rootVisualElement;
            // Без темы корень панели — нулевого размера и без шрифта: задаём сами, чтобы вёрстка не зависела от темы.
            top.style.position = Position.Absolute;
            top.style.left = top.style.top = top.style.right = top.style.bottom = 0;
            if (settings.themeStyleSheet == null) top.style.unityFontDefinition = FontDefinition.FromFont(Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"));
            top.pickingMode = PickingMode.Ignore;

            root = new VisualElement();
            root.style.position = Position.Absolute;
            root.style.right = 16;
            root.style.top = 16;
            root.style.bottom = 16;
            root.style.width = 470;
            root.style.backgroundColor = Panel;
            root.style.paddingLeft = root.style.paddingRight = 14;
            root.style.paddingTop = root.style.paddingBottom = 12;
            Round(root, 10);
            root.style.display = DisplayStyle.None;
            top.Add(root);

            root.Add(Text("Гримуар", 20, Gold, true));
            Label how = Text("Собирай по ступеням: энергия → вещество? → форма? → явления → направление → условие?", 12, Dim);
            how.style.whiteSpace = WhiteSpace.Normal;
            root.Add(how);

            var manaRow = Row();
            manaRow.Add(Text("Мана энергии:", 13, Ink));
            manaRow.Add(Btn("−", () => SetMana(mana - 5), Chip));
            manaLabel = Text(mana.ToString(), 14, Gold, true);
            manaRow.Add(manaLabel);
            manaRow.Add(Btn("+", () => SetMana(mana + 5), Chip));
            root.Add(manaRow);

            chainRow = Row(true);
            chainRow.style.minHeight = 34;
            chainRow.style.marginTop = 6;
            root.Add(chainRow);

            preview = Text("", 13, Ink);
            preview.style.whiteSpace = WhiteSpace.Normal;
            preview.style.marginTop = 4;
            root.Add(preview);

            var actions = Row(true);
            actions.Add(Btn("Колдовать", () => { if (magic.CastChain(Chain)) Show(false); }, new Color(0.45f, 0.3f, 0.12f)));
            actions.Add(Btn("Очистить", () => { chain.Clear(); Refresh(); }, Chip));
            for (int i = 0; i < magic.SlotKeys.Count; i++)
            {
                int slot = i;
                actions.Add(Btn("→ " + magic.SlotKeys[i].Replace("Key", ""), () => ToSlot(slot, Chain), Chip));
            }
            root.Add(actions);

            hint = Text("", 12, Gold);
            hint.style.whiteSpace = WhiteSpace.Normal;
            root.Add(hint);

            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.style.flexGrow = 1;
            scroll.style.marginTop = 6;
            palette = new VisualElement();
            readyList = new VisualElement();
            scroll.Add(palette);
            scroll.Add(readyList);
            root.Add(scroll);
        }

        void FillPalette(GameCore core)
        {
            shownKnowledge = magic.KnowledgeVersion;
            palette.Clear();
            BlockBook book = core.Kit.Book;
            foreach (string stage in Order)
            {
                var row = Row(true);
                foreach (Block b in book.Blocks)
                {
                    if (b.Stage != stage) continue;
                    bool known = magic.Knowledge.Blocks.Contains(b.Id);
                    Block block = b;
                    Button btn = Btn(b.Name, () =>
                    {
                        if (known) Add(block);
                        else hint.text = "🔒 " + block.Name + ": " + string.Join("; ", Learning.HowToGet(block.Id, core.Learning, PointName, EnemyName));
                    }, known ? Chip : Locked);
                    btn.tooltip = b.Text;
                    if (!known) btn.style.color = Dim;
                    row.Add(btn);
                }
                if (row.childCount == 0) continue;
                palette.Add(Text(StageNames.TryGetValue(stage, out string n) ? n : stage, 13, Gold, true));
                palette.Add(row);
            }

            readyList.Clear();
            if (magic.Knowledge.Ready.Count == 0) return;
            readyList.Add(Text("Готовые заклинания (незнакомые блоки — со штрафом)", 13, Gold, true));
            foreach (string id in magic.Knowledge.Ready)
            {
                ReadySpell r = Learning.Ready(magic.Knowledge, id, core.Learning);
                if (r == null) continue;
                var row = Row(true);
                row.Add(Text(r.Name, 13, Ink));
                row.Add(Btn("Колдовать", () => { if (magic.CastChain(r.Chain, false)) Show(false); }, Chip));
                for (int i = 0; i < magic.SlotKeys.Count; i++)
                {
                    int slot = i;
                    row.Add(Btn(magic.SlotKeys[i].Replace("Key", ""), () => ToSlot(slot, r.Chain), Chip));
                }
                readyList.Add(row);
            }
        }

        // ---------- запись ----------

        void Add(Block b)
        {
            chain.Add(b.Stage == Stages.Energy ? b.Id + ":" + mana : b.Id);
            hint.text = "";
            Refresh();
        }

        void SetMana(int value)
        {
            mana = Mathf.Clamp(value, 5, 60);
            manaLabel.text = mana.ToString();
            GameCore core = magic.game.Core;
            // Мана уже вложенной энергии меняется вместе с полем.
            for (int i = 0; i < chain.Count; i++)
            {
                int colon = chain[i].IndexOf(':');
                string id = colon < 0 ? chain[i] : chain[i].Substring(0, colon);
                Block b = core.Kit.Book.Get(id);
                if (b != null && b.Stage == Stages.Energy) chain[i] = id + ":" + mana;
            }
            Refresh();
        }

        void ToSlot(int slot, string text)
        {
            if (string.IsNullOrEmpty(text)) return;
            magic.SetSlot(slot, text);
            magic.Log.Add("Слот " + magic.SlotKeys[slot].Replace("Key", "") + ": " + text, Palette.Info);
        }

        /// <summary>Пересчитать запись ядром и показать цену, силу, стабильность и странности.</summary>
        void Refresh()
        {
            GameCore core = magic.game.Core;
            chainRow.Clear();
            for (int i = 0; i < chain.Count; i++)
            {
                int at = i;
                int colon = chain[i].IndexOf(':');
                Block b = core.Kit.Book.Get(colon < 0 ? chain[i] : chain[i].Substring(0, colon));
                chainRow.Add(Btn((b != null ? b.Name : chain[i]) + (colon < 0 ? "" : " " + chain[i].Substring(colon + 1)) + " ✕", () => { chain.RemoveAt(at); Refresh(); }, new Color(0.28f, 0.24f, 0.4f)));
            }
            if (chain.Count == 0)
            {
                preview.text = "Пусто — нажми блоки ниже.";
                return;
            }
            SpellCast c = Mastery.CastAsMage(Chain, magic.Mage, core.Kit.Book, core.Kit.MasteryRules);
            string text = "Цена " + Round(c.Cost) + " · сила " + Round(c.Power) + " · стабильность " + Mathf.RoundToInt((float)(c.Stability * 100)) +
                "% · каст " + Round(c.CastTime) + " с";
            foreach (var o in c.Run.Oddities) text += "\n⚠ " + o.Text;
            List<string> unknown = Learning.Unknown(magic.Knowledge, Chain, core.Kit.Book);
            if (unknown.Count > 0) text += "\n🔒 не изучено: " + string.Join(", ", unknown);
            if (c.Run.Things.Count == 0 && c.Run.Oddities.Count == 0) text += "\nНичего не попадёт в мир.";
            preview.text = text;
        }

        string PointName(string id)
        {
            foreach (OpenFW.World.AreaPoint p in magic.game.Core.Area.Points) if (p.Id == id) return p.Name ?? id;
            return id;
        }

        string EnemyName(string id)
        {
            foreach (OpenFW.World.EnemyKind k in magic.game.Core.Combat.Data.Enemies) if (k.Id == id) return k.Name;
            return id;
        }

        // ---------- мелочи вёрстки ----------

        static string Round(double v) => (System.Math.Round(v * 10) / 10).ToString("0.#");

        static Label Text(string s, int size, Color c, bool bold = false)
        {
            var l = new Label(s);
            l.style.fontSize = size;
            l.style.color = c;
            l.style.marginTop = 2;
            l.style.flexShrink = 0;
            if (bold) l.style.unityFontStyleAndWeight = FontStyle.Bold;
            return l;
        }

        static VisualElement Row(bool wrap = false)
        {
            var r = new VisualElement();
            r.style.flexDirection = FlexDirection.Row;
            r.style.alignItems = Align.Center;
            if (wrap) r.style.flexWrap = Wrap.Wrap;
            r.style.marginTop = 4;
            r.style.flexShrink = 0;
            return r;
        }

        static Button Btn(string text, System.Action click, Color bg)
        {
            var b = new Button(click) { text = text };
            b.style.backgroundColor = bg;
            b.style.color = Ink;
            b.style.fontSize = 13;
            b.style.marginRight = 4;
            b.style.marginBottom = 4;
            b.style.paddingLeft = b.style.paddingRight = 8;
            b.style.paddingTop = b.style.paddingBottom = 4;
            b.style.borderTopWidth = b.style.borderBottomWidth = b.style.borderLeftWidth = b.style.borderRightWidth = 0;
            Round(b, 6);
            return b;
        }

        static void Round(VisualElement e, float r)
        {
            e.style.borderTopLeftRadius = e.style.borderTopRightRadius = e.style.borderBottomLeftRadius = e.style.borderBottomRightRadius = r;
        }
    }
}
