// Вид объекта на корне его префаба: название, метки и «твёрдость» из data/props.json.
// Заклинание, попавшее в объект (коллайдер), реагирует с его метками, а не с метками земли —
// как в песочнице: огонь в сосну — «Возгорание», в валун — ничего.
using UnityEngine;

namespace OpenFW
{
    [DisallowMultipleComponent]
    public class PropInfo : MonoBehaviour
    {
        [Tooltip("id вида в data/props.json")] public string kind;
        public string displayName;
        public string[] tags;
        [Tooltip("Радиус ствола или стены, м. 0 — проходимый (куст, тростник)")] public float radius;

        /// <summary>Не пускает героя и ловит заклинания.</summary>
        public bool Solid
        {
            get { return radius > 0f; }
        }
    }
}
