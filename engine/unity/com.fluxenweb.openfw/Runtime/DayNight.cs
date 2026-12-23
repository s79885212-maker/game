// Смена дня и ночи в сцене Unity: общие часы мира и свет по часу. Правила — ядро (Core/World/DayCycle.cs, те же, что в песочнице),
// числа — data/daycycle.json и data/look.json из копии таблиц игры (GameWorld.DataDir). Ставит импорт долины (Editor/LookBuilder.cs).
//
// Работает только в Play: в редакторе сцена стоит в эталоне — ясный день из look.json. Поля «Час» и «Минут на сутки» можно
// крутить в инспекторе прямо в игре: так проще всего посмотреть любое время.
//
// Что меняется: солнце или луна (один направленный свет), тень и рассеянный свет шейдеров долины, небо со звёздами, дымка,
// вода, свечение рун и фонарей, ближайшие огни, час у зверей (CreatureLife). Материалы — копии на время игры: файлы не портятся.
using System.Collections.Generic;
using System.IO;
using OpenFW.Core;
using OpenFW.Game;
using OpenFW.World;
using UnityEngine;

namespace OpenFW
{
    [DefaultExecutionOrder(-50)] // раньше зверей: им нужен час этого кадра
    [DisallowMultipleComponent]
    public class DayNight : MonoBehaviour
    {
        [Tooltip("Который час, 0–24. В игре идёт сам; можно крутить")] [Range(0f, 24f)] public float hour = 10.5f;
        [Tooltip("Настоящих минут на игровые сутки; 0 — время стоит. Насовсем — data/daycycle.json → dayMinutes")] public float dayMinutes = 24f;
        [Tooltip("Солнце сцены; пусто — RenderSettings.sun")] public Light sun;
        [Tooltip("Дальше этого от камеры огни не светят, м")] public float lampDistance = 60f;

        /// <summary>Вид сейчас (ядро) или null, пока таблиц нет.</summary>
        public DayLook Now { get; private set; }
        public DayCycle Cycle { get; private set; }

        static readonly int Day = Shader.PropertyToID("_OpenFWDay");
        static readonly int SunDir = Shader.PropertyToID("_OpenFWSunDir"), MoonDir = Shader.PropertyToID("_OpenFWMoonDir");
        static readonly int SunColor = Shader.PropertyToID("_OpenFWSunColor"), MoonColor = Shader.PropertyToID("_OpenFWMoonColor");
        static readonly int WaterTone = Shader.PropertyToID("_OpenFWWaterTone");
        static readonly int Zenith = Shader.PropertyToID("_Zenith"), Horizon = Shader.PropertyToID("_Horizon");
        static readonly int CloudColor = Shader.PropertyToID("_CloudColor"), CloudShade = Shader.PropertyToID("_CloudShade");
        static readonly int Emission = Shader.PropertyToID("_EmissionColor");

        /// <summary>Свет не гаснет совсем: выключенное солнце URP убирает из кадра, и пропали бы направление и тени.</summary>
        const float MinContrast = 0.002f;
        /// <summary>Как часто искать ближайшие огни, с.</summary>
        const float LampsEvery = 0.5f;
        /// <summary>Сила лампы Unity, при которой огонь с power 1 освещает землю под собой как в снимках.</summary>
        const float LampPower = 6f;

        sealed class Lamp
        {
            public Vector3 At;
            public LampKind Kind;
            public Color Color;
            public float Distance;
        }

        ValleyLook look;
        CreatureLife life;
        Color ground, dayHorizon;
        float reflection;
        Material sky;
        readonly List<Material> waters = new List<Material>();
        readonly List<Material> glowing = new List<Material>();
        readonly List<Color> glowColors = new List<Color>();
        readonly List<Material> copies = new List<Material>();
        readonly List<Lamp> lamps = new List<Lamp>();
        readonly List<Lamp> near = new List<Lamp>();
        readonly List<Light> lights = new List<Light>();
        float lampsAt = -1f;

        void Start()
        {
            try
            {
                Json day = Read("daycycle.json"), view = Read("look.json");
                Cycle = new DayCycle(DayParams.FromJson(day, view));
            }
            catch (IOException e)
            {
                Debug.LogWarning("DayNight: время суток стоит — нет таблиц (" + e.Message + "). Переимпортируйте долину.");
                enabled = false;
                return;
            }
            hour = (float)Cycle.Params.StartHour;
            dayMinutes = (float)Cycle.Params.DayMinutes;
            Now = new DayLook();
            if (sun == null) sun = RenderSettings.sun;
            look = FindAnyObjectByType<ValleyLook>();
            life = FindAnyObjectByType<CreatureLife>();
            ground = RenderSettings.ambientGroundColor;
            dayHorizon = RenderSettings.ambientEquatorColor;
            reflection = RenderSettings.reflectionIntensity;
            if (RenderSettings.skybox != null) RenderSettings.skybox = sky = Copy(RenderSettings.skybox);
            OwnMaterials();
            FindLamps();
            Apply();
        }

        static Json Read(string file) => JsonReader.Parse(File.ReadAllText(Path.Combine(GameWorld.DataDir, file)));

        Material Copy(Material m)
        {
            var c = new Material(m);
            copies.Add(c);
            return c;
        }

        /// <summary>Воде и светящемуся — копии материалов на время игры, по одной на каждый общий.</summary>
        void OwnMaterials()
        {
            var made = new Dictionary<Material, Material>();
            foreach (Renderer r in GetComponentsInChildren<Renderer>(true))
            {
                Material[] list = r.sharedMaterials;
                bool changed = false;
                for (int i = 0; i < list.Length; i++)
                {
                    Material m = list[i];
                    if (m == null) continue;
                    bool water = m.shader.name == "OpenFW/ToonWater";
                    if (!water && !(m.IsKeywordEnabled("_EMISSION") && m.HasProperty(Emission))) continue;
                    if (!made.TryGetValue(m, out Material own))
                    {
                        made[m] = own = Copy(m);
                        if (water) waters.Add(own);
                        else
                        {
                            glowing.Add(own);
                            glowColors.Add(own.GetColor(Emission));
                        }
                    }
                    list[i] = own;
                    changed = true;
                }
                if (changed) r.sharedMaterials = list;
            }
        }

        void FindLamps()
        {
            foreach (PropInfo p in GetComponentsInChildren<PropInfo>())
            {
                if (p.kind == null || !Cycle.Params.Lamps.TryGetValue(p.kind, out LampKind kind)) continue;
                lamps.Add(new Lamp { At = p.transform.position + Vector3.up * (float)kind.Height, Kind = kind, Color = Srgb(DayCycle.HexRgb(kind.Color)) });
            }
            int count = Mathf.Min(Cycle.Params.LampsMax, lamps.Count);
            for (int i = 0; i < count; i++)
            {
                var go = new GameObject("Night Lamp");
                go.transform.SetParent(transform, false);
                Light l = go.AddComponent<Light>();
                l.type = LightType.Point;
                l.shadows = LightShadows.None;
                l.enabled = false;
                lights.Add(l);
            }
        }

        void Update()
        {
            if (Cycle == null) return;
            if (dayMinutes > 0f) hour = (float)DayCycle.HourAt(Time.deltaTime, hour, dayMinutes);
            Apply();
        }

        void Apply()
        {
            DayLook d = Cycle.At(hour, Now);
            float contrast = Mathf.Max((float)d.Contrast, MinContrast);

            if (sun != null)
            {
                sun.transform.rotation = Quaternion.LookRotation(-World(d.LightDir));
                sun.color = Srgb(d.LightColor);
                sun.intensity = (float)d.Intensity * contrast;
            }
            // Шейдеры долины делят цвет солнца обратно на contrast и гасят им саму ступеньку: у горизонта свет равен тени.
            Shader.SetGlobalVector(Day, new Vector4((float)d.Contrast, 1f / contrast, (float)d.Glow, (float)d.Stars));
            Shader.SetGlobalVector(SunDir, Dir(d.Sun, (float)Cycle.Params.SunSize));
            Shader.SetGlobalVector(MoonDir, Dir(d.Moon, (float)Cycle.Params.MoonSize));
            Shader.SetGlobalColor(SunColor, Srgb(d.SunColor));
            Shader.SetGlobalColor(MoonColor, Srgb(DayCycle.HexRgb(Cycle.Params.MoonColor)));
            Shader.SetGlobalColor(WaterTone, Srgb(d.Water));
            if (look != null) look.SetHour(Srgb(d.Shadow), (float)d.Ambient, (float)d.Rim);

            Color zenith = Srgb(d.Zenith), horizon = Srgb(d.Horizon);
            RenderSettings.ambientSkyColor = zenith;
            RenderSettings.ambientEquatorColor = horizon;
            RenderSettings.ambientGroundColor = ground * (horizon.grayscale / Mathf.Max(0.01f, dayHorizon.grayscale));
            // Отражения обычных материалов сняты с дневного неба — ночью их гасим.
            RenderSettings.reflectionIntensity = reflection * Mathf.Clamp01(horizon.grayscale / Mathf.Max(0.01f, dayHorizon.grayscale));
            RenderSettings.fogColor = Srgb(d.Fog);
            RenderSettings.fogStartDistance = (float)d.FogNear;
            RenderSettings.fogEndDistance = (float)d.FogFar;

            if (sky != null) PaintSky(sky, d, zenith, horizon);
            foreach (Material m in waters) PaintSky(m, d, zenith, horizon);
            for (int i = 0; i < glowing.Count; i++) glowing[i].SetColor(Emission, glowColors[i] * (float)d.Glow);

            // Звери живут по тем же часам.
            if (life != null)
            {
                life.dayMinutes = 0f;
                life.hour = hour;
            }
            Lamps(d);
        }

        static void PaintSky(Material m, DayLook d, Color zenith, Color horizon)
        {
            m.SetColor(Zenith, zenith);
            m.SetColor(Horizon, horizon);
            m.SetColor(CloudColor, Srgb(d.Cloud));
            if (m.HasProperty(CloudShade)) m.SetColor(CloudShade, Srgb(d.CloudShade));
        }

        /// <summary>Огни рядом с камерой: свет переходит к ближайшим, остальные только светятся сами.</summary>
        void Lamps(DayLook d)
        {
            if (lights.Count == 0) return;
            float on = (float)DayCycle.LampsLit(d.Night, Cycle.Params.LampsOn);
            Camera cam = Camera.main;
            if (cam != null && on > 0f && (lampsAt < 0f || Time.time - lampsAt > LampsEvery))
            {
                lampsAt = Time.time;
                near.Clear();
                foreach (Lamp l in lamps)
                {
                    l.Distance = (l.At - cam.transform.position).sqrMagnitude;
                    if (l.Distance > lampDistance * lampDistance) continue;
                    int i = near.Count;
                    while (i > 0 && near[i - 1].Distance > l.Distance) i--;
                    if (i >= lights.Count) continue;
                    near.Insert(i, l);
                    if (near.Count > lights.Count) near.RemoveAt(near.Count - 1);
                }
            }
            for (int i = 0; i < lights.Count; i++)
            {
                bool lit = on > 0f && i < near.Count;
                Light light = lights[i];
                if (light.enabled != lit) light.enabled = lit;
                if (!lit) continue;
                Lamp l = near[i];
                light.transform.position = l.At;
                light.color = l.Color;
                light.range = (float)l.Kind.Reach;
                light.intensity = on * (float)l.Kind.Power * LampPower * (float)DayCycle.LampFlicker(Time.time, l.At.x + l.At.z, l.Kind.Flicker);
            }
        }

        void OnDestroy()
        {
            foreach (Material m in copies) if (m != null) Destroy(m);
            if (look != null) look.Apply(); // общие свойства шейдеров — обратно к ясному дню
        }

        /// <summary>Оси области → Unity: z на юг становится z на север.</summary>
        static Vector3 World(double[] d) => new Vector3((float)d[0], (float)d[1], -(float)d[2]);

        /// <summary>Направление и в w — 1 − cos радиуса диска (в шейдере неба больше нуля — время суток идёт).</summary>
        static Vector4 Dir(double[] d, float degrees)
        {
            Vector3 v = World(d);
            return new Vector4(v.x, v.y, v.z, 1f - Mathf.Cos(degrees * Mathf.Deg2Rad));
        }

        static Color Srgb(double[] c) => new Color((float)c[0], (float)c[1], (float)c[2], 1f);
    }
}
