// Вид ударов оружием (в песочнице — web/scene.js → slashTrail, arrowTrail, particles): светлая дуга взмаха по ширине приёма,
// линия стрелы и искры на цели. Числа — data/warrior.json → strikeLook, форма дуги — SlashShape из ядра (dotnet test).
// Всё берётся из пула и возвращается: в кадре новых объектов нет. Цвет — зачарование клинка, иначе свечение оружия, иначе общий.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    public class SlashView : MonoBehaviour
    {
        // Искра на цели: растёт от Spark.From до Spark.To метров за SparkTime с и гаснет (в песочнице — 18 частиц; здесь шар).
        const float SparkFrom = 0.15f, SparkTo = 0.7f, SparkTime = 0.25f, SparkOpacity = 0.9f;
        // Толщина линии стрелы, м.
        const float ArrowWidth = 0.04f;

        sealed class Fx
        {
            public Transform T;
            public Renderer R;
            public Mesh Mesh;
            public Color Color;
            public float At = -1f, Time, Opacity;
            public bool Live => At >= 0f;
        }

        readonly List<Fx> slashes = new List<Fx>(), arrows = new List<Fx>(), sparks = new List<Fx>();
        readonly List<Vector3> verts = new List<Vector3>();
        List<int> tris;
        MaterialPropertyBlock block;
        SlashLook slashLook;
        ArrowLook arrowLook;
        // Одновременно на экране: размах обычно один, но быстрые приёмы и стрелы могут перекрываться.
        const int Pool = 4, SparkPool = 12;

        void Awake()
        {
            block = new MaterialPropertyBlock();
        }

        /// <summary>Числа вида из данных; зовёт HeroMagic, когда ядро готово.</summary>
        public void Setup(WarriorParams w)
        {
            if (slashLook != null) return;
            slashLook = w.Slash;
            arrowLook = w.Arrow;
            // Треугольники дуги одни для всех взмахов: число сегментов — из данных.
            tris = new List<int>();
            for (int i = 0; i < slashLook.Segments; i++)
            {
                int a = i * 2;
                tris.Add(a); tris.Add(a + 1); tris.Add(a + 2);
                tris.Add(a + 1); tris.Add(a + 3); tris.Add(a + 2);
            }
            for (int i = 0; i < Pool; i++) slashes.Add(MakeSlash());
            for (int i = 0; i < Pool; i++) arrows.Add(MakeBox("Arrow"));
            for (int i = 0; i < SparkPool; i++) sparks.Add(MakeSphere());
        }

        public bool Ready => slashLook != null;

        // ---------- показать ----------

        /// <summary>Взмах: дуга шириной arc градусов перед магом на дальности reach, на высоте strikeLook.slash.height и с наклоном tilt.</summary>
        public void Swing(Vector3 feet, Vector3 forward, double reach, double arc, Color color)
        {
            Fx f = Take(slashes);
            if (f == null) return;
            var ring = SlashShape.Ring(slashLook, reach, arc);
            verts.Clear();
            foreach (var p in ring)
            {
                verts.Add(new Vector3((float)p.InX, 0f, (float)p.InZ));
                verts.Add(new Vector3((float)p.OutX, 0f, (float)p.OutZ));
            }
            f.Mesh.Clear();
            f.Mesh.SetVertices(verts);
            f.Mesh.SetTriangles(tris, 0);
            f.Mesh.RecalculateBounds();
            Vector3 fwd = forward.sqrMagnitude > 1e-6f ? forward : Vector3.forward;
            f.T.position = feet + Vector3.up * (float)slashLook.Height;
            f.T.rotation = Quaternion.LookRotation(fwd) * Quaternion.AngleAxis((float)slashLook.Tilt * Mathf.Rad2Deg, Vector3.forward);
            Start(f, color, (float)slashLook.Time, (float)slashLook.Opacity);
        }

        /// <summary>Стрела: тонкая линия from → to.</summary>
        public void Arrow(Vector3 from, Vector3 to, Color color)
        {
            Fx f = Take(arrows);
            if (f == null) return;
            Vector3 d = to - from;
            float len = d.magnitude;
            if (len < 1e-3f) return;
            f.T.position = from + d * 0.5f;
            f.T.rotation = Quaternion.LookRotation(d / len);
            f.T.localScale = new Vector3(ArrowWidth, ArrowWidth, len);
            Start(f, color, (float)arrowLook.Time, (float)arrowLook.Opacity);
        }

        /// <summary>Искра на цели: шар растёт и гаснет.</summary>
        public void Spark(Vector3 at, Color color)
        {
            Fx f = Take(sparks);
            if (f == null) return;
            f.T.position = at;
            f.T.localScale = Vector3.one * SparkFrom;
            Start(f, color, SparkTime, SparkOpacity);
        }

        /// <summary>Высота груди из данных стрелы (откуда летит) — для HeroMagic.</summary>
        public float ArrowHeight => (float)arrowLook.Height;

        // ---------- кадр ----------

        void Update()
        {
            if (slashLook == null) return;
            Tick(slashes, false);
            Tick(arrows, false);
            Tick(sparks, true);
        }

        void Tick(List<Fx> list, bool grow)
        {
            for (int i = 0; i < list.Count; i++)
            {
                Fx f = list[i];
                if (!f.Live) continue;
                float k = (Time.time - f.At) / f.Time;
                if (k >= 1f)
                {
                    f.At = -1f;
                    f.T.gameObject.SetActive(false);
                    continue;
                }
                Color c = f.Color;
                c.a = (float)SlashShape.Fade(f.Opacity, k);
                Shapes.Paint(f.R, block, c);
                if (grow) f.T.localScale = Vector3.one * Mathf.Lerp(SparkFrom, SparkTo, Mathf.Sqrt(k));
            }
        }

        // ---------- пул ----------

        static Fx Take(List<Fx> list)
        {
            Fx oldest = null;
            foreach (Fx f in list)
            {
                if (!f.Live) return f;
                if (oldest == null || f.At < oldest.At) oldest = f;
            }
            return oldest; // все заняты — перебиваем самый старый
        }

        static void Start(Fx f, Color color, float time, float opacity)
        {
            f.Color = color;
            f.Time = time;
            f.Opacity = opacity;
            f.At = UnityEngine.Time.time;
            f.T.gameObject.SetActive(true);
        }

        Fx MakeSlash()
        {
            var g = new GameObject("Slash");
            g.transform.SetParent(transform, false);
            var mesh = new Mesh { name = "OpenFW Slash" };
            g.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = g.AddComponent<MeshRenderer>();
            Prepare(r);
            g.SetActive(false);
            return new Fx { T = g.transform, R = r, Mesh = mesh };
        }

        Fx MakeBox(string name)
        {
            GameObject g = Shapes.Make("box", name, Shapes.Fx);
            g.transform.SetParent(transform, false);
            g.GetComponent<Renderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            g.SetActive(false);
            return new Fx { T = g.transform, R = g.GetComponent<Renderer>() };
        }

        Fx MakeSphere()
        {
            GameObject g = Shapes.Make("sphere", "Spark", Shapes.Fx);
            g.transform.SetParent(transform, false);
            g.GetComponent<Renderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            g.SetActive(false);
            return new Fx { T = g.transform, R = g.GetComponent<Renderer>() };
        }

        static void Prepare(Renderer r)
        {
            r.sharedMaterial = Shapes.Fx;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }
    }
}
