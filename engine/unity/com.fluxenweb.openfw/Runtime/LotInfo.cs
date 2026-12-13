// Участок поселения из data/settlements.json (через build/terrain/settlements.json): место под постройку.
// status "reserved" — место оставлено пустым под будущую постройку (замок, лекарь, лавки, гильдия…):
// в мире там колышки по углам и табличка. status "built" — дом уже стоит (building — его вид в props.json),
// компонент только хранит сведения и ссылку на дом.
//
// Объект участка стоит серединой участка на земле и повёрнут как участок: локальная X — вдоль фасада (width),
// локальная Z — вглубь (depth); фасад смотрит в −Z (при rotY = 0 — на юг, как дома в props.json).
// В окне Scene — рамка участка по земле цветом группы (зарезервированные ярче), стрелка на фасад и подпись.
using UnityEngine;

namespace OpenFW
{
    [DisallowMultipleComponent]
    public class LotInfo : MonoBehaviour
    {
        [Tooltip("id участка (уникален в поселении)")] public string id;
        [Tooltip("id поселения")] public string settlement;
        [Tooltip("Назначение: castle, healer, shop… (settlements.json → uses)")] public string use;
        [Tooltip("Назначение по-русски")] public string useName;
        [Tooltip("Группа назначения: Власть, Торговля, Жильё…")] public string group;
        public string displayName;
        [Tooltip("built — дом стоит, reserved — место оставлено под постройку")] public string status;
        [Tooltip("Вид дома в props.json, если участок застроен")] public string building;
        [Tooltip("Район города")] public string district;
        [Tooltip("Ширина вдоль фасада, м (локальная X)")] public float width;
        [Tooltip("Глубина от фасада, м (локальная Z)")] public float depth;
        [TextArea] public string note;
        [Tooltip("Дом на участке (объект сцены), если он стоит")] public GameObject buildingObject;

        /// <summary>Место оставлено под будущую постройку.</summary>
        public bool Reserved
        {
            get { return status == "reserved"; }
        }

        /// <summary>Цвет группы назначения — чтобы на виде сверху было видно, где власть, где торговля.</summary>
        public Color GroupColor
        {
            get
            {
                switch (group)
                {
                    case "Власть": return new Color32(0xd6, 0x3c, 0x3c, 0xff);
                    case "Стража": return new Color32(0xe0, 0x7b, 0x26, 0xff);
                    case "Вера и знание": return new Color32(0x9b, 0x6b, 0xe0, 0xff);
                    case "Торговля": return new Color32(0xf2, 0xc2, 0x1b, 0xff);
                    case "Ремесло": return new Color32(0x3f, 0xa7, 0xd6, 0xff);
                    case "Жильё": return new Color32(0x4c, 0xb8, 0x5a, 0xff);
                    case "Досуг": return new Color32(0xe0, 0x5f, 0xb0, 0xff);
                    default: return new Color32(0xe7, 0xe9, 0xee, 0xff);
                }
            }
        }

        /// <summary>Точка участка в мире по локальным (x — вдоль фасада, z — вглубь; 0 — середина).</summary>
        public Vector3 Corner(float x, float z)
        {
            return transform.TransformPoint(new Vector3(x, 0f, z));
        }

        /// <summary>Лежит ли точка мира внутри участка (по горизонтали).</summary>
        public bool Contains(Vector3 world)
        {
            Vector3 local = transform.InverseTransformPoint(world);
            return Mathf.Abs(local.x) <= width / 2f && Mathf.Abs(local.z) <= depth / 2f;
        }

        // Шаг, с которым рамка повторяет рельеф, м.
        const float GizmoStep = 2f;
        Terrain ground;
#if UNITY_EDITOR
        static GUIStyle labelStyle;
#endif

        void OnDrawGizmos()
        {
            Color c = GroupColor;
            if (!Reserved) c = Color.Lerp(c, Color.gray, 0.6f); // застроенные — приглушённо
            Gizmos.color = c;
            float hx = width / 2f;
            float hz = depth / 2f;
            Edge(-hx, -hz, hx, -hz);
            Edge(hx, -hz, hx, hz);
            Edge(hx, hz, -hx, hz);
            Edge(-hx, hz, -hx, -hz);
            if (Reserved)
            {
                // Диагонали — видно с высоты, что место пустое; стрелка — куда смотрит фасад (локальная −Z).
                Gizmos.DrawLine(OnGround(-hx, -hz), OnGround(hx, hz));
                Gizmos.DrawLine(OnGround(hx, -hz), OnGround(-hx, hz));
                Vector3 front = OnGround(0f, -hz);
                Vector3 tip = OnGround(0f, -hz - Mathf.Min(4f, depth * 0.25f));
                Gizmos.DrawLine(front, tip);
                Gizmos.DrawLine(tip, OnGround(-1f, -hz - Mathf.Min(4f, depth * 0.25f) + 1f));
                Gizmos.DrawLine(tip, OnGround(1f, -hz - Mathf.Min(4f, depth * 0.25f) + 1f));
            }
#if UNITY_EDITOR
            if (Reserved || UnityEditor.Selection.activeGameObject == gameObject)
            {
                string label = (string.IsNullOrEmpty(displayName) ? id : displayName) + "\n" +
                    Mathf.RoundToInt(width) + "×" + Mathf.RoundToInt(depth) + " м" + (Reserved ? " · место" : "");
                if (labelStyle == null) labelStyle = new GUIStyle(UnityEditor.EditorStyles.boldLabel);
                labelStyle.normal.textColor = c;
                UnityEditor.Handles.Label(transform.position + Vector3.up * 3f, label, labelStyle);
            }
#endif
        }

        void OnDrawGizmosSelected()
        {
            // Выбран — объём постройки примерно в рост дома, чтобы прикинуть масштаб.
            Gizmos.color = new Color(GroupColor.r, GroupColor.g, GroupColor.b, 0.15f);
            Matrix4x4 old = Gizmos.matrix;
            Gizmos.matrix = transform.localToWorldMatrix;
            Gizmos.DrawCube(new Vector3(0f, 3f, 0f), new Vector3(width, 6f, depth));
            Gizmos.matrix = old;
        }

        /// <summary>Сторона рамки по земле — ломаной с шагом GizmoStep.</summary>
        void Edge(float x0, float z0, float x1, float z1)
        {
            float len = Mathf.Sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0));
            int n = Mathf.Max(1, Mathf.CeilToInt(len / GizmoStep));
            Vector3 prev = OnGround(x0, z0);
            for (int i = 1; i <= n; i++)
            {
                float t = (float)i / n;
                Vector3 next = OnGround(Mathf.Lerp(x0, x1, t), Mathf.Lerp(z0, z1, t));
                Gizmos.DrawLine(prev, next);
                prev = next;
            }
        }

        /// <summary>Локальная точка участка, опущенная на землю (чуть выше, чтобы линия не тонула).</summary>
        Vector3 OnGround(float x, float z)
        {
            Vector3 p = Corner(x, z);
            if (ground == null)
            {
                ValleyRoot valley = GetComponentInParent<ValleyRoot>();
                ground = valley != null ? valley.GetComponentInChildren<Terrain>() : Terrain.activeTerrain;
            }
            if (ground != null) p.y = ground.SampleHeight(p) + ground.transform.position.y;
            p.y += 0.15f;
            return p;
        }
    }
}
