// Вид объекта на корне его префаба: название, метки и «твёрдость» из data/props.json.
// Заклинание, попавшее в объект (коллайдер), реагирует с его метками, а не с метками земли —
// как в песочнице: огонь в сосну — «Возгорание», в валун — ничего.
using UnityEngine;

namespace OpenFW
{
    /// <summary>Вид, в который превращается объект, и его префаб с моделью.</summary>
    [System.Serializable]
    public class PropSwap
    {
        public string kind;
        public GameObject prefab;
    }

    [DisallowMultipleComponent]
    public class PropInfo : MonoBehaviour
    {
        [Tooltip("id вида в data/props.json")] public string kind;
        public string displayName;
        public string[] tags;
        [Tooltip("Радиус ствола или стены, м. 0 — проходимый (куст, тростник)")] public float radius;
        [Tooltip("Если у вида метка лазания: как близко к объекту можно лезть, м; 0 — ValleyData.climbReach")] public float climb;
        [Tooltip("Модели видов, в которые объект превращается от магии (дверь → открытая дверь); пусто — фигуры")] public PropSwap[] becomes;

        /// <summary>Есть ли метка.</summary>
        public bool HasTag(string tag)
        {
            return tags != null && System.Array.IndexOf(tags, tag) >= 0;
        }

        /// <summary>Не пускает героя и ловит заклинания.</summary>
        public bool Solid
        {
            get { return radius > 0f; }
        }
    }
}
