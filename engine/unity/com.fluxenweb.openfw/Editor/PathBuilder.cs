// Натуральные тропинки: ленты из build/terrain/paths.json (npm run terrain, src/world/paths.ts) поверх земли.
// Сетка карты поверхностей — 2 м, и тропа, покрашенная слоем земли, выглядит лесенкой. Лента — гладкая кривая
// с неровными краями и колеями, край прозрачный и уходит в траву. Цвет и прозрачность — в цвете вершин,
// шейдер OpenFW/ToonPath (свет как у остальной земли). Нет шейдера (не URP) — простой полупрозрачный материал
// одного цвета, тропы всё равно видны.
//
// Лента режется на куски по PieceRows строк (~60 м): кусок вне кадра Unity не рисует.
// Под лентой в карте поверхностей остаётся «земля» (магия и шаги — как раньше); слой земли под мягким краем
// виден, поэтому край ленты шире самой тропы.
//
// Не проверено в Unity на момент написания: собрано по образцу воды (TerrainBuilder.BuildWater).
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW.Import
{
    public static class PathBuilder
    {
        const string PathShader = "OpenFW/ToonPath";
        const int PieceRows = 76;
        const string FallbackColor = "#b39a6e";

        /// <summary>Объект "Paths" с кусками лент или null, если в выгрузке нет троп.</summary>
        /// <param name="ground">Рисунок земли вблизи или null (старая выгрузка, другой конвейер) — тогда цвет вершин.</param>
        public static GameObject Build(ValleyFiles f, GroundDetail ground)
        {
            if (f.paths == null || f.paths.trails == null || f.paths.trails.Length == 0) return null;
            GameObject root = new GameObject("Paths");
            Material mat = PathMaterial(f, ground);
            int pieces = 0;
            foreach (PathTrail trail in f.paths.trails)
            {
                if (trail.across < 2 || trail.rows < 2 || trail.pos == null || trail.pos.Length < trail.across * trail.rows * 3) continue;
                for (int start = 0; start < trail.rows - 1; start += PieceRows)
                {
                    int end = Mathf.Min(trail.rows - 1, start + PieceRows);
                    Mesh mesh = Piece(trail, start, end);
                    mesh = GeneratedAssets.Save(mesh, "Meshes", "path_" + trail.road + "_" + start);
                    GameObject g = new GameObject(trail.road + " " + start);
                    g.transform.SetParent(root.transform, false);
                    g.AddComponent<MeshFilter>().sharedMesh = mesh;
                    MeshRenderer r = g.AddComponent<MeshRenderer>();
                    r.sharedMaterial = mat;
                    r.shadowCastingMode = ShadowCastingMode.Off;
                    r.receiveShadows = true;
                    pieces++;
                }
            }
            Debug.Log("OpenFW: тропинок " + f.paths.trails.Length + ", кусков лент " + pieces + ".");
            return root;
        }

        static Mesh Piece(PathTrail t, int start, int end)
        {
            int across = t.across;
            int n = (end - start + 1) * across;
            Vector3[] verts = new Vector3[n];
            Color32[] colors = new Color32[n];
            Vector3[] normals = new Vector3[n];
            // Место точки на дороге (e, q, вбок по x и z области) — рисунку земли; в старой выгрузке его нет.
            bool hasRoad = t.at != null && t.at.Length == t.rows * across * 4;
            Vector4[] at = new Vector4[hasRoad ? n : 0];
            // Вокруг трава (1) или голая земля города (0) — вторым набором uv.
            bool hasTurf = hasRoad && t.turf != null && t.turf.Length == t.rows * across;
            Vector2[] turf = new Vector2[hasRoad ? n : 0];
            for (int i = 0; i < n; i++)
            {
                int k = start * across + i;
                verts[i] = new Vector3(t.pos[k * 3], t.pos[k * 3 + 1], -t.pos[k * 3 + 2]); // z в файле — на юг
                bool hasColor = t.rgba != null && t.rgba.Length >= (k + 1) * 4;
                colors[i] = hasColor
                    ? new Color32((byte)t.rgba[k * 4], (byte)t.rgba[k * 4 + 1], (byte)t.rgba[k * 4 + 2], (byte)t.rgba[k * 4 + 3])
                    : new Color32(179, 154, 110, 255);
                normals[i] = Vector3.up;
                if (!hasRoad) continue;
                at[i] = new Vector4(t.at[k * 4], t.at[k * 4 + 1], t.at[k * 4 + 2], t.at[k * 4 + 3]);
                turf[i] = new Vector2(hasTurf ? t.turf[k] : 1f, 0f);
            }
            // В файле треугольники (a, b, d), (b, e, d) лицом вверх при z на юг; z перевёрнут — порядок обратный.
            List<int> tris = new List<int>((end - start) * (across - 1) * 6);
            for (int row = 0; row < end - start; row++)
            {
                for (int c = 0; c < across - 1; c++)
                {
                    int a = row * across + c, b = a + 1, d = a + across, e = d + 1;
                    tris.Add(a); tris.Add(d); tris.Add(b);
                    tris.Add(b); tris.Add(d); tris.Add(e);
                }
            }
            Mesh mesh = new Mesh();
            mesh.SetVertices(verts);
            mesh.SetColors(colors);
            if (hasRoad)
            {
                mesh.SetUVs(0, at);
                mesh.SetUVs(1, turf);
            }
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static Material PathMaterial(ValleyFiles f, GroundDetail ground)
        {
            Shader s = Shader.Find(PathShader);
            Material mat;
            if (s != null)
            {
                mat = new Material(s);
                mat.renderQueue = (int)RenderQueue.Transparent - 10; // раньше воды
                // Рисунок включаем, только если место на дороге есть у всех троп: без него шейдеру не от чего считать край.
                bool ready = true;
                foreach (PathTrail t in f.paths.trails) ready &= t.at != null && t.at.Length == t.rows * t.across * 4;
                if (ground != null && ready)
                    ground.ApplyRoad(mat, new Vector4(-f.terrain.size / 2f, -f.terrain.size / 2f, 1f / f.terrain.size, f.terrain.resolution));
            }
            else
            {
                Debug.LogWarning("OpenFW: нет шейдера " + PathShader + " — тропы одним цветом без мягкого края.");
                mat = PipelineMaterials.Water(ValleyFiles.ParseColor(FallbackColor), 0.85f);
            }
            return GeneratedAssets.Save(mat, "Materials", "Paths");
        }
    }
}
