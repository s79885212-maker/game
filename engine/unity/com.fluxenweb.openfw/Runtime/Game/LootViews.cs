// Добыча на земле: светящийся ромб цвета предмета (loot.json → items → color), покачивается над травой —
// как web/valley-creatures.js → createLootView. Что и где лежит, решает ядро (Loot), двигает CreatureLife.
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW.Game
{
    public sealed class LootViews
    {
        const float Size = 0.16f, Lift = 0.35f, Bob = 0.08f;

        static Mesh gem;
        readonly Transform parent;
        readonly GameObject model;
        readonly Dictionary<int, Transform> views = new Dictionary<int, Transform>();
        readonly Dictionary<int, Vector3> places = new Dictionary<int, Vector3>();
        readonly MaterialPropertyBlock block = new MaterialPropertyBlock();

        /// <summary>model — своя модель добычи или null (тогда ромб).</summary>
        public LootViews(Transform parent, GameObject model)
        {
            this.parent = parent;
            this.model = model;
        }

        public void Show(int id, string name, string color, Vector3 ground)
        {
            GameObject g;
            if (model != null) g = Object.Instantiate(model, parent);
            else
            {
                g = new GameObject();
                g.transform.SetParent(parent, false);
                g.AddComponent<MeshFilter>().sharedMesh = Gem;
                MeshRenderer r = g.AddComponent<MeshRenderer>();
                r.sharedMaterial = Shapes.Glow;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                Shapes.Paint(r, block, Shapes.Parse(color));
            }
            g.name = name;
            views[id] = g.transform;
            places[id] = ground;
            Move(id, 0f);
        }

        public void Hide(int id)
        {
            Transform t;
            if (!views.TryGetValue(id, out t)) return;
            Object.Destroy(t.gameObject);
            views.Remove(id);
            places.Remove(id);
        }

        public void Update(float time)
        {
            foreach (int id in views.Keys) Move(id, time);
        }

        void Move(int id, float time)
        {
            views[id].position = places[id] + Vector3.up * (Lift + Mathf.Sin(time * 2.4f + id) * Bob);
            views[id].rotation = Quaternion.Euler(0f, (time * 1.5f + id) * Mathf.Rad2Deg, 0f);
        }

        /// <summary>Октаэдр: восемь граней, у каждой свои вершины — грани чёткие.</summary>
        static Mesh Gem
        {
            get
            {
                if (gem != null) return gem;
                var v = new List<Vector3>();
                var t = new List<int>();
                Vector3[] ring = { Vector3.right, Vector3.back, Vector3.left, Vector3.forward };
                for (int i = 0; i < 4; i++)
                {
                    Vector3 a = ring[i], b = ring[(i + 1) % 4];
                    foreach (Vector3 p in new[] { Vector3.up, a, b, -Vector3.up, b, a })
                    {
                        t.Add(v.Count);
                        v.Add(p * Size);
                    }
                }
                gem = new Mesh { name = "OpenFW Loot" };
                gem.SetVertices(v);
                gem.SetTriangles(t, 0);
                gem.RecalculateNormals();
                gem.RecalculateBounds();
                return gem;
            }
        }
    }
}
