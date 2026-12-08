// Точка из data/area.json: старт, NPC, враги, головоломки, ориентиры. Пустой объект-метка:
// к нему крепятся персонажи и логика головоломки. В окне Scene видна цветным маркером с подписью.
using System;
using UnityEngine;

namespace OpenFW
{
    /// <summary>Решение головоломки: текст и цепочка рун, если решение — заклинание.</summary>
    [Serializable]
    public class PuzzleSolution
    {
        public string text;
        public string chain;
    }

    public class AreaPoint : MonoBehaviour
    {
        public string id;
        [Tooltip("start, npc, enemy, puzzle, landmark")] public string kind;
        public string displayName;
        [TextArea] public string note;
        [Tooltip("Квест, к которому относится точка")] public string quest;
        [Tooltip("Объект на точке (вид из data/props.json), если есть")] public string model;
        public PuzzleSolution[] solutions;

        /// <summary>Цвет маркера — как в песочнице и на карте области.</summary>
        public Color KindColor
        {
            get
            {
                switch (kind)
                {
                    case "start": return new Color32(0x2e, 0x9e, 0x4f, 0xff);
                    case "npc": return new Color32(0x4d, 0x7c, 0xff, 0xff);
                    case "enemy": return new Color32(0xc4, 0x48, 0x3f, 0xff);
                    case "puzzle": return new Color32(0xf2, 0xb7, 0x05, 0xff);
                    default: return new Color32(0xe7, 0xe9, 0xee, 0xff);
                }
            }
        }

        void OnDrawGizmos()
        {
            Gizmos.color = KindColor;
            Vector3 top = transform.position + Vector3.up * 3f;
            Gizmos.DrawLine(transform.position, top);
            Gizmos.DrawSphere(top, 0.5f);
#if UNITY_EDITOR
            UnityEditor.Handles.Label(top + Vector3.up, displayName);
#endif
        }
    }
}
