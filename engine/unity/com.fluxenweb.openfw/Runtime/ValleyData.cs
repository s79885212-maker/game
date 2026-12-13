// Данные долины для игры: где какая поверхность (её метки — для реакций магии с землёй), где вода,
// правила ходьбы, квесты. Заполняет импорт (меню OpenFW → Импорт долины) из build/terrain/ — тех же
// файлов, что строит npm run terrain. Руками не правится: поменяли data/*.json — пересоберите и импортируйте.
//
// Координаты. В схеме области (data/area.json) x — на восток, z — на юг, (0, 0) — северо-западный угол.
// В Unity X — на восток, Z — на север, центр долины — в (0, 0, 0), Y — высота в метрах, как в карте высот.
using System;
using UnityEngine;

namespace OpenFW
{
    /// <summary>Поверхность земли: название и метки, по которым заклинание реагирует с землёй.</summary>
    [Serializable]
    public class SurfaceInfo
    {
        public string id;
        public string name;
        public string[] tags;
        public Color color;
    }

    /// <summary>Квест: точки (AreaPoint.id) по порядку шагов.</summary>
    [Serializable]
    public class QuestInfo
    {
        public string id;
        public string name;
        public string[] steps;
        public string note;
    }

    /// <summary>Назначение участка в поселении (замок, лекарь, лавка…) и его обычный размер.</summary>
    [Serializable]
    public class LotUseInfo
    {
        public string id;
        public string name;
        [Tooltip("Власть, Торговля, Жильё…")] public string group;
        [Tooltip("Обычный размер: ширина по фасаду, глубина, м")] public Vector2 size;
        public string note;
    }

    public class ValleyData : ScriptableObject
    {
        [Header("Размеры")]
        [Tooltip("Сторона области, м")] public float size;
        [Tooltip("Узлов сетки по стороне")] public int resolution;
        [Tooltip("Шаг сетки, м")] public float cellSize;
        [Tooltip("Высота, которой соответствует 65535 в карте высот, м")] public float heightScale;

        [Header("Ходьба — как в песочнице и npm run walk")]
        [Tooltip("Круче вверх идти нельзя, градусов (CharacterController.slopeLimit)")] public float walkSlope;
        [Tooltip("Глубже вброд нельзя, м")] public float wadeDepth;
        [Tooltip("Скорость шага, м/с")] public float walkSpeed;
        [Tooltip("«Толщина» героя для столкновений, м (CharacterController.radius)")] public float heroRadius;
        [Tooltip("На какой уступ герой запрыгивает, м")] public float jumpHeight;
        [Tooltip("Ускорение падения героя, м/с²")] public float gravity;
        [Tooltip("Метка, у которой можно лезть вверх по любой крутизне")] public string climbTag;
        [Tooltip("Как близко к объекту с этой меткой можно лезть, м (от края ствола)")] public float climbReach;
        [Tooltip("Скорость лазания, м/с")] public float climbSpeed;

        public SurfaceInfo[] surfaces;
        public QuestInfo[] quests;
        [Tooltip("Назначения участков поселений (settlements.json → uses); сами участки — LotInfo в сцене")] public LotUseInfo[] lotUses = new LotUseInfo[0];

        /// <summary>Назначение участка по id или null.</summary>
        public LotUseInfo LotUse(string id)
        {
            if (lotUses == null) return null;
            foreach (LotUseInfo u in lotUses)
                if (u.id == id) return u;
            return null;
        }

        /// <summary>Номер поверхности на узел сетки; строки — с севера на юг, как в surfaces.r8.</summary>
        [HideInInspector] public byte[] surfaceMap;
        /// <summary>Уровень воды на узел: 16 бит little-endian в шкале heightScale, 0 — суша (как water.r16).</summary>
        [HideInInspector] public byte[] waterMap;

        /// <summary>Точка Unity → координаты схемы области (м от северо-западного угла).</summary>
        public Vector2 ToArea(Vector3 world)
        {
            return new Vector2(world.x + size / 2f, size / 2f - world.z);
        }

        /// <summary>Координаты схемы области (x, z) и высота y → точка Unity.</summary>
        public Vector3 ToWorld(float x, float z, float y)
        {
            return new Vector3(x - size / 2f, y, size / 2f - z);
        }

        /// <summary>Ближайший узел сетки — то же правило, что toIndex в src/world/terrain.ts.</summary>
        int IndexAt(Vector3 world)
        {
            Vector2 a = ToArea(world);
            int ix = Mathf.Clamp(Mathf.FloorToInt(a.x / cellSize + 0.5f), 0, resolution - 1);
            int iz = Mathf.Clamp(Mathf.FloorToInt(a.y / cellSize + 0.5f), 0, resolution - 1);
            return ix + iz * resolution;
        }

        /// <summary>Номер поверхности под точкой (индекс в surfaces).</summary>
        public int SurfaceIndexAt(Vector3 world)
        {
            return surfaceMap[IndexAt(world)];
        }

        /// <summary>Поверхность под точкой.</summary>
        public SurfaceInfo SurfaceAt(Vector3 world)
        {
            return surfaces[surfaceMap[IndexAt(world)]];
        }

        /// <summary>Метки земли под точкой — их заклинание берёт, если попало в землю, а не в цель.</summary>
        public string[] TagsAt(Vector3 world)
        {
            return SurfaceAt(world).tags;
        }

        /// <summary>Уровень воды под точкой; false — там суша.</summary>
        public bool TryGetWaterLevel(Vector3 world, out float level)
        {
            int i = IndexAt(world);
            int raw = waterMap[i * 2] | (waterMap[i * 2 + 1] << 8);
            level = raw / 65535f * heightScale;
            return raw > 0;
        }

        /// <summary>Можно ли лезть вверх из-за поверхности под точкой (метка climbTag).</summary>
        public bool ClimbableSurface(Vector3 world)
        {
            return !string.IsNullOrEmpty(climbTag) && System.Array.IndexOf(TagsAt(world), climbTag) >= 0;
        }

        /// <summary>Глубина воды под точкой (0 — суша). Глубже wadeDepth герой не заходит.</summary>
        public float DepthAt(Vector3 world)
        {
            float level;
            return TryGetWaterLevel(world, out level) ? Mathf.Max(0f, level - world.y) : 0f;
        }
    }
}
