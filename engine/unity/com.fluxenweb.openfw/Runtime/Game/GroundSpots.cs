// Пятна магии на земле (лёд, огонь, корни, грязь…) — как web/valley-magic.js: состояния клеток считает ядро
// (GroundMagic), здесь — один меш на все пятна, квадрат на клетку, цвет состояния (effects.json → states[].color)
// в вершинах. Пересборка — только когда мир изменился (GroundMagic.Version), и не чаще render.json → magic.rebuild.
// Буферы растут вдвое и не создаются в каждом кадре. Светящиеся состояния (огонь, ток) — ярче.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(200)]
    public class GroundSpots : MonoBehaviour
    {
        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;
        [Tooltip("Насколько пятно выше земли, м")] public float lift = 0.06f;

        Mesh mesh;
        MeshRenderer view;
        readonly List<(int cell, int state)> cells = new List<(int cell, int state)>();
        readonly List<Vector3> pos = new List<Vector3>();
        readonly List<Color> col = new List<Color>();
        readonly List<int> idx = new List<int>();
        Color[] colors;
        int shownVersion = -1;
        float builtAt = -1f;

        void Awake()
        {
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            mesh = new Mesh { name = "OpenFW Magic Spots", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.MarkDynamic();
            gameObject.AddComponent<MeshFilter>().sharedMesh = mesh;
            view = gameObject.AddComponent<MeshRenderer>();
            view.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            view.receiveShadows = false;
            // Прозрачный, цвет из вершин, без записи глубины — как в песочнице.
            Shader s = Shader.Find("Sprites/Default");
            view.sharedMaterial = new Material(s) { name = "OpenFW Magic Spots", renderQueue = 3001 };
            view.enabled = false;
        }

        void Update()
        {
            if (game == null || game.Core == null) return;
            GameCore core = game.Core;
            GroundMagic ground = core.Ground;
            if (colors == null) Palette(core);
            if (ground.Version == shownVersion || Time.time - builtAt < core.SpotRebuild) return;
            shownVersion = ground.Version;
            builtAt = Time.time;
            Rebuild(ground, (float)ground.Params.Cell);
        }

        void Palette(GameCore core)
        {
            List<WorldStateDef> states = core.Ground.Params.States;
            colors = new Color[states.Count];
            float alpha = (float)core.SpotOpacity;
            for (int i = 0; i < states.Count; i++)
            {
                Color c = Shapes.Parse(states[i].Color);
                if (states[i].Glow) c = Color.Lerp(c, Color.white, 0.25f);
                c.a = alpha;
                colors[i] = c;
            }
        }

        void Rebuild(GroundMagic ground, float cell)
        {
            ground.CopyCells(cells);
            pos.Clear();
            col.Clear();
            idx.Clear();
            int n = ground.N;
            ValleyData data = game.Data;
            foreach (var (i, s) in cells)
            {
                if (s <= 0) continue;
                Color c = colors[s - 1];
                float x0 = (i % n) * cell, z0 = (i / n) * cell;
                int k = pos.Count;
                // Четыре угла клетки по рельефу (на воде — по глади).
                for (int v = 0; v < 4; v++)
                {
                    float x = x0 + (v & 1) * cell, z = z0 + (v >> 1) * cell;
                    pos.Add(Top(data, x, z));
                    col.Add(c);
                }
                idx.Add(k); idx.Add(k + 2); idx.Add(k + 1);
                idx.Add(k + 1); idx.Add(k + 2); idx.Add(k + 3);
            }
            mesh.Clear();
            mesh.SetVertices(pos);
            mesh.SetColors(col);
            mesh.SetTriangles(idx, 0, true);
            view.enabled = idx.Count > 0;
        }

        Vector3 Top(ValleyData data, float x, float z)
        {
            Vector3 p = game.OnGround(x, z);
            float water;
            if (data.TryGetWaterLevel(p, out water) && water > p.y) p.y = water;
            p.y += lift;
            return p;
        }
    }
}
