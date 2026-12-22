// Места живой травы у дорог и между колеями (build/terrain/paths.json → tufts). Отдельным ассетом, а не полем
// GrassField: мест больше ста тысяч, в файле сцены они раздули бы её на мегабайты.
using UnityEngine;

namespace OpenFW
{
    public class GrassTufts : ScriptableObject
    {
        [Tooltip("x, z, поворот (градусы), высота (м)")] public Vector4[] places = new Vector4[0];
    }
}
