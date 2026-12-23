// Вид долины: числа cel-shading и ветра из data/look.json, общие для всех шейдеров OpenFW.
// Импорт кладёт их сюда; компонент сам раздаёт их шейдерам (глобальные свойства) при включении —
// и в игре, и в редакторе. Поменяли поле в инспекторе — картинка меняется сразу (для пробы;
// насовсем — правьте data/look.json и переимпортируйте).
using UnityEngine;
#if OPENFW_URP
using UnityEngine.Rendering.Universal;
#endif

namespace OpenFW
{
    [ExecuteAlways]
    [DisallowMultipleComponent]
    public class ValleyLook : MonoBehaviour
    {
        [Header("Свет ступенькой")]
        public Color lightColor = new Color(1f, 0.96f, 0.88f);
        [Tooltip("Цвет, на который умножается тень: холодный, не серый")] public Color shadowColor = new Color(0.56f, 0.56f, 0.81f);
        [Tooltip("Порог света по N·L (−1..1)")] public float threshold = 0.05f;
        [Tooltip("Мягкость границы света и тени")] public float softness = 0.12f;
        [Tooltip("Доля рассеянного света неба")] public float ambient = 0.35f;

        [Header("Кайма по краю силуэта")]
        public Color rimColor = Color.white;
        public float rimStrength = 0.25f;
        public float rimPower = 4f;

        [Header("Вода")]
        [Tooltip("Цвет воды у берега — для водопада (у глади свой материал)")] public Color waterTint = new Color(0.5f, 0.9f, 0.85f);

        [Header("Ветер (трава)")]
        [Tooltip("Наклон кончика, м")] public float windStrength = 0.22f;
        public float windSpeed = 1.3f;
        [Tooltip("Размер порыва, м")] public float windGust = 14f;

        [Header("Камера")]
        [Tooltip("Включить у главной камеры постобработку (свечение, цветокоррекция)")] public bool postProcessing;
        [Tooltip("Сглаживание краёв (SMAA)")] public bool antialiasing;

        void Start()
        {
#if OPENFW_URP
            // Только в игре: в редакторе это пометило бы сцену изменённой.
            Camera cam = Camera.main;
            if (!Application.isPlaying || cam == null) return;
            UniversalAdditionalCameraData data = cam.GetUniversalAdditionalCameraData();
            if (postProcessing)
            {
                data.renderPostProcessing = true;
                cam.allowHDR = true; // свечение ярче белого — до Bloom
            }
            if (antialiasing) data.antialiasing = AntialiasingMode.SubpixelMorphologicalAntiAliasing;
#endif
        }

        void OnEnable()
        {
            Apply();
        }

        void OnValidate()
        {
            Apply();
        }

        /// <summary>Время суток (DayNight, только в игре): цвет тени, доля света неба и кайма этого часа. Поля компонента не меняются.</summary>
        public void SetHour(Color shadow, float skyShare, float rimPart)
        {
            Shader.SetGlobalColor("_OpenFWToonShadow", shadow);
            Shader.SetGlobalVector("_OpenFWToonRamp", new Vector4(threshold, softness, skyShare, 0f));
            Color rim = rimColor;
            rim.a = rimPart;
            Shader.SetGlobalColor("_OpenFWToonRim", rim);
        }

        /// <summary>Раздаёт числа шейдерам OpenFW (глобальные свойства) — ясный день.</summary>
        public void Apply()
        {
            // Без DayNight: солнце в полной силе, звёзд и луны нет, небо берёт солнце у главного света (w = 0).
            Shader.SetGlobalVector("_OpenFWDay", new Vector4(1f, 1f, 1f, 0f));
            Shader.SetGlobalVector("_OpenFWSunDir", Vector4.zero);
            Shader.SetGlobalVector("_OpenFWMoonDir", Vector4.zero);
            Shader.SetGlobalColor("_OpenFWWaterTone", Color.white);
            Shader.SetGlobalColor("_OpenFWToonLight", lightColor);
            Shader.SetGlobalColor("_OpenFWToonShadow", shadowColor);
            Shader.SetGlobalVector("_OpenFWToonRamp", new Vector4(threshold, softness, ambient, 0f));
            Color rim = rimColor;
            rim.a = rimStrength;
            Shader.SetGlobalColor("_OpenFWToonRim", rim);
            Shader.SetGlobalVector("_OpenFWToonRimPower", new Vector4(rimPower, 0f, 0f, 0f));
            Shader.SetGlobalColor("_OpenFWWaterTint", waterTint);
            Shader.SetGlobalVector("_OpenFWWind", new Vector4(windStrength, windSpeed, windGust, 0f));
        }
    }
}
