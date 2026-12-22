// Подписи над целью (IMGUI): числа урона и лечения, слова «мимо», «увернулся», «повержен».
// Что показать, как подпись поднимается и гаснет — Core/World/Popups.cs (dotnet test), числа и цвета — visual.json → popups.
// Здесь только перевод точки области в экран и рисование; в кадре — один проход по живым подписям, без новых объектов.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [RequireComponent(typeof(HeroMagic))]
    public class PopupView : MonoBehaviour
    {
        GameWorld game;
        GUIStyle style;
        readonly List<PopupFrame> frames = new List<PopupFrame>();
        readonly GUIContent content = new GUIContent();

        void Awake()
        {
            HeroMagic magic = GetComponent<HeroMagic>();
            game = magic.game != null ? magic.game : FindAnyObjectByType<GameWorld>();
        }

        void OnGUI()
        {
            if (Event.current.type != EventType.Repaint || game == null || game.Core == null) return;
            Camera cam = Camera.main;
            if (cam == null) return;
            if (style == null) style = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter, fontStyle = FontStyle.Bold, wordWrap = false };
            game.Core.Popups.Frames(game.Now, frames);
            Color keep = GUI.color;
            foreach (PopupFrame f in frames)
            {
                Popup p = f.Popup;
                Vector3 at = game.OnGround(p.X, p.Z) + Vector3.up * (float)(p.Kind.Height + f.Rise);
                Vector3 s = cam.WorldToScreenPoint(at);
                if (s.z <= 0f) continue;
                style.fontSize = (int)p.Kind.Size;
                content.text = p.Text;
                Vector2 size = style.CalcSize(content);
                var r = new Rect(s.x - size.x / 2f, Screen.height - s.y - size.y / 2f, size.x, size.y);
                // Тень — тем же текстом чёрным, чтобы читалось на любом фоне.
                GUI.color = new Color(0f, 0f, 0f, (float)f.Alpha * 0.8f);
                style.normal.textColor = Color.black;
                GUI.Label(new Rect(r.x + 1, r.y + 1, r.width, r.height), content, style);
                Color c = Shapes.Parse(p.Kind.Color);
                c.a = (float)f.Alpha;
                GUI.color = Color.white;
                style.normal.textColor = c;
                GUI.Label(r, content, style);
            }
            GUI.color = keep;
        }
    }
}
