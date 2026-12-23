// Вид заклинания в игре — только из параметров (SceneCast.Visual ← data/magic/visual.json), как в песочнице:
//   цвет — вещество или аспект энергии; фигура — след в мире (projectile — вытянутый сгусток, wall — плита,
//   sphere — шар); размер — Scale; дрожь — Unstable (0 — ровно, 1 — вот-вот сорвётся).
// Никаких эффектов «под конкретное заклинание». Объекты берутся из пула и возвращаются — в кадре нет новых.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;

namespace OpenFW.Game
{
    public class SpellLook : MonoBehaviour
    {
        [Tooltip("Размер сгустка при Scale = 1, м")] public float size = 0.45f;
        [Tooltip("Сколько живёт вспышка попадания, с")] public float burstTime = 0.45f;
        [Tooltip("Во сколько раз вспышка больше сгустка")] public float burstSize = 4f;

        sealed class Live
        {
            public Transform T;
            public Renderer R;
            public string Shape;
            public float Unstable, Scale;
            public Vector3 Base;
            public float BurstAt = -1f;
        }

        readonly Dictionary<Transform, Live> live = new Dictionary<Transform, Live>();
        readonly Dictionary<string, Stack<Live>> free = new Dictionary<string, Stack<Live>>();
        readonly List<Live> bursts = new List<Live>();
        MaterialPropertyBlock block;

        void Awake()
        {
            block = new MaterialPropertyBlock();
        }

        /// <summary>Начать полёт: сгусток в руке мага.</summary>
        public Transform Show(SceneVisual v, Vector3 at)
        {
            Live l = Take(Shape(v));
            l.Unstable = (float)v.Unstable;
            l.Scale = size * Mathf.Max(0.4f, (float)v.Scale);
            l.Base = Size(l.Shape) * l.Scale;
            l.T.localScale = l.Base;
            l.T.position = at;
            Shapes.Paint(l.R, block, Shapes.Parse(v.Color), 2f);
            return l.T;
        }

        /// <summary>Сдвинуть по полёту; неустойчивое дрожит (как круг в песочнице).</summary>
        public void Move(Transform t, Vector3 at, Vector3 dir)
        {
            Live l;
            if (t == null || !live.TryGetValue(t, out l)) return;
            Vector3 shake = l.Unstable > 0f ? Random.insideUnitSphere * l.Unstable * l.Scale * 0.6f : Vector3.zero;
            t.position = at + shake;
            if (dir.sqrMagnitude > 1e-6f) t.rotation = Quaternion.LookRotation(dir);
        }

        /// <summary>Размер от обычного: 1 — как в полёте; пока заклинание набирает силу — меньше.</summary>
        public void Grow(Transform t, float k)
        {
            Live l;
            if (t != null && live.TryGetValue(t, out l)) t.localScale = l.Base * Mathf.Clamp01(k);
        }

        public void Hide(Transform t)
        {
            Live l;
            if (t == null || !live.TryGetValue(t, out l) || l.BurstAt >= 0f) return;
            Give(l);
        }

        /// <summary>Вспышка на месте попадания: шар цвета заклинания растёт и гаснет.</summary>
        public void Burst(SceneVisual v, Vector3 at)
        {
            if (v == null) return;
            Live l = Take("sphere");
            l.Scale = size * Mathf.Max(0.4f, (float)v.Scale);
            l.T.position = at;
            l.T.localScale = Vector3.one * l.Scale;
            l.BurstAt = Time.time;
            Shapes.Paint(l.R, block, Shapes.Parse(v.Color), 3f);
            bursts.Add(l);
        }

        void Update()
        {
            for (int i = bursts.Count - 1; i >= 0; i--)
            {
                Live l = bursts[i];
                float k = (Time.time - l.BurstAt) / burstTime;
                if (k >= 1f)
                {
                    l.BurstAt = -1f;
                    bursts.RemoveAt(i);
                    Give(l);
                    continue;
                }
                l.T.localScale = Vector3.one * l.Scale * Mathf.Lerp(1f, burstSize, Mathf.Sqrt(k));
            }
        }

        static string Shape(SceneVisual v) => v.Geometry == "projectile" || v.Geometry == "wall" ? v.Geometry : "sphere";

        /// <summary>Пропорции фигуры: projectile — вытянут по полёту, wall — плита поперёк.</summary>
        static Vector3 Size(string shape)
        {
            switch (shape)
            {
                case "projectile": return new Vector3(0.8f, 0.8f, 1.8f);
                case "wall": return new Vector3(4f, 2.5f, 0.6f);
                default: return Vector3.one;
            }
        }

        Live Take(string shape)
        {
            Stack<Live> s;
            Live l;
            if (free.TryGetValue(shape, out s) && s.Count > 0) l = s.Pop();
            else
            {
                GameObject g = Shapes.Make(shape == "wall" ? "box" : "sphere", "Spell " + shape, Shapes.Glow);
                g.transform.SetParent(transform, false);
                Renderer r = g.GetComponent<Renderer>();
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                l = new Live { T = g.transform, R = r, Shape = shape };
            }
            l.T.gameObject.SetActive(true);
            live[l.T] = l;
            return l;
        }

        void Give(Live l)
        {
            live.Remove(l.T);
            l.T.gameObject.SetActive(false);
            Stack<Live> s;
            if (!free.TryGetValue(l.Shape, out s)) free[l.Shape] = s = new Stack<Live>();
            s.Push(l);
        }
    }
}
