// Поселения и участки из build/terrain/settlements.json (необязательный файл: в старых выгрузках его нет).
//
// В сцене: Valley/Settlements → по объекту на поселение (SettlementInfo) → под ним по объекту на участок (LotInfo).
// Ставятся как объекты props.json: x — на восток, z — на юг (в Unity −Z), rotY — против часовой сверху
// (в Unity — минус по Y). Участок стоит серединой на земле: зарезервированные — пустое место под будущую
// постройку (в мире их отмечают колышки и табличка из props.json), застроенные — со ссылкой на свой дом.
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW.Import
{
    public static class SettlementBuilder
    {
        // Дом участка ищется среди объектов сцены его вида не дальше стольких метров от середины участка.
        const float BuildingTolerance = 1f;

        /// <summary>Объект Settlements или null, если файла нет. linked — сколько застроенных участков нашли свой дом.</summary>
        public static GameObject Build(ValleyFiles f, PropBuilder props, out int linked)
        {
            linked = 0;
            SettlementsFile s = f.settlements;
            if (s == null) return null;

            GameObject root = new GameObject("Settlements");
            Dictionary<string, Transform> byId = new Dictionary<string, Transform>();
            foreach (SettlementMeta m in s.settlements)
            {
                GameObject g = new GameObject(string.IsNullOrEmpty(m.name) ? m.id : m.name);
                g.transform.SetParent(root.transform, false);
                g.transform.localPosition = new Vector3(m.x, f.GroundHeight(m.x, m.z), -m.z);
                g.transform.localRotation = Quaternion.Euler(0f, -m.rotY, 0f);
                SettlementInfo info = g.AddComponent<SettlementInfo>();
                info.id = m.id;
                info.displayName = m.name;
                info.note = m.note;
                if (!string.IsNullOrEmpty(m.id)) byId[m.id] = g.transform;
            }

            foreach (LotMeta l in s.lots)
            {
                Transform parent;
                if (string.IsNullOrEmpty(l.settlement) || !byId.TryGetValue(l.settlement, out parent))
                {
                    if (!string.IsNullOrEmpty(l.settlement))
                        Debug.LogWarning("OpenFW: участок " + l.id + " ссылается на неизвестное поселение «" + l.settlement + "» — положен прямо в Settlements.");
                    parent = root.transform;
                }
                string label = l.id + (l.status == "reserved" ? " — место: " : " — ") + (string.IsNullOrEmpty(l.name) ? l.useName : l.name);
                GameObject g = new GameObject(label);
                g.transform.SetParent(parent, false);
                // Координаты участка — мировые (как в props.json), а не от центра поселения: ставим в мире.
                // y из выгрузки — высота основания; нет её (0) — берём землю.
                float y = l.y != 0f ? l.y : f.GroundHeight(l.x, l.z);
                Vector3 world = root.transform.TransformPoint(new Vector3(l.x, y, -l.z));
                g.transform.SetPositionAndRotation(world, root.transform.rotation * Quaternion.Euler(0f, -l.rotY, 0f));

                LotInfo info = g.AddComponent<LotInfo>();
                info.id = l.id;
                info.settlement = l.settlement;
                info.use = l.use;
                info.useName = l.useName;
                info.group = l.group;
                info.displayName = l.name;
                info.status = l.status;
                info.building = l.building;
                info.district = l.district;
                info.width = l.width;
                info.depth = l.depth;
                info.note = l.note;
                if (l.status == "built" && !string.IsNullOrEmpty(l.building) && props != null)
                {
                    Transform house = props.FindPlaced(l.building, world, BuildingTolerance);
                    if (house != null)
                    {
                        info.buildingObject = house.gameObject;
                        linked++;
                    }
                    else
                    {
                        Debug.LogWarning("OpenFW: у застроенного участка " + l.id + " не найден дом вида «" + l.building + "» в его середине.");
                    }
                }
            }
            return root;
        }

        /// <summary>Назначения участков для ValleyData (пусто, если файла нет).</summary>
        public static LotUseInfo[] Uses(ValleyFiles f)
        {
            if (f.settlements == null) return new LotUseInfo[0];
            LotUseMeta[] uses = f.settlements.uses;
            LotUseInfo[] result = new LotUseInfo[uses.Length];
            for (int i = 0; i < uses.Length; i++)
            {
                LotUseInfo u = new LotUseInfo();
                u.id = uses[i].id;
                u.name = uses[i].name;
                u.group = uses[i].group;
                float[] size = uses[i].size;
                u.size = size != null && size.Length >= 2 ? new Vector2(size[0], size[1]) : Vector2.zero;
                u.note = uses[i].note;
                result[i] = u;
            }
            return result;
        }
    }
}
