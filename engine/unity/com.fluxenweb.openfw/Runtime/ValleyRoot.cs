// Корень импортированной долины в сцене. Игре отсюда берут данные:
//   var valley = FindFirstObjectByType<OpenFW.ValleyRoot>();
//   string[] tags = valley.data.TagsAt(hitPoint);   // метки земли для реакции заклинания
using UnityEngine;

namespace OpenFW
{
    [DisallowMultipleComponent]
    public class ValleyRoot : MonoBehaviour
    {
        public ValleyData data;
    }
}
