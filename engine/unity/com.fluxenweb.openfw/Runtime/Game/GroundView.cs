// Магия на земле: лёд, огонь, корни, камни, пепелище — пятна цвета состояния (data/effects.json → states.color).
// Один меш на все клетки, подмеш на состояние; пересобирается, только когда ядро сменило клетки (GroundMagic.Version),
// и не чаще rebuildEvery — пожар меняет их каждый тик. Пятно лежит на земле, над водой — на её поверхности.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(200)]
    public class GroundView : MonoBehaviour
    {
        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;
        [Tooltip("На сколько пятно выше земли, м — чтобы не мерцало")] public float lift = 0.06f;
        [Tooltip("Непрозрачность пятна")] [Range(0f, 1f)] public float opacity = 0.7f;
        [Tooltip("Не чаще, чем раз в столько секунд")] public float rebuildEvery = 0.1f;

        readonly List<(int cell, int state)> cells = new List<(int cell, int state)>();
        readonly List<Vector3> verts = new List<Vector3>();
        List<int>[] tris;
        Mesh mesh;
        int shown = -1;
        float nextAt;

        void Awake()
        {
            if (game == null) game = FindAnyObjectByType<GameWorld>();
        }

        void Update()
        {
            GameCore core = game != null ? game.Core : null;
            if (core == null || game.Data == null || core.Ground.Version == shown || Time.time < nextAt) return;
            nextAt = Time.time + rebuildEvery;
            shown = core.Ground.Version;
            if (mesh == null) Build(core.Ground.Params.States);
            Fill(core);
        }

        void Build(List<WorldStateDef> states)
        {
            mesh = new Mesh { name = "OpenFW Ground Magic", indexFormat = IndexFormat.UInt32 };
            mesh.MarkDynamic();
            var g = new GameObject("Ground magic");
            g.transform.SetParent(transform, false);
            g.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            g.AddComponent<MeshFilter>().sharedMesh = mesh;
            MeshRenderer r = g.AddComponent<MeshRenderer>();
            r.shadowCastingMode = ShadowCastingMode.Off;
            var mats = new Material[states.Count];
            tris = new List<int>[states.Count];
            for (int i = 0; i < states.Count; i++)
            {
                mats[i] = Shapes.Patch;
                tris[i] = new List<int>();
            }
            r.sharedMaterials = mats;
            var block = new MaterialPropertyBlock();
            for (int i = 0; i < states.Count; i++)
            {
                Color c = Shapes.Parse(states[i].Color);
                c.a = opacity;
                Shapes.PaintSlot(r, block, c, i);
            }
        }

        void Fill(GameCore core)
        {
            GroundMagic ground = core.Ground;
            double size = ground.Params.Cell;
            ground.CopyCells(cells);
            verts.Clear();
            foreach (List<int> t in tris) t.Clear();
            foreach ((int cell, int state) in cells)
            {
                double x = cell % ground.N * size, z = cell / ground.N * size;
                int a = verts.Count;
                Corner(core, x, z);
                Corner(core, x + size, z);
                Corner(core, x + size, z + size);
                Corner(core, x, z + size);
                List<int> t = tris[state - 1]; // номера состояний — с единицы
                t.Add(a); t.Add(a + 1); t.Add(a + 2);
                t.Add(a); t.Add(a + 2); t.Add(a + 3);
            }
            mesh.Clear();
            mesh.SetVertices(verts);
            mesh.subMeshCount = tris.Length;
            for (int i = 0; i < tris.Length; i++) mesh.SetTriangles(tris[i], i);
            mesh.RecalculateBounds();
        }

        void Corner(GameCore core, double x, double z)
        {
            verts.Add(game.Data.ToWorld((float)x, (float)z, (float)core.Shots.Top(x, z) + lift));
        }
    }
}
