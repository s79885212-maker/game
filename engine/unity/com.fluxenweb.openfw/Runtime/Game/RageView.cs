// Ярость воина на глазах (этап О4; в песочнице — web/rage.js): пока горит усиление, от героя исходит жар — пульсирующая аура
// (открытый конус, яркий у ног и гаснущий кверху), кольцо у ног и угли, поднимающиеся по спирали. Числа — data/warrior.json →
// inner.look, форма и плавность — RageGlow из ядра (проверено dotnet test); здесь только три сетки, созданные один раз.
// В кадре нет новых объектов: аура и кольцо — по одному мешу, все угли — один мех из квадратов, повёрнутых к камере.
// Выключено — группа скрыта и ничего не считается (docs/world/performance.md).
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [RequireComponent(typeof(HeroMagic))]
    public class RageView : MonoBehaviour
    {
        // Сколько колец по высоте у ауры (в песочнице — 4 отрезка) и сегментов по кругу.
        const int AuraRings = 5, AuraSides = 24, RingSides = 32;
        // Положение и размер кольца у ног — доли look.radius и высота над землёй (как в песочнице).
        const float RingInner = 0.8f, RingOuter = 1.15f, RingLift = 0.04f, AuraTop = 0.55f;

        HeroMagic magic;
        RageGlow glow;
        RageLook look;
        Transform root, aura, ring;
        Renderer auraR, ringR, embersR;
        Mesh embersMesh;
        Vector3[] verts;
        Color auraColor, coreColor;
        MaterialPropertyBlock block;
        Camera cam;

        void Awake()
        {
            magic = GetComponent<HeroMagic>();
            block = new MaterialPropertyBlock();
        }

        void Update()
        {
            if (magic.Arms == null || magic.game == null || magic.game.Core == null) return;
            if (glow == null) Build(magic.game.Core.Warrior.Inner.Look);
            glow.Set(magic.Arms.InnerOn ? magic.Arms.Power : 0);
            RageFrame f = glow.Step(Time.timeAsDouble, Time.deltaTime);
            if (root.gameObject.activeSelf != f.Visible) root.gameObject.SetActive(f.Visible);
            if (!f.Visible) return;

            Tint(auraR, auraColor, f.AuraOpacity);
            Tint(ringR, coreColor, f.RingOpacity);
            Tint(embersR, coreColor, f.EmberOpacity);
            aura.localScale = new Vector3((float)f.AuraScaleX, 1f, (float)f.AuraScaleZ);
            ring.localScale = new Vector3((float)f.RingScale, 1f, (float)f.RingScale);
            Embers();
        }

        void Tint(Renderer r, Color c, double opacity)
        {
            c.a = (float)opacity;
            Shapes.Paint(r, block, c);
        }

        // ---------- сетки (один раз) ----------

        void Build(RageLook l)
        {
            look = l;
            glow = new RageGlow(l, Random.Range(1, 1000));
            auraColor = Shapes.Parse(l.Color);
            coreColor = Shapes.Parse(l.Core);
            var go = new GameObject("Rage");
            root = go.transform;
            root.SetParent(transform, false);
            aura = Part("Aura", AuraMesh(l), out auraR);
            ring = Part("Ring", RingMesh(l), out ringR);
            ring.localPosition = new Vector3(0f, RingLift, 0f);
            embersMesh = EmbersMesh(l.Embers);
            Transform e = Part("Embers", embersMesh, out embersR);
            e.localPosition = Vector3.zero;
            root.gameObject.SetActive(false);
        }

        Transform Part(string name, Mesh mesh, out Renderer r)
        {
            var g = new GameObject(name);
            g.transform.SetParent(root, false);
            g.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = g.AddComponent<MeshRenderer>();
            mr.sharedMaterial = Shapes.Fx;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            r = mr;
            return g.transform;
        }

        /// <summary>Открытый конус от ног: радиус сужается кверху, прозрачность вершины — RageGlow.AuraShade (яркий низ, гаснущий верх).</summary>
        static Mesh AuraMesh(RageLook l)
        {
            var v = new System.Collections.Generic.List<Vector3>();
            var c = new System.Collections.Generic.List<Color>();
            var t = new System.Collections.Generic.List<int>();
            for (int i = 0; i < AuraRings; i++)
            {
                float k = i / (float)(AuraRings - 1);
                float r = (float)l.Radius * Mathf.Lerp(1f, AuraTop, k);
                float shade = (float)RageGlow.AuraShade(k);
                for (int s = 0; s <= AuraSides; s++)
                {
                    float a = s * Mathf.PI * 2f / AuraSides;
                    v.Add(new Vector3(Mathf.Cos(a) * r, k * (float)l.Height, Mathf.Sin(a) * r));
                    c.Add(new Color(1f, 1f, 1f, shade));
                }
            }
            int row = AuraSides + 1;
            for (int i = 0; i < AuraRings - 1; i++)
            {
                for (int s = 0; s < AuraSides; s++)
                {
                    int a = i * row + s, b = a + 1, d = a + row, e = d + 1;
                    t.Add(a); t.Add(d); t.Add(b);
                    t.Add(b); t.Add(d); t.Add(e);
                }
            }
            return Build("OpenFW Rage Aura", v, t, c);
        }

        /// <summary>Плоское кольцо у ног.</summary>
        static Mesh RingMesh(RageLook l)
        {
            var v = new System.Collections.Generic.List<Vector3>();
            var t = new System.Collections.Generic.List<int>();
            for (int s = 0; s <= RingSides; s++)
            {
                float a = s * Mathf.PI * 2f / RingSides, cos = Mathf.Cos(a), sin = Mathf.Sin(a);
                v.Add(new Vector3(cos * (float)l.Radius * RingInner, 0f, sin * (float)l.Radius * RingInner));
                v.Add(new Vector3(cos * (float)l.Radius * RingOuter, 0f, sin * (float)l.Radius * RingOuter));
            }
            for (int s = 0; s < RingSides; s++)
            {
                int a = s * 2;
                t.Add(a); t.Add(a + 1); t.Add(a + 2);
                t.Add(a + 1); t.Add(a + 3); t.Add(a + 2);
            }
            return Build("OpenFW Rage Ring", v, t, null);
        }

        /// <summary>Угли: по квадрату на уголь, вершины пишутся каждый кадр.</summary>
        Mesh EmbersMesh(int n)
        {
            verts = new Vector3[n * 4];
            var v = new System.Collections.Generic.List<Vector3>(verts);
            var t = new System.Collections.Generic.List<int>();
            for (int i = 0; i < n; i++)
            {
                int a = i * 4;
                t.Add(a); t.Add(a + 1); t.Add(a + 2);
                t.Add(a); t.Add(a + 2); t.Add(a + 3);
            }
            Mesh m = Build("OpenFW Rage Embers", v, t, null);
            m.MarkDynamic();
            return m;
        }

        static Mesh Build(string name, System.Collections.Generic.List<Vector3> v, System.Collections.Generic.List<int> t, System.Collections.Generic.List<Color> c)
        {
            var m = new Mesh { name = name };
            m.SetVertices(v);
            m.SetTriangles(t, 0);
            if (c != null) m.SetColors(c);
            m.RecalculateBounds();
            return m;
        }

        /// <summary>Угли — квадраты, повёрнутые к камере: положения даёт ядро (RageGlow.X/Y/Z), размер — look.emberSize.</summary>
        void Embers()
        {
            if (cam == null) cam = Camera.main;
            if (cam == null || verts == null) return;
            float half = (float)look.EmberSize * 0.5f;
            Vector3 right = transform.InverseTransformDirection(cam.transform.right) * half;
            Vector3 up = transform.InverseTransformDirection(cam.transform.up) * half;
            for (int i = 0; i < glow.Embers; i++)
            {
                var p = new Vector3((float)glow.X[i], (float)glow.Y[i], (float)glow.Z[i]);
                int a = i * 4;
                verts[a] = p - right - up;
                verts[a + 1] = p + right - up;
                verts[a + 2] = p + right + up;
                verts[a + 3] = p - right + up;
            }
            embersMesh.vertices = verts;
            embersMesh.RecalculateBounds();
        }
    }
}
