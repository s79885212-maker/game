// Мелочь под ногами при импорте долины: компонент ClutterField с правилами data/clutter.json, моделями природы
// и местами, где ничего не растёт (дома, стены, тропы). Нет моделей или файла — долина остаётся без мелочи.
using System.Collections.Generic;
using System.IO;
using OpenFW.Core;
using OpenFW.World;
using UnityEngine;

namespace OpenFW.Import
{
    public static class ClutterBuilder
    {
        // Объект с таким радиусом ствола и больше — постройка: под ней мелочь не растёт.
        const float BuildingRadius = 1f;

        public static void Build(ValleyFiles f, GameObject root, UnityEngine.Terrain terrain, ValleyData data, NatureMeshes meshes)
        {
            if (string.IsNullOrEmpty(f.dataDir) || !File.Exists(Path.Combine(f.dataDir, "clutter.json")))
            {
                Debug.LogWarning("OpenFW: нет data/clutter.json — мелочи под ногами не будет.");
                return;
            }
            string json = File.ReadAllText(Path.Combine(f.dataDir, "clutter.json"));
            ClutterRules rules = ClutterRules.Create(JsonReader.Parse(json));
            if (!rules.UnityEnabled) return;

            var models = new List<ClutterModel>();
            foreach (ClutterKindDef kind in rules.Kinds)
                foreach (int variant in kind.Variants)
                {
                    string file = kind.Model(variant);
                    if (models.Exists(m => m.file == file)) continue;
                    GameObject built = meshes.Build(file);
                    if (built == null)
                    {
                        Debug.LogWarning("OpenFW: нет модели мелочи " + file + ".obj (npm run models).");
                        continue;
                    }
                    Material[] materials = built.GetComponent<MeshRenderer>().sharedMaterials;
                    foreach (Material m in materials) m.enableInstancing = true;
                    models.Add(new ClutterModel { file = file, mesh = built.GetComponent<MeshFilter>().sharedMesh, materials = materials });
                    Object.DestroyImmediate(built);
                }

            var radius = new Dictionary<string, float>();
            foreach (PropKind k in f.props.kinds) radius[k.id] = k.radius;
            Area area = WorldData.LoadArea(DataFiles.FromFolder(f.dataDir));
            float half = f.terrain.size / 2f;
            var blocked = new List<Vector3>();
            foreach (PropInstance p in f.props.instances)
            {
                // Координаты выгрузки — от центра карты, z на юг; схема области — от северо-западного угла.
                if (radius.TryGetValue(p.kind, out float r) && r >= BuildingRadius) blocked.Add(new Vector3(p.x + half, p.z + half, r));
            }
            var roads = new List<Vector4>();
            var roadHalf = new List<float>();
            foreach (Road road in area.Roads)
                for (int i = 0; i + 1 < road.Points.Length; i++)
                {
                    roads.Add(new Vector4((float)road.Points[i].X, (float)road.Points[i].Z, (float)road.Points[i + 1].X, (float)road.Points[i + 1].Z));
                    roadHalf.Add((float)road.Width * 0.4f);
                }

            var go = new GameObject("Clutter");
            go.transform.SetParent(root.transform, false);
            ClutterField field = go.AddComponent<ClutterField>();
            field.data = data;
            field.terrain = terrain;
            field.rulesJson = json;
            field.models = models.ToArray();
            field.blocked = blocked.ToArray();
            field.roads = roads.ToArray();
            field.roadHalf = roadHalf.ToArray();
            field.Load();
        }
    }
}
