// Подсказка в углу экрана, как в песочнице: что под ногами (поверхность и её метки), глубина воды
// и управление. Текст пересобирается, только когда что-то поменялось, — без мусора в каждом кадре.
using UnityEngine;

namespace OpenFW
{
    [RequireComponent(typeof(HeroController))]
    public class HeroHud : MonoBehaviour
    {
        const string Help = "WASD — идти · правая кнопка мыши — осмотреться · колесо — дистанция";

        HeroController hero;
        SurfaceInfo shownSurface;
        int shownDepth = -1;
        string text = "";
        GUIStyle style;

        void Awake()
        {
            hero = GetComponent<HeroController>();
        }

        void OnGUI()
        {
            SurfaceInfo s = hero.Surface;
            int depth = Mathf.RoundToInt(hero.Depth * 10f); // с точностью до 0,1 м
            if (s != shownSurface || depth != shownDepth)
            {
                shownSurface = s;
                shownDepth = depth;
                text = s == null ? Help : "Под ногами: " + s.name + " (" + string.Join(", ", s.tags) + ")" +
                    (depth > 0 ? " · вода " + (depth / 10f).ToString("0.0") + " м" : "") + "\n" + Help;
            }
            if (style == null)
            {
                style = new GUIStyle(GUI.skin.box);
                style.alignment = TextAnchor.UpperLeft;
                style.fontSize = 14;
                style.padding = new RectOffset(8, 8, 6, 6);
            }
            GUI.Box(new Rect(10, 10, 560, 48), text, style);
        }
    }
}
