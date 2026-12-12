// Поселение из data/settlements.json (город Рунгард и др.): объект в его точке, под ним — участки (LotInfo).
// В окне Scene — подпись с названием высоко над центром, чтобы город было видно с вида сверху.
using UnityEngine;

namespace OpenFW
{
    [DisallowMultipleComponent]
    public class SettlementInfo : MonoBehaviour
    {
        public string id;
        public string displayName;
        [TextArea] public string note;

        /// <summary>Участки поселения (дети с LotInfo).</summary>
        public LotInfo[] Lots
        {
            get { return GetComponentsInChildren<LotInfo>(); }
        }

        /// <summary>Участок по id или null.</summary>
        public LotInfo Lot(string lotId)
        {
            foreach (LotInfo l in GetComponentsInChildren<LotInfo>())
                if (l.id == lotId) return l;
            return null;
        }

        void OnDrawGizmos()
        {
            Gizmos.color = Color.white;
            Vector3 top = transform.position + Vector3.up * 40f;
            Gizmos.DrawLine(transform.position, top);
#if UNITY_EDITOR
            UnityEditor.Handles.Label(top + Vector3.up * 2f, displayName);
#endif
        }
    }
}
