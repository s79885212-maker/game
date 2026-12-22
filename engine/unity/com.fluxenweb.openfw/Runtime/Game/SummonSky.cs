// Отражение неба и долины для воды, льда и кристаллов: Reflection Probe рядом с существами, снимок — раз в несколько секунд
// (summons.json → lod.reflect), по одной грани куба за кадр. Шейдеры существ читают его сами (_OpenFWSummonSky),
// поэтому на остальной мир он не влияет.
using UnityEngine;
using UnityEngine.Rendering;
using OpenFW.World;

namespace OpenFW.Game
{
    public sealed class SummonSky
    {
        /// <summary>Снимаем с высоты: иначе половина отражения — ноги самого существа.</summary>
        const float Lift = 5f;
        static readonly int Sky = Shader.PropertyToID("_OpenFWSummonSky"), On = Shader.PropertyToID("_OpenFWSummonSkyOn");

        readonly ReflectionProbe probe;
        readonly float every;
        float next;
        int render = -1;

        public SummonSky(Transform parent, SummonLook look)
        {
            // Проектные настройки качества могут выключать съёмку в игре целиком.
            QualitySettings.realtimeReflectionProbes = true;
            var go = new GameObject("Summon Sky");
            go.transform.SetParent(parent, false);
            probe = go.AddComponent<ReflectionProbe>();
            probe.mode = ReflectionProbeMode.Realtime;
            probe.refreshMode = ReflectionProbeRefreshMode.ViaScripting;
            probe.timeSlicingMode = ReflectionProbeTimeSlicingMode.IndividualFaces;
            probe.resolution = look.ReflectSize;
            probe.hdr = true;
            probe.farClipPlane = 600f;
            probe.shadowDistance = 0f;
            probe.importance = 0;
            probe.size = Vector3.one * 0.01f; // объёма нет: чужие материалы его не подхватят
            every = (float)look.ReflectEvery;
            Shader.SetGlobalVector(On, new Vector4(0f, 0f, 0f, 0f));
        }

        public void Update(Vector3 at)
        {
            if (render >= 0 && probe.IsFinishedRendering(render))
            {
                render = -1;
                Texture t = probe.texture;
                if (t != null)
                {
                    Shader.SetGlobalTexture(Sky, t);
                    Shader.SetGlobalVector(On, new Vector4(1f, Mathf.Max(1, t.mipmapCount - 1), 0f, 0f));
                }
            }
            if (render >= 0 || Time.time < next) return;
            next = Time.time + every;
            probe.transform.position = at + Vector3.up * Lift;
            render = probe.RenderProbe();
        }
    }
}
