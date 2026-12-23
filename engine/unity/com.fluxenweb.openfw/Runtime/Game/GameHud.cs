// HUD игры (IMGUI — временно, до интерфейса на UI Toolkit): здоровье, мана, выносливость,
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
        string slotsText = "", logText = "", targetText = "", armsText = "";
        int slotsKey = -1, logVersion = -1, targetKey = -1, armsKey = -1;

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

            if (magic.Pool != null) Slots(new Rect(x, y + 68, 900, 48), now);
            if (magic.Arms != null) ArmsPanel(new Rect(x, y - 96, 480, 92), now);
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
            int key = 0;
            for (int i = 0; i < magic.SlotInfo.Count; i++)
            {
                if (magic.SlotInfo[i] != null && magic.Pool.Check(magic.SlotInfo[i].Cost, now).Ok) key |= 1 << i;
            }
            // Слоты меняются в гримуаре: версия — в ключ, чтобы текст пересобрался.
            key |= (magic.Grimoire != null ? magic.Grimoire.Version : 0) << 8;
            if (key != slotsKey)
            {
                slotsKey = key;
                sb.Length = 0;
                for (int i = 0; i < magic.Slots.Count && i < magic.SlotKeys.Count; i++)
                {
                    if (magic.SlotInfo[i] == null)
                    {
                        sb.Append("<color=#4d5260>[").Append(magic.SlotKeys[i].Replace("Key", "")).Append("] — пусто</color>\n");
                        continue;
                    }
                    bool ok = (key & (1 << i)) != 0;
                    sb.Append(ok ? "<color=#e7e9ee>" : "<color=#7a8090>");
                    sb.Append('[').Append(magic.SlotKeys[i].Replace("Key", "")).Append("] ");
                    sb.Append(magic.SlotInfo[i].Chain).Append("  ").Append(System.Math.Round(magic.SlotInfo[i].Cost)).Append(" маны").Append(magic.SlotReady[i] ? " (свиток)" : "").Append("</color>\n");
                }
                sb.Append("<color=#9aa3b5>[" + game.Core.GrimoireKey.Replace("Key", "") + "] гримуар · [Tab] круг · [ЛКМ] удар · F Z H приёмы · C рывок · X блок · B броня · M ярость · 1–9 оружие · WASD · пробел — прыжок · ПКМ — осмотреться и целиться</color>");
                slotsText = sb.ToString();
            }
            GUI.Label(new Rect(r.x + 270, r.y - 68, 640, 120), slotsText, small);
        }

        /// <summary>Оружие, броня, ярость, зачарование и тело; строка пересобирается, только когда что-то из этого изменилось.</summary>
        void ArmsPanel(Rect r, double now)
        {
            HeroArms a = magic.Arms;
            Defense def = game.Core.Defense;
            string kind = a.Weapon.Kind.Id;
            int level = a.Arms.Level(kind);
            int xp = Mathf.FloorToInt((float)a.Arms.Xp(kind));
            int left = Mathf.CeilToInt((float)a.EnchantLeft(now));
            int key = a.Weapon.Weapon.Id.GetHashCode() * 17 + def.Armor.Id.GetHashCode() * 31 + (def.Blocking ? 1 : 0) + (a.InnerOn ? 2 : 0)
                + left * 101 + level * 1009 + xp * 7919 + a.BodyLevel * 104729 + magic.GearVersion * 15485863;
            if (key == armsKey) { GUI.Label(r, armsText, small); return; }
            armsKey = key;
            sb.Length = 0;
            double? next = a.Arms.Next(kind);
            sb.Append(a.Weapon.Weapon.Name).Append(" · ").Append(a.Weapon.Kind.Name).Append(": мастерство ").Append(level)
              .Append(" · опыт ").Append(xp).Append(next.HasValue ? " (до следующего " + Mathf.CeilToInt((float)next.Value) + ")" : " (предел)").Append('\n');
            sb.Append("Броня: ").Append(def.Armor.Name);
            if (def.Blocking) sb.Append(" · блок");
            if (a.InnerOn) sb.Append(" · <color=#ff7a45>ярость</color>");
            sb.Append('\n');
            if (left > 0) sb.Append("Клинок зачарован: ").Append(left).Append(" с\n");
            sb.Append("Тело ").Append(a.BodyLevel).Append(" ур. · сила ярости ").Append(System.Math.Round(a.Power * 100) / 100);
            if (magic.Gear.BusyHands != null) sb.Append("\n<color=#ffb859>Руки заняты: колдовать труднее</color>");
            else if (magic.Gear.Items.Count > 0)
            {
                sb.Append("\nПредметы: ");
                for (int i = 0; i < magic.Gear.Items.Count; i++) sb.Append(i > 0 ? ", " : "").Append(magic.Gear.Items[i].Name);
            }
            armsText = sb.ToString();
            GUI.Label(r, armsText, small);
        }

        /// <summary>Ближайший враг, который бьётся с героем: имя и здоровье.</summary>
        void Target(GameCore core, double now)
        {
            Enemy best = null;
            double bestD = double.PositiveInfinity;
            Vector2 me = game.Data.ToArea(magic.transform.position);
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Idle || e.Mode == EnemyMode.Dead || e.Mode == EnemyMode.Return) continue;
                if (e.Mode == EnemyMode.Hunt || e.Mode == EnemyMode.Feed || (e.Action != null && e.Action.Bite)) continue; // занят оленем, а не героем
                double dx = e.X - me.x, dz = e.Z - me.y, d = dx * dx + dz * dz;
                if (d >= bestD) continue;
                best = e;
                bestD = d;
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
