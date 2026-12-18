// Россыпь долины (деревья, кусты, камни, валуны, тростник, стога) — это деревья Terrain, а не объекты сцены:
// их десятки тысяч, по объекту на каждый слишком тяжело. Компонент лежит на Valley/Props и отвечает игре,
// что за объект россыпи стоит в точке — вместо PropInfo, которого у дерева Terrain нет.
//
// Луч или заклинание, попавшее в ствол, получит в RaycastHit коллайдер земли (TerrainCollider), а не объект.
// Тогда спросите ScatterProps.TryFind(hit.point, …): найдётся ближайший объект россыпи и его метки.
//   var scatter = valley.GetComponentInChildren<OpenFW.ScatterProps>();
//   if (scatter.TryFind(hit.point, 0.5f, out var found)) tags = found.kind.tags;   // «Возгорание» в сосне
//
// Сетка поиска строится при первом вопросе из TerrainData.treeInstances; поменяли деревья — Rebuild().
using System;
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW
{
    /// <summary>Вид объекта россыпи — то же, что PropInfo у объекта сцены.</summary>
    [Serializable]
    public class ScatterKind
    {
        [Tooltip("id вида в data/props.json")] public string kind;
        public string displayName;
        public string[] tags;
        [Tooltip("Радиус ствола, м. 0 — проходимый (куст, тростник, камешек)")] public float radius;
        [Tooltip("Если у вида метка лазания: как близко можно лезть, м; 0 — ValleyData.climbReach")] public float climb;

        public bool HasTag(string tag)
        {
            return tags != null && Array.IndexOf(tags, tag) >= 0;
        }

        /// <summary>Не пускает героя и ловит заклинания.</summary>
        public bool Solid
        {
            get { return radius > 0f; }
        }
    }

    /// <summary>Найденный объект россыпи.</summary>
    public struct ScatterHit
    {
        public ScatterKind kind;
        /// <summary>Номер в TerrainData.treeInstances.</summary>
        public int index;
        /// <summary>Основание объекта в мире.</summary>
        public Vector3 position;
        public float scale;
        /// <summary>Расстояние по горизонтали от точки до края ствола (до центра, если radius 0), м.</summary>
        public float distance;
    }

    [DisallowMultipleComponent]
    public class ScatterProps : MonoBehaviour
    {
        // Сторона клетки сетки поиска, м.
        const float Cell = 8f;

        [Tooltip("Земля, в деревьях которой лежит россыпь")] public Terrain terrain;
        [Tooltip("Виды по номеру прототипа дерева Terrain (TreeInstance.prototypeIndex)")] public ScatterKind[] kinds = new ScatterKind[0];

        TreeInstance[] trees;
        int[] cellStart; // начало клетки в order (CSR), длина cols*rows+1
        int[] order;     // номера деревьев, разложенные по клеткам
        int cols, rows;
        Vector3 origin, size;
        float maxReach; // самый большой радиус ствола × масштаб — запас поиска

        /// <summary>Сколько объектов в россыпи.</summary>
        public int Count
        {
            get { return terrain != null && terrain.terrainData != null ? terrain.terrainData.treeInstanceCount : 0; }
        }

        /// <summary>Вид по номеру прототипа (null — такого нет).</summary>
        public ScatterKind KindOf(int prototypeIndex)
        {
            return prototypeIndex >= 0 && prototypeIndex < kinds.Length ? kinds[prototypeIndex] : null;
        }

        /// <summary>
        /// Ближайший к point объект россыпи, у которого край ствола (у проходимых — центр) не дальше reach м
        /// по горизонтали. false — рядом ничего нет.
        /// </summary>
        public bool TryFind(Vector3 point, float reach, out ScatterHit hit)
        {
            hit = default(ScatterHit);
            if (!Ready()) return false;
            float search = reach + maxReach;
            int c0x = CellX(point.x - search), c1x = CellX(point.x + search);
            int c0z = CellZ(point.z - search), c1z = CellZ(point.z + search);
            float best = float.MaxValue;
            for (int cz = c0z; cz <= c1z; cz++)
            {
                for (int cx = c0x; cx <= c1x; cx++)
                {
                    int cell = cx + cz * cols;
                    for (int k = cellStart[cell]; k < cellStart[cell + 1]; k++)
                    {
                        int i = order[k];
                        TreeInstance t = trees[i];
                        ScatterKind kind = KindOf(t.prototypeIndex);
                        Vector3 p = WorldPosition(t);
                        float dx = p.x - point.x;
                        float dz = p.z - point.z;
                        float d = Mathf.Sqrt(dx * dx + dz * dz) - (kind != null ? kind.radius * t.widthScale : 0f);
                        if (d < 0f) d = 0f;
                        if (d > reach || d >= best) continue;
                        best = d;
                        hit.kind = kind;
                        hit.index = i;
                        hit.position = p;
                        hit.scale = t.widthScale;
                        hit.distance = d;
                    }
                }
            }
            return best < float.MaxValue;
        }

        /// <summary>Все объекты россыпи в круге radius м вокруг point (по горизонтали), в result (он очищается).</summary>
        public void FindAll(Vector3 point, float radius, List<ScatterHit> result)
        {
            result.Clear();
            if (!Ready()) return;
            int c0x = CellX(point.x - radius), c1x = CellX(point.x + radius);
            int c0z = CellZ(point.z - radius), c1z = CellZ(point.z + radius);
            for (int cz = c0z; cz <= c1z; cz++)
            {
                for (int cx = c0x; cx <= c1x; cx++)
                {
                    int cell = cx + cz * cols;
                    for (int k = cellStart[cell]; k < cellStart[cell + 1]; k++)
                    {
                        int i = order[k];
                        TreeInstance t = trees[i];
                        Vector3 p = WorldPosition(t);
                        float dx = p.x - point.x;
                        float dz = p.z - point.z;
                        float d = Mathf.Sqrt(dx * dx + dz * dz);
                        if (d > radius) continue;
                        ScatterHit h;
                        h.kind = KindOf(t.prototypeIndex);
                        h.index = i;
                        h.position = p;
                        h.scale = t.widthScale;
                        h.distance = d;
                        result.Add(h);
                    }
                }
            }
        }

        /// <summary>
        /// Спрятать или вернуть дерево россыпи (сгорело — на его месте пень). Работает только в Play и на копии TerrainData:
        /// иначе редактор записал бы сгоревший лес в файл ассета. Ствол для физики остаётся: кого пускать, решает ядро.
        /// </summary>
        public void SetVisible(int index, bool visible)
        {
            if (!Application.isPlaying || !Ready() || index < 0 || index >= trees.Length) return;
            UseCopy();
            TreeInstance t = trees[index];
            if (!visible) t.widthScale = t.heightScale = 0f;
            terrain.terrainData.SetTreeInstance(index, t);
        }

        bool copied;

        /// <summary>Перейти на копию TerrainData — один раз; копия большой земли занимает время, поэтому зовите при загрузке.</summary>
        public void UseCopy()
        {
            if (copied || !Application.isPlaying || terrain == null || terrain.terrainData == null) return;
            copied = true;
            TerrainData own = Instantiate(terrain.terrainData);
            own.name = terrain.terrainData.name;
            terrain.terrainData = own;
            TerrainCollider body = terrain.GetComponent<TerrainCollider>();
            if (body != null) body.terrainData = own;
        }

        /// <summary>Пересобрать сетку поиска (после правки TerrainData.treeInstances).</summary>
        public void Rebuild()
        {
            trees = null;
        }

        Vector3 WorldPosition(TreeInstance t)
        {
            return origin + Vector3.Scale(t.position, size);
        }

        int CellX(float x)
        {
            return Mathf.Clamp(Mathf.FloorToInt((x - origin.x) / Cell), 0, cols - 1);
        }

        int CellZ(float z)
        {
            return Mathf.Clamp(Mathf.FloorToInt((z - origin.z) / Cell), 0, rows - 1);
        }

        bool Ready()
        {
            if (terrain == null || terrain.terrainData == null) return false;
            TerrainData td = terrain.terrainData;
            // Деревья поменяли (число другое) или землю сдвинули — сетку заново.
            if (trees != null && trees.Length == td.treeInstanceCount && origin == terrain.transform.position) return true;

            trees = td.treeInstances;
            origin = terrain.transform.position;
            size = td.size;
            cols = Mathf.Max(1, Mathf.CeilToInt(size.x / Cell));
            rows = Mathf.Max(1, Mathf.CeilToInt(size.z / Cell));
            cellStart = new int[cols * rows + 1];
            order = new int[trees.Length];
            int[] cellOf = new int[trees.Length];
            maxReach = 0f;
            for (int i = 0; i < trees.Length; i++)
            {
                Vector3 p = WorldPosition(trees[i]);
                int cell = CellX(p.x) + CellZ(p.z) * cols;
                cellOf[i] = cell;
                cellStart[cell + 1]++;
                ScatterKind kind = KindOf(trees[i].prototypeIndex);
                if (kind != null) maxReach = Mathf.Max(maxReach, kind.radius * trees[i].widthScale);
            }
            for (int c = 0; c < cols * rows; c++) cellStart[c + 1] += cellStart[c];
            int[] fill = new int[cols * rows];
            for (int i = 0; i < trees.Length; i++)
            {
                int cell = cellOf[i];
                order[cellStart[cell] + fill[cell]++] = i;
            }
            return true;
        }
    }
}
