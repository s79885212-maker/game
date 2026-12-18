// HUD игры (IMGUI — временно, до интерфейса на UI Toolkit вместе с гримуаром): здоровье, мана, выносливость,
// слоты заклинаний с клавишами и ценой, цель в бою, журнал и экран смерти. Числа — из ядра.
// Строки пересобираются, только когда меняется показанное целое число, — без мусора в каждом кадре.
using System.Text;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [RequireComponent(typeof(HeroMagic))]
    public class GameHud : MonoBehaviour
    {
        HeroMagic magic;
        GameWorld game;
        GUIStyle box, label, small, big;
        Texture2D fill;
        readonly StringBuilder sb = new StringBuilder();
        string slotsText = "", logText = "", targetText = "";
        int slotsKey = -1, logVersion = -1, targetKey = -1;

        void Awake()
        {
            magic = GetComponent<HeroMagic>();
            game = magic.game != null ? magic.game : FindAnyObjectByType<GameWorld>();
        }

        void OnGUI()
        {
            if (box == null) Styles();
            if (game == null) return;
            if (game.Core == null)
            {
                string s = game.Error ?? "Ядро игры собирается: рельеф, объекты, магия…";
                GUI.Box(new Rect(10, Screen.height - 50, 620, 36), s, box);
                return;
            }
            GameCore core = game.Core;
            double now = game.Now;
            OpenFW.World.Hero hero = core.Combat.Hero;
            float x = 12, y = Screen.height - 128;

            Bar(new Rect(x, y, 260, 18), (float)(hero.Hp / hero.MaxHp), new Color(0.85f, 0.25f, 0.25f), "Здоровье " + Mathf.CeilToInt((float)hero.Hp));
            if (magic.Pool != null)
            {
                double mana = magic.Pool.Energy(now);
                Bar(new Rect(x, y + 22, 260, 18), (float)(mana / magic.Pool.Max), new Color(0.3f, 0.5f, 1f), "Мана " + Mathf.FloorToInt((float)mana));
            }
            double st = core.Defense.Stamina(now);
            Bar(new Rect(x, y + 44, 260, 18), (float)(st / core.Defense.Max), new Color(0.9f, 0.75f, 0.3f), "Выносливость " + Mathf.FloorToInt((float)st));
            Status(core, new Rect(x, y - 24, 520, 20));

            if (magic.Pool != null) Slots(new Rect(x, y + 68, 900, 48), now);
            Target(core, now);
            Log();

            if (!hero.Alive)
            {
                var r = new Rect(Screen.width / 2f - 220, Screen.height / 2f - 40, 440, 80);
                GUI.Box(r, "Вы пали\nвозрождение через " + Mathf.CeilToInt((float)hero.DeathLeft(now)) + " с", big);
            }
        }

        void Slots(Rect r, double now)
        {
            // Ключ пересборки: сколько слотов по карману (мана растёт плавно — проверяем доступность, а не число).
            int key = magic.SlotsVersion << 8;
            for (int i = 0; i < magic.SlotInfo.Count; i++)
            {
                if (magic.Pool.Check(magic.SlotInfo[i].Cost, now).Ok) key |= 1 << i;
            }
            if (key != slotsKey)
            {
                slotsKey = key;
                sb.Length = 0;
                for (int i = 0; i < magic.Slots.Count && i < magic.SlotKeys.Count; i++)
                {
                    bool ok = (key & (1 << i)) != 0;
                    if (i >= magic.SlotInfo.Count) break;
                    sb.Append(ok ? "<color=#e7e9ee>" : "<color=#7a8090>");
                    sb.Append('[').Append(magic.SlotKeys[i].Replace("Key", "")).Append("] ");
                    sb.Append(magic.SlotInfo[i].Chain).Append("  ").Append(System.Math.Round(magic.SlotInfo[i].Cost)).Append(" маны</color>\n");
                }
                sb.Append("<color=#9aa3b5>Tab — гримуар · [ЛКМ] F Z H — приёмы · C рывок · X блок · B броня · M усиление</color>");
                slotsText = sb.ToString();
            }
            GUI.Label(new Rect(r.x + 270, r.y - 68, 640, 120), slotsText, small);
        }

        string statusText = "";
        int statusKey = -1;
        HeroWarrior warrior;

        /// <summary>Броня, блок, усиление — строка над полосками, пересобирается при изменении.</summary>
        void Status(GameCore core, Rect r)
        {
            HeroWarrior w = warrior != null ? warrior : (warrior = GetComponent<HeroWarrior>());
            int key = core.Defense.Armor.GetHashCode() ^ (core.Defense.Blocking ? 1 : 0) ^ (w != null && w.InnerOn ? 2 : 0);
            if (key != statusKey)
            {
                statusKey = key;
                statusText = "Броня: " + core.Defense.Armor.Name + (core.Defense.Blocking ? " · блок" : "") + (w != null && w.InnerOn ? " · ✦ усиление" : "");
            }
            GUI.Label(r, statusText, label);
        }

        /// <summary>Ближайший враг, который бьётся с героем: имя и здоровье.</summary>
        void Target(GameCore core, double now)
        {
            Enemy best = null;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Idle || e.Mode == EnemyMode.Dead || e.Mode == EnemyMode.Return) continue;
                best = e;
                break;
            }
            int key = best == null ? -1 : best.GetHashCode() ^ Mathf.CeilToInt((float)best.Hp) * 7919;
            if (key != targetKey)
            {
                targetKey = key;
                targetText = best == null ? "" : best.Kind.Name + " · " + Mathf.CeilToInt((float)best.Hp) + " / " + Mathf.CeilToInt((float)best.MaxHp);
            }
            if (best != null)
            {
                var r = new Rect(Screen.width / 2f - 160, 14, 320, 20);
                Bar(r, (float)(best.Hp / best.MaxHp), new Color(0.75f, 0.2f, 0.2f), targetText);
            }
        }

        void Log()
        {
            if (magic.Log.Version != logVersion)
            {
                logVersion = magic.Log.Version;
                sb.Length = 0;
                foreach (GameLog.Line l in magic.Log.Lines)
                {
                    sb.Append("<color=#").Append(ColorUtility.ToHtmlStringRGB(l.Color)).Append('>').Append(l.Text).Append("</color>\n");
                }
                logText = sb.ToString();
            }
            GUI.Label(new Rect(Screen.width - 520, 70, 508, 200), logText, small);
        }

        void Bar(Rect r, float k, Color c, string text)
        {
            GUI.color = new Color(0f, 0f, 0f, 0.55f);
            GUI.DrawTexture(r, fill);
            GUI.color = c;
            GUI.DrawTexture(new Rect(r.x, r.y, r.width * Mathf.Clamp01(k), r.height), fill);
            GUI.color = Color.white;
            GUI.Label(new Rect(r.x + 6, r.y, r.width, r.height), text, label);
        }

        void Styles()
        {
            fill = Texture2D.whiteTexture;
            box = new GUIStyle(GUI.skin.box) { alignment = TextAnchor.MiddleLeft, fontSize = 14, padding = new RectOffset(10, 10, 6, 6) };
            label = new GUIStyle(GUI.skin.label) { fontSize = 12, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleLeft };
            label.normal.textColor = Color.white;
            small = new GUIStyle(GUI.skin.label) { fontSize = 13, richText = true, alignment = TextAnchor.UpperLeft, wordWrap = true };
            big = new GUIStyle(GUI.skin.box) { fontSize = 22, alignment = TextAnchor.MiddleCenter };
        }
    }
}
