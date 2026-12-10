// Фигуры объектов-заглушек — те же, что в песочнице (web/valley.js → UNIT_GEOMETRY): размер 1×1×1,
// низ на нуле, грани без сглаживания. cylinder, cone, sphere (икосаэдр), rock (додекаэдр), box,
// roof (четырёхскатная крыша под box). Новая фигура — ещё одна ветка в Create.
//
// Все фигуры выпуклые, поэтому сторону треугольника не надо продумывать руками: Builder.Tri сам
// разворачивает его лицом наружу (от внутренней точки center).
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW.Import
{
    public static class ShapeMeshes
    {
        const int Segments = 8; // как у цилиндра и конуса в песочнице

        /// <summary>Сетка фигуры или null, если фигура неизвестна.</summary>
        public static Mesh Create(string shape)
        {
            Builder b;
            switch (shape)
            {
                case "box": b = Box(); break;
                case "cylinder": b = Cylinder(); break;
                case "cone": b = Cone(); break;
                case "roof": b = Roof(); break;
                case "sphere": b = Sphere(); break;
                case "rock": b = Rock(); break;
                default: return null;
            }
            Mesh mesh = b.ToMesh();
            mesh.name = shape;
            return mesh;
        }

        static Builder Box()
        {
            Builder b = new Builder(new Vector3(0f, 0.5f, 0f));
            Vector3[] c = new Vector3[8];
            for (int i = 0; i < 8; i++) c[i] = new Vector3((i & 1) == 0 ? -0.5f : 0.5f, (i & 2) == 0 ? 0f : 1f, (i & 4) == 0 ? -0.5f : 0.5f);
            b.Quad(c[0], c[1], c[3], c[2]); // −z
            b.Quad(c[4], c[5], c[7], c[6]); // +z
            b.Quad(c[0], c[4], c[6], c[2]); // −x
            b.Quad(c[1], c[5], c[7], c[3]); // +x
            b.Quad(c[0], c[1], c[5], c[4]); // низ
            b.Quad(c[2], c[3], c[7], c[6]); // верх
            return b;
        }

        static Vector3[] Ring(float y, float radius, int n, float turn)
        {
            Vector3[] r = new Vector3[n];
            for (int i = 0; i < n; i++)
            {
                float a = turn + i * Mathf.PI * 2f / n;
                r[i] = new Vector3(Mathf.Sin(a) * radius, y, Mathf.Cos(a) * radius);
            }
            return r;
        }

        static Builder Cylinder()
        {
            Builder b = new Builder(new Vector3(0f, 0.5f, 0f));
            Vector3[] lo = Ring(0f, 0.5f, Segments, 0f);
            Vector3[] hi = Ring(1f, 0.5f, Segments, 0f);
            for (int i = 0; i < Segments; i++)
            {
                int j = (i + 1) % Segments;
                b.Quad(lo[i], lo[j], hi[j], hi[i]);
                b.Tri(new Vector3(0f, 0f, 0f), lo[i], lo[j]);
                b.Tri(new Vector3(0f, 1f, 0f), hi[i], hi[j]);
            }
            return b;
        }

        static Builder Pyramid(int sides, float radius, float turn)
        {
            Builder b = new Builder(new Vector3(0f, 0.3f, 0f));
            Vector3[] lo = Ring(0f, radius, sides, turn);
            Vector3 apex = new Vector3(0f, 1f, 0f);
            for (int i = 0; i < sides; i++)
            {
                int j = (i + 1) % sides;
                b.Tri(apex, lo[i], lo[j]);
                b.Tri(Vector3.zero, lo[i], lo[j]);
            }
            return b;
        }

        static Builder Cone()
        {
            return Pyramid(Segments, 0.5f, 0f);
        }

        /// <summary>Основание — квадрат 1×1 (углы на радиусе √½, повёрнуты на 45°).</summary>
        static Builder Roof()
        {
            return Pyramid(4, Mathf.Sqrt(0.5f), Mathf.PI / 4f);
        }

        /// <summary>12 вершин икосаэдра (радиус 1) и 20 граней — тройки вершин на расстоянии ребра друг от друга.</summary>
        static void Icosahedron(out Vector3[] verts, out List<int[]> faces)
        {
            float t = (1f + Mathf.Sqrt(5f)) / 2f;
            Vector3[] raw =
            {
                new Vector3(-1, t, 0), new Vector3(1, t, 0), new Vector3(-1, -t, 0), new Vector3(1, -t, 0),
                new Vector3(0, -1, t), new Vector3(0, 1, t), new Vector3(0, -1, -t), new Vector3(0, 1, -t),
                new Vector3(t, 0, -1), new Vector3(t, 0, 1), new Vector3(-t, 0, -1), new Vector3(-t, 0, 1),
            };
            faces = new List<int[]>();
            for (int i = 0; i < 12; i++)
                for (int j = i + 1; j < 12; j++)
                    for (int k = j + 1; k < 12; k++)
                        if (Edge(raw[i], raw[j]) && Edge(raw[j], raw[k]) && Edge(raw[i], raw[k]))
                            faces.Add(new[] { i, j, k });
            verts = new Vector3[12];
            for (int i = 0; i < 12; i++) verts[i] = raw[i].normalized;
        }

        /// <summary>Ребро икосаэдра в этих координатах — длины 2.</summary>
        static bool Edge(Vector3 a, Vector3 b)
        {
            return Mathf.Abs(Vector3.Distance(a, b) - 2f) < 0.01f;
        }

        static readonly Vector3 Mid = new Vector3(0f, 0.5f, 0f);

        static Builder Sphere()
        {
            Vector3[] v;
            List<int[]> faces;
            Icosahedron(out v, out faces);
            Builder b = new Builder(Mid);
            foreach (int[] f in faces) b.Tri(Mid + v[f[0]] * 0.5f, Mid + v[f[1]] * 0.5f, Mid + v[f[2]] * 0.5f);
            return b;
        }

        /// <summary>
        /// Додекаэдр — двойственный икосаэдру: его вершины — центры граней икосаэдра, а грань — пятёрка
        /// граней икосаэдра вокруг одной его вершины.
        /// </summary>
        static Builder Rock()
        {
            Vector3[] v;
            List<int[]> faces;
            Icosahedron(out v, out faces);
            Vector3[] centers = new Vector3[faces.Count];
            for (int f = 0; f < faces.Count; f++) centers[f] = (v[faces[f][0]] + v[faces[f][1]] + v[faces[f][2]]).normalized;
            Builder b = new Builder(Mid);
            for (int i = 0; i < v.Length; i++)
            {
                List<Vector3> ring = new List<Vector3>();
                for (int f = 0; f < faces.Count; f++)
                    if (System.Array.IndexOf(faces[f], i) >= 0) ring.Add(centers[f]);
                // По кругу вокруг оси вершины — тогда пятиугольник режется веером без самопересечений.
                Vector3 axis = v[i];
                Vector3 u = Vector3.Cross(axis, Mathf.Abs(axis.y) < 0.9f ? Vector3.up : Vector3.right).normalized;
                Vector3 w = Vector3.Cross(axis, u);
                ring.Sort((p, q) => Mathf.Atan2(Vector3.Dot(p, w), Vector3.Dot(p, u)).CompareTo(Mathf.Atan2(Vector3.Dot(q, w), Vector3.Dot(q, u))));
                for (int k = 1; k < ring.Count - 1; k++) b.Tri(Mid + ring[0] * 0.5f, Mid + ring[k] * 0.5f, Mid + ring[k + 1] * 0.5f);
            }
            return b;
        }

        /// <summary>Собирает треугольники с отдельными вершинами (грани без сглаживания).</summary>
        class Builder
        {
            readonly Vector3 center;
            readonly List<Vector3> verts = new List<Vector3>();
            readonly List<Vector3> normals = new List<Vector3>();
            readonly List<int> tris = new List<int>();

            public Builder(Vector3 center)
            {
                this.center = center;
            }

            /// <summary>Треугольник лицом наружу. В Unity лицевая сторона — та, куда смотрит Cross(b−a, c−a).</summary>
            public void Tri(Vector3 a, Vector3 b, Vector3 c)
            {
                Vector3 n = Vector3.Cross(b - a, c - a);
                if (n.sqrMagnitude < 1e-12f) return;
                if (Vector3.Dot(n, (a + b + c) / 3f - center) < 0f)
                {
                    Vector3 tmp = b;
                    b = c;
                    c = tmp;
                    n = -n;
                }
                n.Normalize();
                foreach (Vector3 p in new[] { a, b, c })
                {
                    tris.Add(verts.Count);
                    verts.Add(p);
                    normals.Add(n);
                }
            }

            /// <summary>Четырёхугольник a-b-c-d (вершины по кругу).</summary>
            public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d)
            {
                Tri(a, b, c);
                Tri(a, c, d);
            }

            public Mesh ToMesh()
            {
                Mesh m = new Mesh();
                m.SetVertices(verts);
                m.SetNormals(normals);
                m.SetTriangles(tris, 0);
                m.RecalculateBounds();
                return m;
            }
        }
    }
}
